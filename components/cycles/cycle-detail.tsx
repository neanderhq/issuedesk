"use client";

import { PageLink } from "@/components/page-link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Pencil, Plus } from "lucide-react";
import { PageHeading } from "@/components/app-shell";
import { ContentLoader } from "@/components/content-loader";
import { DatePicker } from "@/components/date-field";
import { Choice, EmptyState, Problem, StatusBadge, useSlow } from "@/components/family";
import { counted } from "@/components/issues/issue-list";
import { useIssueOptions } from "@/components/issues/issue-options";
import { RecordIssues } from "@/components/issues/record-issues";
import { useKnownState } from "@/components/known";
import { Fact, ProgressLine, RecordFacts, RecordTabs } from "@/components/record-page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, requestJson, type IssueRecord } from "@/components/issues/issue-api";
import { changedByBoth, refreshUntouched } from "@/lib/open-draft";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useUnsaved } from "@/components/session/unsaved";
import { useRecordPlace } from "@/components/workspace-context";
import { AddIssues } from "./add-issues";
import { addDays, cycleRange, dateValue, type CycleDetail, type CycleIssue, type CycleRecord } from "./cycle-api";
import { CycleSnapshot, ScopeChanges } from "./cycle-lists";
import { CycleProgress } from "./cycle-progress";

type CycleDraft = { name: string; goal: string; startDate: string; endDate: string };

