import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { noticeText, type NoticeKind } from "@/lib/notice-text";
import { excerpt } from "@/lib/plain-text";
import { accountMailReady, sendNoticesMail } from "./account-mail";
import type { NoticesMail } from "./account-mail-template";
import { appOrigin } from "./auth-configuration";
import { getDb } from "./db";
import { wantsEmail } from "./notices";
import { comments, issues, memberships, notifications, user, workspaceLogos, workspaces } from "./schema";
import { logoAddress, logoForMail } from "./workspace-logo";

/** Changes made within this time go out together. */
const bundleMinutes = 2;
const workTime = 14_000;
const atOnce = 5;

type Waiting = { workspaceId: string; userId: string; mailId: string | null };

/** What is still worth an email: unread, still wanted, about something that still exists. */
async function contentFor(waiting: Waiting & { mailId: string }): Promise<{ recipient: string; mail: NoticesMail } | null> {
  const database = getDb();
  const [person] = await database.select({ email: user.email, workspaceName: workspaces.name, logo: logoAddress, issueKeyPrefix: workspaces.issueKeyPrefix, emailAssigned: memberships.emailAssigned, emailMentioned: memberships.emailMentioned, emailComments: memberships.emailComments })
    .from(memberships).innerJoin(user, eq(user.id, memberships.userId)).innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .leftJoin(workspaceLogos, eq(workspaceLogos.workspaceId, workspaces.id))
    .where(and(eq(memberships.workspaceId, waiting.workspaceId), eq(memberships.userId, waiting.userId), eq(memberships.active, true)));
  if (!person) return null;
  const rows = await database.select({ type: notifications.type, payload: notifications.payload, actorName: user.name, issueId: issues.id, issueNumber: issues.issueNumber, title: issues.title })
    .from(notifications).innerJoin(issues, eq(issues.id, notifications.issueId)).leftJoin(user, eq(user.id, notifications.actorId))
    .where(and(eq(notifications.mailId, waiting.mailId), isNull(notifications.readAt), isNull(issues.deletedAt))).orderBy(asc(notifications.createdAt));
  const commentIds = rows.flatMap(({ payload }) => typeof payload.commentId === "string" ? [payload.commentId] : []);
  const words = new Map((commentIds.length ? await database.select({ id: comments.id, body: comments.body }).from(comments).where(and(inArray(comments.id, commentIds), isNull(comments.deletedAt))) : []).map(({ id, body }) => [id, body]));
  const byIssue = new Map<string, NoticesMail["issues"][number]>();
  for (const { type, payload, actorName, issueId, issueNumber, title } of rows) {
    if (!wantsEmail((payload.kinds ?? [type]) as NoticeKind[], person)) continue;
    const commentId = payload.commentId as string | undefined;
    if (commentId && !words.has(commentId)) continue;
    const identifier = `${person.issueKeyPrefix}-${issueNumber}`;
    const issue = byIssue.get(issueId) ?? { identifier, title, url: new URL(`/issue/${encodeURIComponent(identifier)}`, appOrigin()).href, notices: [] };
    issue.notices.push({ text: noticeText({ type, payload, actorName }), quote: commentId ? excerpt(words.get(commentId)!) : null });
    byIssue.set(issueId, issue);
  }
  if (!byIssue.size) return null;
  return { recipient: person.email, mail: { issues: [...byIssue.values()], workspaceName: person.workspaceName, logo: logoForMail(person.logo), inboxUrl: new URL("/inbox", appOrigin()).href, settingsUrl: new URL("/account", appOrigin()).href } };
}

async function sendTo({ workspaceId, userId, mailId }: Waiting) {
  const database = getDb();
  const id = mailId ?? randomUUID();
  if (!mailId) {
    // Only one run gets these rows, so they never go out twice.
    const claimed = await database.update(notifications).set({ mailState: "sending", mailId: id })
      .where(and(eq(notifications.workspaceId, workspaceId), eq(notifications.userId, userId), eq(notifications.mailState, "waiting"))).returning({ id: notifications.id });
    if (!claimed.length) return false;
  }
  const settle = (mailState: "sent" | "failed" | "skipped") => database.update(notifications).set({ mailState }).where(and(eq(notifications.mailId, id), eq(notifications.mailState, "sending")));
  const content = await contentFor({ workspaceId, userId, mailId: id });
  if (!content) { await settle("skipped"); return false; }
  // The same id sends at most once. An unfinished email is looked at again in the next run.
  const outcome = await sendNoticesMail(id, content.recipient, content.mail);
  if (outcome === "accepted") { await settle("sent"); return true; }
  // It may have arrived, or it was refused. The Inbox has it in either case.
  if (outcome === "uncertain" || outcome === "failed") await settle("failed");
  return false;
}

/** Sends every person one email about what waits for them, the longest waiting first. */
export async function sendNoticeEmails() {
  if (!accountMailReady()) return 0;
  const started = Date.now();
  const due = await getDb().select({ workspaceId: notifications.workspaceId, userId: notifications.userId, mailId: notifications.mailId }).from(notifications)
    .where(inArray(notifications.mailState, ["waiting", "sending"])).groupBy(notifications.workspaceId, notifications.userId, notifications.mailId)
    .having(sql`${notifications.mailId} is not null or min(${notifications.createdAt}) <= now() - make_interval(mins => ${bundleMinutes})`)
    .orderBy(sql`min(${notifications.createdAt})`).limit(200);
  let sent = 0;
  while (due.length && Date.now() - started < workTime) {
    const results = await Promise.all(due.splice(0, atOnce).map((waiting) => sendTo(waiting).catch((error: Error) => {
      console.error("An email about work could not be sent", { name: error.name });
      return false;
    })));
    sent += results.filter(Boolean).length;
  }
  return sent;
}
