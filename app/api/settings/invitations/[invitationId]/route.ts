import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { accountMailReady } from "../../../../../server/account-mail";
import { consumeRateLimit, jsonError, parseJson, requireWorkspaceAccess, runRoute, validateMutation, withWorkspaceAdminLock, workspaceRevocationWaitMs } from "../../../../../server/http";
import { checkSeats, currentLink, invitationDeliveries, invitationLifetime, invitationUrl, mailInvitation } from "../../../../../server/invitations";
import { invitations, memberships, user } from "../../../../../server/schema";

type RouteContext = { params: Promise<{ invitationId: string }> };

/** Copy the link of a waiting invitation, or send its email again with a new end date. */
export async function POST(request: Request, context: RouteContext) {
  return runRoute("settings-invitation-send", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const parsed = await parseJson(request, z.object({ action: z.enum(["link", "send"]) }).strict());
    if ("response" in parsed) return parsed.response;
    const parsedId = z.uuid().safeParse((await context.params).invitationId);
    if (!parsedId.success) return jsonError("Invitation id is invalid", 400);
    const send = parsed.data.action === "send";
    if (send && !accountMailReady()) return jsonError("Email is not set up for this workspace. Copy the link and send it yourself.", 409);
    if (send && !await consumeRateLimit("invitation-mail:" + parsedId.data, 6, 300_000)) return jsonError("Too many emails for this invitation. Try again in five minutes.", 429);
    const workspaceId = access.membership.workspaceId;
    let ready: { invitation: typeof invitations.$inferSelect; token: string; replaced: boolean } | undefined;
    const refused = await withWorkspaceAdminLock(access, async (db) => {
      const [found] = await db.select().from(invitations).where(and(
        eq(invitations.id, parsedId.data), eq(invitations.workspaceId, workspaceId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt),
      )).for("update");
      if (!found) return jsonError("Pending invitation not found", 404);
      let invitation = found;
      const expired = invitation.expiresAt.getTime() <= Date.now();
      if (!send && expired) return jsonError("This invitation has expired. Send it again first.", 409);
      if (expired) {
        const [member] = await db.select({ id: memberships.id }).from(memberships).innerJoin(user, eq(memberships.userId, user.id))
          .where(and(eq(memberships.workspaceId, workspaceId), eq(user.email, invitation.email))).limit(1);
        const [newer] = await db.select({ id: invitations.id }).from(invitations).where(and(
          eq(invitations.workspaceId, workspaceId), eq(invitations.email, invitation.email), ne(invitations.id, invitation.id),
          isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()),
        )).limit(1);
        if (member || newer) return jsonError(member ? "This person already belongs to the workspace." : "A newer invitation exists for this email.", 409);
        const full = await checkSeats(db, workspaceId, invitation.id);
        if (full) return full;
      }
      if (send) {
        const delivery = (await invitationDeliveries(db, [invitation])).get(invitation.id);
        const justSent = delivery === "sent" && invitation.expiresAt.getTime() > Date.now() + invitationLifetime - 30_000;
        if (!justSent && delivery !== "sending") {
          [invitation] = await db.update(invitations).set({ expiresAt: new Date(Date.now() + invitationLifetime) }).where(eq(invitations.id, invitation.id)).returning();
        }
      }
      ready = { invitation, ...await currentLink(db, invitation) };
      return new Response(null, { status: 204 });
    });
    if (!ready) return refused;
    const { invitation, token, replaced } = ready;
    if (!send) return Response.json({ inviteUrl: invitationUrl(token, request.headers.get("origin") || undefined), replaced }, { headers: { "Cache-Control": "no-store" } });
    return Response.json({ delivery: await mailInvitation(invitation, token, access.membership.workspaceName, access.session.user.name), replaced });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return runRoute("settings-invitation-revoke", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const parsedBody = await parseJson(request, z.object({}).strict());
    if ("response" in parsedBody) return parsedBody.response;
    const { invitationId } = await context.params;
    const parsedId = z.uuid().safeParse(invitationId);
    if (!parsedId.success) return jsonError("Invitation id is invalid", 400);
    return withWorkspaceAdminLock(access, async (db) => {
      const [revoked] = await db.update(invitations).set({ revokedAt: new Date() }).where(and(
        eq(invitations.id, parsedId.data),
        eq(invitations.workspaceId, access.membership.workspaceId),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      )).returning({ id: invitations.id });
      return revoked ? Response.json({ message: "Invitation revoked" }) : jsonError("Pending invitation not found", 404);
    }, workspaceRevocationWaitMs);
  });
}
