"use client";

import { PageLink } from "@/components/page-link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, ArrowLeft, Ellipsis, Pencil, Plus } from "lucide-react";
import { PageHeading } from "@/components/app-shell";
import { ContentLoader } from "@/components/content-loader";
import { DatePicker } from "@/components/date-field";
import { Choice, Confirm, EmptyState, PersonPill, Problem, StatusBadge, useSlow } from "@/components/family";
import { ApiError, getIssues, requestJson, type IssueRecord } from "@/components/issues/issue-api";
import { counted } from "@/components/issues/issue-list";
import { nameOf, useIssueOptions } from "@/components/issues/issue-options";
import { memberOptions } from "@/components/issues/issue-table";
import { RecordIssues } from "@/components/issues/record-issues";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Fact, ProgressLine, RecordFacts, RecordTabs } from "@/components/record-page";
import { useUnsaved } from "@/components/session/unsaved";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRecordPlace } from "@/components/workspace-context";
import { dateValue, formatDate } from "@/lib/date-format";
import { changedByBoth, refreshUntouched } from "@/lib/open-draft";
import { Milestones } from "./milestones";
import { ProjectUpdates, useProjectUpdates, WriteUpdate, type Writing } from "./project-updates";

type ProjectProgress = { totalIssues: number; doneIssues: number; totalPoints: number; donePoints: number };
export type ProjectMilestone = {
  id: string;
  projectId: string;
  name: string;
  targetDate: string | null;
  position: number;
  version: number;
  progress: ProjectProgress;
};
type ProjectDetails = {
  id: string;
  name: string;
  description: string | null;
  leadUserId: string | null;
  startDate: string | null;
  targetDate: string | null;
  archivedAt: string | null;
  version: number;
  progress: ProjectProgress;
  milestones: ProjectMilestone[];
};
type ProjectDraft = { name: string; description: string; leadUserId: string; startDate: string; targetDate: string };
type MilestoneDraft = { name: string; targetDate: string };

function emptyProjectDraft(): ProjectDraft {
  return { name: "", description: "", leadUserId: "", startDate: "", targetDate: "" };
}

