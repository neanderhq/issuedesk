import { EmptyState, PersonPill, StatusBadge } from "@/components/family";
import { IssueLink } from "@/components/issues/issue-address";
import { counted } from "@/components/issues/issue-list";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCycleTimestamp, type CycleDetail, type CycleScopeChange } from "./cycle-api";

/** What a completed cycle held on the day it closed. It is only read. */
export function CycleSnapshot({ snapshot }: { snapshot: NonNullable<CycleDetail["snapshot"]> }) {
  const carried = new Set(snapshot.carriedOver.map((issue) => issue.id));
  const groups = [{ name: "Completed", issues: snapshot.completed }, { name: "Unfinished", issues: snapshot.unfinished }, { name: "Duplicate or canceled", issues: snapshot.closed }].filter((group) => group.issues.length);
  if (!groups.length) return <EmptyState title="This cycle had no issues">Nothing was planned in it when it closed.</EmptyState>;
  return <>
    <Table aria-label="Issues when this cycle closed">
      <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Status</TableHead><TableHead>Assignee</TableHead><TableHead>Estimate</TableHead></TableRow></TableHeader>
      {groups.map((group) => <TableBody key={group.name} aria-label={group.name}>
        <TableRow className="group-row"><TableHead scope="rowgroup" colSpan={4} className="group-head"><span>{group.name}<small>{group.issues.length}</small></span></TableHead></TableRow>
        {group.issues.map((issue) => <TableRow key={issue.id}>
          <TableCell><IssueLink identifier={issue.identifier} className="record-link"><span><strong>{issue.title}</strong><small>{issue.identifier}{carried.has(issue.id) && <><i>·</i>Carried into the next cycle</>}</small></span></IssueLink></TableCell>
          <TableCell><StatusBadge>{issue.status}</StatusBadge></TableCell>
          <TableCell>{issue.assigneeId ? <PersonPill id={issue.assigneeId} name={issue.assigneeName ?? "Former member"} /> : <span className="quiet-cell">Unassigned</span>}</TableCell>
          <TableCell className={issue.estimate === null ? "quiet-cell" : undefined}>{issue.estimate === null ? "No estimate" : counted(issue.estimate, "point")}</TableCell>
        </TableRow>)}
      </TableBody>)}
    </Table>
    <div className="table-footer"><span>{counted(groups.reduce((sum, group) => sum + group.issues.length, 0), "issue")} when it closed</span></div>
  </>;
}

/** What came in and went out after the start, newest first. */
export function ScopeChanges({ changes }: { changes: CycleScopeChange[] }) {
  if (!changes.length) return <EmptyState title="The plan has not changed">Issues that are added or removed after the start appear here.</EmptyState>;
  return <Table aria-label="Scope changes">
    <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Change</TableHead><TableHead>By</TableHead><TableHead>Time</TableHead></TableRow></TableHeader>
    <TableBody>{[...changes].reverse().map((change) => <TableRow key={change.id}>
      <TableCell><IssueLink identifier={change.issue.identifier} className="record-link"><span><strong>{change.issue.title}</strong><small>{change.issue.identifier}</small></span></IssueLink></TableCell>
      <TableCell>{change.action === "added" ? "Added" : "Removed"}</TableCell>
      <TableCell>{change.actorName ?? "Former member"}</TableCell>
      <TableCell className="quiet-cell"><time dateTime={change.createdAt}>{formatCycleTimestamp(change.createdAt)}</time></TableCell>
    </TableRow>)}</TableBody>
  </Table>;
}
