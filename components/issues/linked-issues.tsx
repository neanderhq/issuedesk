"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { StatusBadge, ValueSelect } from "@/components/family";
import { Button } from "@/components/ui/button";
import { leaves, ownEscape, useOptions } from "./inline";
import { IssueLink } from "./issue-address";
import type { IssueRecord } from "./issue-api";

const kinds = ["Blocked by", "Blocks", "Related to"] as const;
export type LinkKind = typeof kinds[number];
export type LinkedIssue = { id: string; kind: LinkKind; identifier: string; title: string; status?: string; archivedAt: string | null };
const mostShown = 50;

/** Every issue this one is tied to, by kind, and the button that adds a row to choose another. */
export function LinkedIssues({ links, candidates, locked, onLink, onUnlink }: {
  links: LinkedIssue[]; candidates: (kind: LinkKind) => IssueRecord[]; locked: boolean;
  /** Both fail with the reason. */ onLink: (kind: LinkKind, issue: IssueRecord) => Promise<void>; onUnlink: (link: LinkedIssue) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<LinkKind>("Blocked by");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const back = useRef(false);
  useEffect(() => { if (!adding && back.current) { back.current = false; button.current?.focus(); } }, [adding]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = open ? candidates(kind).filter((issue) => { const text = `${issue.identifier} ${issue.title}`.toLowerCase(); return words.every((word) => text.includes(word)); }) : [];
  const shown = found.slice(0, mostShown);
  const options = useOptions(shown.length, (index) => void link(shown[index]));
  const close = (byKey: boolean) => { back.current = byKey; setAdding(false); setQuery(""); setOpen(false); setError(""); options.reset(); };

  async function link(issue: IssueRecord) {
    if (saving) return;
    setSaving(true); setError("");
    try { await onLink(kind, issue); close(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The issue could not be linked."); setOpen(false); }
    finally { setSaving(false); }
  }
  async function unlink(entry: LinkedIssue) {
    setSaving(true); setError("");
    try { await onUnlink(entry); button.current?.focus(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The link could not be removed."); }
    finally { setSaving(false); }
  }

  return <section className="flat-section" aria-label="Linked issues">
    <div className="flat-head"><h2>Linked issues</h2></div>
    {kinds.map((name) => { const own = links.filter((entry) => entry.kind === name); return own.length > 0 && <div key={name} role="group" aria-label={name}>
      <h3 className="flat-kind">{name}</h3>
      <ul className="flat-list">{own.map((entry) => <li key={entry.id} className="flat-row">
        {entry.status && <StatusBadge>{entry.status}</StatusBadge>}
        <IssueLink identifier={entry.identifier} className="row-main"><small>{entry.identifier}</small><span>{entry.title}</span></IssueLink>
        {entry.archivedAt && <StatusBadge>Archived</StatusBadge>}
        {!locked && !(name === "Related to" && entry.archivedAt) && <Button size="icon" variant="ghost" className="row-remove" data-hint="Remove link" aria-label={`Remove link to ${entry.identifier}`} disabled={saving} onClick={() => void unlink(entry)}><X /></Button>}
      </li>)}</ul>
    </div>; })}
    {adding && <div {...ownEscape} role="group" aria-label="Link an issue" className="split-field" onBlur={(event) => { if (leaves(event) && !saving && !query.trim() && !document.querySelector("[data-slot=select-content]")) close(false); }}>
      <ValueSelect className="split-kind" label="Kind of link" value={kind} options={() => kinds.map((value) => ({ value, label: value }))} onChange={(value) => { setKind(value as LinkKind); setError(""); }} goTo={field}>{kind}</ValueSelect>
      <div className="row-search">
        <input ref={field} autoFocus {...options.field} aria-label="Find an issue to link" aria-expanded={open} value={query} placeholder="Find an issue by name or number" maxLength={200} disabled={saving}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); setError(""); options.reset(); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") { event.preventDefault(); if (open) setOpen(false); else close(true); return; }
            if (!open && event.key === "ArrowDown") { event.preventDefault(); setOpen(true); return; }
            if (!options.onKey(event) && event.key === "Enter") event.preventDefault();
          }} onBlur={() => setOpen(false)} />
        {open && <div className="inline-list"><div {...options.list} aria-label="Issues">{shown.map((issue, index) => <div key={issue.id} {...options.option(index)} aria-selected={index === options.current}><small>{issue.identifier}</small><span>{issue.title}</span></div>)}</div>
          {!shown.length && <p>No issue found.</p>}{found.length > mostShown && <p>{found.length - mostShown} more. Type to narrow the list.</p>}</div>}
      </div>
      <Button size="icon" variant="ghost" aria-label="Cancel" onClick={() => close(true)}><X /></Button>
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!locked && <button ref={button} type="button" className="link-button" onMouseDown={(event) => { if (adding) event.preventDefault(); }} onClick={() => { if (adding) field.current?.focus(); else setAdding(true); }}><Plus aria-hidden="true" />Link an issue</button>}
  </section>;
}
