"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContentLoader } from "@/components/content-loader";
import { EmptyState, Problem, RecordsCard, SectionHeader, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Button } from "@/components/ui/button";
import { useViewer } from "@/components/workspace-context";
import { getIssues, issueStatuses, type IssueRecord } from "./issue-api";
import { IssueBulkActions } from "./issue-bulk-actions";
import { IssueCsvActions } from "./issue-csv-actions";
import { hasIssueFilters, issueFiltersToSearch, type IssueFilters } from "./issue-filters";
import { useIssueOptions } from "./issue-options";
import { IssueTable } from "./issue-table";
import { IssueViewControls, type SavedViewRecord } from "./issue-view-controls";
import { NewIssueButton } from "./new-issue";
import { useIssueFilters } from "./use-issue-filters";
import { useIssueRows } from "./use-issue-rows";

type IssueListView = "backlog" | "list" | "my-issues";
const scopes = { backlog: "backlog", "my-issues": "mine", list: "all" } as const;
const words = {
  backlog: { title: "Backlog", description: "Unplanned work for your team.", empty: "Your backlog is clear", hint: "Create an issue to capture work your team plans to do later." },
  "my-issues": { title: "My issues", description: "Work assigned to you across every status.", empty: "No issues assigned to you", hint: "Issues assigned to you will appear here." },
  list: { title: "List", description: "All active issues, grouped by status.", empty: "No issues yet", hint: "Create an issue to start tracking your team's work." },
};
const nothing: IssueRecord[] = [];
export const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function IssueListPage({ view, savedView, canManageSavedView, onSavedViewChange }: { view: IssueListView; savedView?: SavedViewRecord; canManageSavedView?: boolean; onSavedViewChange?: (view: SavedViewRecord | null) => void }) {
  const initialFilters = useMemo(() => (savedView?.filters ?? {}) as IssueFilters, [savedView?.filters]);
  const [filters, setFilters] = useIssueFilters(initialFilters, Boolean(savedView));
  const scope = scopes[view];
  const { userId } = useViewer();
  const [issues, setIssues, seen] = useKnownState<IssueRecord[]>(`issues:${scope}:${issueFiltersToSearch(filters)}`, nothing);
  const { members, projects, milestones, labels, cycles, error: optionsError, reload: reloadOptions } = useIssueOptions();
  const [loadError, setLoadError] = useState("");
  const [bulkPending, setBulkPending] = useState(false);

  const newest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const rows = await getIssues(filters, scope);
      // A slower answer to an earlier question never replaces a newer one.
      if (mine === newest.current) { setIssues(rows); setLoadError(""); }
    } catch (cause) {
      if (mine === newest.current) setLoadError(cause instanceof Error ? cause.message : "Issues could not be loaded.");
    }
  }, [filters, scope, setIssues]);
  useLiveUpdates(load);

  // Only typing waits for a pause. Everything else answers at once.
  const searched = useRef(filters.q);
  useEffect(() => {
    const typing = searched.current !== filters.q;
    searched.current = filters.q;
    if (!typing) { void load(); return; }
    const timer = window.setTimeout(() => { void load(); }, 180);
    return () => window.clearTimeout(timer);
  }, [load, filters.q]);

  const projectNames = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const milestoneNames = useMemo(() => new Map(milestones.map((milestone) => [milestone.id, milestone.name])), [milestones]);
  const memberNames = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const listed = useMemo(() => issues.filter((issue) => !issue.archivedAt), [issues]);
  const byId = useMemo(() => new Map(issues.map((issue) => [issue.id, issue])), [issues]);
  const facts = (issue: IssueRecord) => [
    issue.projectId && projectNames.get(issue.projectId),
    issue.milestoneId && milestoneNames.get(issue.milestoneId),
    issue.parentIssueId && byId.has(issue.parentIssueId) && `Part of ${byId.get(issue.parentIssueId)!.identifier}`,
  ].filter(Boolean).join(" · ");
  const groups = useMemo(() => view === "list" ? issueStatuses.map((name) => ({ name, issues: listed.filter((issue) => issue.status === name) })) : [{ name: words[view].title, issues: listed }], [view, listed]);
  const { actions, moving, moveError, selectedIds, setSelected } = useIssueRows({
    issues, setIssues,
    refresh: async () => { setIssues(await getIssues(filters, scope)); },
    // A list that was asked for before this save is out of date.
    onSaved: () => { newest.current += 1; },
  });
  const selected = listed.filter((issue) => selectedIds.has(issue.id));

  const { title, description, empty, hint } = words[view];
  const filtered = hasIssueFilters(filters);
  const waiting = !seen && !issues.length && !loadError;
  const slow = useSlow(waiting);

  return <RecordsCard aria-busy={!seen && !loadError}>
    <SectionHeader title={savedView?.name ?? title} description={description}>
      {view === "list" && <IssueCsvActions filters={filters} onImported={load} />}
      <NewIssueButton />
    </SectionHeader>
    <IssueViewControls filters={filters} onFiltersChange={setFilters} layout="List" mine={view === "my-issues"} always={view === "my-issues" ? { assigneeId: [userId] } : view === "backlog" ? { status: ["Backlog"] } : undefined} savedView={savedView} canManageSavedView={canManageSavedView} onSavedViewChange={onSavedViewChange} />
    <div className="records-notes">
      {loadError && <Problem title="Could not load issues" retry={() => { void load(); }}>{loadError}</Problem>}
      {optionsError && <Problem title="Some issue details are unavailable" retry={() => { void reloadOptions(); }}>Issues loaded, but some supporting details could not be loaded.</Problem>}
      {moveError && <Problem title="Issue move needs attention">{moveError}</Problem>}
    </div>
    {waiting ? slow && <ContentLoader label="Loading issues" />
      : listed.length ? <IssueTable label={view === "list" ? "Issues by status" : title} groups={groups} grouped={view === "list"} facts={facts} members={members} memberName={(id) => memberNames.get(id)}
        selectedIds={selectedIds} locked={bulkPending || moving} onSelectAll={(on) => setSelected(on ? listed.map((issue) => issue.id) : [])} actions={actions} />
      : !loadError && <EmptyState title={filtered ? "No issues match these filters" : empty} action={filtered && <Button variant="outline" onClick={() => setFilters({})}>Clear filters</Button>}>
        {filtered ? "Try changing a filter or clear them to see all matching work." : hint}
      </EmptyState>}
    <IssueBulkActions
      visibleIssues={listed} selectedIssues={selected.map(({ id, version }) => ({ id, version }))} members={members} projects={projects} milestones={milestones} labels={labels} cycles={cycles}
      busy={bulkPending} onBusyChange={setBulkPending}
      onUpdated={(updated) => {
        const changed = new Map(updated.map((issue) => [issue.id, issue]));
        setIssues((current) => current.map((issue) => changed.get(issue.id) ?? issue));
        void load();
      }}
      onCycleChange={() => { void load(); }} onClearSelection={() => setSelected([])}
    />
    {listed.length > 0 && <div className="table-footer"><span>{counted(listed.length, "issue")}</span></div>}
  </RecordsCard>;
}
