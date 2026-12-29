"use client";

import { PageLink } from "@/components/page-link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { DatePicker } from "@/components/date-field";
import { EmptyState, Problem, RecordsCard, SectionHeader, StatusBadge, useSlow } from "@/components/family";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { counted } from "@/components/issues/issue-list";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { addDays, cycleRange, dateValue, type CycleRecord } from "./cycle-api";

type CycleDraft = { name: string; goal: string; startDate: string; endDate: string };
const initialDraft = (cycles: CycleRecord[] = []): CycleDraft => {
  const latestEndDate = cycles.reduce((latest, cycle) => cycle.endDate > latest ? cycle.endDate : latest, "");
  const startDate = latestEndDate ? addDays(latestEndDate, 1) : dateValue();
  return { name: "", goal: "", startDate, endDate: addDays(startDate, 13) };
};
/** The one in progress first, then what comes next, then what is done, newest first. */
const inOrder = (cycles: CycleRecord[]) => [
  ...cycles.filter((cycle) => cycle.status === "Active"),
  ...cycles.filter((cycle) => cycle.status === "Upcoming").sort((a, b) => a.startDate.localeCompare(b.startDate)),
  ...cycles.filter((cycle) => cycle.status === "Completed").sort((a, b) => b.endDate.localeCompare(a.endDate)),
];

export function CyclesListPage() {
  const router = useRouter();
  const [cycles, setCycles, seen] = useKnownState<CycleRecord[]>("cycles", []);
  const [loadError, setLoadError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<CycleDraft>(initialDraft);
  const [start, setStart] = useState(draft);
  const beforeClosing = useUnsaved(createOpen && JSON.stringify(draft) !== JSON.stringify(start), "your new cycle");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const load = useCallback(async () => {
    try { setCycles((await requestJson<{ cycles: CycleRecord[] }>("/api/cycles")).cycles); setLoadError(""); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : "Cycles could not be loaded."); }
  }, [setCycles]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!seen && !loadError);

  async function createCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      const created = await requestJson<CycleRecord>("/api/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: draft.name.trim() || undefined, goal: draft.goal.trim() || null, startDate: draft.startDate, endDate: draft.endDate }),
      });
      setCreateOpen(false);
      setCycles((current) => [...current, created]);
      router.push(`/cycles/${encodeURIComponent(created.id)}`);
    } catch (cause) {
      setSaveError(cause instanceof ApiError && cause.status === 409
        ? "Those dates overlap another cycle. Choose a different date range."
        : cause instanceof Error ? cause.message : "The cycle could not be created.");
    } finally {
      setSaving(false);
    }
  }

  return <RecordsCard aria-busy={!seen && !loadError}>
    <SectionHeader title="Cycles" description="Plan work into focused, time-boxed cycles.">
      <Button type="button" disabled={!seen} onClick={() => { const next = initialDraft(cycles); setDraft(next); setStart(next); setSaveError(""); setCreateOpen(true); }}><Plus />New cycle</Button>
    </SectionHeader>
    <div className="records-notes">{loadError && <Problem title="Could not load cycles" retry={() => void load()}>{loadError}</Problem>}</div>
    {!seen ? slow && <ContentLoader label="Loading cycles" /> : cycles.length ? <>
      <Table aria-label="Cycles">
        <TableHeader><TableRow><TableHead>Cycle</TableHead><TableHead>Status</TableHead><TableHead>Start and end</TableHead></TableRow></TableHeader>
        <TableBody>{inOrder(cycles).map((cycle) => <TableRow key={cycle.id}>
          <TableCell><PageLink href={`/cycles/${encodeURIComponent(cycle.id)}`} className="record-link"><span><strong>{cycle.name}</strong><small>{cycle.goal || "No goal yet"}</small></span></PageLink></TableCell>
          <TableCell><StatusBadge>{cycle.status}</StatusBadge></TableCell>
          <TableCell className="quiet-cell">{cycleRange(cycle)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <div className="table-footer"><span>{counted(cycles.length, "cycle")}</span></div>
    </> : <EmptyState title="No cycles yet">Create a cycle to start planning your team’s work.</EmptyState>}

    <Dialog open={createOpen} onOpenChange={() => { if (!saving) beforeClosing(() => setCreateOpen(false)); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>New cycle</DialogTitle><DialogDescription>Choose a name and date range. The default length is two weeks; dates can be adjusted.</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void createCycle(event)} className="form-stack">
          <div className="form-field"><Label htmlFor="cycle-name">Name</Label><Input id="cycle-name" maxLength={120} placeholder="Cycle name (optional)" value={draft.name} disabled={saving} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
          <div className="form-field"><Label htmlFor="cycle-goal">Goal</Label><Textarea id="cycle-goal" maxLength={4000} value={draft.goal} disabled={saving} onChange={(event) => setDraft({ ...draft, goal: event.target.value })} placeholder="What should the team accomplish?" /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="form-field"><Label htmlFor="cycle-start">Start date</Label><DatePicker id="cycle-start" label="Start date" required value={draft.startDate} disabled={saving} onChange={(startDate) => setDraft((current) => ({ ...current, startDate, endDate: startDate && current.startDate && current.endDate === addDays(current.startDate, 13) ? addDays(startDate, 13) : current.endDate }))} /></div>
            <div className="form-field"><Label htmlFor="cycle-end">End date</Label><DatePicker id="cycle-end" label="End date" required min={draft.startDate || undefined} value={draft.endDate} disabled={saving} onChange={(endDate) => setDraft((current) => ({ ...current, endDate }))} /></div>
          </div>
          {saveError && <Problem title="Cycle not created">{saveError}</Problem>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => beforeClosing(() => setCreateOpen(false))}>Cancel</Button><Button type="submit" disabled={saving || !draft.startDate || !draft.endDate || draft.startDate > draft.endDate}>{saving ? "Creating…" : "Create cycle"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </RecordsCard>;
}
