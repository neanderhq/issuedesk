"use client";

import { Fragment, memo, useDeferredValue, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { DateField } from "@/components/date-field";
import { PersonPill, Problem, StatusBadge, ValueSelect, type Option } from "@/components/family";
import { LabelName } from "@/components/labels/label-chip";
import { RangeCalendar } from "@/components/range-calendar";
import { useSteps } from "@/components/use-steps";
import { useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/date-format";
import { isTerminalIssueStatus } from "@/lib/issue-status";
import { issuePriorities, issueStatuses, type IssueEditableField, type IssueFieldValue, type IssueMember, type IssueMovePlacement, type IssueRecord, type IssueStatus } from "./issue-api";
import { IssueLink } from "./issue-address";
import { IssueMoveControl } from "./issue-move-control";
import { PersonName } from "./person-name";

export type MutationResult = { ok: true; current: IssueRecord } | { ok: false; message: string; current?: IssueRecord };
type Drafts = Partial<Record<IssueEditableField, string | number | null>>;
/** What a row needs from its page. The functions stay the same between renders, so one change draws one row. */
export type RowActions = {
  save: (issue: IssueRecord, field: IssueEditableField, value: IssueFieldValue, version: number) => Promise<MutationResult>;
  latest: (issue: IssueRecord) => void;
  move: (issue: IssueRecord, status: IssueStatus, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
  select: (issueId: string, selected: boolean) => void;
  issues: () => IssueRecord[];
};

const statusOptions = (): Option[] => issueStatuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }));
const priorityOptions = (): Option[] => issuePriorities.map((value) => ({ value, label: value }));
export const memberOptions = (members: IssueMember[], none = "Unassigned"): Option[] => [{ value: "none", label: none }, ...members.filter((member) => member.active).map((member) => ({ value: member.id, label: member.name, show: <PersonName id={member.id} name={member.name} /> }))];

const finePointer = () => window.matchMedia("(pointer: fine)").matches;

/** A date in a row: press it to type or pick another. */
function ValueDate({ label, value, late, onChange }: { label: string; value: string; late: boolean; onChange: (value: string | null) => void }) {
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const show = (next: boolean) => { if (next) setDraft(value); setUsed(true); setOpen(next); };
  const done = (next: string) => { setOpen(false); if (next !== value) onChange(next || null); };
  const button = <button type="button" className="value-cell" aria-label={label} aria-description={value ? formatDate(value) : "No date"} aria-haspopup="dialog" data-value={value} data-empty={!value || undefined} data-late={late || undefined} onClick={used ? undefined : () => show(true)}>
    {value ? formatDate(value) : <><CalendarDays aria-hidden="true" className="size-4" /><span>No date</span></>}
  </button>;
  if (!used) return button;
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger asChild>{button}</PopoverTrigger>
    <PopoverContent align="start" className="date-popover grid gap-3" aria-label={label} onOpenAutoFocus={(event) => { if (!finePointer()) { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); } }}>
      <DateField label={label} value={draft} onChange={setDraft} />
      <RangeCalendar label={label} value={draft} rangeStart="" rangeEnd="" onChange={done} />
      <div className="flex justify-between gap-2"><Button type="button" variant="ghost" disabled={!value} onClick={() => done("")}>No date</Button><Button type="button" disabled={draft === value} onClick={() => done(draft)}>Save date</Button></div>
    </PopoverContent>
  </Popover>;
}

