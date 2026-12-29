"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { earliestSupportedDate, latestSupportedDate } from "@/lib/date-format";
import { formatCalendarDay, parseCalendarDay } from "@/lib/dates";
import { RangeCalendar } from "./range-calendar";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type DateFieldProps = {
  id?: string; label?: string; value: string; onChange: (value: string) => void;
  /** A finished date: picked in the calendar, or typed and left. */
  onDone?: (value: string) => void;
  onFocus?: () => void; min?: string; max?: string; disabled?: boolean; required?: boolean; placeholder?: string;
};

// The browser's own date field follows the browser's language, so this one shows
// and reads the app's format. The calendar beside it is the picker.
export function DateField({ id, label, value, onChange, onDone, onFocus, min = earliestSupportedDate, max = latestSupportedDate, disabled, required, placeholder = "e.g. Nov 27, 2026" }: DateFieldProps) {
  const written = value ? formatCalendarDay(value) : "";
  const [text, setText] = useState(written);
  const [shownFor, setShownFor] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  if (value !== shownFor) { setShownFor(value); if (parseCalendarDay(text) !== value) setText(written); }
  const typed = parseCalendarDay(text);
  const problem = !text.trim() ? "" : !typed ? "Enter a date like Nov 27, 2026." : typed < min ? `Choose ${formatCalendarDay(min)} or later.` : typed > max ? `Choose ${formatCalendarDay(max)} or earlier.` : "";
  useEffect(() => { input.current?.setCustomValidity(problem); }, [problem]);
  return <Input ref={input} id={id} aria-label={label} aria-invalid={Boolean(problem) || undefined} autoComplete="off" placeholder={placeholder} disabled={disabled} required={required} value={text} onFocus={onFocus}
    onChange={(event) => { setText(event.target.value); onChange(parseCalendarDay(event.target.value)); }}
    onKeyDown={(event) => { if (event.key === "Enter" && onDone && !problem) { event.preventDefault(); onDone(typed); } }}
    onBlur={() => {
      if (value) setText(written);
      if (!problem) onDone?.(typed);
      else input.current?.reportValidity();
    }} />;
}

/** The calendar in a small window. The trigger stays what the page needs it to be. */
export function DateMenu({ label, value, onPick, rangeStart = "", rangeEnd = "", open, onOpenChange, clear, children }: {
  label: string; value: string; onPick: (value: string) => void; rangeStart?: string; rangeEnd?: string; open?: boolean; onOpenChange?: (open: boolean) => void; clear?: string; children: ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const change = onOpenChange ?? setOwn;
  const pick = (next: string) => { change(false); onPick(next); };
  return <Popover open={open ?? own} onOpenChange={change}>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent align="start" className="date-popover" aria-label={`${label} calendar`}>
      <RangeCalendar label={label} value={value} rangeStart={rangeStart} rangeEnd={rangeEnd} onChange={pick} />
      {clear && value && <Button type="button" variant="ghost" className="mt-2 w-full" onClick={() => pick("")}>{clear}</Button>}
    </PopoverContent>
  </Popover>;
}

/** A date to type or to pick. */
export function DatePicker({ label, ...field }: DateFieldProps & { label: string }) {
  return <div className="date-field">
    <DateField {...field} label={field.id ? undefined : label} />
    <DateMenu label={label} value={field.value} onPick={(next) => { field.onChange(next); field.onDone?.(next); }}>
      <button type="button" aria-label={`Open the ${label.toLowerCase()} calendar`} disabled={field.disabled} onClick={field.onFocus}><CalendarDays aria-hidden="true" /></button>
    </DateMenu>
  </div>;
}
