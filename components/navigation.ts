import { Archive, Bookmark, CircleDashed, FileText, Folder, GitPullRequest, Inbox, IterationCw, List, Settings, SquareCheck, SquareKanban, Users } from "lucide-react";
import type { Destination, ShellProps } from "@/components/app-shell";

// Every destination once. The menu, the breadcrumbs and the search all read this list.
export const places = {
  inbox: { label: "Inbox", href: "/inbox", icon: Inbox },
  "my-issues": { label: "My issues", href: "/my-issues", icon: SquareCheck },
  board: { label: "Board", href: "/board", icon: SquareKanban },
  list: { label: "List", href: "/list", icon: List },
  backlog: { label: "Backlog", href: "/backlog", icon: CircleDashed },
  projects: { label: "Projects", href: "/projects", icon: Folder },
  cycles: { label: "Cycles", href: "/cycles", icon: IterationCw },
  templates: { label: "Issue templates", href: "/templates", icon: FileText },
  archive: { label: "Archive", href: "/archive", icon: Archive },
  "settings-members": { label: "Members", href: "/settings/members", icon: Users },
  "settings-github": { label: "GitHub", href: "/settings/github", icon: GitPullRequest },
  "settings-workspace": { label: "Workspace", href: "/settings/workspace", icon: Settings },
} satisfies Record<string, Destination>;

export type PlaceId = keyof typeof places;
type SavedView = { id: string; name: string };
/** What an open record adds to the trail: its name and the place it belongs to. */
export type RecordPlace = { path: string; label: string; parent?: PlaceId };

const viewHref = (id: string) => `/saved-views/${encodeURIComponent(id)}`;

export function menu(savedViews: SavedView[], unread: number): Required<Pick<ShellProps, "groups" | "manage">> {
  const items = (...ids: PlaceId[]): Destination[] => ids.map((id) => places[id]);
  const views = savedViews.map((view) => ({ label: view.name, href: viewHref(view.id), icon: Bookmark }));
  return {
    groups: [
      { caption: "Workspace", items: [{ ...places.inbox, count: unread || undefined }, ...items("my-issues", "board", "list", "backlog")] },
      { caption: "Plan", items: items("projects", "cycles") },
      ...(views.length ? [{ caption: "Views", items: views }] : []),
    ],
    manage: items("templates", "archive", "settings-members", "settings-github", "settings-workspace"),
  };
}

// The words shown until a record has told its name.
const records: Record<string, { label: string; parent?: PlaceId }> = {
  projects: { label: "Project", parent: "projects" },
  cycles: { label: "Cycle", parent: "cycles" },
  issue: { label: "Issue", parent: "board" },
  "saved-views": { label: "Saved view" },
};

/** The breadcrumbs of an address and the destination it lights up in the menu. */
export function whereIs(path: string, savedViews: SavedView[], record: RecordPlace | null) {
  const root = { label: "Workspace", href: places.inbox.href };
  const place = Object.values(places).find((item) => item.href === path);
  if (place) {
    const settings = path.startsWith("/settings/") ? [{ label: "Settings", href: places["settings-workspace"].href }] : [];
    return { current: path, crumbs: [root, ...settings, { label: place.label }] };
  }
  const view = savedViews.find((item) => viewHref(item.id) === path);
  if (view) return { current: path, crumbs: [root, { label: view.name }] };
  const found = record?.path === path ? record : records[path.split("/")[1]];
  const parent = found?.parent && places[found.parent];
  return { current: parent ? parent.href : path, crumbs: [root, ...(parent ? [{ label: parent.label, href: parent.href }] : []), ...(found ? [{ label: found.label }] : [])] };
}
