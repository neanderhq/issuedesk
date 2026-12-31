"use client";

import { useEffect, useRef, useState } from "react";
import { PageLink } from "@/components/page-link";
import { Archive, CircleUserRound, Ellipsis, LoaderCircle, Maximize2, Plus, RotateCw, Trash2, Unlink, X } from "lucide-react";
import { Confirm, PersonPill, StatusBadge, ValueSelect } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useUnsaved } from "@/components/session/unsaved";
import { ApiError, archiveIssue, deleteIssue, issueStatuses, updateIssueField, type IssueEditableField, type IssueFieldValue, type IssueMember, type IssueRecord } from "./issue-api";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { ownEscape } from "./inline";
import { nameOf } from "./issue-options";
import { IssueLink, issuePage } from "./issue-address";
import { memberOptions } from "./issue-table";

type Leaving = "remove" | "archive" | "delete";
const failed: Record<Leaving, string> = { remove: "could not be removed", archive: "could not be archived", delete: "could not be deleted" };

/** The sub-issues, each with its status and person changed in place and a menu for the rest, and the button that adds a row for a new one. */
export function SubIssues({ issues, members, locked, mayDelete, onCreate, onSaved, onLeft }: {
  issues: IssueRecord[]; members: IssueMember[]; locked: boolean; mayDelete: (issue: IssueRecord) => boolean;
  /** Fails with the reason. */ onCreate: (title: string) => Promise<void>;
  onSaved: (issue: IssueRecord) => void;
  /** Reads the rows again after one was removed, archived or deleted. */ onLeft: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [waiting, setWaiting] = useState<{ key: number; title: string; error: string }[]>([]);
  const last = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [rowError, setRowError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Partial<Record<IssueEditableField, IssueFieldValue>>>>({});
  const rows = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const back = useRef(false);
  useUnsaved(Boolean(title.trim()) || waiting.some((item) => item.error), "the sub-issue");
  useEffect(() => { if (adding) field.current?.scrollIntoView({ block: "nearest" }); }, [adding, issues.length, waiting.length]);
  useEffect(() => { if (!adding && back.current) { back.current = false; button.current?.focus(); } }, [adding]);
  const close = (byKey: boolean) => { back.current = byKey; setAdding(false); setTitle(""); };

  /** The next empty row is there at once, so several can be typed one after another. They are saved in that order. */
  function create(item = { key: ++last.current, title: title.trim(), error: "" }) {
    setWaiting((all) => [...all.filter(({ key }) => key !== item.key), { ...item, error: "" }]);
    queue.current = queue.current.then(async () => {
      try { await onCreate(item.title); setWaiting((all) => all.filter(({ key }) => key !== item.key)); }
      catch (cause) { setWaiting((all) => all.map((row) => row.key === item.key ? { ...row, error: cause instanceof Error ? cause.message : "The sub-issue could not be created." } : row)); }
    });
  }
  function enter() {
    if (!title.trim()) { close(true); return; }
    create();
    setTitle("");
  }

  async function save(issue: IssueRecord, name: "status" | "assigneeId", value: string | null) {
    const show = (next?: IssueFieldValue) => setDrafts((all) => { const row = { ...all[issue.id] }; if (next === undefined) delete row[name]; else row[name] = next; return { ...all, [issue.id]: row }; });
    show(value); setRowError("");
    let latest = issue;
    try {
      for (let attempt = 0; ; attempt += 1) {
        try { onSaved(await updateIssueField(latest, name, value)); break; }
        catch (cause) {
          const current = cause instanceof ApiError && cause.status === 409 ? cause.current as IssueRecord | undefined : undefined;
          if (!current || attempt === 3) throw cause;
          onSaved(current);
          // Another value of the same issue changed: both changes stay. The same one: theirs is shown.
          if (current[name] !== latest[name] && current[name] !== value) throw new Error("Someone else changed this. The latest is shown now.");
          latest = current;
        }
      }
    } catch (cause) { setRowError(`${issue.identifier} is not saved. ${cause instanceof Error ? cause.message : ""}`); }
    show();
  }

  /** The kind stays while the window closes, so that its words do not change. */
  const [asked, setAsked] = useState<{ kind: "archive" | "delete"; issue: IssueRecord } | null>(null);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState("");
  const [askError, setAskError] = useState("");
  const ask = (kind: "archive" | "delete", issue: IssueRecord) => { setAsked({ kind, issue }); setAskError(""); setAsking(true); };

  async function leave(kind: Leaving, issue: IssueRecord) {
    if (leaving) return;
    setLeaving(issue.id); setRowError(""); setAskError("");
    try {
      if (kind === "remove") await updateIssueField(issue, "parentIssueId", null);
      else await (kind === "archive" ? archiveIssue : deleteIssue)(issue);
      await onLeft();
      // The row that had the focus is gone.
      if (kind === "remove") button.current?.focus(); else setAsking(false);
    } catch (cause) {
      const changed = cause instanceof ApiError && [404, 409, 410].includes(cause.status);
      const text = changed ? `Someone else changed ${issue.identifier}. The latest is shown now, so try again.` : `${issue.identifier} ${failed[kind]}. ${cause instanceof Error ? cause.message : ""}`;
      if (changed) { await onLeft().catch(() => {}); setAsking(false); }
      if (changed || kind === "remove") setRowError(text); else setAskError(text);
    } finally { setLeaving(""); }
  }

  const done = issues.filter((issue) => issue.status === "Done").length;
  return <section ref={rows} className="flat-section" aria-label="Sub-issues">
    <div className="flat-head"><h2>Sub-issues</h2>{issues.length > 0 && <span>{done} of {issues.length} done</span>}</div>
    {(issues.length > 0 || waiting.length > 0 || adding) && <ul className="flat-list">
      {issues.map((issue) => {
        const status = (drafts[issue.id]?.status ?? issue.status) as string;
        const assigneeId = (drafts[issue.id]?.assigneeId !== undefined ? drafts[issue.id].assigneeId : issue.assigneeId) as string | null;
        const person = nameOf(members, assigneeId);
        const still = locked || Boolean(issue.archivedAt);
        return <li key={issue.id} className="flat-row">
          {still ? <StatusBadge>{status}</StatusBadge> : <ValueSelect className="row-value" label={`Status for ${issue.identifier}`} value={status} options={() => issueStatuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }))} onChange={(value) => void save(issue, "status", value)}><StatusBadge>{status}</StatusBadge></ValueSelect>}
          <IssueLink identifier={issue.identifier} className="row-main"><small>{issue.identifier}</small><span>{issue.title}</span></IssueLink>
          {still ? assigneeId && <PersonPill id={assigneeId} name={person} /> : <ValueSelect className="row-value row-person" label={`Assignee for ${issue.identifier}`} hint={assigneeId ? person : "Unassigned"} value={assigneeId ?? "none"} options={() => memberOptions(members)} onChange={(value) => void save(issue, "assigneeId", value === "none" ? null : value)}>
            {assigneeId ? <InitialsAvatar id={assigneeId} name={person} size="tiny" /> : <span className="no-person"><CircleUserRound aria-hidden="true" /></span>}
          </ValueSelect>}
          {!still && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="row-more" data-more={issue.id} aria-label={`More actions for ${issue.identifier}`} data-hint="More actions" disabled={leaving === issue.id}>{leaving === issue.id ? <LoaderCircle data-loader="spin" /> : <Ellipsis />}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><PageLink href={issuePage(issue.identifier)}><Maximize2 />Open as a page</PageLink></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void leave("remove", issue)}><Unlink />Remove from this issue</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => ask("archive", issue)}><Archive />Archive</DropdownMenuItem>
              {mayDelete(issue) && <DropdownMenuItem variant="destructive" onSelect={() => ask("delete", issue)}><Trash2 />Delete issue</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </li>;
      })}
      {waiting.map((item) => <li key={item.key} className="flat-row" data-waiting={item.error ? undefined : ""}>
        <span className="row-text"><span>{item.title}</span>{item.error && <small role="alert">Not added. {item.error}</small>}</span>
        {item.error ? <><Button variant="outline" onClick={() => create(item)}><RotateCw />Try again</Button><Button size="icon" variant="ghost" data-hint="Dismiss" aria-label={`Dismiss ${item.title}`} onClick={() => setWaiting((all) => all.filter(({ key }) => key !== item.key))}><X /></Button></> : <LoaderCircle data-loader="spin" aria-label="Adding" />}
      </li>)}
      {adding && <li className="split-field"><input {...ownEscape} ref={field} autoFocus aria-label="New sub-issue title" value={title} maxLength={200} placeholder="What needs to be done?"
        onChange={(event) => setTitle(event.target.value)} onBlur={() => { if (!title.trim()) close(false); }}
        onKeyDown={(event) => { if (event.nativeEvent.isComposing) return; if (event.key === "Enter") { event.preventDefault(); enter(); } if (event.key === "Escape") { event.preventDefault(); close(true); } }} />
        <span className="row-hint" aria-hidden="true">{title.trim() ? "Enter to add" : ""}</span></li>}
    </ul>}
    {rowError && <p role="alert" className="text-sm text-destructive">{rowError}</p>}
    {!locked && <button ref={button} type="button" className="link-button" onMouseDown={(event) => { if (adding) event.preventDefault(); }} onClick={() => { if (adding) { if (title.trim()) enter(); field.current?.focus(); } else setAdding(true); }}><Plus aria-hidden="true" />Add sub-issue</button>}
    <Confirm open={asking} title={`${asked?.kind === "delete" ? "Delete" : "Archive"} ${asked?.issue.identifier}?`} action={asked?.kind === "delete" ? leaving ? "Deleting…" : "Delete issue" : leaving ? "Archiving…" : "Archive issue"} busy={Boolean(leaving)} error={askError}
      onConfirm={() => { if (asked) void leave(asked.kind, asked.issue); }} onClose={() => setAsking(false)} focusAfter={() => rows.current?.querySelector<HTMLElement>(`[data-more="${asked?.issue.id}"]`) ?? button.current}>{`“${asked?.issue.title}” ${asked?.kind === "delete" ? `moves to Deleted issues with its comments and files. It can be restored for ${deletedIssueDays} days, then it is removed for good.` : "leaves the lists. You can restore it from the Archive page."}`}</Confirm>
  </section>;
}
