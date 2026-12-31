"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { Choice, Confirm, Problem, SettingsCard, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { LabelPicker } from "@/components/labels/label-picker";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useViewer } from "@/components/workspace-context";
import { useIssueOptions } from "@/components/issues/issue-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormattedText } from "@/components/text/formatted-text";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { ApiError, issuePriorities, requestJson } from "@/components/issues/issue-api";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { changedByBoth, refreshUntouched } from "@/lib/open-draft";
import type { IssueTemplate } from "./types";
import { useUnsaved } from "@/components/session/unsaved";
const blank = () => ({ name: "", title: "", description: "", priority: "No priority" as IssueTemplate["priority"], projectId: "", labelIds: [] as string[] });
type TemplateDraft = ReturnType<typeof blank>;
const draftOf = (row: IssueTemplate): TemplateDraft => ({ name: row.name, title: row.title, description: row.description, priority: row.priority, projectId: row.projectId ?? "", labelIds: row.labelIds });
const fieldNames: Record<keyof TemplateDraft, string> = { name: "Template name", title: "Issue title", description: "Description prompts", priority: "Default priority", projectId: "Default project", labelIds: "Default labels" };
export function TemplateLibrary() {
  const { role } = useViewer();
  const { projects, labels } = useIssueOptions();
  const opener = useRef<HTMLButtonElement|null>(null);
  const [rows, setRows, seen] = useKnownState<IssueTemplate[]>("templates", []);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<IssueTemplate | null>(null); const [draft, setDraft] = useState(blank);
  const [saving, setSaving] = useState(false); const [formError, setFormError] = useState(""); const [conflict, setConflict] = useState<{ current: IssueTemplate; fields: Array<keyof TemplateDraft> } | null>(null); const [removing, setRemoving] = useState<IssueTemplate | null>(null);
  const textProblem = useTextProblem(draft.description);
  const base = useRef<TemplateDraft>(draft);
  const beforeClosing = useUnsaved(open && JSON.stringify(draft) !== JSON.stringify(base.current), "the template");
  const form = useRef({ draft, editingId: "" });
  useLayoutEffect(() => { form.current = { draft, editingId: open && editing ? editing.id : "" }; }, [draft, editing, open]);
  const load = useCallback(async () => {
    try { const t = await requestJson<{ templates: IssueTemplate[] }>("/api/issue-templates"); setRows(t.templates);
      const latest = t.templates.find((row) => row.id === form.current.editingId);
      if (latest) { const next = refreshUntouched(form.current.draft, base.current, draftOf(latest)); base.current = next.base; setDraft(next.draft); }
      setError(""); }
    catch(cause){setError(cause instanceof Error?cause.message:"Templates could not be loaded.");}
  }, [setRows]);
  useEffect(()=>{void load();},[load]);useLiveUpdates(load);
  const slow = useSlow(!seen && !error);
  function begin(row?:IssueTemplate,button?:HTMLButtonElement){opener.current=button??null;setEditing(row??null);base.current=row?draftOf(row):blank();setDraft(base.current);setFormError("");setConflict(null);setOpen(true);}
  const send = (values: TemplateDraft, version?: number) => requestJson(editing ? `/api/issue-templates/${editing.id}` : "/api/issue-templates", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, projectId: values.projectId || null, ...(editing ? { version } : {}) }) });
  async function save(event:FormEvent){event.preventDefault();setSaving(true);setFormError("");try{
    try { await send(draft, editing?.version); }
    catch (cause) {
      const current = cause instanceof ApiError && cause.status === 409 ? cause.current as IssueTemplate | undefined : undefined;
      if (!editing || !current?.version) throw cause;
      const mine = Object.fromEntries(Object.entries(draft).filter(([key, value]) => !Object.is(value, base.current[key as keyof TemplateDraft]))) as Partial<TemplateDraft>;
      const fields = changedByBoth(mine, base.current, draftOf(current));
      const next = refreshUntouched(draft, base.current, draftOf(current));
      base.current = next.base; setDraft(next.draft);
      if (fields.length) { setConflict({ current, fields }); throw cause; }
      await send(next.draft, current.version);
    }
    setOpen(false);setNotice(editing?"Template saved. Existing issues keep their values.":"Template created. Apply it when creating an issue.");await load();
  }catch(cause){setFormError(cause instanceof Error?cause.message:"Template could not be saved.");}finally{setSaving(false);}}
  const shown = (row: IssueTemplate, field: keyof TemplateDraft) => field === "projectId" ? projects.find((project) => project.id === row.projectId)?.name
    : field === "labelIds" ? row.labelIds.map((id) => labels.find((label) => label.id === id)?.name).filter(Boolean).join(", ") : row[field];
  async function remove(){if(!removing)return;setSaving(true);try{await requestJson(`/api/issue-templates/${removing.id}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:removing.version})});setRemoving(null);setNotice("Template deleted. Existing issues and applied drafts are unchanged.");await load();}catch(cause){setRemoving(null);await load();setError(cause instanceof Error?cause.message:"Template could not be deleted.");}finally{setSaving(false);}}
  const defaults = (row: IssueTemplate) => [shown(row, "projectId"), shown(row, "labelIds")].filter(Boolean).join(" · ") || "None";
  return <div className="settings-cards">
    {error && <Problem title="Templates need attention" retry={() => void load()}>{error}</Problem>}
    <SettingsCard title="Templates" description={role === "Admin" ? "Apply one from New issue. Every value can be edited before creating." : "Apply one from New issue. An Admin can create and change them."}
      actions={role === "Admin" && <Button onClick={(event) => begin(undefined, event.currentTarget)}><Plus />New template</Button>}>
      {notice && <p role="status" className="settings-card-empty">{notice}</p>}
      {!seen ? slow && <div className="settings-card-body"><ContentLoader size="small" label="Loading templates" /></div> : !rows.length ? <p className="settings-card-empty">No issue templates yet. {role === "Admin" ? "Create one with prompts and default values." : "Once an Admin has created one, you can apply it from New issue."}</p>
        : <Table aria-label="Issue templates" className="people-table"><TableHeader><TableRow><TableHead>Template</TableHead><TableHead>Priority</TableHead><TableHead>Project and labels</TableHead>{role === "Admin" && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
          <TableBody>{rows.map((row) => <TableRow key={row.id}>
            <TableCell><div className="team-person"><div><strong>{row.name}</strong><span className="line-clamp-1">{row.title || "Blank issue title"}</span></div></div>{row.defaultsError && <p className="mt-1 text-xs text-destructive">{row.defaultsError}</p>}</TableCell>
            <TableCell className="quiet-cell">{row.priority}</TableCell>
            <TableCell className="text-muted-foreground">{defaults(row)}</TableCell>
            {role === "Admin" && <TableCell className="row-actions"><Button variant="outline" onClick={(event) => begin(row, event.currentTarget)} aria-label={`Edit ${row.name}`}>Edit</Button> <Button variant="ghost" size="icon" className="danger-action" data-hint="Delete" onClick={() => setRemoving(row)} aria-label={`Delete ${row.name}`}><Trash2 /></Button></TableCell>}
          </TableRow>)}</TableBody></Table>}
    </SettingsCard>
    <Dialog open={open} onOpenChange={()=>{if(!saving)beforeClosing(()=>setOpen(false));}}><DialogContent onCloseAutoFocus={event=>{event.preventDefault();opener.current?.focus();}}><DialogHeader><DialogTitle>{editing?"Edit template":"New template"}</DialogTitle><DialogDescription>Defaults are copied into a new draft. Existing issues stay independent.</DialogDescription></DialogHeader><form onSubmit={save} className="form-stack">
      <div className="form-field"><Label htmlFor="template-name">Template name</Label><Input id="template-name" autoFocus required maxLength={120} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></div>
      <div className="form-field"><Label htmlFor="template-title">Issue title</Label><Input id="template-title" maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></div>
      <div className="form-field"><TextEditor id="template-description" title="Description prompts" label="Description prompts" value={draft.description} disabled={saving} onChange={(description) => setDraft((current) => ({ ...current, description }))} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-field"><Label htmlFor="template-priority">Default priority</Label><Choice id="template-priority" label="Default priority" value={draft.priority} onChange={(priority) => setDraft({ ...draft, priority: priority as IssueTemplate["priority"] })} options={issuePriorities.map((value) => ({ value, label: value }))} /></div>
        <div className="form-field"><Label htmlFor="template-project">Default project</Label><Choice id="template-project" label="Default project" value={draft.projectId || "none"} onChange={(projectId) => setDraft({ ...draft, projectId: projectId === "none" ? "" : projectId })} options={[{ value: "none", label: "No project" }, ...projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name })), ...(draft.projectId && !projects.some((project) => project.id === draft.projectId && !project.archivedAt) ? [{ value: draft.projectId, label: "Unavailable project — choose another" }] : [])]} /></div>
      </div>
      <fieldset className="grid min-w-0 gap-2"><legend className="mb-2 text-sm font-medium">Default labels</legend><LabelPicker labels={labels} selected={draft.labelIds} inDialog onChange={(labelIds) => setDraft((current) => ({ ...current, labelIds }))} />{draft.labelIds.some((id) => !labels.some((label) => label.id === id)) && <Button type="button" variant="outline" className="w-fit" onClick={() => setDraft({ ...draft, labelIds: draft.labelIds.filter((id) => labels.some((label) => label.id === id)) })}>Remove unavailable labels</Button>}</fieldset>
      {formError&&<p role="alert" className="text-sm text-destructive">{formError}</p>}{conflict&&<div className="grid gap-1 rounded-md border p-3 text-sm">{conflict.fields.map(field=>field==="description"&&conflict.current.description?<div key={field}><p className="text-muted-foreground">Latest {fieldNames[field].toLowerCase()}:</p><FormattedText value={conflict.current.description}/></div>:<p key={field} className="whitespace-pre-wrap break-words"><span className="text-muted-foreground">Latest {fieldNames[field].toLowerCase()}: </span>{shown(conflict.current,field)||"Empty"}</p>)}</div>}{conflict&&<Button type="button" variant="outline" onClick={()=>{if(editing)setEditing({...editing,version:conflict.current.version});const latest=draftOf(conflict.current);for(const field of conflict.fields)base.current={...base.current,[field]:latest[field]};setConflict(null);setFormError("Your draft is kept. Save again to replace the latest template.");}}>Keep my draft and use latest version</Button>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" disabled={saving} onClick={()=>beforeClosing(()=>setOpen(false))}>Cancel</Button><Button type="submit" disabled={saving||conflict!==null||Boolean(textProblem)}>{saving?"Saving…":"Save template"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
    <Confirm open={Boolean(removing)} title="Delete template?" action="Delete template" busy={saving} onConfirm={() => void remove()} onClose={() => setRemoving(null)}>{`“${removing?.name}” will no longer be available. Existing issues and already applied drafts stay unchanged.`}</Confirm>
  </div>;
}
