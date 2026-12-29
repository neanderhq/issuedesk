"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Folder, Plus, Search, SquareCheck } from "lucide-react";
import type { Destination } from "@/components/app-shell";
import { StatusBadge } from "@/components/family";
import { getIssues, type IssueRecord } from "@/components/issues/issue-api";
import { useIssueOptions } from "@/components/issues/issue-options";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Row = { key: string; label: string; detail?: string; icon: Destination["icon"]; end?: ReactNode; run: () => void };

/** Search for an issue, a project or a page, and open it. */
export function QuickActions({ open, onClose, pages, go, openIssue, create }: { open: boolean; onClose: () => void; pages: Destination[]; go: (href: string) => void; openIssue: (identifier: string) => void; create: () => void }) {
  const { projects } = useIssueOptions();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ query: string; issues: IssueRecord[]; failed?: boolean }>({ query: "", issues: [] });
  const list = useRef<HTMLDivElement>(null);
  const text = open ? query.trim() : "";
  const lower = text.toLowerCase();
  useEffect(() => { if (open) { setQuery(""); setAt(0); setFound({ query: "", issues: [] }); } }, [open]);
  useEffect(() => {
    if (!text) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void getIssues({ q: text })
        .then((issues) => { if (active) setFound({ query: text, issues }); })
        .catch(() => { if (active) setFound({ query: text, issues: [], failed: true }); });
    }, 160);
    return () => { active = false; window.clearTimeout(timer); };
  }, [text]);

  // The list also finds words in descriptions: titles and numbers come first.
  const direct = (issue: IssueRecord) => `${issue.identifier} ${issue.title}`.toLowerCase().includes(lower) ? 0 : 1;
  const choose = (run: () => void) => () => { onClose(); run(); };
  const groups: Array<{ name: string; rows: Row[] }> = [
    { name: "Issues", rows: !text ? [] : [...found.issues].sort((a, b) => direct(a) - direct(b)).slice(0, 8).map((issue) => ({ key: issue.id, label: issue.title, detail: issue.identifier, icon: SquareCheck, end: <StatusBadge>{issue.status}</StatusBadge>, run: choose(() => openIssue(issue.identifier)) })) },
    { name: "Projects", rows: !text ? [] : projects.filter((project) => !project.archivedAt && project.name.toLowerCase().includes(lower)).slice(0, 4).map((project) => ({ key: project.id, label: project.name, icon: Folder, run: choose(() => go(`/projects/${encodeURIComponent(project.id)}`)) })) },
    { name: "Go to", rows: pages.filter((page) => page.label.toLowerCase().includes(lower)).map((page) => ({ key: page.href, label: page.label, icon: page.icon, run: choose(() => go(page.href)) })) },
    { name: "Create", rows: "new issue".includes(lower) ? [{ key: "new", label: "New issue", icon: Plus, run: choose(create) }] : [] },
  ].filter((group) => group.rows.length);
  const rows = groups.flatMap((group) => group.rows);
  const current = Math.min(at, rows.length - 1);
  const waiting = Boolean(text) && found.query !== text;
  // Enter pressed before the answer is there opens the first result as soon as it is.
  const entered = useRef(false);
  useEffect(() => { if (waiting || !entered.current) return; entered.current = false; rows[current]?.run(); });
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [current]);

  return <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined} className="command sm:max-w-xl">
      <DialogTitle className="sr-only">Quick actions</DialogTitle>
      <div className="search-input command-input"><Search aria-hidden="true" /><Input role="combobox" aria-expanded aria-controls="quick-results" aria-activedescendant={rows[current] ? `quick-${current}` : undefined} aria-label="Search quick actions and records" placeholder="Search issues, projects and pages…" autoComplete="off" value={query}
        onChange={(event) => { entered.current = false; setQuery(event.target.value); setAt(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (rows.length) setAt((current + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length); }
          // Not while the rows still belong to what was typed before.
          else if (event.key === "Enter") { event.preventDefault(); if (waiting) entered.current = true; else rows[current]?.run(); }
        }} /></div>
      <div ref={list} id="quick-results" role="listbox" aria-label="Results" className="command-list">
        {groups.map((group) => <div key={group.name} role="group" aria-label={group.name}><p className="command-caption" aria-hidden="true">{group.name}</p>
          {group.rows.map((row) => { const index = rows.indexOf(row); return <div key={row.key} id={`quick-${index}`} role="option" aria-selected={index === current} className="command-row" onPointerMove={() => setAt(index)} onClick={row.run}><row.icon aria-hidden="true" /><span>{row.detail && <small>{row.detail}</small>} {row.label}</span>{row.end}</div>; })}
        </div>)}
      </div>
      <p role="status" className="command-status">{waiting ? "Searching…" : found.failed && text ? "The search did not work. Try again." : text && !rows.length ? `No results for “${text}”` : ""}</p>
    </DialogContent>
  </Dialog>;
}