function jsonRequest(body: unknown) {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
/** How long it still takes, in the words people use. */
function timeLeft(cycle: CycleRecord) {
  const today = dateValue();
  if (cycle.status === "Upcoming") { const until = days(today, cycle.startDate); return until > 0 ? `Starts in ${counted(until, "day")}` : "Ready to start"; }
  if (cycle.status === "Completed") return "";
  const left = days(today, cycle.endDate);
  return left > 0 ? `${counted(left, "day")} left` : left === 0 ? "Ends today" : `${counted(-left, "day")} over`;
}

const cycleDraftOf = (cycle: Pick<CycleRecord, "name" | "goal" | "startDate" | "endDate">): CycleDraft => ({ name: cycle.name, goal: cycle.goal ?? "", startDate: cycle.startDate, endDate: cycle.endDate });

export function CycleDetailPage({ cycleId }: { cycleId: string }) {
  const [detail, setDetail] = useKnownState<CycleDetail | null>(`cycle:${cycleId}`, null);
  const { projects, milestones } = useIssueOptions();
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<CycleDraft>(() => detail ? cycleDraftOf(detail.cycle) : { name: "", goal: "", startDate: "", endDate: "" });
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [closeOpen, setCloseOpen] = useState(false);
  const [unfinishedAction, setUnfinishedAction] = useState<"carry" | "backlog">("carry");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [mutationMessage, setMutationMessage] = useState("");
  const [conflict, setConflict] = useState<{ current: CycleRecord; changes: Partial<CycleDraft>; conflicting: string[] } | null>(null);
  const draftInitializedFor = useRef<string | null>(detail ? cycleId : null);
  const draftVersion = useRef<number | null>(null);
  const draftActive = useRef(false);
  const draftBase = useRef<CycleDraft | null>(null);
  const openDraft = useRef(draft);
  useLayoutEffect(() => { openDraft.current = draft; }, [draft]);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const nextDetail = await requestJson<CycleDetail>(`/api/cycles/${encodeURIComponent(cycleId)}`);
      if (!draftActive.current) {
        draftVersion.current = nextDetail.cycle.version;
      }
      setDetail({
        ...nextDetail,
        cycle: {
          ...nextDetail.cycle,
          version: draftActive.current ? draftVersion.current ?? nextDetail.cycle.version : nextDetail.cycle.version,
        },
      });
      const latestDraft = cycleDraftOf(nextDetail.cycle);
      const next = draftInitializedFor.current !== cycleId || !draftActive.current || !draftBase.current
        ? { draft: latestDraft, base: latestDraft }
        : refreshUntouched(openDraft.current, draftBase.current, latestDraft);
      setDraft(next.draft);
      draftBase.current = next.base;
      if (draftInitializedFor.current !== cycleId) {
        draftInitializedFor.current = cycleId;
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "The cycle could not be loaded.");
    }
  }, [cycleId, setDetail]);
  const slow = useSlow(!detail && !loadError);

  useLiveUpdates(load);

  useEffect(() => { void load(); }, [load]);

  const cycle = detail?.cycle;
  const readOnly = cycle?.status === "Completed";
  const beforeClosing = useUnsaved(editing && !saving && !readOnly && Boolean(cycle) && JSON.stringify(draft) !== JSON.stringify(cycleDraftOf(cycle!)), "the cycle details");

  function markDraftChanged() {
    if (!draftActive.current) {
      draftVersion.current = cycle?.version ?? null;
      draftBase.current = cycle ? cycleDraftOf(cycle) : null;
      draftActive.current = true;
    }
  }

  /** Closes the question about both values. The form behind it keeps the change. */
  function leaveConflict() {
    setConflict(null);
    setActionError("Not saved yet. Your change is still here.");
  }
  /** The form is closed: from here on it shows what is saved. */
  function endEditing() {
    draftActive.current = false;
    draftBase.current = null;
    setEditing(false);
    // Together with the window, or its button is still switched off when the focus comes back to it.
    setSaving(false);
    setActionError("");
  }

  async function saveCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cycle || readOnly) return;
    // Compare with what this person started from, so a teammate's newer value is not sent back as an edit.
    const base = draftBase.current ?? cycleDraftOf(cycle);
    const fields: Partial<CycleDraft> = {};
    if (draft.name !== base.name) fields.name = draft.name;
    if (draft.goal !== base.goal) fields.goal = draft.goal;
    if (draft.startDate !== base.startDate) fields.startDate = draft.startDate;
    if (draft.endDate !== base.endDate) fields.endDate = draft.endDate;
    if (!Object.keys(fields).length) { endEditing(); return; }
    setSaving(true);
    setActionError("");
    try {
      await requestJson<CycleRecord>(`/api/cycles/${encodeURIComponent(cycle.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, ...(fields.goal === undefined ? {} : { goal: fields.goal || null }), version: draftVersion.current ?? cycle.version }),
      });
      endEditing();
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object" && "version" in cause.current) {
        const current = cause.current as CycleRecord;
        const conflicting = changedByBoth<CycleDraft>(fields, base, cycleDraftOf(current));
        setDetail((previous) => previous ? { ...previous, cycle: { ...previous.cycle, ...current, version: draftActive.current ? draftVersion.current ?? current.version : current.version } } : previous);
        if (!conflicting.length) {
          const safeFields = Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, field === "goal" ? value || null : value]));
          void requestJson<CycleRecord>(`/api/cycles/${encodeURIComponent(current.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...safeFields, version: current.version }) }).then(() => { endEditing(); void load(); }).catch((retryError) => setActionError(retryError instanceof Error ? retryError.message : "Cycle details could not be saved."));
        } else setConflict({ current, changes: fields as Partial<CycleDraft>, conflicting });
        setActionError("");
      } else setActionError(cause instanceof Error ? cause.message : "Cycle details could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function resolveCycleConflict(keepMine: boolean) {
    if (!conflict) return;
    const pending = conflict; setConflict(null);
    const changes: Record<string, string | null> = {};
    for (const [field, value] of Object.entries(pending.changes)) {
      if (!pending.conflicting.includes(field) || keepMine) changes[field] = (field === "goal" ? value || null : value) as string | null;
    }
    if (!Object.keys(changes).length) { endEditing(); draftVersion.current = pending.current.version; setDraft(cycleDraftOf(pending.current)); await load(); return; }
    setSaving(true); setActionError("");
    try {
      await requestJson<CycleRecord>(`/api/cycles/${encodeURIComponent(pending.current.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...changes, version: pending.current.version }) });
      endEditing(); await load();
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : "Cycle details could not be saved."); }
    finally { setSaving(false); }
  }

  async function startCycle() {
    if (!cycle || cycle.status !== "Upcoming") return;
    setSaving(true);
    setActionError("");
    try {
      await requestJson(`/api/cycles/${encodeURIComponent(cycle.id)}/start`, jsonRequest({ version: cycle.version }));
      setMutationMessage("Cycle started. Changes to the plan are recorded from now on.");
      await load();
    } catch (cause) {
      setActionError(cause instanceof ApiError && cause.status === 409
        ? "This cycle could not start because it changed or another cycle is already active. Reload to see the latest status."
        : cause instanceof Error ? cause.message : "The cycle could not be started.");
    } finally {
      setSaving(false);
    }
  }

  async function closeCycle() {
    if (!cycle || cycle.status !== "Active") return;
    setSaving(true);
    setActionError("");
    try {
      await requestJson(`/api/cycles/${encodeURIComponent(cycle.id)}/close`, jsonRequest({ version: cycle.version, unfinishedAction }));
      setCloseOpen(false);
      setMutationMessage(unfinishedAction === "carry" ? "Cycle closed; unfinished work was carried forward." : "Cycle closed; unfinished work returned to the backlog.");
      await load();
    } catch (cause) {
      setActionError(cause instanceof ApiError && cause.status === 409
        ? "This cycle changed or is no longer active. Reload to see the latest status."
        : cause instanceof Error ? cause.message : "The cycle could not be closed.");
    } finally {
      setSaving(false);
    }
  }

  async function removeIssueFromCycle(issue: IssueRecord) {
    if (!cycle || readOnly || saving) return;
    setSaving(true);
    setActionError("");
    try {
      await requestJson(`/api/cycles/${encodeURIComponent(cycle.id)}/issues`, {
        ...jsonRequest({ issues: [{ id: issue.id, version: issue.version }] }),
        method: "DELETE",
      });
      setMutationMessage(`${issue.identifier} returned to the backlog.`);
      await load();
    } catch (cause) {
      setActionError(cause instanceof ApiError && cause.status === 409
        ? "This issue changed or the cycle is no longer editable. Reload and try again."
        : cause instanceof Error ? cause.message : "The issue could not be removed.");
    } finally {
      setSaving(false);
    }
  }

  useRecordPlace(cycle?.name, "cycles", cycle?.name ?? (loadError ? "Cycle unavailable" : undefined));
  const names = useMemo(() => new Map([...projects, ...milestones].map((item) => [item.id, item.name])), [projects, milestones]);
  const setIssues = useCallback((next: IssueRecord[] | ((rows: IssueRecord[]) => IssueRecord[])) => {
    setDetail((current) => current && { ...current, issues: (typeof next === "function" ? next(current.issues) : next) as CycleIssue[] });
  }, [setDetail]);

  if (!detail || !cycle) return loadError ? <div className="grid gap-4"><Button asChild variant="ghost" className="w-fit"><PageLink href="/cycles"><ArrowLeft />Back to cycles</PageLink></Button><Problem title="Could not load cycle" retry={() => void load()}>{loadError}</Problem></div>
    : slow ? <ContentLoader label="Loading cycle" /> : null;

  const { stats } = detail;
  const left = timeLeft(cycle);
  const field = (name: keyof CycleDraft, value: string) => { markDraftChanged(); setDraft((current) => ({ ...current, [name]: value })); };
  const stopEditing = () => { if (!saving) beforeClosing(() => { endEditing(); setDraft(cycleDraftOf(cycle)); }); };
  const addButton = <Button type="button" variant={cycle.status === "Upcoming" && detail.issues.length ? "outline" : "default"} disabled={saving} onClick={() => { setMutationMessage(""); setAdding(true); }}><Plus />Add issues</Button>;

  return <div className="min-w-0">
    <PageHeading title={cycle.name} status={<StatusBadge>{cycle.status}</StatusBadge>} description={cycle.goal || (readOnly ? undefined : "No goal yet.")}>
      {readOnly ? <span className="quiet-cell text-sm">Completed cycles are read-only</span> : <Button type="button" variant="outline" disabled={saving} onClick={() => { setActionError(""); setMutationMessage(""); setEditing(true); }}><Pencil />Edit</Button>}
      {cycle.status === "Upcoming" && <Button type="button" variant={detail.issues.length ? "default" : "outline"} disabled={saving} onClick={() => void startCycle()}>Start cycle</Button>}
      {cycle.status === "Active" && <Button type="button" variant="outline" disabled={saving} onClick={() => { setActionError(""); setMutationMessage(""); setCloseOpen(true); }}>Close cycle</Button>}
    </PageHeading>
    <div className="record-page">
      {loadError && <Problem title="Could not refresh this cycle" retry={() => void load()}>{loadError}</Problem>}
      {actionError && !editing && !closeOpen && <Problem title="Action needs attention" label="Reload cycle" retry={() => { setActionError(""); void load(); }}>{actionError}</Problem>}
      {mutationMessage && <Alert role="status"><Check /><AlertDescription>{mutationMessage}</AlertDescription></Alert>}
      <RecordFacts label="Cycle summary">
        <Fact label="Progress" wide><ProgressLine done={stats.completed.issueCount} total={stats.scope.issueCount} /></Fact>
        <Fact label="Points left">{stats.remaining.estimatePoints}{stats.unestimatedIssueCount > 0 && <small>{counted(stats.unestimatedIssueCount, "issue")} without an estimate</small>}</Fact>
        <Fact label="Blocked">{stats.blocked.issueCount ? <StatusBadge tone="stopped">{counted(stats.blocked.issueCount, "issue")}</StatusBadge> : "None"}</Fact>
        <Fact label="Dates">{cycleRange(cycle)}{left && <small>{left}</small>}</Fact>
      </RecordFacts>
      <RecordTabs label="Cycle content" tabs={[
        { value: "issues", label: "Issues", count: detail.snapshot ? stats.scope.issueCount + detail.snapshot.closed.length : detail.issues.length, action: !readOnly && addButton,
          content: detail.snapshot ? <CycleSnapshot snapshot={detail.snapshot} /> : <RecordIssues label="Issues in this cycle" issues={detail.issues} setIssues={setIssues} reload={load} remove={{ label: "Return to backlog", run: (issue) => void removeIssueFromCycle(issue) }}
            facts={(issue) => [issue.projectId, issue.milestoneId].map((id) => id && names.get(id)).filter(Boolean).join(" · ")}
            empty={<EmptyState title="No issues in this cycle">Add work from the backlog, a project or another cycle.</EmptyState>} /> },
        { value: "progress", label: "Progress", content: <CycleProgress detail={detail} /> },
        { value: "changes", label: "Scope changes", count: detail.scopeChanges.length, content: <ScopeChanges changes={detail.scopeChanges} /> },
      ]} />
    </div>

    <AddIssues cycle={cycle} open={adding} onClose={() => setAdding(false)} onAdded={async (count) => { setMutationMessage(`${counted(count, "issue")} added.`); await load(); }} />
    {/* Escape pressed just as the question about both values appears can still arrive here. It means that question. */}
    <Dialog open={editing} onOpenChange={(open) => { if (!open) (conflict ? leaveConflict : stopEditing)(); }}>
      <DialogContent className="sm:max-w-xl" closeDisabled={saving}>
        <DialogHeader><DialogTitle>Edit cycle</DialogTitle><DialogDescription>Everyone in this workspace sees these details.</DialogDescription></DialogHeader>
        <form className="form-stack" onSubmit={(event) => void saveCycle(event)}>
          <div className="form-field"><Label htmlFor="cycle-detail-name">Name</Label><Input id="cycle-detail-name" required value={draft.name} maxLength={120} disabled={saving} onChange={(event) => field("name", event.target.value)} /></div>
          <div className="form-field"><Label htmlFor="cycle-detail-goal">Goal</Label><Textarea id="cycle-detail-goal" value={draft.goal} maxLength={4000} disabled={saving} onChange={(event) => field("goal", event.target.value)} placeholder="What should the team accomplish?" /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="form-field"><Label htmlFor="cycle-detail-start">Start date</Label><DatePicker id="cycle-detail-start" label="Start date" value={draft.startDate} disabled={saving} onChange={(startDate) => { markDraftChanged(); setDraft((current) => ({ ...current, startDate, endDate: startDate && current.startDate && current.endDate === addDays(current.startDate, 13) ? addDays(startDate, 13) : current.endDate })); }} /></div>
            <div className="form-field"><Label htmlFor="cycle-detail-end">End date</Label><DatePicker id="cycle-detail-end" label="End date" min={draft.startDate || undefined} value={draft.endDate} disabled={saving} onChange={(value) => field("endDate", value)} /></div>
          </div>
          {actionError && <Problem title="Not saved">{actionError}</Problem>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={stopEditing}>Cancel</Button><Button type="submit" disabled={saving || !draft.name.trim() || !draft.startDate || !draft.endDate || draft.startDate > draft.endDate}>{saving ? "Saving…" : "Save changes"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(conflict && conflict.conflicting.length)} onOpenChange={(open) => { if (!open) leaveConflict(); }}>
      <DialogContent><DialogHeader><DialogTitle>Someone else changed this</DialogTitle><DialogDescription>Compare the latest cycle values with yours, then keep your edits or take the latest values.</DialogDescription></DialogHeader>
        {conflict && <div className="grid max-h-72 gap-3 overflow-y-auto">{Object.entries(conflict.changes).map(([field, mine]) => <div key={field} className="grid gap-1 rounded-md border p-3 text-sm"><p className="font-medium">{field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}{conflict.conflicting.includes(field) ? " · changed by someone else" : " · safe to reapply"}</p><p><span className="text-muted-foreground">Your value: </span>{mine || "Empty"}</p><p><span className="text-muted-foreground">Latest value: </span>{String((conflict.current as unknown as Record<string, unknown>)[field] ?? "Empty")}</p></div>)}</div>}
        <DialogFooter><Button variant="outline" onClick={() => void resolveCycleConflict(false)}>Take the other values</Button><Button onClick={() => void resolveCycleConflict(true)}>Keep my changes</Button></DialogFooter></DialogContent>
    </Dialog>
    <Dialog open={closeOpen} onOpenChange={(open) => { if (!saving) setCloseOpen(open); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Close {cycle.name}?</DialogTitle><DialogDescription>The cycle becomes read-only. Completed and unfinished issues are saved in its snapshot. Choose where unfinished issues should go.</DialogDescription></DialogHeader>
        <div className="grid gap-2"><Label htmlFor="cycle-unfinished-action">Unfinished issues</Label><Choice id="cycle-unfinished-action" label="Unfinished issues" value={unfinishedAction} disabled={saving} onChange={(value) => setUnfinishedAction(value as "carry" | "backlog")} options={[{ value: "carry", label: "Carry into the next upcoming cycle (create one if needed)" }, { value: "backlog", label: "Return to the backlog" }]} /></div>
        {actionError && <Problem title="Could not close cycle">{actionError}</Problem>}
        <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => setCloseOpen(false)}>Cancel</Button><Button type="button" disabled={saving} onClick={() => void closeCycle()}>{saving ? "Closing…" : "Close cycle"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
