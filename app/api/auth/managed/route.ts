import { randomBytes, randomUUID, createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { appOrigin, authConfiguration, sessionCookie, sessionCookieName, sessionId, tenantAuth } from "../../../../server/auth";
import { getDb } from "../../../../server/db";
import { session, user } from "../../../../server/auth-schema";
import { invitations, labels, managedIdentities, memberships, workspaces } from "../../../../server/schema";
import { clientIp, consumeRateLimit, jsonError, parseJson, runRoute, validateMutation } from "../../../../server/http";
import { textInput } from "../../../../server/validation";
import { starterLabels } from "../../../../lib/label-colors";
import { withWorkspaceLock, WorkspaceBusyError } from "../../../../server/locks";

const inputSchema = z.object({
  idToken: z.string().min(1).max(20000),
  name: textInput(120).min(1).optional(),
  workspaceName: textInput(120).min(1, "Workspace name is required").optional(),
  issueKeyPrefix: textInput(8).regex(/^[A-Z][A-Z0-9]{1,7}$/, "Prefix must be 2 to 8 uppercase letters or numbers").optional(),
  invitationToken: z.string().min(32).max(200).optional(),
  joinInvitation: z.literal(true).optional(),
}).strict();
const duration = 7 * 24 * 60 * 60;
/** What a person without a workspace can do next, by the email the sign-in service has confirmed. */
type NextStep = { invitation?: { workspaceName: string; role: string }; setup?: true; name?: string };
class AccessError extends Error { constructor(message: string, public status: number, public next: NextStep = {}) { super(message); } }

function waitingFor(email: string) {
  return and(eq(invitations.email, email), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()));
}

