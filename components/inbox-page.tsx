"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Check, CheckCheck, Circle, CircleCheck, LoaderCircle } from "lucide-react";
import { PageHeading } from "@/components/app-shell";
import { requestJson } from "@/components/issues/issue-api";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useWorkspace } from "@/components/workspace-context";
import { formatDateTime } from "@/lib/date-format";

type InboxNotification = { id: string; issueId: string | null; issueIdentifier: string | null; issueTitle: string | null; actorName: string | null; type: string; payload: Record<string, unknown>; readAt: string | null; createdAt: string };

function notificationText(notification: InboxNotification) {
  if (notification.type === "assigned") return `${notification.actorName ?? "A teammate"} assigned you to this issue`;
  if (notification.type === "mentioned") return `${notification.actorName ?? "A teammate"} mentioned you`;
  const action = String(notification.payload.action ?? "updated").replaceAll("_", " ");
  return `${notification.actorName ?? "A teammate"} ${action} an issue you follow`;
}

export function InboxPage() {
  const { refreshUnread } = useWorkspace();
  const [rows, setRows] = useState<InboxNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    try {
      const result = await requestJson<{ notifications: InboxNotification[]; unreadCount: number }>("/api/notifications");
      setRows(result.notifications); setUnreadCount(result.unreadCount); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Your inbox could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);

  async function markRead(id: string, read: boolean) {
    setSaving(true); setError("");
    try {
      await requestJson(`/api/notifications/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ read }) });
      await load(); refreshUnread();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The notification could not be updated."); }
    finally { setSaving(false); }
  }
  async function markAllRead() {
    setSaving(true); setError("");
    try {
      await requestJson("/api/notifications/read-all", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      await load(); refreshUnread();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Your inbox could not be marked read."); }
    finally { setSaving(false); }
  }
  const markNotificationRead = async (notification: InboxNotification) => {
    if (!notification.readAt) await markRead(notification.id, true);
    if (notification.issueIdentifier) window.location.assign(`/issue/${encodeURIComponent(notification.issueIdentifier)}`);
  };
  return <div className="min-w-0">
    <PageHeading title="Inbox" description={loading || error ? null : unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "You’re all caught up."}>
      <Button variant="outline" disabled={saving || unreadCount === 0} onClick={() => void markAllRead()}><CheckCheck />Mark all read</Button>
    </PageHeading>
    {error && <Alert variant="destructive" className="mb-4"><AlertTitle>Inbox needs attention</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-2">{error}<Button size="xs" variant="outline" onClick={() => { setLoading(true); void load(); }}>Try again</Button></AlertDescription></Alert>}
    {loading ? <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading notifications…</div> : error && !rows.length ? null : rows.length ? <ol className="grid gap-2">{rows.map((notification) => <li key={notification.id}><Card className={notification.readAt ? "bg-card" : "border-primary/40 bg-primary/5"}><CardContent className="flex min-w-0 items-start gap-3 p-4"><button type="button" aria-label={`Open notification for ${notification.issueIdentifier ?? "issue"}`} className="min-w-0 flex-1 text-left" onClick={() => void markNotificationRead(notification)}><span className="flex items-center gap-2 text-sm font-medium">{notification.readAt ? <CircleCheck className="size-4 text-muted-foreground" /> : <Circle className="size-4 fill-primary text-primary" />}{notificationText(notification)}</span><span className="mt-1 block break-words text-sm text-muted-foreground">{notification.issueIdentifier ? `${notification.issueIdentifier}${notification.issueTitle ? ` · ${notification.issueTitle}` : ""}` : "Issue no longer available"}</span><time className="mt-2 block text-xs text-muted-foreground" dateTime={notification.createdAt}>{formatDateTime(notification.createdAt)}</time></button><Button size="icon-sm" variant="ghost" aria-label={notification.readAt ? "Mark unread" : "Mark read"} disabled={saving} onClick={() => void markRead(notification.id, !notification.readAt)}>{notification.readAt ? <Bell /> : <Check />}</Button></CardContent></Card></li>)}</ol> : <Card><CardContent className="grid justify-items-center gap-2 py-16 text-center"><Bell className="size-8 text-muted-foreground" /><h2 className="font-medium">All caught up</h2><p className="max-w-sm text-sm text-muted-foreground">Notifications for assignments, mentions and followed issues will show up here.</p></CardContent></Card>}
  </div>;
}
