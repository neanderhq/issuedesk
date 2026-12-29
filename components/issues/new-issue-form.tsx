"use client";

import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/date-field";
import { LabelPicker } from "@/components/labels/label-picker";
import { Choice } from "@/components/family";
import { addedPicture, sendPicture, settlePictures } from "@/components/text/pictures";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { picturesIn } from "@/lib/markdown";
import { requestJson, createIssue, getIssues, issuePriorities, issueStatuses, type CreatedIssue, type IssuePriority, type IssueRecord, type IssueStatus } from "./issue-api";

import type { IssueTemplate } from "@/components/templates/types";
import { useIssueOptions } from "./issue-options";
import { memberOptions } from "./issue-table";

const initialForm = () => ({
  title: "",
  description: "",
  status: "Backlog" as IssueStatus,
  priority: "No priority" as IssuePriority,
  assigneeId: "none",
  dueDate: "",
  estimate: "",
  projectId: "none",
  milestoneId: "none",
  parentIssueId: "none",
  labelIds: [] as string[],
});

export type NewIssueDraft = ReturnType<typeof initialForm>;
export const emptyIssue = initialForm;

/** The form in the drawer. The draft belongs to the shell, so it is still there when the drawer opens again. */
export function NewIssueForm({ form, setForm, onCreated, onClose, onBusy }: {
  form: NewIssueDraft; setForm: Dispatch<SetStateAction<NewIssueDraft>>; /** `open`: a picture is missing, so the person should see the issue. */ onCreated: (issue: CreatedIssue, open: boolean) => void; onClose: () => void; onBusy: (busy: boolean) => void;
}) {
  const { members, projects, milestones, labels } = useIssueOptions();
  const [parentIssues, setParentIssues] = useState<IssueRecord[]>([]);
  useEffect(() => { void getIssues().then(setParentIssues).catch(() => undefined); }, []);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const problem = useTextProblem(form.description);
  const [error, setError] = useState("");
  const templateApplyRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [templates, setTemplates] = useState<IssueTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templateBusy, setTemplateBusy] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [appliedValues, setAppliedValues] = useState(() => JSON.stringify({title:"", description:"", priority:"No priority", projectId:"none", labelIds:[]}));
  const ownedValues = () => JSON.stringify({title:form.title,description:form.description,priority:form.priority,projectId:form.projectId,labelIds:form.labelIds});
  useEffect(() => { void requestJson<{templates:IssueTemplate[]}>("/api/issue-templates").then(result=>setTemplates(result.templates)).catch(cause=>setError(cause instanceof Error?cause.message:"Templates unavailable.")); }, []);
  async function applyTemplate() {
    if(!templateId)return;setTemplateBusy(true);setError("");
    try {const row=await requestJson<IssueTemplate>(`/api/issue-templates/${encodeURIComponent(templateId)}/apply`);const values={title:row.title,description:row.description,priority:row.priority,projectId:row.projectId??"none",labelIds:row.labelIds};setForm(current=>({...current,...values,milestoneId:current.projectId===values.projectId?current.milestoneId:"none"}));setAppliedValues(JSON.stringify(values));setReplaceOpen(false);titleRef.current?.focus();}
    catch(cause){setError(cause instanceof Error?cause.message:"Template could not be applied.");setReplaceOpen(false);}finally{setTemplateBusy(false);}
  }
  const availableMilestones = milestones.filter((milestone) => milestone.projectId === form.projectId);
  const availableParents = parentIssues.filter((issue) => !issue.parentIssueId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    onBusy(true);
    setError("");
    try {
      const created = await createIssue({
        title: form.title.trim(),
        description: form.description,
        status: form.status,
        priority: form.priority,
        assigneeId: form.assigneeId === "none" ? null : form.assigneeId,
        dueDate: form.dueDate || null,
        estimate: form.estimate === "" ? null : Number(form.estimate),
        projectId: form.projectId === "none" ? null : form.projectId,
        milestoneId: form.milestoneId === "none" ? null : form.milestoneId,
        parentIssueId: form.parentIssueId === "none" ? null : form.parentIssueId,
        labelIds: form.labelIds,
      });
      // Only now is there an issue that the pictures can belong to.
      const pictures = [...picturesIn(form.description)].filter((id) => addedPicture(id)?.state === "waiting");
      settlePictures(null, [form.description]);
      if (pictures.length) setSending(true);
      for (const id of pictures) await sendPicture(id, created.id);
      onCreated(created, pictures.some((id) => addedPicture(id)?.state !== "sent"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The issue could not be created.");
    } finally {
      setSaving(false);
      setSending(false);
      onBusy(false);
    }
  }

  const text = (key: "title" | "estimate") => ({ value: form[key], onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value })) });
  const choose = (key: "status" | "priority" | "assigneeId" | "projectId" | "milestoneId" | "parentIssueId") => (value: string) => setForm((current) => ({ ...current, ...(key === "projectId" ? { milestoneId: "none" } : {}), [key]: value }));
  return <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
    <header className="drawer-head">
      <DialogTitle>Create an issue</DialogTitle>
      <DialogDescription className="sr-only">Add a task to your workspace backlog.</DialogDescription>
      <div className="drawer-head-actions"><Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={saving} onClick={onClose}><X /></Button></div>
    </header>
    <div className="drawer-body form-stack content-start">
      <div className="form-field">
        <Label htmlFor="new-issue-title">Title</Label>
        <Input id="new-issue-title" ref={titleRef} autoFocus required maxLength={200} {...text("title")} placeholder="What needs to be done?" />
      </div>
      <div className="form-field">
        <Label>Issue template</Label>
        <div className="flex min-w-0 flex-wrap gap-2">
          <div className="min-w-0 flex-1 basis-48"><Choice label="Issue template" placeholder={templates.length ? "Choose a template" : "No templates yet"} value={templateId} onChange={setTemplateId} disabled={!templates.length} options={templates.length ? templates.map((template) => ({ value: template.id, label: `${template.name}${template.defaultsError ? " (needs repair)" : ""}` })) : []} /></div>
          <Button type="button" variant="outline" ref={templateApplyRef} disabled={!templateId || templateBusy} onClick={() => { if (ownedValues() !== appliedValues) setReplaceOpen(true); else void applyTemplate(); }}>{templateBusy ? "Applying…" : "Apply template"}</Button>
        </div>
        <p className="text-xs text-muted-foreground">Copy a starting point, then edit your issue freely.</p>
        {replaceOpen && <div role="group" aria-label="Replace draft fields" className="grid gap-2 rounded-md border p-3"><p className="text-sm">Replace the title, description, priority, labels and project in this draft? Other fields stay.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={templateBusy} onClick={() => { setReplaceOpen(false); templateApplyRef.current?.focus(); }}>Keep draft</Button><Button type="button" disabled={templateBusy} onClick={() => void applyTemplate()}>Replace draft fields</Button></div></div>}
      </div>
      <div className="form-field">
        <TextEditor id="new-issue-description" title="Description" label="Description" value={form.description} disabled={saving} placeholder="Add details (optional)" pictures={null} onChange={(description) => setForm((current) => ({ ...current, description }))} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="form-field"><Label>Status</Label><Choice label="Status" value={form.status} onChange={choose("status")} options={issueStatuses.map((value) => ({ value, label: value }))} /></div>
        <div className="form-field"><Label>Priority</Label><Choice label="Priority" value={form.priority} onChange={choose("priority")} options={issuePriorities.map((value) => ({ value, label: value }))} /></div>
        <div className="form-field"><Label>Assignee</Label><Choice label="Assignee" value={form.assigneeId} onChange={choose("assigneeId")} options={memberOptions(members)} /></div>
        <div className="form-field"><Label htmlFor="new-issue-due-date">Due date</Label><DatePicker id="new-issue-due-date" label="Due date" value={form.dueDate} onChange={(dueDate) => setForm((current) => ({ ...current, dueDate }))} /></div>
        <div className="form-field"><Label htmlFor="new-issue-estimate">Estimate</Label><Input id="new-issue-estimate" type="number" min={0} max={100} step={1} {...text("estimate")} placeholder="Points" /></div>
        <div className="form-field"><Label>Project</Label><Choice label="Project" value={form.projectId} onChange={choose("projectId")} options={[{ value: "none", label: "No project" }, ...projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name }))]} /></div>
        {form.projectId !== "none" && <div className="form-field"><Label>Milestone</Label><Choice label="Milestone" value={form.milestoneId} onChange={choose("milestoneId")} options={[{ value: "none", label: "No milestone" }, ...availableMilestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))]} /></div>}
        <div className="form-field"><Label>Parent issue</Label><Choice label="Parent issue" value={form.parentIssueId} onChange={choose("parentIssueId")} options={[{ value: "none", label: "No parent" }, ...availableParents.map((issue) => ({ value: issue.id, label: `${issue.identifier} · ${issue.title}` }))]} /></div>
      </div>
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-medium">Labels</legend>
        <LabelPicker labels={labels} selected={form.labelIds} inDialog onChange={(labelIds) => setForm((current) => ({ ...current, labelIds }))} />
      </fieldset>
    </div>
    <footer className="drawer-foot">
      {error && <p role="alert" className="mr-auto min-w-0 break-words text-sm text-destructive">{error}</p>}
      <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
      <Button type="submit" disabled={saving || !form.title.trim() || Boolean(problem)}>{sending ? "Adding pictures…" : saving ? "Creating…" : "Create issue"}</Button>
    </footer>
  </form>;
}
