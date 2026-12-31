"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestJson } from "./issue-api";
import { useUnsaved } from "@/components/session/unsaved";

export type ProjectBoard = {
  id: string;
  name: string;
  version: number;
  boardStatuses: string[] | null;
  canManageBoard: boolean;
  archivedAt: string | null;
};

export function ProjectBoardSettings({ project, statuses, onSaved }: {
  project: ProjectBoard;
  statuses: readonly string[];
  onSaved: (updated: Pick<ProjectBoard, "boardStatuses" | "version">) => void;
}) {
  const [name, setName] = useState("");
  useUnsaved(Boolean(name.trim()), "the status name");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(next: readonly string[]) {
    setSaving(true);
    setError("");
    try {
      const updated = await requestJson<Pick<ProjectBoard, "boardStatuses" | "version">>(`/api/projects/${project.id}/board-statuses`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: project.version, statuses: next }),
      });
      onSaved(updated);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Board statuses could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() && await save([...statuses, name.trim()])) setName("");
  }

  function reorder(index: number, offset: number) {
    const next = [...statuses];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    void save(next);
  }

  return <details className="mx-6 mb-4 rounded-lg border p-3">
    <summary className="cursor-pointer text-sm font-medium">Configure board statuses</summary>
    <ol aria-label="Status order" className="my-3 grid max-w-md gap-1">
      {statuses.map((status, index) => <li key={status} className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 break-words">{status}</span>
        <div className="flex shrink-0 gap-1">
          <Button type="button" size="icon" variant="outline" data-hint="Move earlier" aria-label={`Move ${status} earlier`} disabled={saving || index === 0} onClick={() => reorder(index, -1)}><ArrowUp /></Button>
          <Button type="button" size="icon" variant="outline" data-hint="Move later" aria-label={`Move ${status} later`} disabled={saving || index === statuses.length - 1} onClick={() => reorder(index, 1)}><ArrowDown /></Button>
        </div>
      </li>)}
    </ol>
    <form onSubmit={(event) => void add(event)} className="grid max-w-md gap-2">
      <Label htmlFor="project-status-name">Status name</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="project-status-name" className="min-w-0 flex-1" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={saving || !name.trim()}>Add status</Button>
      </div>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </details>;
}
