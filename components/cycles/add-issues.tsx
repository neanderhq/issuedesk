"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { Choice, Problem, StatusBadge, useSlow } from "@/components/family";
import { ApiError, getIssues, requestJson, type IssueRecord } from "@/components/issues/issue-api";
import { counted } from "@/components/issues/issue-list";
import { useIssueOptions } from "@/components/issues/issue-options";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { CycleRecord } from "./cycle-api";

const most = 100;
const post = (path: string, body: unknown) => requestJson(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Picks issues for a cycle: from the backlog, a project or another cycle that is still open. */
export function AddIssues({ cycle, open, onClose, onAdded }: { cycle: CycleRecord; open: boolean; onClose: () => void; onAdded: (count: number) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  return <Dialog open={open} onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
    <DialogContent className="pick-dialog sm:max-w-xl" closeDisabled={saving}>
      <DialogHeader><DialogTitle>Add issues to {cycle.name}</DialogTitle><DialogDescription>An issue from another cycle moves here.</DialogDescription></DialogHeader>
      <PickIssues cycle={cycle} saving={saving} setSaving={setSaving} onClose={onClose} onAdded={onAdded} />
    </DialogContent>
  </Dialog>;
}

function PickIssues({ cycle, saving, setSaving, onClose, onAdded }: { cycle: CycleRecord; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void; onAdded: (count: number) => Promise<void> }) {
  const { projects, cycles } = useIssueOptions();
  const [from, setFrom] = useState("backlog");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ from: string; issues: IssueRecord[] } | null>(null);
  // Choices stay while another project is looked at.
  const [chosen, setChosen] = useState<Map<string, IssueRecord>>(new Map());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const waiting = found?.from !== from && !error;
  const slow = useSlow(waiting);
  const cycleNames = useMemo(() => new Map(cycles.map((item) => [item.id, item])), [cycles]);

  useEffect(() => {
    let active = true;
    void (from === "backlog" ? getIssues({}, "backlog") : getIssues({ projectId: from })).then(
      (issues) => { if (active) { setFound({ from, issues }); setError(""); } },
      (cause) => { if (active) setError(cause instanceof Error ? cause.message : "Issues could not be loaded."); },
    );
    return () => { active = false; };
  }, [from, attempt]);

  // What a completed cycle holds stays there.
  const free = (found?.issues ?? []).filter((issue) => !issue.archivedAt && issue.cycleId !== cycle.id && !(issue.cycleId && cycleNames.get(issue.cycleId)?.status === "Completed"));
  const words = query.trim().toLowerCase();
  const shown = free.filter((issue) => `${issue.identifier} ${issue.title}`.toLowerCase().includes(words));
  const all = shown.length > 0 && shown.every((issue) => chosen.has(issue.id));
  const choose = (issues: IssueRecord[], on: boolean) => setChosen((current) => { const next = new Map(current); for (const issue of issues) { if (on) next.set(issue.id, issue); else next.delete(issue.id); } return next; });

  async function add() {
    setSaving(true);
    setError("");
    const groups = Map.groupBy(chosen.values(), (issue) => issue.cycleId);
    let added = 0;
    try {
      for (const [source, issues] of groups) {
        const picked = issues.map(({ id, version }) => ({ id, version }));
        if (source) await post(`/api/cycles/${encodeURIComponent(source)}/move`, { targetCycleId: cycle.id, issues: picked });
        else await post(`/api/cycles/${encodeURIComponent(cycle.id)}/issues`, { issues: picked });
        added += picked.length;
        choose(issues, false);
      }
      await onAdded(added);
      onClose();
    } catch (cause) {
      const reason = cause instanceof ApiError && cause.status === 409 ? "Someone else changed one of these issues. The list is up to date now, so choose again." : cause instanceof Error ? cause.message : "The issues could not be added.";
      if (cause instanceof ApiError && cause.status === 409) setChosen(new Map());
      if (added) await onAdded(added);
      setAttempt((count) => count + 1);
      setError(added ? `${counted(added, "issue")} added, the others were not. ${reason}` : reason);
    } finally { setSaving(false); }
  }

  return <>
    <div className="pick-tools">
      <div className="search-input"><Search aria-hidden="true" /><Input aria-label="Search issues to add" placeholder="Search issues…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <Choice label="Where to add from" value={from} disabled={saving} onChange={(next) => { setError(""); setFrom(next); }} options={[{ value: "backlog", label: "Backlog" }, ...projects.map((project) => ({ value: project.id, label: `${project.name}${project.archivedAt ? " (archived)" : ""}` }))]} />
    </div>
    {error && <Problem title="Not added" retry={found?.from === from ? undefined : () => { setError(""); setAttempt((count) => count + 1); }}>{error}</Problem>}
    {waiting ? <div className="pick-list pick-waiting">{slow && <ContentLoader size="small" label="Loading issues to add" />}</div> : shown.length ? <div className="pick-list">
      <label className="pick-row pick-all"><Checkbox checked={all ? true : shown.some((issue) => chosen.has(issue.id)) ? "indeterminate" : false} disabled={saving} onCheckedChange={(on) => choose(shown, on === true)} />{all ? "Deselect" : "Select"} {words ? "matches" : "all"}<small>{shown.length}</small></label>
      <ul aria-label="Issues to add">{shown.map((issue) => <li key={issue.id}><label className="pick-row">
        <Checkbox checked={chosen.has(issue.id)} disabled={saving} onCheckedChange={(on) => choose([issue], on === true)} aria-label={`Select ${issue.identifier}`} />
        <span><span>{issue.title}</span><small>{issue.identifier}{issue.cycleId && ` · In ${cycleNames.get(issue.cycleId)?.name ?? "another cycle"}`}{issue.estimate !== null && ` · ${counted(issue.estimate, "point")}`}</small></span>
        <StatusBadge>{issue.status}</StatusBadge>
      </label></li>)}</ul>
    </div> : !error && <p className="pick-list pick-waiting">{words ? "No issues match this search." : from === "backlog" ? "The backlog is empty. Choose a project above." : "Every open issue of this project is in this cycle already."}</p>}
    <DialogFooter className="items-center">
      {chosen.size > most && <p role="alert" className="mr-auto text-sm text-destructive">Add {most} issues or fewer at once.</p>}
      <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button type="button" disabled={saving || !chosen.size || chosen.size > most} onClick={() => void add()}>{saving ? "Adding…" : chosen.size ? `Add ${counted(chosen.size, "issue")}` : "Add issues"}</Button>
    </DialogFooter>
  </>;
}
