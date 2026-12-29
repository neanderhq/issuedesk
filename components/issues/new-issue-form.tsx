"use client";

import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Confirm, StatusBadge } from "@/components/family";
import { LabelInput } from "@/components/labels/label-input";
import { addedPicture, sendPicture, settlePictures } from "@/components/text/pictures";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { picturesIn } from "@/lib/markdown";
import { requestJson, createIssue, getIssues, issuePriorities, issueStatuses, type CreatedIssue, type IssuePriority, type IssueRecord, type IssueStatus } from "./issue-api";

import type { IssueTemplate } from "@/components/templates/types";
import { DetailRow, FlatDate, FlatNumber, FlatSelect, points, PriorityName } from "./inline";
import { useIssueOptions } from "./issue-options";
import { memberOptions } from "./issue-table";
import { PersonName } from "./person-name";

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
  const formRef = useRef<HTMLFormElement>(null);
  const templateRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [templates, setTemplates] = useState<IssueTemplate[]>([]);
  const [templateBusy, setTemplateBusy] = useState(false);
  const replaced = useRef(false);
  const [replacing, setReplacing] = useState<IssueTemplate | null>(null);
  const ready = !saving && Boolean(form.title.trim()) && !problem;
  const [appliedValues, setAppliedValues] = useState(() => JSON.stringify({ title: "", description: "", priority: "No priority", projectId: "none", labelIds: [] }));
  const ownedValues = () => JSON.stringify({ title: form.title, description: form.description, priority: form.priority, projectId: form.projectId, labelIds: form.labelIds });
  useEffect(() => { void requestJson<{templates:IssueTemplate[]}>("/api/issue-templates").then((result) => setTemplates(result.templates)).catch((cause) => setError(cause instanceof Error ? cause.message : "Templates unavailable.")); }, []);
  async function applyTemplate({ id }: IssueTemplate) {
    setTemplateBusy(true); setError("");
    try {
      const row = await requestJson<IssueTemplate>(`/api/issue-templates/${encodeURIComponent(id)}/apply`);
      const values = { title: row.title, description: row.description, priority: row.priority, projectId: row.projectId ?? "none", labelIds: row.labelIds };
      setForm((current) => ({ ...current, ...values, milestoneId: current.projectId === values.projectId ? current.milestoneId : "none" }));
      setAppliedValues(JSON.stringify(values));
      titleRef.current?.focus();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Template could not be applied."); }
    finally { setTemplateBusy(false); }
  }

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

  const choose = (key: "status" | "priority" | "assigneeId" | "projectId" | "milestoneId" | "parentIssueId") => (value: string) => setForm((current) => ({ ...current, ...(key === "projectId" && value !== current.projectId ? { milestoneId: "none" } : {}), [key]: value }));
  const named = (list: { id: string; name: string }[], id: string) => list.find((item) => item.id === id)?.name ?? "…";
  const parent = parentIssues.find((issue) => issue.id === form.parentIssueId);
  return <form ref={formRef} onSubmit={submit} className="new-issue flex min-h-0 flex-1 flex-col">
    <header className="issue-head">
      <div className="issue-id"><DialogTitle>New issue</DialogTitle></div>
      <DialogDescription className="sr-only">Add a task to your workspace backlog.</DialogDescription>
      <div className="issue-actions">
        {templates.length > 0 && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button ref={templateRef} type="button" variant="ghost" disabled={saving || templateBusy}><FileText />{templateBusy ? "Applying…" : "Use a template"}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-72" onCloseAutoFocus={(event) => event.preventDefault()}>
            {templates.map((template) => <DropdownMenuItem key={template.id} onSelect={() => { if (ownedValues() !== appliedValues) setReplacing(template); else void applyTemplate(template); }}>{template.name}{template.defaultsError ? " (needs repair)" : ""}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
        <Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={saving} onClick={onClose}><X /></Button>
      </div>
      <div className="issue-title">
        <span aria-hidden="true">{form.title || "\u00a0"}</span>
        <textarea id="new-issue-title" ref={titleRef} autoFocus required rows={1} maxLength={200} aria-label="Title" placeholder="Issue title" value={form.title} disabled={saving}
          onChange={(event) => { const title = event.target.value.replace(/\s*\n\s*/g, " "); setForm((current) => ({ ...current, title })); }}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (ready) formRef.current?.requestSubmit(); } }} />
      </div>
    </header>
    <div className="drawer-body">
      <div className="issue-columns">
        <section aria-label="Description" className="issue-description">
          <TextEditor id="new-issue-description" label="Description" flat value={form.description} disabled={saving} placeholder="Add a description…" pictures={null} onSubmit={() => { if (ready) formRef.current?.requestSubmit(); }} onChange={(description) => setForm((current) => ({ ...current, description }))} />
        </section>
        <aside className="issue-details" aria-label="Details">
          <h2>Details</h2>
          <DetailRow label="Status"><FlatSelect label="Status" value={form.status} locked={saving} onChange={choose("status")} options={() => issueStatuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }))}><StatusBadge>{form.status}</StatusBadge></FlatSelect></DetailRow>
          <DetailRow label="Priority"><FlatSelect label="Priority" value={form.priority} locked={saving} empty={form.priority === "No priority"} onChange={choose("priority")} options={() => issuePriorities.map((value) => ({ value, label: value, show: <PriorityName value={value} /> }))}><PriorityName value={form.priority} /></FlatSelect></DetailRow>
          <DetailRow label="Assignee"><FlatSelect label="Assignee" value={form.assigneeId} locked={saving} empty={form.assigneeId === "none"} onChange={choose("assigneeId")} options={() => memberOptions(members)}>{form.assigneeId === "none" ? "Unassigned" : <PersonName id={form.assigneeId} name={named(members, form.assigneeId)} />}</FlatSelect></DetailRow>
          <DetailRow label="Labels"><LabelInput labels={labels} selected={form.labelIds} locked={saving} onChange={(labelIds) => setForm((current) => ({ ...current, labelIds }))} /></DetailRow>
          <DetailRow label="Due date"><FlatDate label="Due date" value={form.dueDate} locked={saving} prompt="Add due date" onChange={(dueDate) => setForm((current) => ({ ...current, dueDate: dueDate ?? "" }))} /></DetailRow>
          <DetailRow label="Estimate"><FlatNumber label="Estimate" value={form.estimate === "" ? null : Number(form.estimate)} locked={saving} prompt="Add estimate" max={100} unit={points} onChange={(estimate) => setForm((current) => ({ ...current, estimate: estimate === null ? "" : String(estimate) }))} /></DetailRow>
          <DetailRow label="Project"><FlatSelect label="Project" value={form.projectId} locked={saving} empty={form.projectId === "none"} onChange={choose("projectId")} options={() => [{ value: "none", label: "No project" }, ...projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name }))]}>{form.projectId === "none" ? "Add to project" : <span>{named(projects, form.projectId)}</span>}</FlatSelect></DetailRow>
          {form.projectId !== "none" && <DetailRow label="Milestone"><FlatSelect label="Milestone" value={form.milestoneId} locked={saving} empty={form.milestoneId === "none"} onChange={choose("milestoneId")} options={() => [{ value: "none", label: "No milestone" }, ...milestones.filter((milestone) => milestone.projectId === form.projectId).map((milestone) => ({ value: milestone.id, label: milestone.name }))]}>{form.milestoneId === "none" ? "Add milestone" : named(milestones, form.milestoneId)}</FlatSelect></DetailRow>}
          <DetailRow label="Parent"><FlatSelect label="Parent issue" value={form.parentIssueId} locked={saving} empty={form.parentIssueId === "none"} onChange={choose("parentIssueId")} options={() => [{ value: "none", label: "No parent" }, ...parentIssues.filter((issue) => !issue.parentIssueId).map((issue) => ({ value: issue.id, label: `${issue.identifier} · ${issue.title}` }))]}>{form.parentIssueId === "none" ? "Add parent" : parent ? <span><span className="quiet">{parent.identifier}</span> {parent.title}</span> : "…"}</FlatSelect></DetailRow>
        </aside>
      </div>
    </div>
    <footer className="drawer-foot">
      {error && <p role="alert" className="mr-auto min-w-0 break-words text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={!ready}>{sending ? "Adding pictures…" : saving ? "Creating…" : "Create issue"}</Button>
    </footer>
    <Confirm open={replacing !== null} title="Replace what you wrote?" action="Replace" cancel="Keep draft" focusAfter={() => replaced.current ? titleRef.current : templateRef.current} onConfirm={() => { const template = replacing!; replaced.current = true; setReplacing(null); void applyTemplate(template); }} onClose={() => { replaced.current = false; setReplacing(null); }}>{`“${replacing?.name}” replaces the title, description, priority, labels and project. Other details stay.`}</Confirm>
  </form>;
}
