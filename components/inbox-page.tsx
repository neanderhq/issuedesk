"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Check, CheckCheck } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { EmptyState, Problem, RecordsCard, SectionHeader, useSlow } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { IssueLink } from "@/components/issues/issue-address";
import { requestJson } from "@/components/issues/issue-api";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useWorkspace } from "@/components/workspace-context";
import { formatDateTime } from "@/lib/date-format";

type InboxNotification = { id: string; issueId: string | null; issueIdentifier: string | null; issueTitle: string | null; actorName: string | null; type: string; payload: Record<string, unknown>; readAt: string | null; createdAt: string };
type Inbox = { notifications: InboxNotification[]; unreadCount: number };

function notificationText(notification: InboxNotification) {
  if (notification.type === "assigned") return `${notification.actorName ?? "A teammate"} assigned you to this issue`;
  if (notification.type === "mentioned") return `${notification.actorName ?? "A teammate"} mentioned you`;
  const action = String(notification.payload.action ?? "updated").replaceAll("_", " ");
  return `${notification.actorName ?? "A teammate"} ${action} an issue you follow`;
}

export function InboxPage() {
  const { refreshUnread } = useWorkspace();
  const [inbox, setInbox] = useKnownState<Inbox | null>("inbox", null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setInbox(await requestJson<Inbox>("/api/notifications")); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Your inbox could not be loaded."); }
  }, [setInbox]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!inbox && !error);

  /** The list changes at once. When the save fails, the list as it is saved comes back with a message. */
  async function change(ids: string[], read: boolean, path: string, method: string, body: unknown) {
    setError("");
    const at = read ? new Date().toISOString() : null;
    setInbox((current) => {
      if (!current) return current;
      const changed = current.notifications.filter((item) => ids.includes(item.id) && Boolean(item.readAt) !== read).length;
      return { notifications: current.notifications.map((item) => ids.includes(item.id) ? { ...item, readAt: at } : item), unreadCount: Math.max(0, current.unreadCount + (read ? -changed : changed)) };
    });
    let problem = "";
    try { await requestJson(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
    catch (cause) { problem = cause instanceof Error ? cause.message : "The change could not be saved."; }
    await load();
    if (problem) setError(problem);
    refreshUnread();
  }
  const mark = (id: string, read: boolean) => change([id], read, `/api/notifications/${encodeURIComponent(id)}`, "PATCH", { read });
  const rows = inbox?.notifications ?? [];
  const unread = inbox?.unreadCount ?? 0;

  return <RecordsCard aria-busy={!inbox && !error}>
    <SectionHeader title="Inbox" description={!inbox ? "Assignments, mentions and changes to issues you follow." : unread ? `${unread} unread notification${unread === 1 ? "" : "s"}` : "You’re all caught up."}>
      <Button variant="outline" disabled={!unread} onClick={() => void change(rows.map((row) => row.id), true, "/api/notifications/read-all", "POST", {})}><CheckCheck />Mark all read</Button>
    </SectionHeader>
    <div className="records-notes">{error && <Problem title="Inbox needs attention" retry={() => void load()}>{error}</Problem>}</div>
    {!inbox ? slow && <ContentLoader label="Loading notifications" /> : rows.length ? <Table aria-label="Notifications" className="inbox-table">
      <TableHeader><TableRow><TableHead>Notification</TableHead><TableHead>When</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((row) => {
        const words = <><InitialsAvatar name={row.actorName ?? "A teammate"} size="small" /><span><strong>{notificationText(row)}</strong><small>{row.issueIdentifier ? <>{row.issueIdentifier}{row.issueTitle && <><i>·</i>{row.issueTitle}</>}</> : "Issue no longer available"}</small></span></>;
        return <TableRow key={row.id} data-unread={!row.readAt || undefined}>
          <TableCell>{row.issueIdentifier
            ? <IssueLink identifier={row.issueIdentifier} className="record-link" aria-label={`Open notification for ${row.issueIdentifier}: ${notificationText(row)}`} onClick={() => { if (!row.readAt) void mark(row.id, true); }}>{words}</IssueLink>
            : <span className="record-link">{words}</span>}</TableCell>
          <TableCell className="quiet-cell"><time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time></TableCell>
          <TableCell className="row-actions"><Button size="icon" variant="ghost" aria-label={row.readAt ? "Mark unread" : "Mark read"} title={row.readAt ? "Mark unread" : "Mark read"} onClick={() => void mark(row.id, !row.readAt)}>{row.readAt ? <Bell /> : <Check />}</Button></TableCell>
        </TableRow>;
      })}</TableBody>
    </Table> : <EmptyState title="All caught up">Notifications for assignments, mentions and followed issues will show up here.</EmptyState>}
  </RecordsCard>;
}
