"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps, type MouseEvent } from "react";

// An issue opens over the page it was found on: /my-issues?issue=ID-1. /issue/ID-1 is the same issue as a page.
const key = "issue";
export const newIssue = "new";
export const openedIssue = (search: { get: (name: string) => string | null }) => search.get(key);
export const issuePage = (identifier: string) => `/issue/${encodeURIComponent(identifier)}`;

function withIssue(issue: string | null) {
  const url = new URL(window.location.href);
  if (issue) url.searchParams.set(key, issue); else url.searchParams.delete(key);
  return `${url.pathname}${url.search}${url.hash}`;
}
/** How many issues were opened on top of the page, so that closing goes back over all of them. */
const depth = () => Number((window.history.state as { issueDepth?: number } | null)?.issueDepth ?? 0);

export function openIssue(issue: string) {
  const open = openedIssue(new URLSearchParams(window.location.search));
  if (open === issue) return;
  window.history.pushState({ issueDepth: open && !depth() ? 0 : depth() + 1 }, "", withIssue(issue));
}
/** Back to the page's own entry in the history, or a clean address when the drawer came with a link. */
export function closeIssue() {
  if (!openedIssue(new URLSearchParams(window.location.search))) return;
  if (depth()) window.history.go(-depth());
  else window.history.replaceState(null, "", withIssue(null));
}

type Origin = { trigger: HTMLElement | null };
/** The control that opened the drawer gets the focus back. */
export const IssueOrigin = createContext<Origin>({ trigger: null });

const plain = (event: MouseEvent) => !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** A link to an issue. A plain click opens it here; a new tab gets the page. */
export function IssueLink({ identifier, onClick, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { identifier: string }) {
  const origin = useContext(IssueOrigin);
  return <Link href={issuePage(identifier)} prefetch={false} {...props} onClick={(event) => {
    onClick?.(event);
    // On an issue's own page the next one is a page as well.
    if (!plain(event) || window.location.pathname.startsWith("/issue/")) return;
    event.preventDefault();
    if (!openedIssue(new URLSearchParams(window.location.search))) origin.trigger = event.currentTarget;
    openIssue(identifier);
  }} />;
}
