import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, count, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { accountMailReady, sendInvitationMail, type AccountMailOutcome } from "./account-mail";
import { appOrigin } from "./auth-configuration";
import { getDb } from "./db";
import { jsonError } from "./http";
import { accountMailAttempts, invitations, memberships } from "./schema";
import { logoForMail } from "./workspace-logo";

type Database = ReturnType<typeof getDb>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Invitation = typeof invitations.$inferSelect;
export type InvitationDelivery = "sent" | "sending" | "unsure" | "failed" | "none";

export const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** Derived from the app's own mail secret, so that Copy link can show the same link again. Only its hash is stored. */
export function invitationToken(id: string) {
  const secret = process.env.ISSUEDESK_MAIL_SECRET;
  return secret && secret.length >= 32
    ? createHmac("sha256", secret).update("issuedesk-invitation\0" + id).digest("base64url")
    : randomBytes(32).toString("base64url");
}

export function invitationUrl(token: string, origin = appOrigin()) {
  const url = new URL("/invite", origin);
  url.searchParams.set("token", token);
  return url.href;
}

export const newInvitation = (id: string) => {
  const token = invitationToken(id);
  return { token, tokenHash: hashOf(token) };
};

/** The link of a waiting invitation. An invitation whose link cannot be shown again gets a new one. */
export async function currentLink(db: Transaction, invitation: Invitation) {
  const { token, tokenHash } = newInvitation(invitation.id);
  if (tokenHash === invitation.tokenHash) return { token, replaced: false };
  await db.update(invitations).set({ tokenHash }).where(eq(invitations.id, invitation.id));
  return { token, replaced: true };
}

export async function checkSeats(db: Transaction, workspaceId: string, except?: string) {
  const [active] = await db.select({ value: count() }).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.active, true)));
  const [pending] = await db.select({ value: count() }).from(invitations).where(and(
    eq(invitations.workspaceId, workspaceId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()),
    ...(except ? [ne(invitations.id, except)] : []),
  ));
  return active.value + pending.value >= 10 ? jsonError("The workspace has reached its 10-member limit", 409) : null;
}

/** One email per invitation and expiry date, so a double click never sends two. */
export function invitationMailId(invitation: Pick<Invitation, "id" | "expiresAt">) {
  const hex = createHash("sha256").update(["invitation", invitation.id, invitation.expiresAt.toISOString()].join("\0")).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

export async function invitationDeliveries(db: Database | Transaction, waiting: Array<Pick<Invitation, "id" | "expiresAt">>) {
  if (!waiting.length) return new Map<string, InvitationDelivery>();
  const attempts = await db.select({ id: accountMailAttempts.id, state: accountMailAttempts.state, updatedAt: accountMailAttempts.updatedAt })
    .from(accountMailAttempts).where(inArray(accountMailAttempts.id, waiting.map(invitationMailId)));
  return new Map(waiting.map((invitation) => {
    const attempt = attempts.find((item) => item.id === invitationMailId(invitation));
    const delivery: InvitationDelivery = !attempt ? "none" : attempt.state === "accepted" ? "sent"
      : attempt.state === "failed" || attempt.state === "retry" ? "failed"
      : attempt.state === "unknown" || attempt.updatedAt.getTime() < Date.now() - 120_000 ? "unsure" : "sending";
    return [invitation.id, delivery];
  }));
}

const deliveryOf: Record<AccountMailOutcome, InvitationDelivery> = { accepted: "sent", pending: "sending", retry: "failed", uncertain: "unsure", failed: "failed" };

/** Call this after the invitation is saved. "off" means that this workspace has no email service. */
export async function mailInvitation(invitation: Pick<Invitation, "id" | "email" | "role" | "expiresAt">, token: string, workspace: { workspaceName: string; workspaceLogo: string | null }, invitedBy: string): Promise<InvitationDelivery | "off"> {
  if (!accountMailReady()) return "off";
  return deliveryOf[await sendInvitationMail(invitationMailId(invitation), invitation.email, {
    url: invitationUrl(token), role: invitation.role, expiresAt: invitation.expiresAt, workspaceName: workspace.workspaceName, logo: logoForMail(workspace.workspaceLogo), invitedBy,
  })];
}
