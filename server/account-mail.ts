import { createHash } from "node:crypto";
import { and, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import { SESv2Client, SendEmailCommand, type SendEmailCommandInput } from "@aws-sdk/client-sesv2";
import { appOrigin, authConfiguration } from "./auth-configuration";
import { accountActionCode } from "./account-links";
import { AccountMailError } from "./account-mail-error";
import { openAccountMail, sealAccountMail } from "./account-mail-crypto";
import { renderAccountMail, renderInvitationMail, renderNoticesMail, type AccountMailContent, type AccountMailKind, type InvitationMail, type NoticesMail } from "./account-mail-template";
import { getDb } from "./db";
import { accountMailAttempts as mail } from "./schema";

type Envelope = { region: string; input: SendEmailCommandInput };
export type AccountMailOutcome = "accepted" | "pending" | "retry" | "uncertain" | "failed";
let transport: { key: string; client: SESv2Client } | undefined;

function configuration() {
  const region = process.env.AWS_REGION;
  const from = process.env.NEANDER_EMAIL_FROM;
  const configurationSet = process.env.AWS_SES_CONFIGURATION_SET;
  const secret = process.env.ISSUEDESK_MAIL_SECRET;
  const accountLinksConfigured = process.env.NEANDER_AUTH_ACCOUNT_LINK_URL || process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
  if (!region || !from || /[\r\n]/.test(from) || !configurationSet || !secret || secret.length < 32 || !accountLinksConfigured) {
    throw new AccountMailError("Account email is not configured yet. Try again shortly.");
  }
  return { region, from, configurationSet, secret };
}

export function accountMailReady() {
  return mailSender() !== null;
}

/** The address emails come from, or null while no email can be sent. */
export function mailSender() {
  try { return configuration().from; } catch { return null; }
}

function client(region: string) {
  const endpoint = process.env.ISSUEDESK_TEST_SES_URL;
  if (endpoint) {
    const url = new URL(endpoint);
    // authConfiguration validates the explicit disposable DB, project and loopback app.
    if (!authConfiguration().emulatorUrl || url.protocol !== "http:" ||
        !["127.0.0.1", "host.docker.internal"].includes(url.hostname) || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
      throw new AccountMailError("Invalid test mail configuration");
    }
  }
  const key = region + "|" + (endpoint || "native");
  if (transport?.key !== key) {
    transport?.client.destroy();
    transport = { key, client: new SESv2Client({ region, maxAttempts: 1, ...(endpoint ? {
      endpoint, credentials: { accessKeyId: "FICTIONAL_ISSUEDESK", secretAccessKey: "fictional-protocol-fixture-only" },
    } : {}) }) };
  }
  return transport.client;
}

export function requestAccountMail(id: string, kind: AccountMailKind, recipient: string) {
  return sendMail(id, kind, recipient, async () => {
    const code = await accountActionCode(kind, recipient);
    if (!code) return null;
    const action = new URL(kind === "verify" ? "/verify-email" : "/reset-password", appOrigin());
    action.searchParams.set("oobCode", code);
    return renderAccountMail(kind, recipient, action.href);
  });
}

export function sendInvitationMail(id: string, recipient: string, invitation: InvitationMail) {
  return sendMail(id, "invite", recipient, async () => renderInvitationMail(recipient, invitation));
}

export function sendNoticesMail(id: string, recipient: string, notices: NoticesMail) {
  return sendMail(id, "notices", recipient, async () => renderNoticesMail(recipient, notices));
}

async function sendMail(id: string, kind: AccountMailKind | "invite" | "notices", recipient: string, prepare: () => Promise<AccountMailContent | null>): Promise<AccountMailOutcome> {
  const db = getDb();
  const requestHash = createHash("sha256").update([authConfiguration().tenantId, kind, recipient, appOrigin()].join("\0")).digest("hex");
  const config = configuration();
  const [inserted] = await db.insert(mail).values({ id, requestHash, expiresAt: new Date(Date.now() + 45 * 60_000) }).onConflictDoNothing().returning();
  let [record] = inserted ? [inserted] : await db.select().from(mail).where(eq(mail.id, id)).limit(1);
  if (!record || record.requestHash !== requestHash) throw new AccountMailError("This email request belongs to another action. Request a new link.", 409);
  if (record.state === "accepted") return "accepted";
  if (record.state === "unknown") return "uncertain";
  if (record.state === "failed") return "failed";
  if (!inserted && ["preparing", "sending"].includes(record.state)) {
    if (record.updatedAt.getTime() < Date.now() - 120_000) {
      await db.update(mail).set({ state: "unknown", payload: null, updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, record.state), lt(mail.updatedAt, new Date(Date.now() - 120_000))));
      return "uncertain";
    }
    return "pending";
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    await db.update(mail).set({ state: "failed", payload: null, updatedAt: new Date() }).where(and(eq(mail.id, id), inArray(mail.state, ["preparing", "queued", "retry"])));
    return "failed";
  }
  if (inserted) {
    try {
      const content = await prepare();
      if (!content) {
        // Missing accounts receive the identical generic public reset response.
        await db.update(mail).set({ state: "accepted", updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, "preparing")));
        return "accepted";
      }
      const envelope: Envelope = { region: config.region, input: {
        FromEmailAddress: config.from, ConfigurationSetName: config.configurationSet,
        Destination: { ToAddresses: [recipient] }, EmailTags: [{ Name: "issuedesk_attempt", Value: id }],
        Content: { Simple: { Subject: { Data: content.subject, Charset: "UTF-8" }, Body: {
          Html: { Data: content.html, Charset: "UTF-8" }, Text: { Data: content.text, Charset: "UTF-8" },
        } } },
      } };
      const [prepared] = await db.update(mail).set({ state: "queued", payload: sealAccountMail(envelope, id, config.secret), updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, "preparing"))).returning();
      if (!prepared) return "uncertain";
      record = prepared;
    } catch {
      // Lost code issuance is uncertain. Do not generate another code automatically.
      await db.update(mail).set({ state: "unknown", payload: null, updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, "preparing")));
      return "uncertain";
    }
  }
  const now = new Date();
  const [claimed] = await db.update(mail).set({ state: "sending", attempts: sql`${mail.attempts} + 1`, updatedAt: now }).where(and(
    eq(mail.id, id), inArray(mail.state, ["queued", "retry"]), lte(mail.retryAt, now), gt(mail.expiresAt, now),
  )).returning();
  if (!claimed) return record.state === "retry" ? "retry" : "pending";
  let messageId: string | undefined;
  try {
    if (!claimed.payload) throw new Error("Missing immutable mail payload");
    const envelope = openAccountMail<Envelope>(claimed.payload, id, config.secret);
    const result = await client(envelope.region).send(new SendEmailCommand(envelope.input), { abortSignal: AbortSignal.timeout(20_000) });
    messageId = result.MessageId;
    if (!messageId) throw new Error("Unconfirmed SES acceptance");
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    const retry = status === 429 && claimed.attempts < 3;
    const definitive = status !== undefined && status >= 400 && status < 500 && status !== 408;
    const state = retry ? "retry" : definitive ? "failed" : "unknown";
    await db.update(mail).set({ state, ...(retry ? { retryAt: new Date(Date.now() + 2 ** claimed.attempts * 1000) } : { payload: null }), updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, "sending")));
    return retry ? "retry" : definitive ? "failed" : "uncertain";
  }
  await db.update(mail).set({ state: "accepted", providerMessageId: messageId, payload: null, updatedAt: new Date() }).where(and(eq(mail.id, id), eq(mail.state, "sending")));
  return "accepted";
}
