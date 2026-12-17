"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-controls";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, requestJson, type IssueRecord } from "./issue-api";

type ProjectOption = { id: string; name: string; retiredAt: string | null };
export type ProjectIssueField = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  readOnly: boolean;
  optionId: string | null;
  options: ProjectOption[];
};
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

function optionLabel(option: ProjectOption) {
  return option.retiredAt ? `${option.name} (retired)` : option.name;
}

export function ProjectIssueFieldFilter({ fields, value, onChange }: {
  fields: ProjectIssueField[]; value: string; onChange: (value: string) => void;
}) {
  return <div className="mb-3 grid max-w-xs gap-2">
    <Label htmlFor="project-field-filter">Filter by project field</Label>
    <NativeSelect id="project-field-filter" className={selectClass} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">All issues</option>
      {fields.map((field) => <optgroup key={field.id} label={field.name}>
        {field.options.map((option) => <option key={option.id} value={option.id}>{optionLabel(option)}</option>)}
      </optgroup>)}
    </NativeSelect>
  </div>;
}

export function ProjectIssueFieldSettings({ projectId, fields, onChange }: {
  projectId: string; fields: ProjectIssueField[]; onChange: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [choices, setChoices] = useState("");
  const path = `/api/projects/${encodeURIComponent(projectId)}/fields`;

  async function mutate(url: string, method: "POST" | "PATCH", data: object) {
    setBusy(true);
    setError("");
    try {
      await requestJson(url, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      if (method === "POST") { setName(""); setChoices(""); }
      await onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project field could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function createField(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const options = choices.split("\n").map((choice) => choice.trim()).filter(Boolean);
    void mutate(path, "POST", { name, options });
  }

  return <details className="grid min-w-0 gap-3">
    <summary className="cursor-pointer py-2 text-sm font-semibold">Manage issue fields</summary>
    <div className="grid gap-4 pt-2">
      {fields.length > 0 && <ul className="grid gap-3">
        {fields.map((field) => <li key={field.id} className="grid gap-1 rounded-md border p-3">
          <h3 className="break-words text-sm font-medium">{field.name}</h3>
          <ul className="grid gap-1">
            {field.options.map((option) => <li key={option.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="break-all">{optionLabel(option)}</span>
              {!option.retiredAt && <Button type="button" size="sm" variant="outline" disabled={busy}
                aria-label={`Retire ${option.name} from ${field.name}`}
                onClick={() => void mutate(`${path}/${field.id}`, "PATCH", { optionId: option.id })}>Retire</Button>}
            </li>)}
          </ul>
        </li>)}
      </ul>}
      <form onSubmit={createField} className="grid max-w-md gap-2">
        <Label htmlFor="new-project-field-name">Field name</Label>
        <Input id="new-project-field-name" value={name} maxLength={80} required disabled={busy}
          onChange={(event) => setName(event.target.value)} />
        <Label htmlFor="new-project-field-choices">Choices, one per line</Label>
        <Textarea id="new-project-field-choices" value={choices} rows={3} maxLength={2430} required disabled={busy}
          onChange={(event) => setChoices(event.target.value)} />
        <Button type="submit" className="justify-self-start" disabled={busy || !name.trim() || !choices.trim()}>Create field</Button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </details>;
}

export function IssueProjectFieldEditor({ issue, disabled, onChange }: {
  issue: Pick<IssueRecord, "id" | "projectId" | "secondaryProjectId" | "version">;
  disabled: boolean;
  onChange: () => Promise<void>;
}) {
  const [fields, setFields] = useState<ProjectIssueField[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { id, projectId, secondaryProjectId, version } = issue;
  const path = `/api/issues/${encodeURIComponent(id)}/fields`;

  useEffect(() => {
    if (!projectId && !secondaryProjectId) return;
    const controller = new AbortController();
    requestJson<{ fields: ProjectIssueField[] }>(path, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setFields(data.fields); })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Issue fields could not be loaded.");
      });
    return () => controller.abort();
  }, [path, projectId, secondaryProjectId, version]);

  async function save(fieldId: string, optionId: string | null) {
    setSaving(true);
    setError("");
    try {
      await requestJson(path, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, fieldId, optionId }),
      });
      setFields((current) => current.map((field) => field.id === fieldId ? { ...field, optionId } : field));
      await onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The selected value could not be saved.");
      if (cause instanceof ApiError && cause.status === 409) await onChange();
    } finally {
      setSaving(false);
    }
  }

  const visibleFields = fields.filter((field) => field.projectId === projectId || field.projectId === secondaryProjectId);
  if (!visibleFields.length && !error) return null;
  return <div className="mt-3 grid gap-3 border-t pt-3">
    <h3 className="text-sm font-semibold">Project fields</h3>
    {visibleFields.map((field) => <div className="grid gap-1" key={field.id}>
      <Label htmlFor={`project-field-${field.id}`} className="break-words text-xs">
        {field.name}{projectId && secondaryProjectId ? ` · ${field.projectName}` : ""}
      </Label>
      <NativeSelect id={`project-field-${field.id}`} className={selectClass} disabled={disabled || saving || field.readOnly}
        value={field.optionId ?? ""} onChange={(event) => void save(field.id, event.target.value || null)}>
        <option value="">No value</option>
        {field.options.filter((option) => !option.retiredAt || option.id === field.optionId).map((option) =>
          <option key={option.id} value={option.id} disabled={Boolean(option.retiredAt)}>{optionLabel(option)}</option>)}
      </NativeSelect>
    </div>)}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
