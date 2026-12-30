export type NoticeKind = "assigned" | "mentioned" | "comment" | "activity";
/** What one action meant for one person. Notices from before keep their shorter payload. */
export type NoticePayload = {
  kinds?: NoticeKind[]; action?: string; field?: string | null; source?: string; commentId?: string;
  status?: { from: string; to: string }; assignee?: string | null;
};

/** Says who did what, for the Inbox and for emails. */
export function noticeText({ type, payload, actorName }: { type: string; payload: NoticePayload; actorName: string | null }) {
  const kinds: string[] = payload.kinds ?? [type];
  const done: string[] = [];
  if (kinds.includes("assigned")) done.push("assigned you");
  if (kinds.includes("mentioned")) done.push(payload.source === "description" ? "mentioned you in the description" : "mentioned you in a comment");
  else if (payload.action === "commented") done.push("commented");
  if (payload.status) done.push(`changed the status from ${payload.status.from} to ${payload.status.to}`);
  else if (payload.field === "status") done.push("changed the status");
  if (!kinds.includes("assigned")) {
    if (payload.assignee) done.push(`assigned ${payload.assignee}`);
    else if (payload.assignee === null) done.push("removed the assignee");
    else if (payload.field === "assigneeId") done.push("changed the assignee");
  }
  if (payload.action === "archived") done.push("archived the issue");
  if (!done.length) done.push("changed the issue");
  const last = done.pop();
  return `${actorName ?? "A former member"} ${done.length ? `${done.join(", ")} and ${last}` : last}`;
}
