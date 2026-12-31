"use client";

import { PageLink } from "@/components/page-link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { Confirm, Problem, SettingsCard, useSlow } from "@/components/family";
import { ApiError, requestJson, type IssueLabelOption } from "@/components/issues/issue-api";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useViewer } from "@/components/workspace-context";
import { labelColors, nextLabelColor } from "@/lib/label-colors";
import { LabelDot } from "./label-chip";

type LabelUse = IssueLabelOption & { issueCount: number; archivedIssueCount: number; templateCount: number; viewCount: number };
type Draft = { name: string; color: string };

const jsonRequest = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
const listed = (parts: string[]) => parts.join(" and ");

/** What goes with a label when it is deleted. */
function goesWith(label: LabelUse) {
  const all = label.issueCount + label.archivedIssueCount;
  const issues = all
    ? `${counted(all, "issue")}${label.archivedIssueCount ? ` (${label.archivedIssueCount} archived)` : ""} ${all === 1 ? "loses" : "lose"} this label. The ${all === 1 ? "issue itself stays" : "issues themselves stay"}.`
    : "No issue uses this label.";
  const others = [...(label.templateCount ? [counted(label.templateCount, "issue template")] : []), ...(label.viewCount ? [counted(label.viewCount, "saved view")] : [])];
  return `${issues}${others.length ? ` ${listed(others)} ${label.templateCount + label.viewCount === 1 ? "uses" : "use"} it too and will need another label.` : ""} This can’t be undone.`;
}

