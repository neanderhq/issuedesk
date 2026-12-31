"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Ellipsis, Pencil, Undo2 } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { Choice, Confirm, EmptyState, Problem, StatusBadge, useSlow } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { useUnsaved } from "@/components/session/unsaved";
import { FormattedText } from "@/components/text/formatted-text";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { DisclosureSummary } from "@/components/ui/native-controls";
import { formatDateTime } from "@/lib/date-format";
import { tickTask, type Task } from "@/lib/markdown";

type Health = "On track" | "At risk" | "Off track";
type Revision = { id: string; version: number; health: Health; body: string; actorName: string; action: string; createdAt: string };
type Update = { id: string; authorId: string | null; authorName: string; health: Health; body: string; version: number; createdAt: string; updatedAt: string; withdrawnAt: string | null; canEdit: boolean; revisions: Revision[] };
type Loaded = { updates: Update[]; latestId: string | null; canPublish: boolean };
const healths: Health[] = ["On track", "At risk", "Off track"];
const reason = (cause: unknown, otherwise: string) => cause instanceof Error ? cause.message : otherwise;

/** The updates of a project. The page's head shows the latest health, and a tab lists them all. */
export function useProjectUpdates(projectId: string) {
  const url = `/api/projects/${encodeURIComponent(projectId)}/updates`;
  const [loaded, setLoaded, seen] = useKnownState<Loaded>(`updates:${projectId}`, { updates: [], latestId: null, canPublish: false });
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setLoaded(await requestJson<Loaded>(url)); setError(""); }
    catch (cause) { setError(reason(cause, "Project updates could not be loaded.")); }
  }, [url, setLoaded]);
  useEffect(() => { void load(); }, [load]);
  useLiveUpdates(load);
  return { ...loaded, latest: loaded.updates.find((row) => row.id === loaded.latestId), seen, error, load, url, setLoaded };
}
type Updates = ReturnType<typeof useProjectUpdates>;
/** What the window for writing holds: a new update, or one that is changed. */
export type Writing = Update | "new" | null;

export function ProjectUpdates({ updates, archived, onEdit }: { updates: Updates; archived: boolean; onEdit: (update: Update) => void }) {
  const { updates: rows, seen, error, load, url, setLoaded } = updates;
  const [problem, setProblem] = useState("");
  const [asked, setAsked] = useState<Update | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askError, setAskError] = useState("");
  const ticks = useRef<Promise<unknown>>(Promise.resolve());
  const slow = useSlow(!seen && !error);

  /** Ticks an item in the latest text of an update, whoever else is ticking. */
  function tick(row: Update, task: Task, checked: boolean) {
    setProblem("");
    setLoaded((current) => ({ ...current, updates: current.updates.map((item) => item.id === row.id ? { ...item, body: tickTask(item.body, task, checked) ?? item.body } : item) }));
    ticks.current = ticks.current.then(async () => {
      try {
        let latest = (await requestJson<Loaded>(url)).updates.find((item) => item.id === row.id);
        for (let attempt = 0; latest; attempt += 1) {
          const next = tickTask(latest.body, task, checked);
          if (next === null) throw new Error("Someone else changed this item. The latest text is shown now.");
          try {
            await requestJson(`${url}/${row.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: next, health: latest.health, version: latest.version }) });
            break;
          } catch (cause) {
            const current = cause instanceof ApiError && cause.status === 409 ? cause.current as Update | undefined : undefined;
            if (!current?.version || attempt === 3) throw cause;
            latest = current;
          }
        }
      } catch (cause) { setProblem(reason(cause, "The item could not be saved.")); }
      await load();
    });
  }

  async function withdraw(row: Update) {
    setBusy(true);
    setAskError("");
    try {
      await requestJson(`${url}/${row.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: row.version }) });
      setAsking(false);
    } catch (cause) { setAskError(reason(cause, "The update could not be withdrawn.")); }
    finally { setBusy(false); await load(); }
  }

  return <>
    {(error || problem) && <div className="records-notes"><Problem title={error ? "Could not load updates" : "Not saved"} retry={error ? () => void load() : undefined}>{error || problem}</Problem></div>}
    {!seen ? slow && <ContentLoader label="Loading project updates" /> : !rows.length ? <EmptyState title="No updates yet">{archived ? "Nothing was posted before this project was archived." : "Post a short note on how the project goes. Everyone sees the latest health beside its name."}</EmptyState> : <ol className="update-list" aria-label="Project updates">
      {rows.map((row) => <li key={row.id} data-testid={`project-update-${row.id}`}>
        <InitialsAvatar id={row.authorId} name={row.authorName} size="small" />
        <div>
          <div className="update-head">
            <strong>{row.authorName}</strong><time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time><StatusBadge>{row.health}</StatusBadge>
            {row.withdrawnAt && <span className="quiet-cell">Withdrawn</span>}
            {row.canEdit && !archived && <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="row-more" data-hint="More actions" aria-label={`More actions for the update of ${formatDateTime(row.createdAt)}`}><Ellipsis /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onEdit(row)}><Pencil />Edit update</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setAsked(row); setAskError(""); setAsking(true); }}><Undo2 />Withdraw</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>}
          </div>
          <FormattedText value={row.body} onTick={row.canEdit && !archived ? (task, checked) => tick(row, task, checked) : undefined} />
          {row.revisions.length > 1 && <details className="as-table"><DisclosureSummary>{row.revisions.length} versions</DisclosureSummary>
            <ol className="revision-list">{row.revisions.map((version) => <li key={version.id}><p>Version {version.version} · {version.action} by {version.actorName} · {formatDateTime(version.createdAt)}</p><StatusBadge>{version.health}</StatusBadge><FormattedText value={version.body} /></li>)}</ol>
          </details>}
        </div>
      </li>)}
    </ol>}
    <Confirm open={asking} title="Withdraw this update?" action={busy ? "Withdrawing…" : "Withdraw update"} cancel="Keep update" busy={busy} error={askError} onConfirm={() => { if (asked) void withdraw(asked); }} onClose={() => setAsking(false)}>It no longer counts for the project’s health. Its text stays in the list.</Confirm>
  </>;
}

