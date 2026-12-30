"use client";

import { useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Problem } from "@/components/family";
import { issueStatuses, type IssueRecord } from "./issue-api";
import { IssueBulkActions } from "./issue-bulk-actions";
import { counted } from "./issue-list";
import { useIssueOptions } from "./issue-options";
import { IssueTable, type RowActions } from "./issue-table";
import { useIssueRows } from "./use-issue-rows";

/** The issues of a project or a cycle: the same table, row menu and bulk actions as the List page. */
export function RecordIssues({ label, issues, setIssues, reload, facts, remove, empty }: {
  label: string; issues: IssueRecord[]; setIssues: Dispatch<SetStateAction<IssueRecord[]>>; reload: () => Promise<void>;
  facts: (issue: IssueRecord) => string; remove?: RowActions["remove"]; empty: ReactNode;
}) {
  const { members, projects, milestones, labels, cycles } = useIssueOptions();
  const [busy, setBusy] = useState(false);
  const names = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const listed = useMemo(() => issues.filter((issue) => !issue.archivedAt), [issues]);
  const groups = useMemo(() => issueStatuses.map((name) => ({ name, issues: listed.filter((issue) => issue.status === name) })).filter((group) => group.issues.length), [listed]);
  // What is done counts for the progress above the list, so that is read again after each change.
  const { actions, moving, moveError, selectedIds, setSelected } = useIssueRows({ issues, setIssues, refresh: reload, onSaved: () => void reload(), remove });
  const selected = listed.filter((issue) => selectedIds.has(issue.id));
  return <>
    <div className="records-notes">{moveError && <Problem title="Issue move needs attention">{moveError}</Problem>}</div>
    {listed.length ? <IssueTable label={label} groups={groups} grouped facts={facts} members={members} memberName={(id) => names.get(id)} selectedIds={selectedIds} locked={busy || moving}
      onSelectAll={(on) => setSelected(on ? listed.map((issue) => issue.id) : [])} actions={actions} /> : empty}
    <IssueBulkActions visibleIssues={listed} selectedIssues={selected.map(({ id, version }) => ({ id, version }))} members={members} projects={projects} milestones={milestones} labels={labels} cycles={cycles}
      busy={busy} onBusyChange={setBusy} onUpdated={() => void reload()} onCycleChange={() => void reload()} onClearSelection={() => setSelected([])} />
    {listed.length > 0 && <div className="table-footer"><span>{counted(listed.length, "issue")}</span></div>}
  </>;
}
