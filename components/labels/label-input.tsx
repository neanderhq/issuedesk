"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Plus, X } from "lucide-react";
import { ApiError, requestJson, type IssueLabelOption } from "@/components/issues/issue-api";
import { leaves, ownEscape, useOptions } from "@/components/issues/inline";
import { nextLabelColor } from "@/lib/label-colors";
import { LabelDot } from "./label-chip";

const maximum = 30;

/** The chosen labels as plain chips. A press puts the cursor behind the last one, and the list of matching labels opens below. */
export function LabelInput({ labels: known, selected, onChange, locked = false }: { labels: IssueLabelOption[]; selected: string[]; onChange: (labelIds: string[]) => void; locked?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  // One made here may not be in the shared list yet.
  const [created, setCreated] = useState<IssueLabelOption[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const labels = [...known, ...created.filter((label) => !known.some((item) => item.id === label.id))];
  const chosen = labels.filter((label) => selected.includes(label.id));
  const name = query.trim();
  const text = name.toLowerCase();
  const matches = labels.filter((label) => !selected.includes(label.id) && label.name.toLowerCase().includes(text)).sort((a, b) => Number(b.name.toLowerCase() === text) - Number(a.name.toLowerCase() === text));
  const same = labels.find((label) => label.name.toLowerCase() === text);
  const canCreate = Boolean(name) && !same;
  const options = useOptions(open ? matches.length + (canCreate ? 1 : 0) : 0, (index) => { if (matches[index]) add(matches[index].id); else void create(); }, name ? 0 : -1);

  useEffect(() => { if (!editing && back.current) { back.current = false; button.current?.focus(); } }, [editing]);
  const stop = (byKey: boolean) => { back.current = byKey; setEditing(false); setOpen(false); setQuery(""); setError(""); options.reset(); };
  const full = () => { if (selected.length < maximum) return false; setError(`An issue can have up to ${maximum} labels.`); return true; };
  const clear = () => { setQuery(""); setError(""); options.reset(); };

  function add(labelId: string) {
    if (full()) return;
    clear();
    onChange([...selected, labelId]);
  }
  function remove(labelId: string) {
    setError("");
    onChange(selected.filter((item) => item !== labelId));
    field.current?.focus();
  }
  async function create() {
    if (creating || full()) return;
    setCreating(true); setError("");
    try {
      const label = await requestJson<IssueLabelOption>("/api/labels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, color: nextLabelColor(labels) }) })
        // Someone else created it a moment ago: use theirs.
        .catch((cause) => { if (cause instanceof ApiError && cause.status === 409 && cause.current) return cause.current as IssueLabelOption; throw cause; });
      setCreated((current) => [...current, label]);
      onChange(selected.includes(label.id) ? selected : [...selected, label.id]);
      clear();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The label could not be created."); }
    finally { setCreating(false); }
  }

  const chips = (inside: (label: IssueLabelOption) => React.ReactNode) => chosen.map((label) => inside(label));
  if (locked) return <div className="detail-value label-area" data-empty={!chosen.length || undefined}>{chosen.length ? chips((label) => <span key={label.id} className="label-chip"><LabelDot color={label.color} />{label.name}</span>) : "None"}</div>;
  if (!editing) return <button ref={button} type="button" className="detail-value label-area" data-empty={!chosen.length || undefined} aria-label={chosen.length ? `Labels: ${chosen.map((label) => label.name).join(", ")}` : "Add labels"} onClick={() => { setEditing(true); setOpen(true); }}>
    {chosen.length ? chips((label) => <span key={label.id} className="label-chip"><LabelDot color={label.color} />{label.name}</span>) : "Add labels"}
  </button>;
  return <div {...ownEscape} className="label-editor" onBlur={(event) => { if (leaves(event)) stop(false); }}>
    <div className="detail-value label-area" data-editing="" onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); field.current?.focus(); setOpen(true); } }}>
      {chips((label) => <button key={label.id} type="button" className="label-chip" aria-label={`Remove label ${label.name}`} onMouseDown={(event) => event.preventDefault()} onClick={() => remove(label.id)}><i style={{ color: label.color }}><X aria-hidden="true" /></i>{label.name}</button>)}
      <input ref={field} autoFocus {...options.field} aria-label="Add labels" aria-expanded={open} maxLength={80} value={query} placeholder={chosen.length ? "" : "Add labels"} data-empty={!query || undefined}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setError(""); options.reset(); }} onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); if (open) setOpen(false); else stop(true); return; }
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); setOpen(true); return; }
          if (options.onKey(event)) return;
          if (event.key === "Enter") { event.preventDefault(); if (name && same && selected.includes(same.id)) clear(); else if (!name) stop(true); }
          if (event.key === "Backspace" && !query && chosen.length) { event.preventDefault(); remove(chosen.at(-1)!.id); }
        }} />
    </div>
    {open && <div className="inline-list">
      <div {...options.list} aria-label="Labels">
        {matches.map((label, index) => <div key={label.id} {...options.option(index)} aria-selected={index === options.current}><LabelDot color={label.color} /><span>{label.name}</span></div>)}
        {canCreate && <div {...options.option(matches.length)} aria-selected={matches.length === options.current}>{creating ? <LoaderCircle data-loader="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}<span>Create “{name}”</span></div>}
      </div>
      {!matches.length && !canCreate && <p>{labels.length ? name ? "Already added." : "Every label is added. Type a name to create a new one." : "No labels yet. Type a name to create the first one."}</p>}
    </div>}
    {error && <p role="alert" className="detail-note text-destructive!">{error}</p>}
  </div>;
}
