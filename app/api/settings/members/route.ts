import { and, desc, eq, isNull } from "drizzle-orm";
import { accountMailReady } from "../../../../server/account-mail";
import { getDb } from "../../../../server/db";
import { requireWorkspaceAccess, runRoute } from "../../../../server/http";
import { invitationDeliveries } from "../../../../server/invitations";
import { invitations, memberships, passwordResetRequests, user } from "../../../../server/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runRoute("settings-members", async () => {
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const db = getDb();
    const members = await db.select({ id: memberships.id, userId: user.id, name: user.name, email: user.email, role: memberships.role, active: memberships.active, createdAt: memberships.createdAt })
      .from(memberships)
      .innerJoin(user, eq(memberships.userId, user.id))
      .where(eq(memberships.workspaceId, access.membership.workspaceId))
      .orderBy(desc(memberships.createdAt));
    const pendingInvitations = await db.select({ id: invitations.id, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt, createdAt: invitations.createdAt })
      .from(invitations)
      .where(and(eq(invitations.workspaceId, access.membership.workspaceId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .orderBy(desc(invitations.createdAt));
    // An expired invitation stays visible until the person was invited again, joined, or it is revoked.
    const waiting = pendingInvitations.filter((item, index) => item.expiresAt > new Date()
      || (!members.some((member) => member.email === item.email) && pendingInvitations.findIndex((other) => other.email === item.email) === index));
    const deliveries = await invitationDeliveries(db, waiting);
    const resetRequests = await db.select({ id: passwordResetRequests.id, email: passwordResetRequests.email, createdAt: passwordResetRequests.createdAt })
      .from(passwordResetRequests)
      .where(isNull(passwordResetRequests.fulfilledAt))
      .orderBy(desc(passwordResetRequests.createdAt));
    return Response.json({ members, invitations: waiting.map((item) => ({ ...item, expired: item.expiresAt <= new Date(), delivery: deliveries.get(item.id) })), emailReady: accountMailReady(), resetRequests });
  });
}