function ColorChoice({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const known = labelColors.some((color) => color.value === value.toLowerCase());
  return <fieldset className="grid gap-2">
    <legend className="mb-2 text-sm font-medium">Color</legend>
    <div className="flex flex-wrap gap-2">{[...labelColors, ...(known ? [] : [{ name: "Current color", value }])].map((color) => <label key={color.value} title={color.name}
      className="relative grid size-9 cursor-pointer place-items-center rounded-lg border has-checked:border-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring max-md:size-11">
      <input type="radio" name="label-color" className="absolute inset-0 cursor-pointer opacity-0" aria-label={color.name} checked={value.toLowerCase() === color.value.toLowerCase()} onChange={() => onChange(color.value)} />
      <LabelDot color={color.value} className="size-4" />
    </label>)}</div>
  </fieldset>;
}

export function LabelSettings() {
  const { role } = useViewer();
  const [labels, setLabels] = useKnownState<LabelUse[] | null>("labels", null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LabelUse | null>(null);
  const [draft, setDraft] = useState<Draft>({ name: "", color: labelColors[0].value });
  const [base, setBase] = useState<Draft>(draft);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [removing, setRemoving] = useState<LabelUse | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const beforeClosing = useUnsaved(open && !saving && (draft.name !== base.name || draft.color !== base.color), "the label");

  const load = useCallback(async () => {
    try { setLabels((await requestJson<{ labels: LabelUse[] }>("/api/labels")).labels); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Labels could not be loaded."); }
  }, [setLabels]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!labels && !error);

  function begin(label: LabelUse | null, button: HTMLElement) {
    const next = label ? { name: label.name, color: label.color } : { name: "", color: nextLabelColor(labels ?? []) };
    opener.current = button;
    setEditing(label); setDraft(next); setBase(next); setFormError(""); setNotice(""); setOpen(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setFormError("");
    const name = draft.name.trim();
    try {
      if (editing) await requestJson(`/api/labels/${encodeURIComponent(editing.id)}`, jsonRequest("PATCH", {
        ...(name === base.name ? {} : { name }), ...(draft.color === base.color ? {} : { color: draft.color }), from: base,
      }));
      else await requestJson("/api/labels", jsonRequest("POST", { name, color: draft.color }));
      setOpen(false);
      setNotice(editing ? `“${name}” was saved.` : `“${name}” was created.`);
      await load();
    } catch (cause) {
      const saved = editing && cause instanceof ApiError && cause.status === 409 ? cause.current as Draft | undefined : undefined;
      if (saved) {
        // Fields this person left alone take the newer value. Saving again replaces the rest.
        setDraft({ name: draft.name === base.name ? saved.name : draft.name, color: draft.color === base.color ? saved.color : draft.color });
        setBase({ name: saved.name, color: saved.color });
        setFormError(saved.name === base.name ? "Someone else changed the color. Save again to use yours." : `Someone else renamed this label to “${saved.name}”. Save again to use your changes.`);
      } else setFormError(cause instanceof Error ? cause.message : "The label could not be saved.");
    } finally { setSaving(false); }
  }

  async function remove() {
    if (!removing) return;
    setSaving(true); setError("");
    try {
      await requestJson(`/api/labels/${encodeURIComponent(removing.id)}`, jsonRequest("DELETE", {}));
      setNotice(`“${removing.name}” was deleted.`);
      setRemoving(null);
      await load();
    } catch (cause) { setRemoving(null); await load(); setError(cause instanceof Error ? cause.message : "The label could not be deleted."); }
    finally { setSaving(false); }
  }

  const create = (event: MouseEvent<HTMLButtonElement>) => begin(null, event.currentTarget);
  return <div className="settings-cards">
    {error && <Problem title="Labels need attention" retry={() => void load()}>{error}</Problem>}
    <SettingsCard title="All labels" description={role === "Admin" ? "Everyone can add a label, here or while choosing one for an issue." : "You can add labels. An Admin can change or delete them."}
      actions={labels && <Button type="button" onClick={create}><Plus />New label</Button>}>
      <div role="status">{notice && <p className="settings-card-empty">{notice}</p>}</div>
      {!labels ? slow && <div className="settings-card-body"><ContentLoader size="small" label="Loading labels" /></div>
        : !labels.length ? <p className="settings-card-empty">No labels yet. Create one for each kind of work, such as Bug or Design.</p>
        : <Table aria-label="Labels" className="people-table"><TableHeader><TableRow><TableHead>Label</TableHead><TableHead>Used by</TableHead>{role === "Admin" && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
          <TableBody>{labels.map((label) => <TableRow key={label.id}>
            <TableCell><div className="team-person"><LabelDot color={label.color} className="size-3" /><div><strong>{label.name}</strong></div></div></TableCell>
            <TableCell className="quiet-cell">{label.issueCount ? <PageLink href={`/list?labelId=${encodeURIComponent(label.id)}`} className="hover:text-foreground hover:underline" aria-label={`${counted(label.issueCount, "issue")} with ${label.name}`}>{counted(label.issueCount, "issue")}</PageLink> : "0 issues"}</TableCell>
            {role === "Admin" && <TableCell className="row-actions"><Button variant="outline" aria-label={`Edit ${label.name}`} onClick={(event) => begin(label, event.currentTarget)}>Edit</Button> <Button variant="ghost" size="icon" className="danger-action" data-hint="Delete" aria-label={`Delete ${label.name}`} onClick={() => { setNotice(""); setRemoving(label); }}><Trash2 /></Button></TableCell>}
          </TableRow>)}</TableBody></Table>}
    </SettingsCard>

    <Dialog open={open} onOpenChange={() => { if (!saving) beforeClosing(() => setOpen(false)); }}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); }}>
        <DialogHeader><DialogTitle>{editing ? "Edit label" : "New label"}</DialogTitle><DialogDescription>{editing ? "The change shows on every issue with this label." : "Everyone in the workspace can use it."}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="form-stack">
          <div className="form-field"><Label htmlFor="label-name">Name</Label><Input id="label-name" autoFocus required maxLength={80} value={draft.name} aria-invalid={Boolean(formError)} aria-describedby={formError ? "label-error" : undefined} onChange={(event) => { setDraft({ ...draft, name: event.target.value }); setFormError(""); }} /></div>
          <ColorChoice value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
          {formError && <p id="label-error" role="alert" className="text-sm text-destructive">{formError}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => beforeClosing(() => setOpen(false))}>Cancel</Button><Button type="submit" disabled={saving || !draft.name.trim()}>{saving ? "Saving…" : editing ? "Save label" : "Create label"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Confirm open={Boolean(removing)} title={`Delete “${removing?.name}”?`} action="Delete label" busy={saving} onConfirm={() => void remove()} onClose={() => setRemoving(null)}>{removing ? goesWith(removing) : ""}</Confirm>
  </div>;
}