const projectDraftOf = (project: Pick<ProjectDetails, "name" | "description" | "leadUserId" | "startDate" | "targetDate">): ProjectDraft => ({
  name: project.name,
  description: project.description ?? "",
  leadUserId: project.leadUserId ?? "",
  startDate: project.startDate ?? "",
  targetDate: project.targetDate ?? "",
});
const milestoneDraftOf = (milestone: Pick<ProjectMilestone, "name" | "targetDate">): MilestoneDraft => ({ name: milestone.name, targetDate: milestone.targetDate ?? "" });

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const [project, setProject] = useKnownState<ProjectDetails | null>(`project:${projectId}`, null);
  const { members } = useIssueOptions();
  const [projectIssues, setProjectIssues] = useKnownState<IssueRecord[]>(`project-issues:${projectId}`, []);
  const [draft, setDraft] = useState<ProjectDraft>(() => project ? projectDraftOf(project) : emptyProjectDraft());
  const [milestoneDraft, setMilestoneDraft] = useState<MilestoneDraft>({ name: "", targetDate: "" });
  const [milestoneDrafts, setMilestoneDrafts] = useState<Record<string, MilestoneDraft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  /** Which window is open: the project's details, or one milestone. `last` keeps its content while it closes. */
  const [editing, setEditing] = useState(false);
  const [milestoneOpen, setMilestoneOpen] = useState<string | null>(null);
  const [lastMilestone, setLastMilestone] = useState("new");
  const [writing, setWriting] = useState<Writing>(null);
  const updates = useProjectUpdates(projectId);
  const [deleting, setDeleting] = useState(false);
  const [archiveConfirmationOpen, setArchiveConfirmationOpen] = useState(false);
  const [milestoneToDelete, setMilestoneToDelete] = useState<ProjectMilestone | null>(null);
  const [conflict, setConflict] = useState<{ kind: "project" | "milestone"; id: string; current: ProjectDetails | ProjectMilestone; changes: Record<string, string | null>; conflicting: string[] } | null>(null);
  const draftsInitializedFor = useRef<string | null>(project ? projectId : null);
  const projectDraftVersion = useRef<number | null>(null);
  const projectDraftActive = useRef(false);
  const projectDraftBase = useRef<ProjectDraft | null>(null);
  const milestoneDraftVersions = useRef<Record<string, number>>({});
  const milestoneDraftBases = useRef<Record<string, MilestoneDraft>>({});
  const openDrafts = useRef({ project: draft, milestones: milestoneDrafts });
  useLayoutEffect(() => { openDrafts.current = { project: draft, milestones: milestoneDrafts }; }, [draft, milestoneDrafts]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [projectResponse, issueRows] = await Promise.all([
        requestJson<ProjectDetails>(`/api/projects/${encodeURIComponent(projectId)}`),
        getIssues({ projectId }),
      ]);
      if (!projectDraftActive.current) {
        projectDraftVersion.current = projectResponse.version;
      }
      setProject({
        ...projectResponse,
        version: projectDraftActive.current ? projectDraftVersion.current ?? projectResponse.version : projectResponse.version,
        milestones: projectResponse.milestones.map((milestone) => ({
          ...milestone,
          version: milestoneDraftVersions.current[milestone.id] ?? milestone.version,
        })),
      });
      const latestDraft = projectDraftOf(projectResponse);
      if (draftsInitializedFor.current !== projectId || !projectDraftActive.current || !projectDraftBase.current) {
        setDraft(latestDraft);
        projectDraftBase.current = latestDraft;
        draftsInitializedFor.current = projectId;
      } else {
        const next = refreshUntouched(openDrafts.current.project, projectDraftBase.current, latestDraft);
        setDraft(next.draft);
        projectDraftBase.current = next.base;
      }
      setProjectIssues(issueRows);
      const nextMilestoneDrafts = { ...openDrafts.current.milestones };
      for (const milestone of projectResponse.milestones) {
        const latest = milestoneDraftOf(milestone);
        const open = milestoneDraftVersions.current[milestone.id] !== undefined;
        const next = open ? refreshUntouched(nextMilestoneDrafts[milestone.id], milestoneDraftBases.current[milestone.id], latest) : { draft: latest, base: latest };
        nextMilestoneDrafts[milestone.id] = next.draft;
        milestoneDraftBases.current[milestone.id] = next.base;
      }
      setMilestoneDrafts(nextMilestoneDrafts);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This project could not be loaded.");
      // What was loaded before stays, unless the project is gone.
      if (cause instanceof ApiError && cause.status === 404) setProject(null);
    }
  }, [projectId, setProject, setProjectIssues]);
  const slow = useSlow(!project && !error);

  useLiveUpdates(load);

  useEffect(() => { void load(); }, [load]);

  const projectChanged = Boolean(project) && JSON.stringify(draft) !== JSON.stringify(projectDraftOf(project!));
  const openMilestone = project?.milestones.find((milestone) => milestone.id === milestoneOpen);
  const milestoneChanged = milestoneOpen === "new" ? Boolean(milestoneDraft.name || milestoneDraft.targetDate) : Boolean(openMilestone && milestoneDrafts[openMilestone.id] && JSON.stringify(milestoneDrafts[openMilestone.id]) !== JSON.stringify(milestoneDraftOf(openMilestone)));
  const beforeClosing = useUnsaved(editing && !saving && projectChanged, "the project details");
  const beforeClosingMilestone = useUnsaved(!saving && milestoneChanged, "the milestone");
  /** Closes the question about both values. The form behind it keeps the change. */
  function leaveConflict() {
    setConflict(null);
    setError("Not saved yet. Your change is still here.");
  }
  /** The form is closed: from here on it shows what is saved. */
  function endEditing() {
    projectDraftActive.current = false;
    projectDraftBase.current = null;
    setEditing(false);
    // Together with the window, or its button is still switched off when the focus comes back to it.
    setSaving(false);
    setError("");
  }
  function endMilestone(id: string) {
    delete milestoneDraftVersions.current[id];
    delete milestoneDraftBases.current[id];
    setMilestoneOpen(null);
    setSaving(false);
    setError("");
  }

  function markProjectDraft() {
    if (!projectDraftActive.current) {
      projectDraftVersion.current = project?.version ?? null;
      projectDraftBase.current = project ? projectDraftOf(project) : null;
      projectDraftActive.current = true;
    }
  }

  function markMilestoneDraft(milestoneId: string) {
    if (milestoneDraftVersions.current[milestoneId] !== undefined) return;
    const milestone = project?.milestones.find((item) => item.id === milestoneId);
    if (milestone) {
      milestoneDraftVersions.current[milestoneId] = milestone.version;
      milestoneDraftBases.current[milestoneId] = milestoneDraftOf(milestone);
    }
  }

  async function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    // Compare with what this person started from, so a teammate's newer value is not sent back as an edit.
    const base = projectDraftBase.current ?? projectDraftOf(project);
    const fields: Record<string, string | null> = {};
    if (draft.name.trim() !== base.name) fields.name = draft.name.trim();
    if (draft.description.trim() !== base.description) fields.description = draft.description.trim() || null;
    if (draft.leadUserId !== base.leadUserId) fields.leadUserId = draft.leadUserId || null;
    if (draft.startDate !== base.startDate) fields.startDate = draft.startDate || null;
    if (draft.targetDate !== base.targetDate) fields.targetDate = draft.targetDate || null;
    if (!Object.keys(fields).length) { endEditing(); return; }
    setSaving(true);
    setError("");
    try {
      await requestJson<ProjectDetails>(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, version: projectDraftVersion.current ?? project.version }),
      });
      endEditing();
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object") {
        const current = cause.current as ProjectDetails;
        const mine = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value ?? ""]));
        const conflicting = changedByBoth<ProjectDraft>(mine, base, projectDraftOf(current));
        setProject((previous) => previous ? { ...previous, ...current } : previous);
        if (!conflicting.length) {
          void requestJson<ProjectDetails>(`/api/projects/${encodeURIComponent(project.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fields, version: current.version }) }).then(() => { endEditing(); void load(); }).catch((retryError) => setError(retryError instanceof Error ? retryError.message : "The project could not be saved."));
        } else setConflict({ kind: "project", id: project.id, current, changes: fields, conflicting });
        setError("");
      } else setError(cause instanceof Error ? cause.message : "The project could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function setArchived(archived: boolean) {
    if (!project) return;
    setSaving(true);
    setError("");
    try {
      await requestJson<ProjectDetails>(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived, version: project.version }),
      });
      setArchiveConfirmationOpen(false);
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 409 ? "Someone else changed this project. Refresh to review the latest version." : cause instanceof Error ? cause.message : "The project could not be updated.");
    } finally {
      setSaving(false);
    }
  }

  async function addMilestone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !milestoneDraft.name.trim()) return;
    setSaving(true);
    setError("");
    try {
      await requestJson<ProjectMilestone>("/api/milestones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, name: milestoneDraft.name.trim(), targetDate: milestoneDraft.targetDate || null }),
      });
      setMilestoneDraft({ name: "", targetDate: "" });
      setMilestoneOpen(null);
      setSaving(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The milestone could not be added.");
    } finally {
      setSaving(false);
    }
  }

  async function saveMilestone(milestone: ProjectMilestone) {
    const next = milestoneDrafts[milestone.id] ?? milestoneDraftOf(milestone);
    const base = milestoneDraftBases.current[milestone.id] ?? milestoneDraftOf(milestone);
    const fields: Record<string, string | null> = {};
    if (next.name.trim() !== base.name) fields.name = next.name.trim();
    if (next.targetDate !== base.targetDate) fields.targetDate = next.targetDate || null;
    if (!Object.keys(fields).length) { endMilestone(milestone.id); return; }
    setSaving(true);
    setError("");
    try {
      await requestJson<ProjectMilestone>(`/api/milestones/${encodeURIComponent(milestone.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, version: milestone.version }),
      });
      endMilestone(milestone.id);
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object") {
        const current = cause.current as ProjectMilestone;
        const mine = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value ?? ""]));
        const conflicting = changedByBoth<MilestoneDraft>(mine, base, milestoneDraftOf(current));
        if (!conflicting.length) {
          void requestJson<ProjectMilestone>(`/api/milestones/${encodeURIComponent(milestone.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fields, version: current.version }) }).then(() => { endMilestone(milestone.id); void load(); }).catch((retryError) => setError(retryError instanceof Error ? retryError.message : "The milestone could not be saved."));
        } else setConflict({ kind: "milestone", id: milestone.id, current, changes: fields, conflicting });
        setError("");
      } else setError(cause instanceof Error ? cause.message : "The milestone could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function resolveConflict(keepMine: boolean) {
    if (!conflict) return;
    const pending = conflict; setConflict(null);
    const changes = Object.fromEntries(Object.entries(pending.changes).filter(([field]) => !pending.conflicting.includes(field) || keepMine));
    if (pending.kind === "project") {
      const current = pending.current as ProjectDetails;
      if (!Object.keys(changes).length) { endEditing(); await load(); return; }
      setSaving(true);
      try {
        await requestJson<ProjectDetails>(`/api/projects/${encodeURIComponent(pending.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...changes, version: current.version }) });
        endEditing(); await load();
      } catch (cause) { setError(cause instanceof Error ? cause.message : "The project could not be saved."); }
      finally { setSaving(false); }
    } else {
      const current = pending.current as ProjectMilestone;
      if (!Object.keys(changes).length) { endMilestone(pending.id); await load(); return; }
      setSaving(true);
      try {
        await requestJson<ProjectMilestone>(`/api/milestones/${encodeURIComponent(pending.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...changes, version: current.version }) });
        endMilestone(pending.id); await load();
      } catch (cause) { setError(cause instanceof Error ? cause.message : "The milestone could not be saved."); }
      finally { setSaving(false); }
    }
  }

  async function deleteMilestone() {
    if (!milestoneToDelete) return;
    setSaving(true);
    setError("");
    try {
      await requestJson<{ deleted: boolean }>(`/api/milestones/${encodeURIComponent(milestoneToDelete.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: milestoneToDelete.version }),
      });
      setDeleting(false);
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 409 ? "Someone else changed this milestone. Refresh to review the latest version." : cause instanceof Error ? cause.message : "The milestone could not be deleted.");
    } finally {
      setSaving(false);
    }
  }

  async function reorderMilestones(index: number, direction: -1 | 1) {
    if (!project) return;
    const next = [...project.milestones];
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= next.length) return;
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    setSaving(true);
    setError("");
    try {
      const response = await requestJson<{ milestones: ProjectMilestone[] }>("/api/milestones/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, milestones: next.map(({ id, version }) => ({ id, version })) }),
      });
      const progressById = new Map(project.milestones.map((milestone) => [milestone.id, milestone.progress]));
      const reordered = response.milestones.map((milestone) => ({ ...milestone, progress: progressById.get(milestone.id) ?? { totalIssues: 0, doneIssues: 0, totalPoints: 0, donePoints: 0 } }));
      setProject({ ...project, milestones: reordered });
      setMilestoneDrafts(Object.fromEntries(reordered.map((milestone) => [milestone.id, { name: milestone.name, targetDate: milestone.targetDate ?? "" }])));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The milestone order could not be saved.");
      await load();
    } finally {
      setSaving(false);
    }
  }

  useRecordPlace(project?.name, "projects", project?.name ?? (error ? "Project unavailable" : undefined));
  const milestoneNames = useMemo(() => new Map(project?.milestones.map((milestone) => [milestone.id, milestone.name])), [project]);

  if (!project && !error) return slow ? <ContentLoader label="Loading project" /> : null;
  if (!project) return <div className="min-w-0">
    <PageHeading title="Project unavailable"><Button asChild variant="outline"><PageLink href="/projects"><ArrowLeft />Back to projects</PageLink></Button></PageHeading>
    <Problem title="Could not open this project" retry={() => void load()}>{error}</Problem>
  </div>;

  const archived = Boolean(project.archivedAt);
  const { progress, startDate, targetDate, leadUserId } = project;
  const lead = nameOf(members, leadUserId);
  const late = Boolean(targetDate && targetDate < dateValue() && progress.doneIssues < progress.totalIssues && !archived);
  const field = (change: Partial<ProjectDraft>) => { markProjectDraft(); setDraft((current) => ({ ...current, ...change })); };
  const stopEditing = () => { if (!saving) beforeClosing(() => { endEditing(); setDraft(projectDraftOf(project)); }); };
  const showMilestone = (id: string) => { setError(""); setLastMilestone(id); setMilestoneOpen(id); };
  const shownMilestone = project.milestones.find((milestone) => milestone.id === lastMilestone);
  const values = shownMilestone ? milestoneDrafts[shownMilestone.id] ?? milestoneDraftOf(shownMilestone) : milestoneDraft;
  const milestoneField = (change: Partial<MilestoneDraft>) => {
    if (!shownMilestone) { setMilestoneDraft((current) => ({ ...current, ...change })); return; }
    markMilestoneDraft(shownMilestone.id);
    setMilestoneDrafts((all) => ({ ...all, [shownMilestone.id]: { ...values, ...change } }));
  };
  const stopMilestone = () => { if (!saving) beforeClosingMilestone(() => {
    if (shownMilestone) { endMilestone(shownMilestone.id); setMilestoneDrafts((all) => ({ ...all, [shownMilestone.id]: milestoneDraftOf(shownMilestone) })); }
    else { setMilestoneDraft({ name: "", targetDate: "" }); setMilestoneOpen(null); setError(""); }
  }); };
  // An error stands in the window where it happened.
  const inWindow = editing || Boolean(milestoneOpen) || archiveConfirmationOpen || deleting;

  return <div className="min-w-0">
    <PageHeading title={project.name} status={updates.latest && <StatusBadge>{updates.latest.health}</StatusBadge>} description={project.description || "No description yet."}>
      {archived ? <Button disabled={saving} onClick={() => void setArchived(false)}><ArchiveRestore />Restore</Button> : <Button type="button" variant="outline" disabled={saving} onClick={() => { setError(""); setEditing(true); }}><Pencil />Edit</Button>}
      <Button asChild variant="outline"><PageLink href={`/board?projectId=${encodeURIComponent(projectId)}`}>Open board</PageLink></Button>
      {!archived && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="outline" data-hint="More actions" aria-label="More actions for this project" disabled={saving}><Ellipsis /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => { setError(""); setArchiveConfirmationOpen(true); }}><Archive />Archive project</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>}
    </PageHeading>
    <div className="record-page">
      {error && !inWindow && <Problem title="Project update needs attention" label="Refresh" retry={() => void load()}>{error}</Problem>}
      {archived && <Alert><Archive /><AlertTitle>Archived project</AlertTitle><AlertDescription>It no longer appears in issue pickers. Existing issues keep their project name.</AlertDescription></Alert>}
      <RecordFacts label="Project summary">
        <Fact label="Progress" wide><ProgressLine done={progress.doneIssues} total={progress.totalIssues} /></Fact>
        <Fact label="Points">{progress.totalPoints ? `${progress.donePoints} of ${progress.totalPoints} done` : "No estimates"}</Fact>
        <Fact label="Lead">{leadUserId ? <PersonPill id={leadUserId} name={lead} /> : "Nobody yet"}</Fact>
        <Fact label="Dates">{startDate || targetDate ? `${startDate ? formatDate(startDate) : "No start"} – ${targetDate ? formatDate(targetDate) : "No target"}` : "Not planned"}{late && <small className="late-cell">Late</small>}</Fact>
      </RecordFacts>
      <RecordTabs label="Project content" tabs={[
        { value: "issues", label: "Issues", count: projectIssues.length, content: <RecordIssues label="Issues in this project" issues={projectIssues} setIssues={setProjectIssues} reload={load}
          facts={(issue) => issue.milestoneId && milestoneNames.get(issue.milestoneId) || ""} empty={<EmptyState title="No issues in this project">Choose this project in an issue’s details, or select issues in a list and set their project.</EmptyState>} /> },
        { value: "milestones", label: "Milestones", count: project.milestones.length, action: !archived && <Button type="button" onClick={() => showMilestone("new")}><Plus />Add milestone</Button>,
          content: <Milestones milestones={project.milestones} locked={archived} busy={saving} onEdit={(milestone) => showMilestone(milestone.id)} onMove={(index, direction) => void reorderMilestones(index, direction)} onDelete={(milestone) => { setError(""); setMilestoneToDelete(milestone); setDeleting(true); }} /> },
        { value: "updates", label: "Updates", count: updates.updates.length, action: !archived && updates.canPublish && <Button type="button" onClick={() => setWriting("new")}><Plus />Post update</Button>,
          content: <ProjectUpdates updates={updates} archived={archived} onEdit={setWriting} /> },
      ]} />
    </div>

    <WriteUpdate writing={writing} updates={updates} onClose={() => setWriting(null)} />
    {/* Escape pressed just as the question about both values appears can still arrive here. It means that question. */}
    <Dialog open={editing} onOpenChange={(open) => { if (!open) (conflict ? leaveConflict : stopEditing)(); }}>
      <DialogContent className="sm:max-w-xl" closeDisabled={saving}>
        <DialogHeader><DialogTitle>Edit project</DialogTitle><DialogDescription>Everyone in this workspace sees these details.</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void saveProject(event)} className="form-stack">
          <div className="form-field"><Label htmlFor="edit-project-name">Name</Label><Input id="edit-project-name" value={draft.name} maxLength={120} disabled={saving} onChange={(event) => field({ name: event.target.value })} required /></div>
          <div className="form-field"><Label htmlFor="edit-project-description">Description</Label><Textarea id="edit-project-description" value={draft.description} maxLength={20000} rows={5} disabled={saving} onChange={(event) => field({ description: event.target.value })} className="break-words [overflow-wrap:anywhere]" /></div>
          <div className="form-field"><Label htmlFor="edit-project-lead">Project lead</Label><Choice id="edit-project-lead" label="Project lead" value={draft.leadUserId || "none"} disabled={saving} onChange={(value) => field({ leadUserId: value === "none" ? "" : value })} options={memberOptions(members, "No lead")} /></div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="form-field"><Label htmlFor="edit-project-start">Start date</Label><DatePicker id="edit-project-start" label="Start date" value={draft.startDate} disabled={saving} onChange={(value) => field({ startDate: value })} /></div>
            <div className="form-field"><Label htmlFor="edit-project-target">Target date</Label><DatePicker id="edit-project-target" label="Target date" value={draft.targetDate} disabled={saving} onChange={(value) => field({ targetDate: value })} /></div>
          </div>
          {error && <Problem title="Not saved">{error}</Problem>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={stopEditing}>Cancel</Button><Button type="submit" disabled={saving || !draft.name.trim()}>{saving ? "Saving…" : "Save changes"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(milestoneOpen)} onOpenChange={(open) => { if (!open) (conflict ? leaveConflict : stopMilestone)(); }}>
      <DialogContent className="sm:max-w-md" closeDisabled={saving}>
        <DialogHeader><DialogTitle>{shownMilestone ? "Edit milestone" : "Add milestone"}</DialogTitle><DialogDescription>Issues are put into a milestone in their own details.</DialogDescription></DialogHeader>
        <form className="form-stack" onSubmit={(event) => { if (shownMilestone) { event.preventDefault(); void saveMilestone(shownMilestone); } else void addMilestone(event); }}>
          <div className="form-field"><Label htmlFor="milestone-name">Name</Label><Input id="milestone-name" autoFocus value={values.name} maxLength={120} disabled={saving} onChange={(event) => milestoneField({ name: event.target.value })} required /></div>
          <div className="form-field"><Label htmlFor="milestone-date">Target date</Label><DatePicker id="milestone-date" label="Target date" value={values.targetDate} disabled={saving} onChange={(value) => milestoneField({ targetDate: value })} /></div>
          {error && <Problem title="Not saved">{error}</Problem>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={stopMilestone}>Cancel</Button><Button type="submit" disabled={saving || !values.name.trim()}>{saving ? "Saving…" : shownMilestone ? "Save changes" : "Add milestone"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(conflict && conflict.conflicting.length)} onOpenChange={(open) => { if (!open) leaveConflict(); }}>
      <DialogContent><DialogHeader><DialogTitle>Someone else changed this</DialogTitle><DialogDescription>Review both values. You can keep your edits or take the latest values.</DialogDescription></DialogHeader>
        {conflict && <div className="grid max-h-72 gap-3 overflow-y-auto">{conflict.changes && Object.entries(conflict.changes).map(([field, mine]) => <div key={field} className="grid gap-1 rounded-md border p-3 text-sm"><p className="font-medium">{field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}{conflict.conflicting.includes(field) ? " · changed by someone else" : " · safe to reapply"}</p><p><span className="text-muted-foreground">Your value: </span>{mine ?? "Empty"}</p><p><span className="text-muted-foreground">Latest value: </span>{String((conflict.current as unknown as Record<string, unknown>)[field] ?? "Empty")}</p></div>)}</div>}
        <DialogFooter><Button variant="outline" onClick={() => void resolveConflict(false)}>Take the other values</Button><Button onClick={() => void resolveConflict(true)}>Keep my changes</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Confirm open={archiveConfirmationOpen} title="Archive this project?" action={saving ? "Archiving…" : "Archive project"} busy={saving} error={error} onConfirm={() => void setArchived(true)} onClose={() => setArchiveConfirmationOpen(false)}>It leaves the project list and the issue pickers. Its issues keep its name, and you can restore it at any time.</Confirm>
    <Confirm open={deleting} title={`Delete “${milestoneToDelete?.name ?? ""}”?`} action={saving ? "Deleting…" : "Delete milestone"} busy={saving} error={error} onConfirm={() => void deleteMilestone()} onClose={() => setDeleting(false)}>{`${milestoneToDelete?.progress.totalIssues ? `${counted(milestoneToDelete.progress.totalIssues, "issue")} stay in the project, without a milestone.` : "It holds no issues."} This cannot be undone.`}</Confirm>
  </div>;
}
