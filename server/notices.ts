import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { wordsOf } from "@/lib/markdown";
import { mentionedMembers } from "@/lib/mentions";
import type { NoticeKind, NoticePayload } from "@/lib/notice-text";
import { accountMailReady } from "./account-mail";
import type { getDb } from "./db";
import { ensureJobs, jobsConfigured } from "./jobs";
import { issueFollowers, memberships, notifications, user } from "./schema";

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type EmailChoice = { emailAssigned: boolean; emailMentioned: boolean; emailComments: boolean };
/** One thing a person did to one issue. */
type Action = {
  workspaceId: string; issueId: string; actorId: string;
  action: "created" | "updated" | "commented" | "archived";
  assignedId?: string | null; mentionedIds?: string[]; source?: "comment" | "description"; commentId?: string;
  status?: { from: string; to: string };
};

/** Emails about work need the email service and the schedule that sends them. Without both, everything stays in the Inbox. */
export const noticeMailReady = () => accountMailReady() && jobsConfigured();

export const wantsEmail = (kinds: NoticeKind[], choice: EmailChoice) => kinds.some((kind) =>
  kind === "assigned" ? choice.emailAssigned : kind === "mentioned" ? choice.emailMentioned : kind === "comment" && choice.emailComments);

export async function mentionedIn(transaction: Transaction, workspaceId: string, text: string) {
  if (!text.includes("@")) return [];
  return mentionedMembers(wordsOf(text), await transaction.select({ userId: memberships.userId, name: user.name }).from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId)).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.active, true))));
}

/** Tells everyone concerned about one action: one notice per person, never to the person who did it. */
export async function notify(transaction: Transaction, { workspaceId, issueId, actorId, action, assignedId, mentionedIds = [], source, commentId, status }: Action) {
  const people = new Map<string, NoticeKind[]>();
  const add = (userId: string, kind: NoticeKind) => { if (userId !== actorId) people.set(userId, [...(people.get(userId) ?? []), kind]); };
  if (assignedId) add(assignedId, "assigned");
  for (const userId of new Set(mentionedIds)) add(userId, "mentioned");
  const direct = [...people.keys()];
  if (action === "commented" || action === "archived" || status || assignedId !== undefined && action === "updated") {
    const followers = await transaction.select({ userId: issueFollowers.userId }).from(issueFollowers).where(eq(issueFollowers.issueId, issueId));
    for (const { userId } of followers) if (!people.has(userId)) add(userId, action === "commented" ? "comment" : "activity");
  }
  if (direct.length) await transaction.insert(issueFollowers).values(direct.map((userId) => ({ issueId, userId }))).onConflictDoNothing();
  if (!people.size) return;
  const members = await transaction.select({ userId: memberships.userId, emailAssigned: memberships.emailAssigned, emailMentioned: memberships.emailMentioned, emailComments: memberships.emailComments })
    .from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.active, true), inArray(memberships.userId, [...people.keys()])));
  if (!members.length) return;
  const [assignee] = assignedId ? await transaction.select({ name: user.name }).from(user).where(eq(user.id, assignedId)) : [];
  const facts: NoticePayload = {
    action, field: status ? "status" : action === "updated" && assignedId !== undefined ? "assigneeId" : null, source: source ?? "activity",
    ...(commentId ? { commentId } : {}), ...(status ? { status } : {}),
    ...(action === "updated" && assignedId !== undefined ? { assignee: assignee?.name ?? null } : {}),
  };
  const mail = noticeMailReady();
  let waiting = false;
  await transaction.insert(notifications).values(members.map((member) => {
    const kinds = people.get(member.userId)!;
    const mailState = mail && wantsEmail(kinds, member) ? "waiting" as const : null;
    waiting ||= mailState !== null;
    return {
      workspaceId, issueId, actorId, userId: member.userId, mailState, payload: { ...facts, kinds },
      type: kinds.includes("assigned") ? "assigned" : kinds.includes("mentioned") ? "mentioned" : "activity",
    };
  }));
  if (waiting) after(ensureJobs);
}
