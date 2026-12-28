import { and, eq, gt, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountMailReady } from "../../../../server/account-mail";
import { consumeRateLimit, jsonError, parseJson, requireWorkspaceAccess, runRoute, validateMutation, withWorkspaceAdminLock } from "../../../../server/http";
import { checkSeats, invitationLifetime, invitationUrl, mailInvitation, newInvitation } from "../../../../server/invitations";
import { invitations, memberships, user } from "../../../../server/schema";
import { textInput } from "../../../../server/validation";

const invitationSchema = z.object({
  email: textInput(320).pipe(z.email()).transform((value) => value.toLowerCase()),
  role: textInput(6).pipe(z.enum(["Admin", "Member"])),
});

export async function POST(request: Request) {
  return runRoute("settings-invitation-create", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const parsed = await parseJson(request, invitationSchema);
    if ("response" in parsed) return parsed.response;
    if (accountMailReady() && !await consumeRateLimit("account-mail-recipient:invite:" + parsed.data.email, 5, 300_000)) return jsonError("Too many invitation emails for this address. Try again in five minutes.", 429);
    let created: { invitation: { id: string; email: string; role: "Admin" | "Member"; expiresAt: Date }; token: string } | undefined;
    const refused = await withWorkspaceAdminLock(access, async (db) => {
      const [existingMember] = await db.select({ id: memberships.id, active: memberships.active }).from(memberships)
        .innerJoin(user, eq(memberships.userId, user.id))
        .where(and(eq(memberships.workspaceId, access.membership.workspaceId), eq(user.email, parsed.data.email))).limit(1);
      if (existingMember) return jsonError(existingMember.active ? "This email is already an active member" : "This member was removed. Restore their access instead of creating an invitation.", 409);
      const [existingInvitation] = await db.select({ id: invitations.id }).from(invitations).where(and(
        eq(invitations.workspaceId, access.membership.workspaceId),
        eq(invitations.email, parsed.data.email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, new Date()),
      )).limit(1);
      if (existingInvitation) return jsonError("A pending invitation already exists for this email", 409);
      const full = await checkSeats(db, access.membership.workspaceId);
      if (full) return full;
      const id = randomUUID();
      const { token, tokenHash } = newInvitation(id);
      const [invitation] = await db.insert(invitations).values({
        id,
        workspaceId: access.membership.workspaceId,
        email: parsed.data.email,
        role: parsed.data.role,
        tokenHash,
        expiresAt: new Date(Date.now() + invitationLifetime),
      }).returning({ id: invitations.id, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt });
      created = { invitation, token };
      return new Response(null, { status: 204 });
    });
    if (!created) return refused;
    const { invitation, token } = created;
    const delivery = await mailInvitation(invitation, token, access.membership.workspaceName, access.session.user.name);
    const origin = request.headers.get("origin") || process.env.ISSUEDESK_APP_URL || "http://127.0.0.1:3000";
    return Response.json({ invitation, inviteUrl: invitationUrl(token, origin), delivery }, { status: 201 });
  });
}
