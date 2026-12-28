"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, LoaderCircle, Plus, Tag } from "lucide-react";
import { ApiError, requestJson, type IssueLabelOption } from "@/components/issues/issue-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { nextLabelColor } from "@/lib/label-colors";
import { cn } from "@/lib/utils";
import { LabelChip, LabelDot } from "./label-chip";

const maximum = 30;

/** The chosen labels, and a list to choose from or to create a new one in. `inDialog` keeps the list scrollable there. */
export function LabelPicker({ labels: known, selected, onChange, disabled = false, inDialog = false }: {
  labels: IssueLabelOption[];
  selected: string[];
  onChange: (labelIds: string[]) => void;
  disabled?: boolean;
  inDialog?: boolean;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  // One made here may not be in the shared list yet.
  const [created, setCreated] = useState<IssueLabelOption[]>([]);
  const labels = [...known, ...created.filter((label) => !known.some((item) => item.id === label.id))];
  const name = query.trim();
  const text = name.toLowerCase();
  const matches = labels.filter((label) => label.name.toLowerCase().includes(text));
  const canCreate = Boolean(name) && !labels.some((label) => label.name.toLowerCase() === text);
  const count = matches.length + (canCreate ? 1 : 0);
  const current = Math.min(active, count - 1);
  const chosen = labels.filter((label) => selected.includes(label.id));

  useEffect(() => { list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" }); }, [current]);

  function toggle(labelId: string) {
    setError("");
    if (selected.includes(labelId)) onChange(selected.filter((item) => item !== labelId));
    else if (selected.length >= maximum) setError(`An issue can have up to ${maximum} labels.`);
    else onChange([...selected, labelId]);
  }

  async function create() {
    if (creating) return;
    if (selected.length >= maximum) { setError(`An issue can have up to ${maximum} labels.`); return; }
    setCreating(true); setError("");
    try {
      const label = await requestJson<IssueLabelOption>("/api/labels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, color: nextLabelColor(labels) }) })
        // Someone else created it a moment ago: use theirs.
        .catch((cause) => { if (cause instanceof ApiError && cause.status === 409 && cause.current) return cause.current as IssueLabelOption; throw cause; });
      setCreated((current) => [...current, label]);
      onChange(selected.includes(label.id) ? selected : [...selected, label.id]);
      setQuery(""); setActive(0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The label could not be created."); }
    finally { setCreating(false); }
  }

  const choose = (index: number) => { if (matches[index]) toggle(matches[index].id); else if (canCreate) void create(); };
  const row = (index: number) => ({
    id: `${id}-${index}`, "data-index": index, role: "option" as const,
    className: cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm max-md:min-h-11", index === current && "bg-accent"),
    onMouseMove: () => setActive(index),
    // The search field keeps the focus, so typing can go on.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => choose(index),
  });

  return <div className="flex min-w-0 flex-wrap items-center gap-1.5">
    {chosen.map((label) => <LabelChip key={label.id} label={label} />)}
    <Popover open={open} modal={inDialog} onOpenChange={(next) => { setOpen(next); if (next) { setQuery(""); setActive(0); setError(""); } }}>
      <PopoverTrigger asChild><Button type="button" variant="outline" disabled={disabled}>{chosen.length ? <Tag /> : <Plus />}{chosen.length ? "Edit labels" : "Add labels"}</Button></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-72 max-w-[calc(100vw-2rem)] p-2" aria-label="Choose labels">
        <Input role="combobox" aria-label="Find or create a label" aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={count ? `${id}-${current}` : undefined}
          placeholder="Find or create a label…" maxLength={80} value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0); setError(""); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); choose(current); }
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && count) { event.preventDefault(); setActive((current + (event.key === "ArrowDown" ? 1 : count - 1)) % count); }
          }} />
        <div ref={list} id={`${id}-list`} role="listbox" aria-label="Labels" aria-multiselectable="true" className="mt-1 max-h-60 overflow-y-auto">
          {matches.map((label, index) => <div key={label.id} {...row(index)} aria-selected={selected.includes(label.id)}>
            <LabelDot color={label.color} /><span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{label.name}</span>{selected.includes(label.id) && <Check className="size-4 shrink-0" aria-hidden="true" />}
          </div>)}
          {canCreate && <div {...row(matches.length)} aria-selected={false}>
            {creating ? <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Plus className="size-4 shrink-0" aria-hidden="true" />}<span className="min-w-0 break-words [overflow-wrap:anywhere]">Create “{name}”</span>
          </div>}
        </div>
        {!count && <p className="px-2 py-1.5 text-sm text-muted-foreground">No labels yet. Type a name to create the first one.</p>}
        {error && <p role="alert" className="px-2 py-1.5 text-sm text-destructive">{error}</p>}
      </PopoverContent>
    </Popover>
  </div>;
}
