// The Inbox opens over the page that is there: /board?inbox=open.
const key = "inbox";
export const inboxOpen = (search: { get: (name: string) => string | null }) => search.get(key) !== null;

export function openInbox() {
  const url = new URL(window.location.href);
  if (inboxOpen(url.searchParams) && !url.searchParams.has("issue")) return;
  url.searchParams.set(key, "open");
  url.searchParams.delete("issue");
  window.history.pushState({ inbox: true }, "", url.pathname + url.search + url.hash);
}
/**
 * Back to the page's own entry in the history, or a clean address when the panel came with a link.
 * `elsewhere`: a link or button was pressed. Going back now would undo what it does.
 */
export function closeInbox(elsewhere = false) {
  const url = new URL(window.location.href);
  if (!inboxOpen(url.searchParams)) return;
  if (!elsewhere && (window.history.state as { inbox?: boolean } | null)?.inbox) { window.history.back(); return; }
  url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}
