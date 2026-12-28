"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArchiveRestore, LayoutGrid, RotateCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AttioDataTable, type AttioColumn } from "@/src/neander-design-pack/attio/2.0.0/AttioCrmBlocks";
import { AttioButton, AttioModal } from "@/src/neander-design-pack/attio/2.0.0/AttioBlocks";
import { AttioEmpty } from "@/src/neander-design-pack/attio/2.0.0/AttioStates";
import { AttioStack } from "@/src/neander-design-pack/attio/2.0.0/AttioLayouts";
import { requestJson, type IssueMember } from "@/components/issues/issue-api";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { formatDate as formatDateOnly } from "@/lib/date-format";
import { useUnsaved } from "@/components/session/unsaved";
import { PageHeading } from "@/components/app-shell";

type ProjectProgress = { totalIssues: number; doneIssues: number; totalPoints: number; donePoints: number };
type ProjectFolder = { id: string; name: string };
type ProjectRecord = {
  id: string;
  name: string;
  folderId: string | null;
  description: string | null;
  leadUserId: string | null;
  startDate: string | null;
  targetDate: string | null;
  archivedAt: string | null;
  version: number;
  progress: ProjectProgress;
};
type ProjectRow = { id: string; name: string; folderId: string | null; lead: string; dates: string; progress: string; archivedAt: string | null };

function formatDate(value: string | null) {
  return value ? formatDateOnly(value) : "—";
}

