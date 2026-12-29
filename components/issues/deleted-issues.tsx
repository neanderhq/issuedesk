"use client";

import { useCallback, useEffect, useState } from "react";
import { ArchiveRestore } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { EmptyState, Problem, RecordsCard, SectionHeader, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { announceChange, useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useRecordPlace } from "@/components/workspace-context";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/date-format";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { IssueLink } from "./issue-address";
import { requestJson, restoreDeletedIssue, type DeletedIssue } from "./issue-api";
import { counted } from "./issue-list";

const deletedBy = (issue: DeletedIssue) => `Deleted by ${issue.deletedByName ?? "a former member"}`;
/** Who deleted an issue, when, and until when it can come back. */
export function deletionText(issue: DeletedIssue) {
  return `${deletedBy(issue)} on ${formatDate(issue.deletedAt)}. Can be restored until ${formatDate(issue.restorableUntil)}.`;
}

export const restoreHint = "The person who created or deleted it or an Admin can restore it.";

export function DeletedIssuesPage() {
  const [issues, setIssues, seen] = useKnownState<DeletedIssue[]>("deleted-issues", []);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState<{ identifier: string; archived: boolean } | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  useRecordPlace("Deleted issues", "archive");

  const load = useCallback(async () => {
    try { setIssues((await requestJson<{ issues: DeletedIssue[] }>("/api/deleted-issues")).issues); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Deleted issues could not be loaded."); }
  }, [setIssues]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!seen && !error);

  async function restore(issue: DeletedIssue) {
    setRestoringId(issue.id); setError(""); setRestored(null);
    try {
      await restoreDeletedIssue(issue.id);
      setRestored({ identifier: issue.identifier, archived: issue.wasArchived });
      announceChange();
      await load();
    } catch (cause) { await load(); setError(cause instanceof Error ? cause.message : "The issue could not be restored."); }
    finally { setRestoringId(null); }
  }

  return <RecordsCard aria-busy={!seen && !error}>
    <SectionHeader title="Deleted issues" description={`An issue can be restored for ${deletedIssueDays} days. After that it is removed for good.`} />
    <div className="records-notes">
      {error && <Problem title="Deleted issues need attention" retry={() => void load()}>{error}</Problem>}
      {restored && <p role="status" className="text-sm"><IssueLink identifier={restored.identifier} className="font-medium underline underline-offset-4">{restored.identifier}</IssueLink> is back{restored.archived ? " in the archive" : ""}, with everything on it.</p>}
      {issues.some((issue) => !issue.canRestore) && <p className="text-sm text-muted-foreground">An issue without a Restore button is somebody else’s. {restoreHint}</p>}
    </div>
    {!seen ? slow && <ContentLoader label="Loading deleted issues" /> : issues.length ? <Table aria-label="Deleted issues" className="issue-table deleted-table">
      <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Deleted</TableHead><TableHead>Can be restored until</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
      <TableBody>{issues.map((issue) => <TableRow key={issue.id}>
        <TableCell className="name-cell"><IssueLink identifier={issue.identifier} className="record-link"><span><strong>{issue.title}</strong><small>{issue.identifier}<i>·</i>{deletedBy(issue)}</small></span></IssueLink></TableCell>
        <TableCell className="plain-cell quiet-cell"><span className="phone-only">Deleted </span>{formatDate(issue.deletedAt)}</TableCell>
        <TableCell className="plain-cell quiet-cell"><span className="phone-only">Until </span>{formatDate(issue.restorableUntil)}</TableCell>
        <TableCell className="row-actions">{issue.canRestore && <Button type="button" variant="outline" disabled={restoringId !== null} aria-label={`Restore ${issue.identifier}`} onClick={() => void restore(issue)}><ArchiveRestore />{restoringId === issue.id ? "Restoring…" : "Restore"}</Button>}</TableCell>
      </TableRow>)}</TableBody>
    </Table> : <EmptyState title="No deleted issues">Issues you delete wait here for {deletedIssueDays} days, in case you need one back.</EmptyState>}
    {issues.length > 0 && <div className="table-footer"><span>{counted(issues.length, "deleted issue")}</span></div>}
  </RecordsCard>;
}
