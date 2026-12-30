import { createHash } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "../../../../server/db";
import { clientIp, consumeRateLimit, jsonError, runRoute } from "../../../../server/http";
import { invitations, workspaceLogos, workspaces } from "../../../../server/schema";
import { logoAddress } from "../../../../server/workspace-logo";
export async function GET(request: Request) {
  return runRoute("invitation-preview", async () => {
    if (!(await consumeRateLimit("invite-preview:" + clientIp(request), 30, 60_000))) return jsonError("Too many attempts. Try again shortly.", 429);
    const token = new URL(request.url).searchParams.get("token") || "";
    if (token.length < 32 || token.length > 200) return jsonError("Invitation is invalid, expired, or already used. If you already joined, sign in; otherwise ask an Admin for a new link.", 400);
    const [invite] = await getDb().select({ workspaceName: workspaces.name, logo: logoAddress, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt }).from(invitations)
      .innerJoin(workspaces, eq(invitations.workspaceId, workspaces.id)).leftJoin(workspaceLogos, eq(workspaceLogos.workspaceId, workspaces.id)).where(and(eq(invitations.tokenHash, createHash("sha256").update(token).digest("hex")), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()))).limit(1);
    return invite ? Response.json(invite, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } }) : jsonError("Invitation is invalid, expired, or already used. If you already joined, sign in; otherwise ask an Admin for a new link.", 400);
  });
}
