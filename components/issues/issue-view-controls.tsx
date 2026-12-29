"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { LabelName } from "@/components/labels/label-chip";
import { DatePicker } from "@/components/date-field";
import { Choice, CountBadge, StatusBadge, type Option } from "@/components/family";
import { MultiSelect } from "@/components/multi-select";
import { forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate } from "@/lib/date-format";
import { ApiError, issuePriorities, issueStatuses, requestJson } from "./issue-api";
import type { IssueFilters } from "./issue-filters";
import { useIssueOptions } from "./issue-options";
import { memberOptions } from "./issue-table";

export type SavedViewRecord = { id: string; workspaceId: string; ownerId: string | null; name: string; filters: Record<string, unknown>; layout: "List" | "Board"; shared: boolean; version: number };

type Key = Exclude<keyof IssueFilters, "q">;
type ControlsProps = {
  filters: IssueFilters;
  onFiltersChange: (filters: IssueFilters) => void;
  layout: "List" | "Board";
  statuses?: readonly string[];
  /** On a page of one person's work the priority says more than the assignee. */
  mine?: boolean;
  /** What the page itself shows only. A view saved here keeps it. */
  always?: IssueFilters;
  savedView?: SavedViewRecord;
  canManageSavedView?: boolean;
  onSavedViewChange?: (view: SavedViewRecord | null) => void;
};

const names: Record<Key, string> = { projectId: "Project", status: "Status", priority: "Priority", assigneeId: "Assignee", labelId: "Label", cycleId: "Cycle", dueFrom: "Due from", dueTo: "Due through" };
/** Several of these can count at once. A project and a cycle are one place each. */
const many = { status: "statuses", priority: "priorities", assigneeId: "people", labelId: "labels" } as const;
const takesMany = (key: Key): key is keyof typeof many => key in many;
const everything: Partial<Record<Key, string>> = { projectId: "All projects", status: "All statuses", priority: "All priorities", assigneeId: "Anyone", labelId: "Any label", cycleId: "Any cycle" };

/** Another project may not have the status its board was filtered by. */
function changed(filters: IssueFilters, key: Key, value: string | string[]): IssueFilters {
  const status = key === "projectId" ? filters.status?.filter((name) => issueStatuses.some((builtin) => builtin === name)) : filters.status;
  return { ...filters, status: status?.length ? status : undefined, [key]: value === "all" || !value.length ? undefined : value };
}