function ValueEstimate({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const button = <button type="button" className="value-cell" aria-label={label} aria-description={value === null ? "No estimate" : `${value} ${value === 1 ? "point" : "points"}`} aria-haspopup="dialog" data-value={value ?? ""} data-empty={value === null || undefined} onClick={used ? undefined : () => { setUsed(true); setOpen(true); }}>
    {value === null ? <><span className="wide-only">None</span><span className="phone-only">No estimate</span></> : <span>{value}<span className="phone-only"> {value === 1 ? "point" : "points"}</span></span>}
  </button>;
  if (!used) return button;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>{button}</PopoverTrigger>
    <PopoverContent align="end" className="w-56" aria-label={label}>
      <form className="grid gap-3" onSubmit={(event) => {
        event.preventDefault();
        const text = new FormData(event.currentTarget).get("estimate");
        const next = text ? Number(text) : null;
        setOpen(false);
        if (next !== value) onChange(next);
      }}>
        <Input name="estimate" type="number" min={0} max={100} step={1} defaultValue={value ?? ""} placeholder="Points, 0 to 100" aria-label={label} />
        <div className="flex justify-end gap-2"><Button type="submit">Save estimate</Button></div>
      </form>
    </PopoverContent>
  </Popover>;
}

const IssueRow = memo(function IssueRow({ issue, facts, assigneeName, members, selected, locked, actions }: {
  issue: IssueRecord; facts: string; assigneeName?: string; members: IssueMember[]; selected: boolean; locked: boolean; actions: RowActions;
}) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<IssueRecord | null>(null);
  const [saveError, setSaveError] = useState("");
  const [retry, setRetry] = useState<{ field: IssueEditableField; value: IssueFieldValue } | null>(null);
  // The issue these edits started from, and the save that is on its way.
  const base = useRef(issue);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const draft = <T,>(field: IssueEditableField, saved: T) => Object.hasOwn(drafts, field) ? drafts[field] as T : saved;
  const title = draft("title", issue.title);
  const description = draft("description", issue.description);
  const status = draft("status", issue.status);
  const priority = draft("priority", issue.priority);
  const assigneeId = draft("assigneeId", issue.assigneeId);
  const dueDate = draft("dueDate", issue.dueDate) ?? "";
  const estimate = draft("estimate", issue.estimate);
  const person = assigneeId === issue.assigneeId ? assigneeName : members.find((member) => member.id === assigneeId)?.name;
  const overdue = Boolean(dueDate && dueDate < new Date().toISOString().slice(0, 10) && !isTerminalIssueStatus(status));
  const beforeClosing = useUnsaved(!saving && editing && (title !== issue.title || description !== issue.description), issue.identifier);

  const drop = (field: IssueEditableField) => setDrafts((current) => { const next = { ...current }; delete next[field]; return next; });

  /** The new value shows at once. One save at a time: the next starts from what the last one left. */
  function save(field: IssueEditableField, value: IssueFieldValue) {
    if (!Object.keys(drafts).length) base.current = issue;
    setDrafts((current) => ({ ...current, [field]: value as string }));
    setConflict(null);
    setSaveError("");
    const run = queue.current.then(() => send(field, value));
    queue.current = run;
    return run;
  }

  async function send(field: IssueEditableField, value: IssueFieldValue) {
    setSaving(true);
    setRetry({ field, value });
    const saved = (current: IssueRecord) => field === "labelIds" ? undefined : current[field];
    let result = await actions.save(issue, field, value, base.current.version);
    // Somebody saved another field, or the same value: both changes stay.
    for (let attempt = 0; attempt < 3 && !result.ok && result.current && (saved(result.current) === saved(base.current) || saved(result.current) === value); attempt += 1) {
      if (saved(result.current) === value) { actions.latest(result.current); result = { ok: true, current: result.current }; break; }
      base.current = result.current;
      result = await actions.save(issue, field, value, base.current.version);
    }
    setSaving(false);
    if (result.ok) {
      setRetry(null);
      base.current = result.current;
      drop(field);
      return true;
    }
    // Text somebody typed stays. A value that was picked goes back to what is saved.
    if (!result.current && field !== "title" && field !== "description") drop(field);
    setConflict(result.current ?? null);
    setSaveError(result.message);
    return false;
  }

  async function settle(keepMine: boolean) {
    if (!conflict || !retry) return;
    base.current = conflict;
    actions.latest(conflict);
    if (keepMine) {
      if (await save(retry.field, retry.value) && editing) closeDetails();
      return;
    }
    drop(retry.field);
    setConflict(null);
    setSaveError("");
    setRetry(null);
  }

  function shown(value: unknown) {
    if (retry?.field === "assigneeId") return members.find((member) => member.id === value)?.name ?? "Unassigned";
    return value === null || value === "" ? "Empty" : String(value);
  }

  async function saveDetails() {
    const nextTitle = title.trim();
    if (!nextTitle) return setSaveError("Title is required.");
    if (nextTitle !== issue.title && !await save("title", nextTitle)) return;
    if (description !== issue.description && !await save("description", description)) return;
    closeDetails();
  }

  function closeDetails() {
    setDrafts((current) => { const next = { ...current }; delete next.title; delete next.description; return next; });
    setEditing(false);
    setConflict(null);
    setSaveError("");
    setRetry(null);
  }

  return <TableRow role="row" aria-label={`${issue.identifier}: ${issue.title}`} data-state={selected ? "selected" : undefined}>
    <TableCell role="cell" className="select-cell"><Checkbox checked={selected} disabled={locked} onCheckedChange={(checked) => actions.select(issue.id, checked === true)} aria-label={`Select ${issue.identifier}`} /></TableCell>
    <TableCell role="cell" className="name-cell">
      {editing ? <form className="grid max-w-xl gap-2" onSubmit={(event) => { event.preventDefault(); void saveDetails(); }}>
        <Input autoFocus required aria-label={`Edit title for ${issue.identifier}`} value={title} maxLength={200} disabled={saving} onChange={(event) => setDrafts((current) => ({ ...current, title: event.target.value }))} />
        <Textarea aria-label={`Edit description for ${issue.identifier}`} value={description ?? ""} maxLength={20000} disabled={saving} onChange={(event) => setDrafts((current) => ({ ...current, description: event.target.value }))} />
        <div className="flex gap-2"><Button type="submit" disabled={saving}>Save changes</Button><Button type="button" variant="outline" disabled={saving} onClick={() => beforeClosing(closeDetails)}>Cancel</Button></div>
      </form> : <IssueLink identifier={issue.identifier} className="record-link"><span><strong>{title}</strong><small>{issue.identifier}{facts && <><i>·</i>{facts}</>}{issue.labels.map((label) => <Fragment key={label.id}><i>·</i><LabelName label={label} /></Fragment>)}</small></span></IssueLink>}
      {(conflict || saveError) && <div className="mt-2 max-w-xl"><Problem title={conflict ? "Someone else changed this" : retry && !editing ? `Not saved. The ${fieldNames[retry.field] ?? "value"} is back to what it was.` : saveError}>
        {conflict ? <span className="grid gap-2"><span className="whitespace-pre-wrap break-words">Your change is still here. Saved now: {shown(retry && retry.field !== "labelIds" && conflict[retry.field])}</span>
          <span className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => void settle(true)} disabled={saving}>Keep my change</Button><Button type="button" variant="outline" onClick={() => void settle(false)} disabled={saving}>Take the other value</Button></span></span>
          : retry && <span className="flex flex-wrap items-center gap-2">{!editing && saveError}<Button type="button" variant="outline" onClick={() => void save(retry.field, retry.value)} disabled={saving}>Try again</Button></span>}
      </Problem></div>}
    </TableCell>
    <TableCell role="cell" data-field="status"><ValueSelect label={`Status for ${issue.identifier}`} value={status} options={statusOptions} onChange={(value) => void save("status", value)}><StatusBadge>{status}</StatusBadge></ValueSelect></TableCell>
    <TableCell role="cell" data-field="priority"><ValueSelect label={`Priority for ${issue.identifier}`} value={priority} options={priorityOptions} empty={priority === "No priority"} onChange={(value) => void save("priority", value)}>{priority}</ValueSelect></TableCell>
    <TableCell role="cell" data-field="assignee"><ValueSelect label={`Assignee for ${issue.identifier}`} value={assigneeId ?? "none"} options={() => memberOptions(members)} empty={!assigneeId} onChange={(value) => void save("assigneeId", value === "none" ? null : value)}>{assigneeId ? <PersonPill id={assigneeId} name={person ?? "Former member"} /> : "Unassigned"}</ValueSelect></TableCell>
    <TableCell role="cell" data-field="due"><ValueDate label={`Due date for ${issue.identifier}`} value={dueDate} late={overdue} onChange={(value) => void save("dueDate", value)} /></TableCell>
    <TableCell role="cell" data-field="estimate"><ValueEstimate label={`Estimate for ${issue.identifier}`} value={estimate} onChange={(value) => void save("estimate", value)} /></TableCell>
    <TableCell role="cell" className="row-actions"><IssueMoveControl issue={issue} issues={actions.issues} statuses={issueStatuses} disabled={locked} onMove={actions.move} edit={() => { base.current = issue; setEditing(true); }} /></TableCell>
  </TableRow>;
});

