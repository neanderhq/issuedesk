"use client";

import { Fragment, useCallback, useEffect, useState, type CSSProperties } from "react";
import { ArchiveRestore, Trash2 } from "lucide-react";
import { PageLink } from "@/components/page-link";
import { ContentLoader } from "@/components/content-loader";
import { EmptyState, Problem, RecordsCard, SectionHeader, StatusBadge, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { LabelName } from "@/components/labels/label-chip";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSteps } from "@/components/use-steps";
import { formatDate } from "@/lib/date-format";
import { IssueLink } from "./issue-address";
import { getArchivedIssues, restoreIssue, type IssueRecord } from "./issue-api";
import { IssueBulkActions } from "./issue-bulk-actions";
import { counted } from "./issue-list";

export function IssueArchivePage() {
  const [issues, setIssues, seen] = useKnownState<IssueRecord[]>("archive", []);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const load = useCallback(async () => {
    try { setIssues(await getArchivedIssues()); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Archived issues could not be loaded."); }
  }, [setIssues]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!seen && !error);
  const ready = useSteps(issues.length, 24);
  const busy = bulkBusy || restoringId !== null;
  const selected = issues.filter((issue) => selectedIds.includes(issue.id));

  async function restore(issue: IssueRecord) {
    setRestoringId(issue.id);
    setError("");
    setSuccess("");
    try {
      await restoreIssue(issue);
      setIssues((current) => current.filter((item) => item.id !== issue.id));
      setSelectedIds((current) => current.filter((id) => id !== issue.id));
      setSuccess(`${issue.identifier} was restored to active issues.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The issue could not be restored.");
    } finally {
      setRestoringId(null);
    }
  }

  return <RecordsCard aria-busy={!seen && !error}>
    <SectionHeader title="Archive" description="Archived issues are hidden from your workspace views. Restore an issue to bring it back.">
      <Button asChild variant="outline"><PageLink href="/archive/deleted"><Trash2 />Deleted issues</PageLink></Button>
    </SectionHeader>
    <div className="records-notes">
      {error && <Problem title="Could not update the archive" retry={() => void load()}>{error}</Problem>}
      {success && <p role="status" className="text-sm">{success}</p>}
    </div>
    {!seen ? slow && <ContentLoader label="Loading archived issues" /> : issues.length ? <Table aria-label="Archived issues" className="issue-table issue-lines archive-lines">
      <TableHeader><TableRow>
        <TableHead className="select-cell"><Checkbox checked={selected.length === issues.length ? true : selected.length ? "indeterminate" : false} disabled={busy} onCheckedChange={(checked) => setSelectedIds(checked === true ? issues.map((issue) => issue.id) : [])} aria-label="Select all visible issues" /><span className="select-all">Select all</span></TableHead>
        <TableHead>Issue</TableHead><TableHead>Status</TableHead><TableHead>Priority</TableHead><TableHead>Archived</TableHead><TableHead><span className="sr-only">Actions</span></TableHead>
      </TableRow></TableHeader>
      <TableBody>{issues.slice(0, ready).map((issue) => <TableRow key={issue.id} data-state={selectedIds.includes(issue.id) ? "selected" : undefined}>
        <TableCell className="select-cell"><Checkbox checked={selectedIds.includes(issue.id)} disabled={busy} onCheckedChange={(checked) => setSelectedIds((current) => checked === true ? [...new Set([...current, issue.id])] : current.filter((id) => id !== issue.id))} aria-label={`Select ${issue.identifier}`} /></TableCell>
        <TableCell className="name-cell"><IssueLink identifier={issue.identifier} className="record-link"><span><strong>{issue.title}</strong><small>{issue.identifier}{issue.labels.map((label) => <Fragment key={label.id}><i>·</i><LabelName label={label} /></Fragment>)}</small></span></IssueLink></TableCell>
        <TableCell className="plain-cell"><StatusBadge>{issue.status}</StatusBadge></TableCell>
        <TableCell className="plain-cell quiet-cell">{issue.priority}</TableCell>
        <TableCell className="plain-cell quiet-cell">{issue.archivedAt && formatDate(issue.archivedAt)}</TableCell>
        <TableCell className="row-actions"><Button type="button" variant="outline" disabled={busy} aria-label={`Restore ${issue.identifier}`} onClick={() => void restore(issue)}><ArchiveRestore />{restoringId === issue.id ? "Restoring…" : "Restore"}</Button></TableCell>
      </TableRow>)}</TableBody>
      {ready < issues.length && <TableBody aria-hidden="true"><tr className="rows-to-come" style={{ "--rows": issues.length - ready } as CSSProperties} /></TableBody>}
    </Table> : <EmptyState title="Nothing archived">Issues you archive will appear here. Their details and history remain saved.</EmptyState>}
    <IssueBulkActions visibleIssues={issues} selectedIssues={selected.map(({ id, version }) => ({ id, version }))} members={[]} projects={[]} labels={[]} busy={busy} onBusyChange={setBulkBusy} archivedMode
      onUpdated={(updated) => {
        const restored = new Set(updated.map((issue) => issue.id));
        setIssues((current) => current.filter((issue) => !restored.has(issue.id)));
        setSelectedIds((current) => current.filter((id) => !restored.has(id)));
        setSuccess(`${updated.length} ${updated.length === 1 ? "issue was" : "issues were"} restored to active issues.`);
        void load();
      }}
      onClearSelection={() => setSelectedIds([])} />
    {issues.length > 0 && <div className="table-footer"><span>{counted(issues.length, "archived issue")}</span></div>}
  </RecordsCard>;
}
