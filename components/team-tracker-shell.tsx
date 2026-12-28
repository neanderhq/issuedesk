"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { ListChecks as ProductIcon } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { requestJson } from "@/components/issues/issue-api";
import type { SavedViewRecord } from "@/components/issues/issue-view-controls";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { menu, places, whereIs, type RecordPlace } from "@/components/navigation";
import { QuickActions } from "@/components/quick-actions";
import { openSession, resumeSession, type SessionState } from "@/components/session/session";
import { SignOutDialog } from "@/components/session/sign-out-dialog";
import { SignedOutDialog } from "@/components/session/signed-out-dialog";
import { beforeLeaving } from "@/components/session/unsaved";
import { useWorkspace, WorkspaceContext, type Viewer } from "@/components/workspace-context";
// The pack's shared styles. Its components load only their own.
import "@/src/neander-design-pack/attio/2.0.0/attio.css";
import "@/src/neander-design-pack/attio/2.0.0/attio-tokens.css";
import "@/src/neander-design-pack/attio/2.0.0/attio-framework.css";

/** The menu, header and session around every workspace page. It stays while the pages change. */
export function TeamTrackerShell({ viewer: opened, children }: { viewer: Viewer; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [viewer, setViewer] = useState(opened);
  const { userId, name, email, role, workspace } = viewer;
  const [session, setSession] = useState<SessionState>("active");
  const [accessRemoved, setAccessRemoved] = useState(false);
  // Before the pages below start loading, so that their first requests carry the person too.
  useLayoutEffect(() => openSession({ userId, change: (next) => setSession((current) => current === "closed" ? current : next) }), [userId]);
  // The page is already empty here, so going back cannot bring its text back either.
  useEffect(() => { if (session === "closed") window.location.replace("/"); }, [session]);
  const signedIn = useCallback((id: string) => {
    if (id === userId && !accessRemoved) resumeSession();
    else setSession("closed");
  }, [userId, accessRemoved]);
  // Each page brings the current name, role and workspace. Another person never continues in this shell.
  const showViewer = useCallback((next: Viewer) => {
    if (next.userId === userId) setViewer(next);
    else setSession("closed");
  }, [userId]);

  const [savedViews, setSavedViews] = useState<SavedViewRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const refreshUnread = useCallback(async () => {
    try { const result = await requestJson<{ unreadCount: number }>("/api/notifications/unread-count"); setUnreadCount(result.unreadCount); } catch { /* Keep the last known badge during transient network errors. */ }
  }, []);
  useLiveUpdates(refreshUnread);
  useEffect(() => { void refreshUnread(); }, [refreshUnread]);
  useEffect(() => {
    const loadSavedViews = () => {
      void requestJson<{ savedViews: SavedViewRecord[] }>("/api/saved-views").then((response) => setSavedViews(response.savedViews)).catch(() => setSavedViews([]));
    };
    loadSavedViews();
    window.addEventListener("saved-views-changed", loadSavedViews);
    return () => window.removeEventListener("saved-views-changed", loadSavedViews);
  }, []);

  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  const [signingOut, setSigningOut] = useState(false);
  const [record, setRecord] = useState<RecordPlace | null>(null);
  // The clicked destination lights up at once, until its page has arrived.
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => { setPending(null); }, [path]);
  const { groups, manage } = useMemo(() => menu(savedViews, unreadCount), [savedViews, unreadCount]);
  const { current, crumbs } = whereIs(path, savedViews, record);
  const context = useMemo(() => ({ refreshUnread: () => { void refreshUnread(); }, showRecord: setRecord, showViewer }), [refreshUnread, showViewer]);

  if (session === "closed") return null;
  return <WorkspaceContext value={context}>
    {!accessRemoved && <>
      <AppShell
        brand={{ name: "IssueDesk", href: places.inbox.href, mark: <ProductIcon aria-hidden="true" /> }}
        workspace={{ name: workspace }}
        search={() => setSearching(true)}
        groups={groups}
        manage={manage}
        account={{ name, role, email, signOut: () => setSigningOut(true) }}
        current={pending ?? current}
        crumbs={crumbs}
        link={Link}
        onNavigate={(event, href) => { if (href === path) event.preventDefault(); else setPending(href); }}
      >
        <div className="at-pack at-light">{children}</div>
      </AppShell>
      <QuickActions open={searching} onClose={() => setSearching(false)} pages={[...groups.flatMap((group) => group.items), ...manage]}
        go={(href) => beforeLeaving(() => router.push(href))} />
      <SignOutDialog key={session} open={signingOut} onOpenChange={setSigningOut} />
    </>}
    {session === "ended" && <SignedOutDialog email={email} onSignedIn={signedIn} onAccessRemoved={() => setAccessRemoved(true)} />}
  </WorkspaceContext>;
}

/** A page inside the shell, with the facts its request found. */
export function PageContent({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  const { showViewer } = useWorkspace();
  const { userId, name, email, role, workspace } = viewer;
  useEffect(() => { showViewer({ userId, name, email, role, workspace }); }, [showViewer, userId, name, email, role, workspace]);
  return children;
}