/** Search and filters on one line. What the Filters button holds shows below it once it is on. */
export function IssueViewControls({ filters, onFiltersChange, layout, statuses = issueStatuses, mine = false, always, savedView, canManageSavedView = false, onSavedViewChange }: ControlsProps) {
  const { members, projects, labels, cycles, error: optionsError } = useIssueOptions();
  const [draft, setDraft] = useState<IssueFilters | null>(null);
  const quick: Key[] = mine ? ["status", "priority"] : ["status", "assigneeId"];
  const more: Key[] = mine ? ["projectId", "labelId", "cycleId", "dueFrom", "dueTo"] : ["priority", "projectId", "labelId", "cycleId", "dueFrom", "dueTo"];
  const active = (Object.keys(names) as Key[]).filter((key) => filters[key] && !quick.includes(key));

  const lists: Partial<Record<Key, Option[]>> = {
    status: statuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> })),
    priority: issuePriorities.map((value) => ({ value, label: value })),
    assigneeId: memberOptions(members),
    projectId: [{ value: "none", label: "No project" }, ...projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name }))],
    labelId: labels.map((label) => ({ value: label.id, label: label.name, show: <LabelName label={label} /> })),
    cycleId: [{ value: "none", label: "No cycle" }, ...cycles.map((cycle) => ({ value: cycle.id, label: cycle.name }))],
  };
  const options = (key: Key): Option[] => [{ value: "all", label: everything[key]! }, ...lists[key]!];
  const nameOf = (key: Key, value: string) => lists[key]!.find((option) => option.value === value)?.label ?? "…";
  const shown = (key: Key) => key === "dueFrom" || key === "dueTo" ? formatDate(filters[key]!) : takesMany(key) ? filters[key]!.map((value) => nameOf(key, value)).join(", ") : nameOf(key, filters[key]!);
  const field = (key: Key, from: IssueFilters, change: (filters: IssueFilters) => void) => key === "dueFrom" || key === "dueTo"
    ? <DatePicker label={names[key]} placeholder="Any date" value={from[key] ?? ""} min={key === "dueTo" ? from.dueFrom : undefined} max={key === "dueFrom" ? from.dueTo : undefined} onChange={(value) => change(changed(from, key, value))} />
    : takesMany(key)
      ? <MultiSelect label={names[key]} all={everything[key]!} many={many[key]} options={lists[key]!} value={from[key] ?? []} onChange={(value) => change(changed(from, key, value))} className="w-full" />
      : <Choice label={names[key]} value={from[key] ?? "all"} onChange={(value) => change(changed(from, key, value))} options={options(key)} />;

  return <>
    <div className="filter-bar">
      <div className="search-input"><Search aria-hidden="true" /><Input aria-label="Search issues" placeholder="Search issues…" maxLength={200} value={filters.q ?? ""} onChange={(event) => onFiltersChange({ ...filters, q: event.target.value || undefined })} /></div>
      {quick.map((key) => <div key={key} className="status-filter">{field(key, filters, onFiltersChange)}</div>)}
      <Popover open={Boolean(draft)} onOpenChange={(open) => setDraft(open ? filters : null)}>
        <PopoverTrigger asChild><Button type="button" variant="outline" aria-label={active.length ? `Filters, ${active.length} active` : "Filters"}><SlidersHorizontal />Filters{active.length > 0 && <CountBadge value={active.length} />}</Button></PopoverTrigger>
        <PopoverContent align="end" collisionPadding={16} className="filter-popover" aria-label="Filter issues">
          {draft && <form onSubmit={(event) => { event.preventDefault(); onFiltersChange({ ...draft, q: filters.q }); setDraft(null); }}>
            <div className="filter-popover-grid">{more.map((key) => <div key={key} className="filter-field"><span aria-hidden="true">{names[key]}</span>{field(key, draft, setDraft)}</div>)}</div>
            <div className="filter-popover-footer">
              <Button type="button" variant="ghost" onClick={() => { const next = { ...filters }; for (const key of more) delete next[key]; onFiltersChange(next); setDraft(null); }}>Clear</Button>
              <Button type="submit">Apply filters</Button>
            </div>
          </form>}
        </PopoverContent>
      </Popover>
      <SaveView filters={{ ...filters, ...always }} layout={layout} savedView={savedView} canManage={canManageSavedView} onChange={onSavedViewChange} />
    </div>
    {active.length > 0 && <div className="active-filters" role="group" aria-label="Active filters">
      {active.map((key) => <button key={key} type="button" className="filter-chip" aria-label={`Remove filter ${names[key]}: ${shown(key)}`} onClick={() => onFiltersChange(changed(filters, key, ""))}><span>{names[key]}: {shown(key)}</span><X aria-hidden="true" /></button>)}
      <Button type="button" variant="ghost" onClick={() => onFiltersChange({})}>Clear filters</Button>
    </div>}
    {optionsError && <p className="records-notes text-xs text-destructive" role="status">Filter options could not be loaded. Refresh to try again.</p>}
  </>;
}

