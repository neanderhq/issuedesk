"use client";

// Values that stand as plain text and are changed right where they are. Their looks are in app/family.css.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronsUp, ChevronUp, Equal } from "lucide-react";
import { DateField } from "@/components/date-field";
import { ValueSelect, type Option } from "@/components/family";
import { RangeCalendar } from "@/components/range-calendar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate } from "@/lib/date-format";

/** Marks a field that answers Escape itself, so that the drawer around it stays open. */
export const ownEscape = { "data-own-escape": "" };
/** Points in words, as a value shows them. */
export const points = (value: number) => `${value} ${value === 1 ? "point" : "points"}`;
export const hasOwnEscape = (target: EventTarget | null) => target instanceof Element && target.closest("[data-own-escape]") !== null;

/** One line of the details: its name at the left, its value at the right. */
export function DetailRow({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return <div className="detail-row"><span className="detail-label">{label}</span><div className="detail-slot">{children}{note}</div></div>;
}

export function PriorityName({ value }: { value: string }) {
  const Icon = { Urgent: ChevronsUp, High: ChevronUp, Medium: Equal, Low: ChevronDown }[value];
  return <span className="priority-name" data-priority={value}>{Icon && <Icon aria-hidden="true" />}{value}</span>;
}

/** Plain words where nothing can be changed. */
export const PlainValue = ({ children, empty }: { children: ReactNode; empty?: boolean }) => <div className="detail-value" data-empty={empty || undefined}>{children}</div>;

export function FlatSelect({ label, value, options, onChange, children, locked, empty }: {
  label: string; value: string; options: () => Option[]; onChange: (value: string) => void; children: ReactNode; locked: boolean; empty?: boolean;
}) {
  return locked ? <PlainValue empty={empty}>{children}</PlainValue>
    : <ValueSelect label={label} value={value} options={options} onChange={onChange} empty={empty} className="detail-value">{children}</ValueSelect>;
}

const finePointer = () => window.matchMedia("(pointer: fine)").matches;

export function FlatDate({ label, value, onChange, locked, late, prompt }: { label: string; value: string; onChange: (value: string | null) => void; locked: boolean; late?: boolean; prompt: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const done = (next: string) => { setOpen(false); if (next !== value) onChange(next || null); };
  if (locked) return <PlainValue empty={!value}>{value ? formatDate(value) : "None"}</PlainValue>;
  return <Popover open={open} onOpenChange={(next) => { if (next) setDraft(value); setOpen(next); }}>
    <PopoverTrigger asChild><button type="button" className="detail-value" aria-label={label} aria-description={value ? formatDate(value) : "No date"} data-empty={!value || undefined} data-late={late || undefined}>{value ? formatDate(value) : prompt}</button></PopoverTrigger>
    <PopoverContent align="start" className="date-popover grid gap-3" aria-label={label} onOpenAutoFocus={(event) => { if (!finePointer()) { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); } }}>
      <DateField label={label} value={draft} onChange={setDraft} />
      <RangeCalendar label={label} value={draft} rangeStart="" rangeEnd="" onChange={done} />
      <div className="flex justify-between gap-2"><Button type="button" variant="ghost" disabled={!value} onClick={() => done("")}>No date</Button><Button type="button" disabled={draft === value} onClick={() => done(draft)}>Save date</Button></div>
    </PopoverContent>
  </Popover>;
}

/** A number that is typed where it stands. Enter or leaving saves it, Escape puts the saved one back. */
export function FlatNumber({ label, value, onChange, locked, prompt, unit, max }: { label: string; value: number | null; onChange: (value: number | null) => void; locked: boolean; prompt: string; unit: (value: number) => string; max: number }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const errorId = useId();
  useEffect(() => { if (text === null && back.current) { back.current = false; button.current?.focus(); } }, [text]);
  const stop = (byKey: boolean) => { back.current = byKey; setError(""); setText(null); };
  function finish(byKey: boolean) {
    if (text === null) return;
    const next = text.trim() === "" ? null : Number(text);
    if (next !== null && (!Number.isInteger(next) || next < 0 || next > max)) { setError(`Enter a whole number from 0 to ${max}.`); return; }
    stop(byKey);
    if (next !== value) onChange(next);
  }
  if (locked) return <PlainValue empty={value === null}>{value === null ? "None" : unit(value)}</PlainValue>;
  return <>
    {text === null
      ? <button ref={button} type="button" className="detail-value" aria-label={label} aria-description={value === null ? "None" : unit(value)} data-empty={value === null || undefined} onClick={() => setText(value === null ? "" : String(value))}>{value === null ? prompt : unit(value)}</button>
      : <input {...ownEscape} autoFocus className="detail-value detail-input" aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} inputMode="numeric" value={text} placeholder={`0 to ${max}`}
        onFocus={(event) => event.currentTarget.select()} onChange={(event) => { setText(event.target.value); setError(""); }} onBlur={() => finish(false)}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); finish(true); } if (event.key === "Escape") stop(true); }} />}
    {error && <p id={errorId} role="alert" className="detail-note text-destructive!">{error}</p>}
  </>;
}

/** What the arrow keys, Enter and the pointer do in a list under a field. The field keeps the focus. */
export function useOptions(count: number, choose: (index: number) => void, first = 0) {
  const id = useId();
  // Until somebody moves through the list, its first entry counts, whatever has been typed by then.
  const [active, setActive] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const current = Math.min(active ?? first, count - 1);
  useEffect(() => { if (current >= 0) list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" }); }, [current]);
  return {
    current, reset: () => setActive(null),
    /** Answers true when the key belonged to the list. */
    onKey(event: KeyboardEvent) {
      if (event.nativeEvent.isComposing) return true;
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && count) { event.preventDefault(); setActive(event.key === "ArrowDown" ? (current + 1) % count : current <= 0 ? count - 1 : current - 1); return true; }
      if (event.key === "Enter" && current >= 0) { event.preventDefault(); choose(current); return true; }
      return false;
    },
    field: { role: "combobox" as const, "aria-autocomplete": "list" as const, "aria-controls": `${id}-list`, "aria-activedescendant": current >= 0 ? `${id}-${current}` : undefined },
    list: { ref: list, id: `${id}-list`, role: "listbox" as const },
    option: (index: number) => ({
      id: `${id}-${index}`, "data-index": index, "data-active": index === current || undefined, role: "option" as const, className: "inline-option",
      onMouseMove: () => setActive(index),
      onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
      onClick: () => choose(index),
    }),
  };
}

/** Whether the focus went from an element to somewhere outside of it. */
export const leaves = (event: React.FocusEvent) => !event.currentTarget.contains(event.relatedTarget);
