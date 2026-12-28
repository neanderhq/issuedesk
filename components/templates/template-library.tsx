"use client";
import { NativeSelect, ControlLabel } from "@/components/ui/native-controls";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Plus, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { ApiError, issuePriorities, requestJson, type IssueLabelOption, type IssueProject } from "@/components/issues/issue-api";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { changedByBoth, refreshUntouched } from "@/lib/open-draft";
import type { IssueTemplate } from "./types";
import { useUnsaved } from "@/components/session/unsaved";
const blank = () => ({ name: "", title: "", description: "", priority: "No priority" as IssueTemplate["priority"], projectId: "", labelIds: [] as string[] });
type TemplateDraft = ReturnType<typeof blank>;
const draftOf = (row: IssueTemplate): TemplateDraft => ({ name: row.name, title: row.title, description: row.description, priority: row.priority, projectId: row.projectId ?? "", labelIds: row.labelIds });
const fieldNames: Record<keyof TemplateDraft, string> = { name: "Template name", title: "Issue title", description: "Description prompts", priority: "Default priority", projectId: "Default project", labelIds: "Default labels" };
export function TemplateLibrary({ role }: { role: "Admin" | "Member" }) {
  const opener = useRef<HTMLButtonElement|null>(null);
  const [rows, setRows] = useState<IssueTemplate[]>([]); const [projects, setProjects] = useState<IssueProject[]>([]); const [labels, setLabels] = useState<IssueLabelOption[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<IssueTemplate | null>(null); const [draft, setDraft] = useState(blank);
  const [saving, setSaving] = useState(false); const [formError, setFormError] = useState(""); const [conflict, setConflict] = useState<{ current: IssueTemplate; fields: Array<keyof TemplateDraft> } | null>(null); const [removing, setRemoving] = useState<IssueTemplate | null>(null);
  const base = useRef<TemplateDraft>(draft);
  const beforeClosing = useUnsaved(open && JSON.stringify(draft) !== JSON.stringify(base.current), "the template");
  const form = useRef({ draft, editingId: "" });
  useLayoutEffect(() => { form.current = { draft, editingId: open && editing ? editing.id : "" }; }, [draft, editing, open]);
  const load = useCallback(async () => {
    try { const [t,p,l] = await Promise.all([requestJson<{templates:IssueTemplate[]}>("/api/issue-templates"),requestJson<{projects:IssueProject[]}>("/api/projects"),requestJson<{labels:IssueLabelOption[]}>("/api/labels")]); setRows(t.templates);
      const latest = t.templates.find((row) => row.id === form.current.editingId);
      if (latest) { const next = refreshUntouched(form.current.draft, base.current, draftOf(latest)); base.current = next.base; setDraft(next.draft); }
      setProjects(p.projects);setLabels(l.labels);setError(""); }
    catch(cause){setError(cause instanceof Error?cause.message:"Templates could not be loaded.");}finally{setLoading(false);}
  }, []);
  useEffect(()=>{void load();},[load]);useLiveUpdates(load);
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
  return <main className="mx-auto grid w-full min-w-0 max-w-5xl gap-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Issue templates</h1><p className="mt-1 text-sm text-muted-foreground">Reusable starting points for clear, consistent issues.</p></div>{role==="Admin"&&<Button onClick={event=>begin(undefined,event.currentTarget)}><Plus/>New template</Button>}</header>
    {error&&<Alert variant="destructive"><AlertTitle>Templates need attention</AlertTitle><AlertDescription>{error}<Button variant="outline" size="sm" onClick={()=>void load()}>Try again</Button></AlertDescription></Alert>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {loading?<p role="status">Loading templates…</p>:rows.length===0?<Card><CardContent className="grid justify-items-start gap-3 py-8"><FileText className="text-muted-foreground"/><h2 className="font-medium">No issue templates yet</h2><p className="text-sm text-muted-foreground">{role==="Admin"?"Create a template with prompts and default properties. Teammates can apply it from New issue.":"An Admin can create templates. Once available, apply one from New issue."}</p></CardContent></Card>:<div className="grid min-w-0 gap-3 sm:grid-cols-2">{rows.map(row=><Card key={row.id} className="min-w-0"><CardHeader><CardTitle className="break-words">{row.name}</CardTitle></CardHeader><CardContent className="grid gap-3"><p className="break-words text-sm text-muted-foreground">{row.title||"Blank issue title"} · {row.priority}</p>{row.defaultsError&&<p className="text-sm text-destructive">{row.defaultsError}</p>}<p className="text-sm">Apply from <strong>New issue</strong>. You can edit all values before creating.</p>{role==="Admin"&&<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={event=>begin(row,event.currentTarget)} aria-label={`Edit ${row.name}`}>Edit</Button><Button variant="ghost" onClick={()=>setRemoving(row)} aria-label={`Delete ${row.name}`}>Delete</Button></div>}</CardContent></Card>)}</div>}
    <Dialog open={open} onOpenChange={()=>{if(!saving)beforeClosing(()=>setOpen(false));}}><DialogContent onCloseAutoFocus={event=>{event.preventDefault();opener.current?.focus();}} className="max-h-[calc(100dvh-2rem)] overflow-y-auto"><DialogHeader><DialogTitle>{editing?"Edit template":"New template"}</DialogTitle><DialogDescription>Defaults are copied into a new draft. Existing issues stay independent.</DialogDescription></DialogHeader><form onSubmit={save} className="grid min-w-0 gap-4">
      <div className="grid gap-2"><Label htmlFor="template-name">Template name</Label><Input id="template-name" autoFocus required maxLength={120} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></div>
      <div className="grid gap-2"><Label htmlFor="template-title">Issue title</Label><Input id="template-title" maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></div>
      <div className="grid gap-2"><Label htmlFor="template-description">Description prompts</Label><Textarea id="template-description" rows={6} maxLength={20000} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor="template-priority">Default priority</Label><NativeSelect id="template-priority" className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring" value={draft.priority} onChange={e=>setDraft({...draft,priority:e.target.value as IssueTemplate["priority"]})}>{issuePriorities.map(p=><option key={p}>{p}</option>)}</NativeSelect></div><div className="grid gap-2"><Label htmlFor="template-project">Default project</Label><NativeSelect id="template-project" className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring" value={draft.projectId} onChange={e=>setDraft({...draft,projectId:e.target.value})}><option value="">No project</option>{projects.filter(p=>!p.archivedAt).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}{draft.projectId&&!projects.some(p=>p.id===draft.projectId&&!p.archivedAt)&&<option value={draft.projectId}>Unavailable project — choose another</option>}</NativeSelect></div></div>
      <fieldset className="grid gap-2"><legend className="text-sm font-medium">Default labels</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{labels.map(l=><ControlLabel key={l.id} className="flex min-w-0 items-center gap-2 text-sm"><input type="checkbox" checked={draft.labelIds.includes(l.id)} onChange={e=>setDraft({...draft,labelIds:e.target.checked?[...draft.labelIds,l.id]:draft.labelIds.filter(id=>id!==l.id)})}/><span className="break-words">{l.name}</span></ControlLabel>)}</div>{draft.labelIds.some(id=>!labels.some(l=>l.id===id))&&<Button type="button" variant="outline" size="sm" onClick={()=>setDraft({...draft,labelIds:draft.labelIds.filter(id=>labels.some(l=>l.id===id))})}>Remove unavailable labels</Button>}</fieldset>
      {formError&&<p role="alert" className="text-sm text-destructive">{formError}</p>}{conflict&&<div className="grid gap-1 rounded-md border p-3 text-sm">{conflict.fields.map(field=><p key={field} className="whitespace-pre-wrap break-words"><span className="text-muted-foreground">Latest {fieldNames[field].toLowerCase()}: </span>{shown(conflict.current,field)||"Empty"}</p>)}</div>}{conflict&&<Button type="button" variant="outline" onClick={()=>{if(editing)setEditing({...editing,version:conflict.current.version});const latest=draftOf(conflict.current);for(const field of conflict.fields)base.current={...base.current,[field]:latest[field]};setConflict(null);setFormError("Your draft is kept. Save again to replace the latest template.");}}>Keep my draft and use latest version</Button>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" disabled={saving} onClick={()=>beforeClosing(()=>setOpen(false))}>Cancel</Button><Button type="submit" disabled={saving||conflict!==null}>{saving?"Saving…":"Save template"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
    <Dialog open={!!removing} onOpenChange={next=>{if(!next&&!saving)setRemoving(null);}}><DialogContent><DialogHeader><DialogTitle>Delete template?</DialogTitle><DialogDescription>“{removing?.name}” will no longer be available. Existing issues and already applied drafts stay unchanged.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={()=>setRemoving(null)} disabled={saving}>Cancel</Button><Button variant="destructive" onClick={()=>void remove()} disabled={saving}>Delete template</Button></DialogFooter></DialogContent></Dialog>
  </main>;
}