function SaveView({ filters, layout, savedView, canManage, onChange }: { filters: IssueFilters; layout: "List" | "Board"; savedView?: SavedViewRecord; canManage: boolean; onChange?: (view: SavedViewRecord | null) => void }) {
  const router = useRouter();
  const managed = canManage ? savedView : undefined;
  const customStatus = Boolean(filters.status?.some((name) => !issueStatuses.some((status) => status === name)));
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [viewLayout, setViewLayout] = useState<"List" | "Board">(layout);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const startName = managed?.name ?? (savedView ? `${savedView.name} copy` : "");
  const beforeClosing = useUnsaved(open && name !== startName, "the view name");

  async function send(path: string, method: string, body: unknown, problem: string, done: (view: SavedViewRecord) => void) {
    setPending(true);
    setError("");
    try {
      const result = await requestJson<SavedViewRecord>(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      window.dispatchEvent(new CustomEvent("saved-views-changed"));
      setOpen(false);
      forgetUnsaved();
      done(result);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : problem);
    } finally {
      setPending(false);
    }
  }
  const create = () => send("/api/saved-views", "POST", { name, filters, layout: viewLayout, shared }, "The saved view could not be created.", (view) => router.push(`/saved-views/${encodeURIComponent(view.id)}`));
  const update = (changes: object) => managed && send(`/api/saved-views/${encodeURIComponent(managed.id)}`, "PATCH", { ...changes, version: managed.version }, "The saved view could not be updated.", (view) => onChange?.(view));
  const remove = () => managed && send(`/api/saved-views/${encodeURIComponent(managed.id)}`, "DELETE", { version: managed.version }, "The saved view could not be deleted.", () => router.push("/list")).finally(() => setDeleting(false));

  return <>
    <Button type="button" variant="outline" disabled={customStatus && !managed} title={customStatus ? "Clear the custom status filter before saving a view." : undefined}
      onClick={() => { setName(startName); setShared(managed?.shared ?? false); setViewLayout(managed?.layout ?? layout); setError(""); setOpen(true); }}>{managed ? "Manage view" : "Save view"}</Button>
    <Dialog open={open} onOpenChange={() => beforeClosing(() => setOpen(false))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{managed ? "Manage saved view" : "Save this view"}</DialogTitle><DialogDescription>Keep these filters and your chosen layout for quick access.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (managed) void update({ name, shared, filters, layout: viewLayout }); else void create(); }}>
          <div className="form-field"><Label htmlFor="saved-view-name">Name</Label><Input id="saved-view-name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="For example, Launch blockers" /></div>
          <div className="form-field"><Label htmlFor="saved-view-privacy">Privacy</Label><Choice id="saved-view-privacy" label="Privacy" value={shared ? "shared" : "private"} onChange={(value) => setShared(value === "shared")} options={[{ value: "private", label: "Private to me" }, { value: "shared", label: "Shared with workspace" }]} /></div>
          <div className="form-field"><Label htmlFor="saved-view-layout">Layout</Label><Choice id="saved-view-layout" label="Layout" value={viewLayout} onChange={(value) => setViewLayout(value as "List" | "Board")} options={[{ value: "List", label: "List" }, { value: "Board", label: "Board" }]} /></div>
          {error && !deleting && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter>
            {managed ? <>
              <Button type="button" variant="ghost" className="danger-action mr-auto" disabled={pending} onClick={() => { setError(""); setDeleting(true); }}>Delete view</Button>
              <Button type="button" variant="outline" disabled={pending || !name.trim()} onClick={() => void update({ name })}>Rename</Button>
              <Button type="submit" disabled={pending || !name.trim() || customStatus}>Update view</Button>
            </> : <>
              <Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => setOpen(false))}>Cancel</Button>
              <Button type="submit" disabled={pending || !name.trim()}>Save view</Button>
            </>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <AlertDialog open={deleting} onOpenChange={(next) => { if (!pending) setDeleting(next); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Delete “{managed?.name}”?</AlertDialogTitle><AlertDialogDescription>The view goes away for everyone who uses it. Its issues stay.</AlertDialogDescription></AlertDialogHeader>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <AlertDialogFooter><AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel><Button type="button" variant="destructive" disabled={pending} onClick={() => void remove()}>{pending ? "Deleting…" : "Delete view"}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
