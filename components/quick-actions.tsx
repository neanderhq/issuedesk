"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Folder, SquareCheck } from "lucide-react";
import type { Destination } from "@/components/app-shell";
import { getIssues, requestJson, type IssueRecord } from "@/components/issues/issue-api";
import { Button } from "@/components/ui/button";
import { AttioModal, AttioSearch } from "@/src/neander-design-pack/attio/2.0.0/AttioBlocks";

type Result = { id: string; label: string; href: string; icon: Destination["icon"] };

async function searchRecords(query: string): Promise<Result[]> {
  const text = query.toLowerCase();
  const [found, { projects }] = await Promise.all([
    getIssues({ q: query }),
    requestJson<{ projects: Array<{ id: string; name: string; archivedAt: string | null }> }>("/api/projects"),
  ]);
  // The list also finds words in descriptions: titles and numbers come first.
  const direct = (issue: IssueRecord) => `${issue.identifier} ${issue.title}`.toLowerCase().includes(text) ? 0 : 1;
  return [
    ...projects.filter((project) => !project.archivedAt && project.name.toLowerCase().includes(text)).slice(0, 4)
      .map((project) => ({ id: project.id, label: project.name, icon: Folder, href: `/projects/${encodeURIComponent(project.id)}` })),
    ...found.sort((a, b) => direct(a) - direct(b)).slice(0, 8)
      .map((issue) => ({ id: issue.id, label: `${issue.identifier} ${issue.title}`, icon: SquareCheck, href: `/issue/${encodeURIComponent(issue.identifier)}` })),
  ];
}

function Row({ icon: Glyph, onClick, children }: { icon: Destination["icon"]; onClick: () => void; children: ReactNode }) {
  return <Button variant="ghost" size="sm" className="at-nav-row" onClick={onClick}><Glyph aria-hidden="true" /><span className="at-nav-row__label">{children}</span></Button>;
}

/** Search for an issue, a project or a page, and open it. */
export function QuickActions({ open, onClose, pages, go }: { open: boolean; onClose: () => void; pages: Destination[]; go: (href: string) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: Result[]; failed?: boolean }>({ query: "", results: [] });
  const text = open ? query.trim() : "";
  useEffect(() => { if (open) setQuery(""); }, [open]);
  useEffect(() => {
    if (!text) { setFound({ query: "", results: [] }); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void searchRecords(text)
        .then((results) => { if (active) setFound({ query: text, results }); })
        .catch(() => { if (active) setFound({ query: text, results: [], failed: true }); });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [text]);
  const matching = pages.filter((page) => page.label.toLowerCase().includes(text.toLowerCase()));
  const choose = (href: string) => { go(href); onClose(); };
  return <AttioModal open={open} onClose={onClose} title="Quick actions" size="wide">
    <div className="at-framework__command">
      <AttioSearch aria-label="Search quick actions and records" placeholder="Search quick actions and records..." value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !text || found.query !== text) return;
          event.preventDefault();
          event.currentTarget.closest(".at-framework__command")?.querySelector<HTMLElement>(".at-nav-row")?.click();
        }} />
      {text && <>
        {found.results.length > 0 && <div className="at-framework__section-label">Issues and projects</div>}
        {found.results.map((result) => <Row key={result.id} icon={result.icon} onClick={() => choose(result.href)}>{result.label}</Row>)}
        <p role="status" className="at-framework__command-status">{found.query !== text ? "Searching…" : found.failed ? "The search did not work. Try again." : !found.results.length && !matching.length ? `No results for “${text}”` : ""}</p>
      </>}
      {matching.length > 0 && <div className="at-framework__section-label">Navigate</div>}
      {matching.map((page) => <Row key={page.href} icon={page.icon} onClick={() => choose(page.href)}>{page.label}</Row>)}
    </div>
  </AttioModal>;
}