export function GET() {
  try { return Response.json(authConfiguration(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return jsonError("Sign-in is not set up yet. Try again shortly.", 503); }
}

export async function POST(request: Request) {
  return runRoute("native-sign-in", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const parsed = await parseJson(request, inputSchema); if ("response" in parsed) return parsed.response;
    if (!(await consumeRateLimit("managed-session:" + clientIp(request), 30, 60_000))) return jsonError("Too many sign-in attempts. Try again in one minute.", 429);
    try {
      const config = authConfiguration();
      const identity = await tenantAuth().verifyIdToken(parsed.data.idToken, true);
      if (identity.firebase?.tenant !== config.tenantId || !identity.email || !identity.email_verified || Date.now() / 1000 - identity.auth_time > 300) {
        return jsonError("Verify your email, then sign in again to continue.", 401);
      }
      const email = identity.email.toLowerCase();
      const input = parsed.data;
      const knownName = textInput(120).min(1).safeParse(identity.name).data;
      const cookie = randomBytes(32).toString("base64url");
      const hash = sessionId(cookie);
      const profile = await withWorkspaceLock(async tx => {
        const [bound] = await tx.select().from(managedIdentities).where(and(eq(managedIdentities.tenantId, config.tenantId), eq(managedIdentities.subject, identity.uid))).limit(1);
        let [profile] = await tx.select().from(user).where(bound ? eq(user.id, bound.userId) : sql`lower(${user.email}) = ${email}`).limit(1);
        const [priorBinding] = profile ? await tx.select().from(managedIdentities).where(eq(managedIdentities.userId, profile.id)).limit(1) : [];
        if (priorBinding && (priorBinding.tenantId !== config.tenantId || priorBinding.subject !== identity.uid)) throw new AccessError("This email already belongs to another account. Ask your workspace Admin for help.", 403);
        const existingMemberships = profile ? await tx.select().from(memberships).where(eq(memberships.userId, profile.id)) : [];
        if (existingMemberships.some(m => !m.active)) throw new AccessError("Your workspace access was removed. Ask an Admin to restore it.", 403);
        let invite: typeof invitations.$inferSelect | undefined;
        if (input.invitationToken) {
          const tokenHash = createHash("sha256").update(input.invitationToken).digest("hex");
          [invite] = await tx.select().from(invitations).where(and(eq(invitations.tokenHash, tokenHash), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()))).limit(1);
          if (!invite || invite.email !== email) throw new AccessError("Invitation is invalid, expired, used, or belongs to another email address. If you already joined, sign in; otherwise ask an Admin for a new link.", 400);
        } else if (input.joinInvitation) {
          [invite] = await tx.select().from(invitations).where(waitingFor(email)).orderBy(desc(invitations.createdAt)).limit(1);
          if (!invite) throw new AccessError("There is no invitation waiting for this email. Ask an Admin for a new one.", 403);
        } else if (input.workspaceName || input.issueKeyPrefix) {
          if (!input.workspaceName || !input.issueKeyPrefix || !input.name) throw new AccessError("Enter your name, workspace name and issue prefix.", 400);
          const [existingWorkspace] = await tx.select({ id: workspaces.id }).from(workspaces).limit(1);
          const [existingUser] = await tx.select({ id: user.id }).from(user).limit(1);
          if (existingWorkspace || existingUser) {
            if (priorBinding && existingMemberships.some(m => m.active)) throw new AccessError("Your workspace was already created. Sign in to open it; these setup fields have not been saved again.", 409);
            throw new AccessError("This workspace has already been claimed. Ask its Admin for an invitation.", 409);
          }
        } else if (!profile || !existingMemberships.some(m => m.active)) {
          const [waiting] = await tx.select({ workspaceName: workspaces.name, role: invitations.role }).from(invitations).innerJoin(workspaces, eq(invitations.workspaceId, workspaces.id))
            .where(waitingFor(email)).orderBy(desc(invitations.createdAt)).limit(1);
          const name = profile?.name ?? knownName;
          if (waiting) throw new AccessError(`This account is invited to ${waiting.workspaceName}. Join it from the sign-in page.`, 403, { invitation: waiting, name });
          const [existingWorkspace] = await tx.select({ id: workspaces.id }).from(workspaces).limit(1);
          const [existingUser] = await tx.select({ id: user.id }).from(user).limit(1);
          if (!existingWorkspace && !existingUser) throw new AccessError("Create your workspace from the sign-in page.", 403, { setup: true, name });
          throw new AccessError("An invitation is required to join this workspace, and none is waiting for this email. Ask an Admin to invite you.", 403);
        }
        if (invite) {
          if (existingMemberships.length) throw new AccessError("You already belong to a workspace. Sign in without the invitation.", 409);
          const [active] = await tx.select({ value: count() }).from(memberships).where(and(eq(memberships.workspaceId, invite.workspaceId), eq(memberships.active, true)));
          if (active.value >= 10) throw new AccessError("The workspace has reached its 10-member limit. Ask an Admin for help.", 409);
        }
        if (!profile) {
          const name = input.name ?? knownName;
          if (!name) throw new AccessError("Your name is required.", 400);
          [profile] = await tx.insert(user).values({ id: randomUUID(), name, email, emailVerified: true }).returning();
        }
        // A legacy profile links once, only after native verified email and app access checks.
        if (!priorBinding) {
          await tx.insert(managedIdentities).values({ userId: profile.id, tenantId: config.tenantId, subject: identity.uid });
          await tx.update(user).set({ emailVerified: true }).where(eq(user.id, profile.id));
        }
        if (invite) {
          const [accepted] = await tx.update(invitations).set({ acceptedAt: new Date() }).where(and(eq(invitations.id, invite.id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()))).returning();
          if (!accepted) throw new AccessError("Invitation was already used or expired. Ask for a new link.", 409);
          await tx.insert(memberships).values({ workspaceId: invite.workspaceId, userId: profile.id, role: invite.role, active: true });
        } else if (input.workspaceName) {
          const [workspace] = await tx.insert(workspaces).values({ name: input.workspaceName, issueKeyPrefix: input.issueKeyPrefix! }).returning();
          await tx.insert(memberships).values({ workspaceId: workspace.id, userId: profile.id, role: "Admin", active: true });
          await tx.insert(labels).values(starterLabels.map((label) => ({ ...label, workspaceId: workspace.id })));
        }
        await tx.insert(session).values({ id: hash, token: hash, userId: profile.id, createdAt: new Date(identity.auth_time * 1000), updatedAt: new Date(), expiresAt: new Date(Date.now() + duration * 1000) });
        return profile;
      });
      const response = NextResponse.json({ user: { id: profile.id, email: profile.email, name: profile.name } });
      response.cookies.set(sessionCookieName(), cookie, { httpOnly: true, sameSite: "lax", secure: new URL(appOrigin()).protocol === "https:", path: "/", maxAge: duration });
      return response;
    } catch (error) {
      if (error instanceof AccessError) return Response.json({ error: error.message, ...error.next }, { status: error.status });
      if (error instanceof WorkspaceBusyError) throw error;
      const code = (error as { code?: string }).code || "unavailable";
      const denied = ["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found", "auth/tenant-id-mismatch"].includes(code);
      console.error("Managed sign-in failed", { code });
      return jsonError(denied ? "Sign in again to continue." : "Sign-in is unavailable. Try again shortly.", denied ? 401 : 503);
    }
  });
}

export async function DELETE(request: Request) {
  return runRoute("native-sign-out", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const cookie = sessionCookie(request.headers);
    if (cookie) await getDb().delete(session).where(eq(session.id, sessionId(cookie)));
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookieName(), "", { httpOnly: true, sameSite: "lax", secure: new URL(appOrigin()).protocol === "https:", path: "/", maxAge: 0 });
    return response;
  });
}
