"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { ListChecks as ProductIcon } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { InboxDrawer } from "@/components/inbox-drawer";
import { closeInbox, inboxOpen, openInbox } from "@/components/inbox-address";
import { IssueOrigin, newIssue, openIssue } from "@/components/issues/issue-address";
import { requestJson } from "@/components/issues/issue-api";
import { PeoplePictures } from "@/components/initials-avatar";
import { IssueDrawer } from "@/components/issues/issue-drawer";
import { IssueOptions } from "@/components/issues/issue-options";
import type { SavedViewRecord } from "@/components/issues/issue-view-controls";
import { KnownScope } from "@/components/known";
import { ContentLoader } from "@/components/content-loader";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { PageEnter } from "@/components/motion";
import { PageLink, PageLinks, useComing } from "@/components/page-link";
import { accountPlace, allPlaces, menu, places, startPage, whereIs, type RecordPlace } from "@/components/navigation";
import { QuickActions } from "@/components/quick-actions";
import { openSession, resumeSession, type SessionState } from "@/components/session/session";
import { SignOutDialog } from "@/components/session/sign-out-dialog";
import { SignedOutDialog } from "@/components/session/signed-out-dialog";
import { beforeLeaving } from "@/components/session/unsaved";
import { WorkspaceContext, type Viewer } from "@/components/workspace-context";
// The pack's shared styles. Its components load only their own.
import "@/src/neander-design-pack/attio/2.0.0/attio.css";
import "@/src/neander-design-pack/attio/2.0.0/attio-tokens.css";
import "@/src/neander-design-pack/attio/2.0.0/attio-framework.css";

/** A menu link has its page ready before it is pressed. */
const MenuLink = (props: ComponentProps<typeof PageLink>) => <PageLink prefetch={props.href !== places.inbox.href} {...props} />;

const onIssue = (path: string) => path.startsWith("/issue/");
/** Remembers the last page that was not an issue, with its filters. */
function PlaceWatch({ last }: { last: RefObject<string | null> }) {
  const path = usePathname();
  const search = useSearchParams();
  useLayoutEffect(() => {
    if (onIssue(path)) return;
    const query = new URLSearchParams(search);
    query.delete("issue");
    query.delete("inbox");
    last.current = `${path}${query.size ? `?${query}` : ""}`;
  }, [path, search, last]);
  return null;
}
/** The page of this app that a link was opened from, for example in a new tab. */
function referringPage() {
  try {
    const url = new URL(document.referrer);
    return url.origin === window.location.origin && !onIssue(url.pathname) ? `${url.pathname}${url.search}` : null;
  } catch { return null; }
}

/** The menu, header and session around every workspace page. It stays while the pages change. */
export function TeamTrackerShell(props: { viewer: Viewer; children: ReactNode }) {
  return <PageLinks><Shell {...props} /></PageLinks>;
}