/** The window for a new update, or for changing one. */
export function WriteUpdate({ writing, updates, onClose }: { writing: Writing; updates: Updates; onClose: () => void }) {
  // It keeps its content while it closes.
  const [last, setLast] = useState<Exclude<Writing, null>>("new");
  const [opened, setOpened] = useState(0);
  const [was, setWas] = useState<Writing>(null);
  if (writing !== was) { setWas(writing); if (writing) { setLast(writing); setOpened(opened + 1); } }
  const close = useRef<() => void>(onClose);
  return <Dialog open={Boolean(writing)} onOpenChange={(open) => { if (!open) close.current(); }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader><DialogTitle>{last === "new" ? "Post an update" : "Edit update"}</DialogTitle><DialogDescription>{last === "new" ? "Everyone in this workspace can read it." : "The earlier versions stay readable."}</DialogDescription></DialogHeader>
      <UpdateForm key={opened} row={last === "new" ? null : last} open={Boolean(writing)} updates={updates} onClose={onClose} close={close} />
    </DialogContent>
  </Dialog>;
}

function UpdateForm({ row, open, updates: { url, load, latest }, onClose, close }: { row: Update | null; open: boolean; updates: Updates; onClose: () => void; close: { current: () => void } }) {
  // The health rarely changes between two updates, so a new one starts from the last.
  const start = { body: row?.body ?? "", health: row?.health ?? latest?.health ?? "On track" as Health };
  const [first] = useState(start);
  const [body, setBody] = useState(first.body);
  const [health, setHealth] = useState<Health>(first.health);
  const [version, setVersion] = useState(row?.version);
  const [theirs, setTheirs] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const problem = useTextProblem(body);
  const beforeClosing = useUnsaved(open && !saving && (body.trim() !== first.body.trim() || health !== first.health && Boolean(row)), "the project update");
  const leave = () => { if (!saving) beforeClosing(onClose); };
  useEffect(() => { close.current = leave; });

  async function publish(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await requestJson(row ? `${url}/${row.id}` : url, { method: row ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, health, ...(row ? { version } : {}) }) });
      await load();
      onClose();
    } catch (cause) {
      setError(reason(cause, "The update could not be saved. Your text is still here."));
      const current = cause instanceof ApiError && cause.status === 409 ? cause.current as Update | undefined : undefined;
      if (current?.version) setTheirs(current.version);
    } finally { setSaving(false); }
  }

  return <form className="form-stack" onSubmit={(event) => void publish(event)} aria-label={row ? "Edit project update" : "Post project update"}>
    <div className="form-field sm:max-w-60"><Label htmlFor="project-update-health">Project health</Label><Choice id="project-update-health" label="Project health" value={health} disabled={saving} onChange={(value) => setHealth(value as Health)} options={healths.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }))} /></div>
    <TextEditor id="project-update-body" title={row ? "Edit update" : "Write an update"} label={row ? "Edit update" : "Write an update"} value={body} disabled={saving} onChange={setBody} placeholder="Progress, risks and next steps…" />
    {error && <Problem title={theirs === null ? "Not saved" : "Someone else changed this update"}>{theirs === null ? error : <span className="flex flex-wrap items-center gap-2">Your text is still here. The other version stays readable.<Button type="button" variant="outline" onClick={() => { setVersion(theirs); setTheirs(null); setError(""); }}>Keep my text</Button></span>}</Problem>}
    <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={leave}>Cancel</Button><Button type="submit" disabled={saving || theirs !== null || !body.trim() || Boolean(problem)}>{saving ? "Saving…" : row ? "Save update" : "Post update"}</Button></DialogFooter>
  </form>;
}