const fieldNames: Partial<Record<IssueEditableField, string>> = { status: "status", priority: "priority", assigneeId: "assignee", dueDate: "due date", estimate: "estimate" };

const rowsPerFrame = 24;

export type IssueGroup = { name: string; issues: IssueRecord[] };

/** The one table for issues. A press on a name opens the issue, a press on a value changes it here. */
export function IssueTable({ label, groups, grouped = false, facts, members, memberName, selectedIds, locked, onSelectAll, actions }: {
  label: string; groups: IssueGroup[]; grouped?: boolean; facts: (issue: IssueRecord) => string; members: IssueMember[]; memberName: (id: string) => string | undefined;
  selectedIds: ReadonlySet<string>; locked: boolean; onSelectAll: (selected: boolean) => void; actions: RowActions;
}) {
  const all = groups.flatMap((group) => group.issues);
  // The first rows are there at once. The others follow a few per frame, so a long list never holds up a page or a window.
  const ready = useSteps(all.length, rowsPerFrame);
  let left = ready;
  const take = (issues: IssueRecord[]) => { const now = issues.slice(0, Math.max(0, left)); left -= issues.length; return now; };
  const count = all.filter((issue) => selectedIds.has(issue.id)).length;
  // The count and the bar answer at once, and the rows follow without holding up the next press.
  const marked = useDeferredValue(selectedIds);
  const still = useDeferredValue(locked);
  const row = (issue: IssueRecord): ReactNode => <IssueRow key={issue.id} issue={issue} facts={facts(issue)} assigneeName={issue.assigneeId ? memberName(issue.assigneeId) : undefined} members={members} selected={marked.has(issue.id)} locked={still} actions={actions} />;
  // Explicit roles keep this a table when phone rows use a grid.
  return <Table role="table" aria-label={label} className="issue-table issue-lines">
    <TableHeader role="rowgroup"><TableRow role="row">
      <TableHead role="columnheader" scope="col" className="select-cell"><Checkbox checked={count > 0 && count === all.length ? true : count ? "indeterminate" : false} disabled={locked || !all.length} onCheckedChange={(checked) => onSelectAll(checked === true)} aria-label="Select all visible issues" /><span className="select-all" aria-hidden="true">Select all</span></TableHead>
      <TableHead role="columnheader" scope="col">Issue</TableHead><TableHead role="columnheader" scope="col">Status</TableHead><TableHead role="columnheader" scope="col">Priority</TableHead><TableHead role="columnheader" scope="col">Assignee</TableHead><TableHead role="columnheader" scope="col">Due date</TableHead><TableHead role="columnheader" scope="col">Estimate</TableHead><TableHead role="columnheader" scope="col"><span className="sr-only">Actions</span></TableHead>
    </TableRow></TableHeader>
    {groups.map((group) => <TableBody key={group.name} role="rowgroup" aria-label={grouped ? `${group.name}: ${group.issues.length} issues` : undefined}>
      {grouped && <TableRow role="row" className="group-row"><TableHead role="rowheader" scope="rowgroup" colSpan={8} className="group-head"><span>{group.name}<small>{group.issues.length}</small></span></TableHead></TableRow>}
      {take(group.issues).map(row)}
    </TableBody>)}
    {ready < all.length && <TableBody aria-hidden="true"><tr className="rows-to-come" style={{ "--rows": all.length - ready } as CSSProperties} /></TableBody>}
  </Table>;
}

