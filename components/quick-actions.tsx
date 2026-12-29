"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Folder, Plus, RotateCw, Search, SquareCheck } from "lucide-react";
import type { Destination } from "@/components/app-shell";
import { StatusBadge } from "@/components/family";
import { requestJson } from "@/components/issues/issue-api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Found = {
  issues: Array<{ id: string; identifier: string; title: string; status: string; archived: boolean; match: { in: "comment" | "description"; text: string } | null }>;
  projects: Array<{ id: string; name: string; archived: boolean }>;
  more: boolean;
};
const nothing: Found = { issues: [], projects: [], more: false };
type Row = { key: string; label: string; detail?: string; /** Where a word was found when the title does not have it. */ note?: string; icon: Destination["icon"]; end?: ReactNode; run: () => void };

/** Search for an issue, a project or a page, and open it. */
export function QuickActions({ open, onClose, pages, go, openIssue, create }: { open: boolean; onClose: () => void; pages: Destination[]; go: (href: string) => void; openIssue: (identifier: string) => void; create: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [answer, setAnswer] = useState<{ query: string; found: Found; error?: string }>({ query: "", found: nothing });
  const [attempt, setAttempt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const text = open ? query.trim() : "";
  const words = text.toLowerCase().split(/\s+/);
  const named = (name: string) => words.every((word) => name.toLowerCase().includes(word));
  useEffect(() => { if (open) { setQuery(""); setAt(0); setAnswer({ query: "", found: nothing }); } }, [open]);
  useEffect(() => {
    if (!text) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      requestJson<Found>(`/api/search?q=${encodeURIComponent(text)}`, { signal: request.signal })
        .then((found) => { if (!request.signal.aborted) setAnswer({ query: text, found }); })
        .catch((cause) => { if (!request.signal.aborted) setAnswer({ query: text, found: nothing, error: cause instanceof Error ? cause.message : "The search did not work." }); });
    }, 160);
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [text, attempt]);

  const { found } = answer;
  const choose = (run: () => void) => () => { onClose(); run(); };
  const groups: Array<{ name: string; rows: Row[] }> = [
    { name: "Issues", rows: !text ? [] : found.issues.map((issue) => ({ key: issue.id, label: issue.title, detail: issue.identifier, icon: SquareCheck, end: <StatusBadge>{issue.archived ? "Archived" : issue.status}</StatusBadge>,
      note: issue.match ? `${issue.match.in === "comment" ? "Comment" : "Description"}: ${issue.match.text}` : undefined, run: choose(() => openIssue(issue.identifier)) })) },
    { name: "Projects", rows: !text ? [] : found.projects.map((project) => ({ key: project.id, label: project.name, icon: Folder, end: project.archived && <StatusBadge>Archived</StatusBadge>, run: choose(() => go(`/projects/${encodeURIComponent(project.id)}`)) })) },
    { name: "Go to", rows: pages.filter((page) => named(page.label)).map((page) => ({ key: page.href, label: page.label, icon: page.icon, run: choose(() => go(page.href)) })) },
    { name: "Create", rows: named("New issue") ? [{ key: "new", label: "New issue", icon: Plus, run: choose(create) }] : [] },
  ].filter((group) => group.rows.length);
  const rows = groups.flatMap((group) => group.rows);
  const current = Math.min(at, rows.length - 1);
  const waiting = Boolean(text) && answer.query !== text;
  // Enter pressed before the answer is there opens the first result as soon as it is.
  const entered = useRef(false);
  useEffect(() => { if (waiting || !entered.current) return; entered.current = false; rows[current]?.run(); });
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [current]);

  return <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined} className="command sm:max-w-xl">
      <DialogTitle className="sr-only">Search</DialogTitle>
      <div className="search-input command-input"><Search aria-hidden="true" /><Input role="combobox" aria-autocomplete="list" maxLength={200} aria-expanded={rows.length > 0} aria-controls="quick-results" aria-activedescendant={rows[current] ? `quick-${current}` : undefined} aria-label="Search issues, projects and pages" placeholder="Search issues, projects and pages…" autoComplete="off" value={query}
        onChange={(event) => { entered.current = false; setQuery(event.target.value); setAt(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (rows.length) setAt((current + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length); }
          // Not while the rows still belong to what was typed before.
          else if (event.key === "Enter") { event.preventDefault(); if (waiting) entered.current = true; else rows[current]?.run(); }
        }} /></div>
      <div ref={list} id="quick-results" role="listbox" aria-label="Results" aria-busy={waiting} className="command-list">
        {groups.map((group) => <div key={group.name} role="group" aria-label={group.name}><p className="command-caption" aria-hidden="true">{group.name}</p>
          {group.rows.map((row) => { const index = rows.indexOf(row); return <div key={row.key} id={`quick-${index}`} role="option" aria-selected={index === current} className="command-row" onPointerMove={() => setAt(index)} onClick={row.run}><row.icon aria-hidden="true" /><span>{row.detail && <small>{row.detail}</small>} {row.label}{row.note && <em>{row.note}</em>}</span>{row.end}</div>; })}
        </div>)}
      </div>
      <div role="status" className="command-status">{waiting ? "Searching…" : answer.error && text ? <>{answer.error}<Button type="button" variant="outline" onClick={() => { setAnswer({ query: "", found: nothing }); setAttempt(attempt + 1); }}><RotateCw />Try again</Button></>
        : text && !rows.length ? `No results for “${text}”` : text && found.more ? "These are the first results. Type more to narrow them down." : ""}</div>
    </DialogContent>
  </Dialog>;
}
