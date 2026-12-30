"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Inbox as InboxIcon, Settings, X } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { CountBadge, EmptyState, Problem, useSlow } from "@/components/family";
import { closeInbox, inboxOpen } from "@/components/inbox-address";
import { InitialsAvatar } from "@/components/initials-avatar";
import { IssueLink } from "@/components/issues/issue-address";
import { requestJson } from "@/components/issues/issue-api";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { accountPlace } from "@/components/navigation";
import { PageLink } from "@/components/page-link";
import { useTabTitle } from "@/components/tab-title";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/components/workspace-context";
import { formatDateTime } from "@/lib/date-format";
import { noticeText, type NoticePayload } from "@/lib/notice-text";

type InboxNotification = { id: string; issueId: string | null; issueIdentifier: string | null; issueTitle: string | null; actorId: string | null; actorName: string | null; type: string; payload: NoticePayload; quote: string | null; readAt: string | null; createdAt: string };
type Inbox = { notifications: InboxNotification[]; unreadCount: number };

function InboxList() {
  const { refreshUnread } = useWorkspace();
  const [inbox, setInbox] = useKnownState<Inbox | null>("inbox", null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setInbox(await requestJson<Inbox>("/api/notifications")); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Your Inbox could not be loaded."); }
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

  // It leaves with the last unread row, so the focus goes to the drawer and not to the page behind.
  const panel = useRef<HTMLDivElement>(null);
  const markAll = () => {
    void change(rows.map((row) => row.id), true, "/api/notifications/read-all", "POST", {});
    panel.current?.closest<HTMLElement>("[role=dialog]")?.focus();
  };

  return <>
    <div data-notices-head="">
      <DialogTitle>Inbox{unread > 0 && <><CountBadge value={unread} /><span className="sr-only">, {unread} unread</span></>}</DialogTitle>
      {unread > 0 && <Button variant="ghost" size="sm" onClick={markAll}>Mark all as read</Button>}
      <Button asChild variant="ghost" size="icon"><PageLink href={accountPlace.href} aria-label="Email settings" title="Email settings"><Settings /></PageLink></Button>
      <Button variant="ghost" size="icon" aria-label="Close" onClick={closeInbox}><X /></Button>
    </div>
    <div data-notices-body="" ref={panel} aria-busy={!inbox && !error}>
      {error && <div className="inbox-problem"><Problem title="Inbox needs attention" retry={() => void load()}>{error}</Problem></div>}
      {!inbox ? slow && <ContentLoader label="Loading notifications" size="small" /> : rows.length ? <ul data-notices-list="" aria-label="Notifications">
        {rows.map((row) => <li key={row.id} data-notice="" data-unread={!row.readAt || undefined}>
          <InitialsAvatar id={row.actorId} name={row.actorName} size="small" />
          <div>
            {row.issueIdentifier
              ? <IssueLink identifier={row.issueIdentifier} data-notice-link="" onClick={() => { if (!row.readAt) void mark(row.id, true); }}>{noticeText(row)}</IssueLink>
              : <span>{noticeText(row)}</span>}
            <span data-notice-about="">{row.issueIdentifier ? [row.issueIdentifier, row.issueTitle].filter(Boolean).join(" · ") : "Issue no longer available"}</span>
            {row.quote && <q>{row.quote}</q>}
            <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>
          </div>
          <button type="button" data-notice-mark="" aria-label={row.readAt ? "Mark as unread" : "Mark as read"} title={row.readAt ? "Mark as unread" : "Mark as read"} onClick={() => void mark(row.id, !row.readAt)} />
        </li>)}
      </ul> : <EmptyState title="All caught up" icon={InboxIcon}>Assignments, mentions and changes to issues you follow show up here.</EmptyState>}
    </div>
  </>;
}

/** What happened to the issues of this person, in a small drawer over the page they are on. An issue opens on top of it. */
export function InboxDrawer() {
  const open = inboxOpen(useSearchParams());
  useTabTitle(open ? "Inbox" : undefined, true);
  return <Dialog open={open} onOpenChange={(next) => { if (!next) closeInbox(); }}>
    <DialogContent variant="drawer" data-notices="" showCloseButton={false} aria-describedby={undefined} tabIndex={-1}
      onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
      <InboxList />
    </DialogContent>
  </Dialog>;
}