function Shell({ viewer: opened, children }: { viewer: Viewer; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [viewer, setViewer] = useState(opened);
  const { userId, name, email, role, workspace, logo, pictures } = viewer;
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
  // Another person never continues in this shell.
  const showViewer = useCallback((next: Viewer) => {
    if (next.userId !== userId) setSession("closed");
    else setViewer((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, [userId]);
  useEffect(() => { showViewer(opened); }, [showViewer, opened]);
  // The name, role and workspace change rarely: they are read again when something was changed and when
  // somebody comes back to this window. Every request is checked by the server anyway, so a click asks nothing.
  const refreshViewer = useCallback(async () => {
    try {
      const me = await requestJson<{ user: { id: string; name: string; email: string }; workspace: { name: string; logo: string | null }; role: Viewer["role"]; pictures: Viewer["pictures"] }>("/api/me");
      showViewer({ userId: me.user.id, name: me.user.name, email: me.user.email, role: me.role, workspace: me.workspace.name, logo: me.workspace.logo, pictures: me.pictures });
    } catch { /* Asked again the next time. */ }
  }, [showViewer]);
  useLiveUpdates(refreshViewer, false);
  useEffect(() => {
    const back = () => { if (!document.hidden) void refreshViewer(); };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => { window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", back); };
  }, [refreshViewer]);

  const [savedViews, setSavedViews] = useState<SavedViewRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const refreshUnread = useCallback(async () => {
    try { const result = await requestJson<{ unreadCount: number }>("/api/notifications/unread-count"); setUnreadCount(result.unreadCount); } catch { /* Keep the last known badge during transient network errors. */ }
  }, []);
  useLiveUpdates(refreshUnread);
  useEffect(() => { void refreshUnread(); }, [refreshUnread]);
  useEffect(() => {
    const loadSavedViews = () => {
      void requestJson<{ savedViews: SavedViewRecord[] }>("/api/saved-views").then((response) => setSavedViews(response.savedViews)).catch(() => undefined);
    };
    loadSavedViews();
    window.addEventListener("saved-views-changed", loadSavedViews);
    return () => window.removeEventListener("saved-views-changed", loadSavedViews);
  }, []);

  // Each search is a new window, so it always opens in front of what is already there.
  const [searches, setSearches] = useState(0);
  const [searching, setSearching] = useState(false);
  const search = useCallback(() => { setSearches((count) => count + 1); setSearching(true); }, []);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (!searching) search();
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [search, searching]);

  const [signingOut, setSigningOut] = useState(false);
  const [record, setRecord] = useState<RecordPlace | null>(null);
  // The clicked destination lights up at once. Settings shows its own pages arriving.
  const { coming, slow } = useComing();
  const waiting = slow && !(path.startsWith("/settings/") && coming?.startsWith("/settings/"));
  // An issue belongs to the page it was opened from.
  const last = useRef<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  useLayoutEffect(() => { setFrom(onIssue(path) ? last.current ?? referringPage() : null); }, [path]);
  const inbox = inboxOpen(useSearchParams());
  const { groups, manage } = useMemo(() => menu(savedViews, unreadCount, { open: inbox ? closeInbox : openInbox, expanded: inbox }), [savedViews, unreadCount, inbox]);
  const { current, crumbs } = whereIs(path, savedViews, record, from);
  const context = useMemo(() => ({ viewer, refreshUnread: () => { void refreshUnread(); }, refreshViewer, showRecord: setRecord }), [viewer, refreshUnread, refreshViewer]);
  const [origin] = useState(() => ({ trigger: null }));

  if (session === "closed") return null;
  return <WorkspaceContext value={context}><PeoplePictures value={pictures}>
    {!accessRemoved && <KnownScope key={`${userId}:${role}`}><IssueOptions><IssueOrigin value={origin}>
      <PlaceWatch last={last} />
      <AppShell
        brand={{ name: "Neander Project & Issue Tracking", href: startPage, mark: <ProductIcon aria-hidden="true" /> }}
        workspace={{ name: workspace, logo }}
        search={search}
        groups={groups}
        manage={manage}
        account={{ page: accountPlace, id: userId, name, image: pictures[userId], role, email, signOut: () => setSigningOut(true) }}
        current={coming ? whereIs(coming, savedViews, null, null).current : current}
        crumbs={crumbs}
        link={MenuLink}
        onNavigate={(event, href) => { if (href === path) event.preventDefault(); }}
      >
        {/* The pages under Settings move inside their own frame. */}
        <PageEnter page={path.startsWith("/settings/") ? "settings" : path}><div className="at-pack at-light" hidden={waiting}>{children}</div></PageEnter>
        {waiting && <ContentLoader />}
      </AppShell>
      <InboxDrawer />
      <IssueDrawer />
      <QuickActions key={searches} open={searching} onClose={() => setSearching(false)} pages={[...allPlaces, ...savedViews.map((view) => ({ label: view.name, href: `/saved-views/${encodeURIComponent(view.id)}`, icon: ProductIcon }))]}
        go={(href) => beforeLeaving(() => { if (href === places.inbox.href) openInbox(); else router.push(href); })} openIssue={(identifier) => beforeLeaving(() => openIssue(identifier))} create={() => beforeLeaving(() => openIssue(newIssue))} />
      <SignOutDialog key={session} open={signingOut} onOpenChange={setSigningOut} />
    </IssueOrigin></IssueOptions></KnownScope>}
    {session === "ended" && <SignedOutDialog email={email} onSignedIn={signedIn} onAccessRemoved={() => setAccessRemoved(true)} />}
  </PeoplePictures></WorkspaceContext>;
}
