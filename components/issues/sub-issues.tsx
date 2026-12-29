"use client";

import { useEffect, useRef, useState } from "react";
import { CircleUserRound, LoaderCircle, Plus, RotateCw, X } from "lucide-react";
import { PersonPill, StatusBadge, ValueSelect } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { Button } from "@/components/ui/button";
import { useUnsaved } from "@/components/session/unsaved";
import { ApiError, issueStatuses, updateIssueField, type IssueEditableField, type IssueFieldValue, type IssueMember, type IssueRecord } from "./issue-api";
import { ownEscape } from "./inline";
import { IssueLink } from "./issue-address";
import { memberOptions } from "./issue-table";

/** The sub-issues, each with its status and person changed in place, and the button that adds a row for a new one. */
export function SubIssues({ issues, members, locked, onCreate, onSaved }: {
  issues: IssueRecord[]; members: IssueMember[]; locked: boolean;
  /** Fails with the reason. */ onCreate: (title: string) => Promise<void>;
  onSaved: (issue: IssueRecord) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [waiting, setWaiting] = useState<{ key: number; title: string; error: string }[]>([]);
  const last = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [rowError, setRowError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Partial<Record<IssueEditableField, IssueFieldValue>>>>({});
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

  const done = issues.filter((issue) => issue.status === "Done").length;
  return <section className="flat-section" aria-label="Sub-issues">
    <div className="flat-head"><h2>Sub-issues</h2>{issues.length > 0 && <span>{done} of {issues.length} done</span>}</div>
    {(issues.length > 0 || waiting.length > 0 || adding) && <ul className="flat-list">
      {issues.map((issue) => {
        const status = (drafts[issue.id]?.status ?? issue.status) as string;
        const assigneeId = (drafts[issue.id]?.assigneeId !== undefined ? drafts[issue.id].assigneeId : issue.assigneeId) as string | null;
        const person = members.find((member) => member.id === assigneeId)?.name ?? "Former member";
        const still = locked || Boolean(issue.archivedAt);
        return <li key={issue.id} className="flat-row">
          {still ? <StatusBadge>{status}</StatusBadge> : <ValueSelect className="row-value" label={`Status for ${issue.identifier}`} value={status} options={() => issueStatuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }))} onChange={(value) => void save(issue, "status", value)}><StatusBadge>{status}</StatusBadge></ValueSelect>}
          <IssueLink identifier={issue.identifier} className="row-main"><small>{issue.identifier}</small><span>{issue.title}</span></IssueLink>
          {still ? assigneeId && <PersonPill id={assigneeId} name={person} /> : <ValueSelect className="row-value row-person" label={`Assignee for ${issue.identifier}`} value={assigneeId ?? "none"} options={() => memberOptions(members)} onChange={(value) => void save(issue, "assigneeId", value === "none" ? null : value)}>
            {assigneeId ? <span title={person}><InitialsAvatar id={assigneeId} name={person} size="tiny" /></span> : <span title="Unassigned" className="no-person"><CircleUserRound aria-hidden="true" /></span>}
          </ValueSelect>}
        </li>;
      })}
      {waiting.map((item) => <li key={item.key} className="flat-row" data-waiting={item.error ? undefined : ""}>
        <span className="row-text"><span>{item.title}</span>{item.error && <small role="alert">Not added. {item.error}</small>}</span>
        {item.error ? <><Button variant="outline" onClick={() => create(item)}><RotateCw />Try again</Button><Button size="icon" variant="ghost" aria-label={`Dismiss ${item.title}`} onClick={() => setWaiting((all) => all.filter(({ key }) => key !== item.key))}><X /></Button></> : <LoaderCircle data-loader="spin" aria-label="Adding" />}
      </li>)}
      {adding && <li className="flat-row new-row"><input {...ownEscape} ref={field} autoFocus aria-label="New sub-issue title" value={title} maxLength={200} placeholder="What needs to be done?"
        onChange={(event) => setTitle(event.target.value)} onBlur={() => { if (!title.trim()) close(false); }}
        onKeyDown={(event) => { if (event.nativeEvent.isComposing) return; if (event.key === "Enter") { event.preventDefault(); enter(); } if (event.key === "Escape") { event.preventDefault(); close(true); } }} />
        <span className="row-hint" aria-hidden="true">{title.trim() ? "Enter to add" : ""}</span></li>}
    </ul>}
    {rowError && <p role="alert" className="text-sm text-destructive">{rowError}</p>}
    {!locked && <button ref={button} type="button" className="link-button" onMouseDown={(event) => { if (adding) event.preventDefault(); }} onClick={() => { if (adding) { if (title.trim()) enter(); field.current?.focus(); } else setAdding(true); }}><Plus aria-hidden="true" />Add sub-issue</button>}
  </section>;
}