export function ProjectsListPage() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [members, setMembers] = useState<IssueMember[]>([]);
  const [view, setView] = useState("Active projects");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const beforeClosing = useUnsaved(typed && (createOpen || folderOpen), folderOpen ? "your new folder" : "your new project");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const [projectResponse, memberResponse, folderResponse] = await Promise.all([
        requestJson<{ projects: ProjectRecord[] }>("/api/projects"),
        requestJson<{ members: IssueMember[] }>("/api/members"),
        requestJson<{ folders: ProjectFolder[] }>("/api/project-folders"),
      ]);
      setProjects(projectResponse.projects);
      setMembers(memberResponse.members);
      setFolders(folderResponse.folders);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Projects could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useLiveUpdates(load);

  useEffect(() => { void load(); }, [load]);

  const visibleProjects = useMemo(() => projects.filter((project) => {
    const matchesView = view === "Archived projects" ? Boolean(project.archivedAt) : !project.archivedAt;
    return matchesView && `${project.name} ${project.description ?? ""}`.toLowerCase().includes(query.toLowerCase());
  }), [projects, query, view]);
  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const rows: ProjectRow[] = visibleProjects.map((project) => ({
    id: project.id,
    name: project.name,
    folderId: project.folderId,
    lead: project.leadUserId ? memberById.get(project.leadUserId) ?? "Former member" : "Unassigned",
    dates: `${formatDate(project.startDate)} – ${formatDate(project.targetDate)}`,
    progress: `${project.progress.doneIssues} / ${project.progress.totalIssues} issues · ${project.progress.donePoints} / ${project.progress.totalPoints} pts`,
    archivedAt: project.archivedAt,
  }));
  const unfiled = rows.filter((row) => !folders.some((folder) => folder.id === row.folderId));
  const groups = folders.map((folder) => ({
    ...folder,
    rows: rows.filter((row) => row.folderId === folder.id),
  })).filter((folder) => folder.rows.length || (view === "Active projects" && !query));
  const folderOptions = <>
    <SelectItem value="none">No folder</SelectItem>
    {folders.map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}
  </>;

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const folder = String(form.get("folderId") ?? "none");
    const description = String(form.get("description") ?? "").trim();
    const selectedLead = String(form.get("leadUserId") ?? "");
    const leadUserId = selectedLead === "none" ? "" : selectedLead;
    const startDate = String(form.get("startDate") ?? "");
    const targetDate = String(form.get("targetDate") ?? "");
    setFormError("");
    setPending(true);
    try {
      await requestJson<ProjectRecord>("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          folderId: folder === "none" ? null : folder,
          description: description || null,
          leadUserId: leadUserId || null,
          startDate: startDate || null,
          targetDate: targetDate || null,
        }),
      });
      setCreateOpen(false);
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "The project could not be created.");
    } finally {
      setPending(false);
    }
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    setFormError("");
    setPending(true);
    try {
      await requestJson<ProjectFolder>("/api/project-folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setFolderOpen(false);
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "The folder could not be created.");
    } finally {
      setPending(false);
    }
  }

  async function updateProject(projectId: string, changes: { archived: false } | { folderId: string | null }) {
    const project = projects.find((item) => item.id === projectId);
    if (!project) return;
    setPending(true);
    try {
      await requestJson<ProjectRecord>(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, version: project.version }),
      });
      await load();
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "The project could not be updated.");
    } finally {
      setPending(false);
    }
  }

  const columns: AttioColumn<ProjectRow>[] = [
    { key: "name", label: "Project", sortable: true, render: (_value, row) => <Link className="font-medium text-primary underline-offset-4 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center" href={`/projects/${encodeURIComponent(row.id)}`}>{row.name}</Link> },
    { key: "lead", label: "Lead", sortable: true },
    { key: "dates", label: "Start · target", sortable: true },
    { key: "progress", label: "Progress" },
    ...(view === "Active projects" && folders.length ? [{
      key: "folderId" as const,
      label: "Folder",
      render: (_value: string | null, row: ProjectRow) => <Select value={row.folderId ?? "none"} disabled={pending}
        onValueChange={(value) => void updateProject(row.id, { folderId: value === "none" ? null : value })}>
        <SelectTrigger aria-label={`Folder for ${row.name}`} className="min-w-28"><SelectValue /></SelectTrigger>
        <SelectContent>{folderOptions}</SelectContent>
      </Select>,
    }] : []),
    ...(view === "Archived projects" ? [{
      key: "archivedAt" as const,
      label: "Actions",
      render: (_value: string | null, row: ProjectRow) => <Button size="sm" variant="outline" disabled={pending} onClick={() => void updateProject(row.id, { archived: false })}><ArchiveRestore />Restore</Button>,
    }] : []),
  ];

  return <div className="min-w-0">
    <PageHeading title="Projects" description="Group issues and milestones around one goal.">
      <Button variant="outline" onClick={() => { setFormError(""); setTyped(false); setFolderOpen(true); }}>New folder</Button>
      <AttioButton variant="primary" size="default" leadingIcon="plus" onClick={() => { setFormError(""); setTyped(false); setCreateOpen(true); }}>New project</AttioButton>
    </PageHeading>
    <AttioStack>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={view} onValueChange={setView}>
          <SelectTrigger aria-label="View" className="w-fit min-w-max">
            <LayoutGrid aria-hidden="true" /><SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Active projects">Active projects</SelectItem>
            <SelectItem value="Archived projects">Archived projects</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto flex min-w-0 flex-1 basis-72 flex-wrap items-center justify-end gap-2">
          <Input aria-label="Search projects" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Search projects" className="min-w-32 flex-1 sm:max-w-64" />
        </div>
      </div>
      {loadError && <Alert variant="destructive"><AlertTitle>Projects need attention</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-2">{loadError}<Button size="xs" variant="outline" onClick={() => void load()}><RotateCw />Try again</Button></AlertDescription></Alert>}
      {loading || (!rows.length && !groups.length) ? <div data-panel="" className="min-w-0">
        {loading ? <AttioEmpty title="Loading projects" description="Your project list is on its way." />
          : <AttioEmpty title={query ? "No matching projects" : view === "Archived projects" ? "No archived projects" : "No projects yet"} description={query ? "Try a different search." : view === "Archived projects" ? "Archived projects will appear here." : "Create a project to organize issues and milestones."} action={query && <Button variant="outline" onClick={() => setQuery("")}>Clear search</Button>} />}
      </div> : <>
        {groups.map((folder) => <section key={folder.id} aria-labelledby={`folder-${folder.id}`} className="grid min-w-0 gap-2">
          <h2 id={`folder-${folder.id}`} className="break-words">{folder.name}</h2>
          {folder.rows.length ? <div data-table-frame="" className="min-w-0 overflow-hidden">
            <AttioDataTable columns={columns} rows={folder.rows} selectable={false} />
          </div> : <p className="text-sm text-muted-foreground">No projects in this folder.</p>}
        </section>)}
        {unfiled.length > 0 && <section aria-label={folders.length ? "Unfiled projects" : undefined} className="grid min-w-0 gap-2">
          {folders.length > 0 && <h2>Unfiled projects</h2>}
          <div data-table-frame="" className="min-w-0 overflow-hidden">
            <AttioDataTable columns={columns} rows={unfiled} selectable={false} />
          </div>
        </section>}
      </>}
    <AttioModal open={folderOpen} onClose={() => { if (!pending) beforeClosing(() => setFolderOpen(false)); }} title="Create folder" footer={<div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => setFolderOpen(false))}>Cancel</Button>
      <Button type="submit" form="create-folder-form" disabled={pending}>{pending ? "Creating…" : "Create folder"}</Button>
    </div>}>
      <form id="create-folder-form" onInput={() => setTyped(true)} onSubmit={(event) => void createFolder(event)} className="grid min-w-0 gap-2">
        <Label htmlFor="folder-name">Folder name</Label>
        <Input id="folder-name" name="name" required maxLength={120} autoFocus />
        {formError && <p className="break-words text-sm text-destructive" role="alert">{formError}</p>}
      </form>
    </AttioModal>
    <AttioModal open={createOpen} onClose={() => { if (!pending) beforeClosing(() => setCreateOpen(false)); }} title="Create project" size="wide" footer={<div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => setCreateOpen(false))}>Cancel</Button><Button type="submit" form="create-project-form" disabled={pending}>{pending ? "Creating…" : "Create project"}</Button></div>}>
      <form id="create-project-form" onInput={() => setTyped(true)} onSubmit={(event) => void createProject(event)} className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-2"><Label htmlFor="project-name">Name</Label><Input id="project-name" name="name" required maxLength={120} autoFocus /></div>
        <div className="grid min-w-0 gap-2"><Label htmlFor="project-description">Description</Label><Textarea id="project-description" name="description" maxLength={20000} rows={5} className="break-words [overflow-wrap:anywhere]" /></div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {folders.length > 0 && <div className="grid min-w-0 gap-2">
            <Label htmlFor="project-folder">Folder</Label>
            <Select name="folderId" defaultValue="none">
              <SelectTrigger id="project-folder" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{folderOptions}</SelectContent>
            </Select>
          </div>}
          <div className="grid min-w-0 gap-2"><Label htmlFor="project-lead">Project lead</Label><Select name="leadUserId" defaultValue="none"><SelectTrigger id="project-lead" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No lead</SelectItem>{members.filter((member) => member.active).map((member) => <SelectItem key={member.id} value={member.id}>{member.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid min-w-0 gap-2"><Label htmlFor="project-start-date">Start date</Label><Input id="project-start-date" name="startDate" type="date" /></div>
          <div className="grid min-w-0 gap-2"><Label htmlFor="project-target-date">Target date</Label><Input id="project-target-date" name="targetDate" type="date" /></div>
        </div>
        {formError && <p className="break-words text-sm text-destructive" role="alert">{formError}</p>}
      </form>
    </AttioModal>
    </AttioStack>
  </div>;;
}
