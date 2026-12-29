"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArchiveRestore, ArrowDown, ArrowUp, Plus, Search } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { DatePicker } from "@/components/date-field";
import { Choice, EmptyState, PersonPill, Problem, RecordsCard, SectionHeader, ValueSelect, useSlow } from "@/components/family";
import { requestJson } from "@/components/issues/issue-api";
import { counted } from "@/components/issues/issue-list";
import { useIssueOptions } from "@/components/issues/issue-options";
import { memberOptions } from "@/components/issues/issue-table";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/date-format";

type ProjectProgress = { totalIssues: number; doneIssues: number; totalPoints: number; donePoints: number };
type ProjectFolder = { id: string; name: string };
type ProjectRecord = { id: string; name: string; folderId: string | null; description: string | null; leadUserId: string | null; startDate: string | null; targetDate: string | null; archivedAt: string | null; version: number; progress: ProjectProgress };
type Loaded = { projects: ProjectRecord[]; folders: ProjectFolder[] };
type Column = "name" | "lead" | "dates";
const emptyProject = { name: "", description: "", folderId: "none", leadUserId: "none", startDate: "", targetDate: "" };

const post = <T,>(path: string, body: unknown, method = "POST") => requestJson<T>(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const dates = ({ startDate, targetDate }: ProjectRecord) => startDate || targetDate ? `${startDate ? formatDate(startDate) : "—"} – ${targetDate ? formatDate(targetDate) : "—"}` : "No dates";

export function ProjectsListPage() {
  const { members } = useIssueOptions();
  const [{ projects, folders }, setLoaded, seen] = useKnownState<Loaded>("projects", { projects: [], folders: [] });
  const [view, setView] = useState("active");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ by: Column; down: boolean } | null>(null);
  const [creating, setCreating] = useState<"project" | "folder">("project");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyProject);
  const [folderName, setFolderName] = useState("");
  const typed = creating === "folder" ? Boolean(folderName) : JSON.stringify(draft) !== JSON.stringify(emptyProject);
  const beforeClosing = useUnsaved(open && typed, creating === "folder" ? "your new folder" : "your new project");
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    try {
      const [{ projects: nextProjects }, { folders: nextFolders }] = await Promise.all([requestJson<Pick<Loaded, "projects">>("/api/projects"), requestJson<Pick<Loaded, "folders">>("/api/project-folders")]);
      setLoaded({ projects: nextProjects, folders: nextFolders });
      setLoadError("");
    } catch (cause) { setLoadError(cause instanceof Error ? cause.message : "Projects could not be loaded."); }
  }, [setLoaded]);
  useLiveUpdates(load);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!seen && !loadError);

  const archived = view === "archived";
  const names = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const lead = useCallback((project: ProjectRecord) => project.leadUserId ? names.get(project.leadUserId) ?? "Former member" : "", [names]);
  const shown = useMemo(() => {
    const found = projects.filter((project) => Boolean(project.archivedAt) === archived && `${project.name} ${project.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
    if (!sort) return found;
    // Without a value a project comes last, whichever way the list is sorted.
    const value = (project: ProjectRecord) => sort.by === "name" ? project.name : sort.by === "lead" ? lead(project) : project.startDate ?? project.targetDate ?? "";
    return found.sort((a, b) => !value(a) || !value(b) ? Number(!value(a)) - Number(!value(b)) : value(a).localeCompare(value(b)) * (sort.down ? -1 : 1));
  }, [projects, archived, query, sort, lead]);
  const groups = [
    ...folders.map((folder) => ({ ...folder, rows: shown.filter((project) => project.folderId === folder.id) })).filter((folder) => folder.rows.length || (!archived && !query)),
    { id: "none", name: "Unfiled projects", rows: shown.filter((project) => !folders.some((folder) => folder.id === project.folderId)) },
  ].filter((group) => group.id !== "none" || group.rows.length);
  const folderOptions = [{ value: "none", label: "No folder" }, ...folders.map((folder) => ({ value: folder.id, label: folder.name }))];
  const columns = archived || folders.length ? 5 : 4;

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setPending(true);
    try {
      if (creating === "folder") await post("/api/project-folders", { name: folderName.trim() });
      else await post("/api/projects", { name: draft.name.trim(), description: draft.description.trim() || null, folderId: draft.folderId === "none" ? null : draft.folderId, leadUserId: draft.leadUserId === "none" ? null : draft.leadUserId, startDate: draft.startDate || null, targetDate: draft.targetDate || null });
      setOpen(false);
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : `The ${creating} could not be created.`); }
    finally { setPending(false); }
  }

  /** Shows the change at once, and puts it back with a message when it could not be saved. */
  async function update(project: ProjectRecord, changes: { archived: false } | { folderId: string | null }) {
    const show = (next: Partial<ProjectRecord>) => setLoaded((current) => ({ ...current, projects: current.projects.map((item) => item.id === project.id ? { ...item, ...next } : item) }));
    setSaveError("");
    setPending(true);
    show("folderId" in changes ? changes : { archivedAt: null });
    try { await post(`/api/projects/${encodeURIComponent(project.id)}`, { ...changes, version: project.version }, "PATCH"); await load(); }
    catch (cause) { show(project); setSaveError(cause instanceof Error ? cause.message : "The project could not be updated."); }
    finally { setPending(false); }
  }

  const start = (what: "project" | "folder") => { setFormError(""); setDraft(emptyProject); setFolderName(""); setCreating(what); setOpen(true); };
  const head = (by: Column, children: ReactNode) => {
    const on = sort?.by === by ? sort : null;
    return <TableHead aria-sort={on ? on.down ? "descending" : "ascending" : "none"}><button type="button" className="sort-button" onClick={() => setSort(!on ? { by, down: false } : on.down ? null : { by, down: true })}>{children}{on && (on.down ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />)}</button></TableHead>;
  };

  return <RecordsCard aria-busy={!seen && !loadError}>
    <SectionHeader title="Projects" description="Group issues and milestones around one goal.">
      <Button type="button" variant="outline" onClick={() => start("folder")}>New folder</Button>
      <Button type="button" onClick={() => start("project")}><Plus />New project</Button>
    </SectionHeader>
    <div className="filter-bar">
      <div className="search-input"><Search aria-hidden="true" /><Input aria-label="Search projects" placeholder="Search projects…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <div className="status-filter"><Choice label="View" value={view} onChange={setView} options={[{ value: "active", label: "Active projects" }, { value: "archived", label: "Archived projects" }]} /></div>
    </div>
    <div className="records-notes">
      {loadError && <Problem title="Projects could not be loaded" retry={() => void load()}>{loadError}</Problem>}
      {saveError && <Problem title="The project is back to what it was">{saveError}</Problem>}
    </div>
    {!seen ? slow && <ContentLoader label="Loading projects" /> : !groups.length ? <EmptyState title={query ? "No matching projects" : archived ? "No archived projects" : "No projects yet"} action={query && <Button type="button" variant="outline" onClick={() => setQuery("")}>Clear search</Button>}>{query ? "Try a different search." : archived ? "Archived projects will appear here." : "Create a project to organize issues and milestones."}</EmptyState> : <>
      <Table aria-label="Projects">
        <TableHeader><TableRow>{head("name", "Project")}{head("lead", "Lead")}{head("dates", "Start and target")}<TableHead>Progress</TableHead>{archived ? <TableHead><span className="sr-only">Actions</span></TableHead> : folders.length > 0 && <TableHead>Folder</TableHead>}</TableRow></TableHeader>
        {groups.map((group) => <TableBody key={group.id} aria-label={folders.length ? group.name : undefined}>
          {folders.length > 0 && <TableRow className="group-row"><TableHead scope="rowgroup" colSpan={columns} className="group-head"><span>{group.name}<small>{group.rows.length}</small></span></TableHead></TableRow>}
          {!group.rows.length && <TableRow><TableCell colSpan={columns} className="quiet-cell">No projects in this folder.</TableCell></TableRow>}
          {group.rows.map((project) => <TableRow key={project.id}>
            <TableCell><Link href={`/projects/${encodeURIComponent(project.id)}`} className="record-link"><span><strong>{project.name}</strong><small className="line-clamp-1">{project.description || "No description yet"}</small></span></Link></TableCell>
            <TableCell>{project.leadUserId ? <PersonPill id={project.leadUserId} name={lead(project)} /> : <span className="quiet-cell">Unassigned</span>}</TableCell>
            <TableCell className="quiet-cell">{dates(project)}</TableCell>
            <TableCell className="quiet-cell">{project.progress.doneIssues} of {project.progress.totalIssues} issues · {project.progress.donePoints} of {project.progress.totalPoints} points</TableCell>
            {archived ? <TableCell className="row-actions"><Button type="button" variant="outline" disabled={pending} aria-label={`Restore ${project.name}`} onClick={() => void update(project, { archived: false })}><ArchiveRestore />Restore</Button></TableCell>
              : folders.length > 0 && <TableCell><ValueSelect label={`Folder for ${project.name}`} value={project.folderId ?? "none"} options={() => folderOptions} empty={!project.folderId} disabled={pending} onChange={(value) => void update(project, { folderId: value === "none" ? null : value })}>{folders.find((folder) => folder.id === project.folderId)?.name ?? "No folder"}</ValueSelect></TableCell>}
          </TableRow>)}
        </TableBody>)}
      </Table>
      <div className="table-footer"><span>{counted(shown.length, "project")}</span></div>
    </>}

    <Dialog open={open} onOpenChange={() => { if (!pending) beforeClosing(() => setOpen(false)); }}>
      {creating === "folder" ? <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Create folder</DialogTitle><DialogDescription>A folder keeps related projects together in this list.</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void create(event)} className="form-stack">
          <div className="form-field"><Label htmlFor="folder-name">Folder name</Label><Input id="folder-name" required maxLength={120} autoFocus value={folderName} disabled={pending} onChange={(event) => setFolderName(event.target.value)} /></div>
          {formError && <p className="break-words text-sm text-destructive" role="alert">{formError}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => setOpen(false))}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create folder"}</Button></DialogFooter>
        </form>
      </DialogContent> : <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Create project</DialogTitle><DialogDescription>Only the name is needed. Everything can be changed later.</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void create(event)} className="form-stack">
          <div className="form-field"><Label htmlFor="project-name">Name</Label><Input id="project-name" required maxLength={120} autoFocus value={draft.name} disabled={pending} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
          <div className="form-field"><Label htmlFor="project-description">Description</Label><Textarea id="project-description" maxLength={20000} rows={5} value={draft.description} disabled={pending} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="break-words [overflow-wrap:anywhere]" /></div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            {folders.length > 0 && <div className="form-field"><Label htmlFor="project-folder">Folder</Label><Choice id="project-folder" label="Folder" value={draft.folderId} disabled={pending} onChange={(folderId) => setDraft({ ...draft, folderId })} options={folderOptions} /></div>}
            <div className="form-field"><Label htmlFor="project-lead">Project lead</Label><Choice id="project-lead" label="Project lead" value={draft.leadUserId} disabled={pending} onChange={(leadUserId) => setDraft({ ...draft, leadUserId })} options={memberOptions(members, "No lead")} /></div>
            <div className="form-field"><Label htmlFor="project-start-date">Start date</Label><DatePicker id="project-start-date" label="Start date" value={draft.startDate} disabled={pending} onChange={(startDate) => setDraft((current) => ({ ...current, startDate }))} /></div>
            <div className="form-field"><Label htmlFor="project-target-date">Target date</Label><DatePicker id="project-target-date" label="Target date" value={draft.targetDate} disabled={pending} onChange={(targetDate) => setDraft((current) => ({ ...current, targetDate }))} /></div>
          </div>
          {formError && <p className="break-words text-sm text-destructive" role="alert">{formError}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => setOpen(false))}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create project"}</Button></DialogFooter>
        </form>
      </DialogContent>}
    </Dialog>
  </RecordsCard>;
}
