import { Archive, Bookmark, Building2, CircleDashed, CircleUserRound, FileText, Folder, GitPullRequest, Inbox, IterationCw, List, Settings, SquareCheck, SquareKanban, Tag, Trash2, Users } from "lucide-react";
import type { Destination, ShellProps } from "@/components/app-shell";

/** Where somebody starts, and where the product and the workspace lead. */
export const startPage = "/my-issues";
// Every destination once. The menu, the breadcrumbs and the search all read this list.
export const places = {
  // It opens over the page. The address is for a new tab.
  inbox: { label: "Inbox", href: "/inbox", icon: Inbox },
  "my-issues": { label: "My issues", href: "/my-issues", icon: SquareCheck },
  board: { label: "Board", href: "/board", icon: SquareKanban },
  list: { label: "List", href: "/list", icon: List },
  backlog: { label: "Backlog", href: "/backlog", icon: CircleDashed },
  projects: { label: "Projects", href: "/projects", icon: Folder },
  cycles: { label: "Cycles", href: "/cycles", icon: IterationCw },
  archive: { label: "Archive", href: "/archive", icon: Archive },
  settings: { label: "Settings", href: "/settings/workspace", icon: Settings },
} satisfies Record<string, Destination>;

/** The pages under Settings, in the order of their menu. */
export const settingsPlaces = [
  { label: "Workspace", href: "/settings/workspace", icon: Building2, title: "Workspace", description: "The name and logo of this workspace, and where requests go." },
  { label: "Members", href: "/settings/members", icon: Users, title: "Members", description: "Manage invitations and access for up to 10 active members and pending invitations combined." },
  { label: "Labels", href: "/settings/labels", icon: Tag, title: "Labels", description: "Sort issues by topic, whatever their project or status." },
  { label: "Issue templates", href: "/settings/templates", icon: FileText, title: "Issue templates", description: "Reusable starting points for new issues." },
  { label: "GitHub", href: "/settings/github", icon: GitPullRequest, title: "GitHub", description: "Link pull requests to issues. Members choose whether a merged pull request completes an issue. Neander Project & Issue Tracking never writes to GitHub." },
] satisfies Array<Destination & { title: string; description: string }>;
/** What belongs to the person and not to the workspace. It opens from the menu at their name. */
export const accountPlace: Destination = { label: "Your account", href: "/account", icon: CircleUserRound };
/** Opened from the Archive, so it has no row of its own in the menu. */
const deletedIssues: Destination = { label: "Deleted issues", href: "/archive/deleted", icon: Trash2 };
/** Everywhere the search can lead. */
export const allPlaces: Destination[] = [...Object.values(places).filter((place) => place !== places.settings), deletedIssues, accountPlace, ...settingsPlaces.map(({ label, href, icon }) => ({ label, href, icon }))];

export type PlaceId = keyof typeof places;
type SavedView = { id: string; name: string };
/** What an open record adds to the trail: its name and the place it belongs to. */
export type RecordPlace = { path: string; label: string; parent?: PlaceId };

const viewHref = (id: string) => `/saved-views/${encodeURIComponent(id)}`;

export function menu(savedViews: SavedView[], unread: number, inbox: { open: () => void; expanded: boolean }): Required<Pick<ShellProps, "groups" | "manage">> {
  const items = (...ids: PlaceId[]): Destination[] => ids.map((id) => places[id]);
  const views = savedViews.map((view) => ({ label: view.name, href: viewHref(view.id), icon: Bookmark }));
  return {
    groups: [
      { caption: "Workspace", items: [{ ...places.inbox, count: unread || undefined, ...inbox }, ...items("my-issues", "board", "list", "backlog")] },
      { caption: "Plan", items: items("projects", "cycles") },
      ...(views.length ? [{ caption: "Views", items: views }] : []),
    ],
    manage: items("archive", "settings"),
  };
}

// The words shown until a record has told its name.
const records: Record<string, { label: string; parent?: PlaceId }> = {
  projects: { label: "Project", parent: "projects" },
  cycles: { label: "Cycle", parent: "cycles" },
  archive: { label: deletedIssues.label, parent: "archive" },
  issue: { label: "Issue", parent: "board" },
  "saved-views": { label: "Saved view" },
};

/** The breadcrumbs of an address and the destination it lights up in the menu. `from` is the page an issue was opened from. */
export function whereIs(path: string, savedViews: SavedView[], record: RecordPlace | null, from?: string | null): { current: string; crumbs: ShellProps["crumbs"] } {
  const root = { label: "Workspace", href: startPage };
  if (path.startsWith("/settings/")) {
    const page = settingsPlaces.find((item) => item.href === path);
    return { current: places.settings.href, crumbs: [root, { label: "Settings", href: places.settings.href }, ...(page ? [{ label: page.label }] : [])] };
  }
  const place = Object.values(places).find((item) => item.href === path);
  if (place) return { current: path, crumbs: [root, { label: place.label }] };
  if (path === accountPlace.href) return { current: path, crumbs: [root, { label: accountPlace.label }] };
  const view = savedViews.find((item) => viewHref(item.id) === path);
  if (view) return { current: path, crumbs: [root, { label: view.name }] };
  const found = record?.path === path ? record : records[path.split("/")[1]];
  const last = found ? [{ label: found.label }] : [];
  if (from) {
    // The page it was opened from, as that page was: with its filters.
    const origin = whereIs(from.split("?")[0], savedViews, null);
    const known = origin.crumbs.at(-1);
    if (origin.crumbs.length > 1 && known) return { current: origin.current, crumbs: [...origin.crumbs.slice(0, -1), { label: known.label, href: from }, ...last] };
  }
  const parent = found?.parent && places[found.parent];
  return { current: parent ? parent.href : path, crumbs: [root, ...(parent ? [{ label: parent.label, href: parent.href }] : []), ...last] };
}
