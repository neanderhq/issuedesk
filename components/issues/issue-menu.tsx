"use client";

import { useCallback, useRef, useState } from "react";
import { PageLink } from "@/components/page-link";
import { Archive, ArrowDownToLine, ArrowUpToLine, Ellipsis, Maximize2, MoveRight, Trash2, Unlink } from "lucide-react";
import { Confirm } from "@/components/family";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useViewer } from "@/components/workspace-context";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { ApiError, archiveIssue, deleteIssue, type IssueMovePlacement, type IssueRecord } from "./issue-api";
import { issuePage } from "./issue-address";

export type Leaving = "archive" | "delete";
type Listed = Pick<IssueRecord, "id" | "identifier" | "title" | "creatorId" | "version"> & { status: string };

/** What a row or a card offers beside its own values. Moving is here too, for people who do not drag. */
export function IssueMenu<T extends Listed>({ issue, issues, statuses, disabled = false, onMove, remove, onLeave }: {
  issue: T; issues: () => T[]; /** Where the list itself does not show a status to change. */ statuses?: readonly string[]; disabled?: boolean;
  onMove: (issue: T, status: T["status"], placement: IssueMovePlacement) => Promise<boolean>;
  remove?: { label: string; run: (issue: T) => void };
  onLeave: (kind: Leaving, issue: Listed) => void;
}) {
  const { role, userId } = useViewer();
  // A long list has hundreds of these, so the menu exists from the first press on.
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const button = <Button type="button" variant="ghost" size="icon" className="issue-more" data-more={issue.id} disabled={disabled} aria-haspopup="menu" data-hint="More actions" aria-label={`More actions for ${issue.identifier}`} onClick={used ? undefined : () => { setUsed(true); setOpen(true); }}><Ellipsis aria-hidden="true" /></Button>;
  if (!used) return button;
  const group = open ? issues().filter((item) => item.status === issue.status) : [];
  const others = statuses?.filter((status) => status !== issue.status) ?? [];
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem asChild><PageLink href={issuePage(issue.identifier)}><Maximize2 />Open as a page</PageLink></DropdownMenuItem>
      {others.length > 0 && <DropdownMenuSub>
        <DropdownMenuSubTrigger><MoveRight />Move to</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>{others.map((status) => <DropdownMenuItem key={status} onSelect={() => void onMove(issue, status, "bottom")}>{status}</DropdownMenuItem>)}</DropdownMenuSubContent>
      </DropdownMenuSub>}
      <DropdownMenuItem disabled={group[0]?.id === issue.id} onSelect={() => void onMove(issue, issue.status, "top")}><ArrowUpToLine />Move to top</DropdownMenuItem>
      <DropdownMenuItem disabled={group.at(-1)?.id === issue.id} onSelect={() => void onMove(issue, issue.status, "bottom")}><ArrowDownToLine />Move to bottom</DropdownMenuItem>
      <DropdownMenuSeparator />
      {remove && <DropdownMenuItem onSelect={() => remove.run(issue)}><Unlink />{remove.label}</DropdownMenuItem>}
      <DropdownMenuItem onSelect={() => onLeave("archive", issue)}><Archive />Archive</DropdownMenuItem>
      {(role === "Admin" || issue.creatorId === userId) && <DropdownMenuItem variant="destructive" onSelect={() => onLeave("delete", issue)}><Trash2 />Delete issue</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Asks before an issue is archived or deleted from a list. The list shows `question` once, for all its rows. */
export function useLeaving(refresh: () => Promise<void>) {
  // The kind stays while the window closes, so that its words do not change.
  const [asked, setAsked] = useState<{ kind: Leaving; issue: Listed; next?: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const gone = useRef(false);
  const ask = useCallback((kind: Leaving, issue: Listed) => {
    // The row goes away, so the work goes on at the one that takes its place.
    const rows = [...document.querySelectorAll<HTMLElement>("[data-app-content] .issue-more[data-more]")].map((row) => row.dataset.more!);
    const at = rows.indexOf(issue.id);
    setAsked({ kind, issue, next: rows[at + 1] ?? rows[at - 1] });
    setError("");
    gone.current = false;
    setOpen(true);
  }, []);
  const deleting = asked?.kind === "delete";
  async function leave() {
    if (!asked || running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await (deleting ? deleteIssue : archiveIssue)(asked.issue as IssueRecord);
      gone.current = true;
      setOpen(false);
      await refresh().catch(() => undefined);
    } catch (cause) {
      const changed = cause instanceof ApiError && [404, 409, 410].includes(cause.status);
      if (changed) await refresh().catch(() => undefined);
      setError(changed ? `Someone else changed ${asked.issue.identifier}. Close this window and look at the latest version first.` : cause instanceof Error ? cause.message : `${asked.issue.identifier} could not be ${deleting ? "deleted" : "archived"}.`);
    } finally { running.current = false; setBusy(false); }
  }
  const menu = (id?: string) => id ? document.querySelector<HTMLElement>(`[data-app-content] .issue-more[data-more="${CSS.escape(id)}"]`) : null;
  const question = <Confirm open={open} title={`${deleting ? "Delete" : "Archive"} ${asked?.issue.identifier}?`} action={deleting ? busy ? "Deleting…" : "Delete issue" : busy ? "Archiving…" : "Archive issue"} busy={busy} error={error}
    onConfirm={() => void leave()} onClose={() => setOpen(false)} focusAfter={() => (gone.current ? null : menu(asked?.issue.id)) ?? menu(asked?.next) ?? document.querySelector<HTMLElement>("[data-app-content] .search-input input")}>{`“${asked?.issue.title}” ${deleting ? `moves to Deleted issues with its comments and files. It can be restored for ${deletedIssueDays} days, then it is removed for good.` : "leaves the lists. You can restore it from the Archive page."}`}</Confirm>;
  return { ask, question };
}
