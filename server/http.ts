import { and, eq, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z, type ZodType } from "zod";
import { authConfiguration, getAuth, nativeIdentityCurrent } from "./auth";
import { session as authSession } from "./auth-schema";
import { getDb } from "./db";
import { withWorkspaceLock, WorkspaceBusyError } from "./locks";
import { loginRateLimits, managedIdentities, memberships, workspaceLogos, workspaces } from "./schema";
import { logoAddress } from "./workspace-logo";

const jsonLimit = 64 * 1024;
const multipartLimit = 5 * 1024 * 1024 + 128 * 1024;

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "127.0.0.1";
}

export async function consumeRateLimit(key: string, maximumAttempts: number, windowMilliseconds: number) {
  const keyHash = createHash("sha256").update(key).digest("hex");
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMilliseconds);
  const [entry] = await getDb().insert(loginRateLimits).values({ ipHash: keyHash, windowStartedAt: now, attempts: 1 })
    .onConflictDoUpdate({
      target: loginRateLimits.ipHash,
      set: {
        windowStartedAt: sql`CASE WHEN ${loginRateLimits.windowStartedAt} < ${cutoff} THEN ${now} ELSE ${loginRateLimits.windowStartedAt} END`,
        attempts: sql`CASE WHEN ${loginRateLimits.windowStartedAt} < ${cutoff} THEN 1 ELSE ${loginRateLimits.attempts} + 1 END`,
      },
    })
    .returning({ attempts: loginRateLimits.attempts });
  return entry.attempts <= maximumAttempts;
}

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function validateOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const configured = process.env.ISSUEDESK_APP_URL;
  if (!configured) return jsonError("The address of Neander Project & Issue Tracking is not set up yet. Ask the person who runs it to add it.", 403);
  const address = new URL(configured).origin;
  if (origin !== address) return jsonError(`Neander Project & Issue Tracking only works at ${address}. Open it there and try again.`, 403);
  return null;
}

async function validateBodyLimit(request: Request, limit: number, message: string) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > limit) return jsonError(message, 413);
  const reader = request.clone().body?.getReader();
  if (reader) {
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return jsonError(message, 413);
      }
    }
  }
  return null;
}

export async function validateMutation(request: Request) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Content-Type must be application/json", 415);
  }
  return validateBodyLimit(request, jsonLimit, "Request body exceeds 64 KB");
}

export async function validateMultipartMutation(
  request: Request,
  maxBytes = multipartLimit,
  limitMessage = "Upload request exceeds the 5 MB file limit",
) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;")) {
    return jsonError("Content-Type must be multipart/form-data", 415);
  }
  return validateBodyLimit(request, maxBytes, limitMessage);
}

export async function parseJson<T extends ZodType>(request: Request, schema: T): Promise<{ data: z.infer<T> } | { response: Response }> {
  let value: unknown;
  try {
    value = JSON.parse(await request.text());
  } catch {
    return { response: jsonError("Request body must be valid JSON", 400) };
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.length ? `${issue.path.join(".")}: ` : "";
    return { response: jsonError(`${field}${issue.message}`, 400) };
  }
  return { data: result.data };
}

export async function runRoute(label: string, handler: () => Promise<Response | undefined>) {
  try {
    return await handler() ?? jsonError("Unexpected server response", 500);
  } catch (error) {
    if (error instanceof WorkspaceBusyError) return jsonError("Workspace is busy. Try again shortly", 503);
    console.error(`[${label}] request failed`, error instanceof Error ? error.name : "UnknownError");
    return jsonError("Unexpected server error", 500);
  }
}

export async function requireWorkspaceAccess(request: Request, adminOnly = false) {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return { response: jsonError("Sign in required", 401) } as const;
  // A page keeps working only for the person it was opened for, also after a sign-in in another tab.
  const openedFor = request.headers.get("X-Opened-For");
  if (openedFor && openedFor !== session.user.id) {
    return { response: Response.json({ error: "Another person signed in. Reload this page." }, { status: 401, headers: { "X-Signed-In-As": "another-person" } }) } as const;
  }
  const [membership] = await getDb()
    .select({ id: memberships.id, role: memberships.role, workspaceId: workspaces.id, workspaceName: workspaces.name, workspaceLogo: logoAddress, issueKeyPrefix: workspaces.issueKeyPrefix })
    .from(memberships)
    .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
    .leftJoin(workspaceLogos, eq(workspaceLogos.workspaceId, workspaces.id))
    .where(and(eq(memberships.userId, session.user.id), eq(memberships.active, true)))
    .limit(1);
  if (!membership) return { response: jsonError("Active workspace membership required", 403) } as const;
  if (adminOnly && membership.role !== "Admin") return { response: jsonError("Admin role required", 403) } as const;
  return { session, membership } as const;
}

type WorkspaceAdminIdentity = {
  membership: { id: string; workspaceId: string };
  session: { user: { id: string }; session: { id: string } };
};
type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export const workspaceRevocationWaitMs = 4_000;

export function withWorkspaceAdminLock(access: WorkspaceAdminIdentity, operation: (db: Transaction) => Promise<Response>, waitMilliseconds = 0) {
  return withWorkspaceLock(async (db) => {
    const [caller] = await db.select({ role: memberships.role }).from(memberships).where(and(
      eq(memberships.id, access.membership.id),
      eq(memberships.workspaceId, access.membership.workspaceId),
      eq(memberships.userId, access.session.user.id),
      eq(memberships.active, true),
    )).for("no key update");
    if (!caller) return jsonError("Active workspace membership required", 403);
    if (caller.role !== "Admin") return jsonError("Admin role required", 403);
    const [session] = await db.select({
      expiresAt: authSession.expiresAt, createdAt: authSession.createdAt, subject: managedIdentities.subject,
    }).from(authSession).innerJoin(managedIdentities, and(
      eq(managedIdentities.userId, authSession.userId),
      eq(managedIdentities.tenantId, authConfiguration().tenantId),
    )).where(and(
      eq(authSession.id, access.session.session.id),
      eq(authSession.userId, access.session.user.id),
    )).for("share");
    if (!session || session.expiresAt.getTime() <= Date.now() ||
        !await nativeIdentityCurrent(session.subject, session.createdAt) || session.expiresAt.getTime() <= Date.now()) {
      return jsonError("Session is no longer valid", 403);
    }
    return operation(db);
  }, waitMilliseconds);
}

export async function validateMutationAndParse<T extends ZodType>(request: Request, schema: T) {
  const invalid = await validateMutation(request);
  if (invalid) return { response: invalid } as const;
  return parseJson(request, schema);
}
