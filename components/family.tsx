"use client";

// Small parts that every list, form and window here shares. Their looks are in app/family.css.
import { useEffect, useId, useState, type ComponentProps, type CSSProperties, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { AlertCircle, Bookmark, ChevronDown, RotateCw } from "lucide-react";
import { InitialsAvatar } from "@/components/initials-avatar";
import { allPlaces } from "@/components/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type Option = { value: string; label: string; show?: ReactNode; disabled?: boolean };

/** True once waiting takes longer than a moment, so that quick answers never flash a loader. */
export function useSlow(pending: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 140);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [pending]);
  return pending && slow;
}

/**
 * A dropdown whose label is for screen readers. `prefix` says inside the control what it is for.
 * Its list exists from the first time somebody turns to it: some hold hundreds of issues.
 */
export function Choice({ label, value, onChange, options, prefix, placeholder, disabled, id }: {
  label: string; value: string; onChange: (value: string) => void; options: Option[]; prefix?: string; placeholder?: string; disabled?: boolean; id?: string;
}) {
  const [used, setUsed] = useState(false);
  const chosen = options.find((option) => option.value === value);
  const field = <Select value={value} onValueChange={onChange} onOpenChange={(open) => { if (open) setUsed(true); }} disabled={disabled}>
    <SelectTrigger id={id} aria-label={label} title={chosen?.label} className="w-full min-w-0" onFocus={() => setUsed(true)}><SelectValue placeholder={placeholder ?? label}>{chosen && (chosen.show ?? chosen.label)}</SelectValue></SelectTrigger>
    {used && <SelectContent>{options.map((option) => <SelectItem key={option.value} value={option.value} disabled={option.disabled}>{option.show ?? option.label}</SelectItem>)}</SelectContent>}
  </Select>;
  return prefix ? <Prefixed text={prefix}>{field}</Prefixed> : field;
}

/** Puts a quiet word inside the start of a field. */
export function Prefixed({ text, children }: { text: string; children: ReactNode }) {
  return <div className="prefixed" style={{ "--prefix": `${text.length * .62 + .5}em` } as CSSProperties}><span className="prefix" aria-hidden="true">{text}</span>{children}</div>;
}

export function CountBadge({ value }: { value: number }) {
  return <span data-count-badge="" aria-hidden="true">{value > 99 ? "99+" : value}</span>;
}

type Tone = "quiet" | "moving" | "done" | "stopped";
const tones: Record<string, Tone> = {
  "In Progress": "moving", "In Review": "moving", Active: "moving", Upcoming: "quiet", "At risk": "moving",
  Done: "done", Completed: "done", "On track": "done",
  Canceled: "stopped", "Off track": "stopped", Blocked: "stopped", Failed: "stopped", Expired: "quiet",
};
/** A record's state: a dot and a tint, the same words and colors everywhere. */
export function StatusBadge({ children, tone }: { children: string; tone?: Tone }) {
  return <Badge variant="outline" className={`status status-${tone ?? tones[children] ?? "quiet"}`}><span className="status-dot" />{children}</Badge>;
}

export function PersonPill({ id, name }: { id?: string | null; name: string }) {
  return <span className="person-pill"><InitialsAvatar id={id} name={name} size="tiny" /><span>{name}</span></span>;
}

/** The head of a list: one title with its line of help, and what there is to do at the right. */
export function SectionHeader({ title, level = 1, description, children }: { title: ReactNode; level?: 1 | 2; description?: ReactNode; children?: ReactNode }) {
  const Heading = level === 1 ? "h1" : "h2";
  return <div className="section-header">
    <div><Heading>{title}</Heading>{description && <p>{description}</p>}</div>
    {children && <div className="section-actions">{children}</div>}
  </div>;
}

/** A list over the whole page. */
export function RecordsCard({ children, className = "", ...props }: ComponentProps<typeof Card>) {
  return <Card className={`records-card records-flush ${className}`} {...props}>{children}</Card>;
}

/** Nothing here: the icon is the one the page has in the menu. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const path = usePathname();
  const Icon = allPlaces.findLast((place) => path.startsWith(place.href))?.icon ?? Bookmark;
  return <div className="empty-state"><span className="empty-icon" aria-hidden="true"><Icon /></span><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}

/** A whole page with one thing to say, and the way on. */
export function NoticePage({ title, children, action }: { title: string; children: ReactNode; action: ReactNode }) {
  return <section className="notice-page"><h1>{title}</h1><p>{children}</p><div>{action}</div></section>;
}

/** What went wrong, with the way to try again beside it. */
export function Problem({ title, children, retry, label = "Try again" }: { title: string; children?: ReactNode; retry?: () => void; label?: string }) {
  return <Alert variant="destructive" className="min-w-0"><AlertCircle /><AlertTitle>{title}</AlertTitle>
    <AlertDescription className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{children}</span>{retry && <Button type="button" variant="outline" onClick={retry}><RotateCw />{label}</Button>}</AlertDescription>
  </Alert>;
}

/** One card under Settings: what it is, what there is to do, and its content. */
export function SettingsCard({ title, description, actions, children, id }: { title: string; description?: ReactNode; actions?: ReactNode; children?: ReactNode; id?: string }) {
  const heading = useId();
  return <section id={id} aria-labelledby={heading} className="settings-card">
    <div className="settings-card-head"><div><h2 id={heading}>{title}</h2>{description && <p>{description}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>
    {children}
  </section>;
}

/** Asks before something that cannot simply be undone. It stays open, with the reason, when that fails. */
export function Confirm({ open, title, children, action, cancel = "Cancel", busy = false, error, onConfirm, onClose, focusAfter }: {
  open: boolean; title: string; children: string; action: string; cancel?: string; busy?: boolean; error?: string; onConfirm: () => void; onClose: () => void;
  /** Where the work goes on, if not at the control that asked. */ focusAfter?: () => HTMLElement | null;
}) {
  // The words stay while the window closes.
  const [words, setWords] = useState({ title, children });
  if (open && (words.title !== title || words.children !== children)) setWords({ title, children });
  return <AlertDialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <AlertDialogContent onCloseAutoFocus={focusAfter && ((event) => { event.preventDefault(); focusAfter()?.focus(); })}>
      <AlertDialogHeader><AlertDialogTitle>{words.title}</AlertDialogTitle><AlertDialogDescription>{words.children}</AlertDialogDescription></AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>{cancel}</AlertDialogCancel><Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>{action}</Button></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/**
 * A value that opens its list right where it stands. A long table has thousands of
 * these, so each is a plain button until somebody presses it.
 */
export function ValueSelect({ label, value, options, onChange, disabled, children, empty, className = "value-cell", goTo }: {
  label: string; value: string; options: () => Option[]; onChange: (value: string) => void; disabled?: boolean; children: ReactNode; empty?: boolean; className?: string; /** Where the writing goes on after a choice. */ goTo?: RefObject<HTMLElement | null>;
}) {
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const start = () => { setUsed(true); setOpen(true); };
  if (!used) return <button type="button" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-label={label} data-value="" data-empty={empty || undefined} className={className} disabled={disabled}
    onClick={start} onKeyDown={(event) => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); start(); } }}>
    {children}<ChevronDown aria-hidden="true" />
  </button>;
  const list = options();
  return <Select value={value} open={open} onOpenChange={setOpen} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger aria-label={label} data-empty={empty || undefined} className={className}><SelectValue>{children}</SelectValue></SelectTrigger>
    <SelectContent onCloseAutoFocus={goTo && ((event) => { event.preventDefault(); goTo.current?.focus(); })}>{list.map((option) => <SelectItem key={option.value} value={option.value} disabled={option.disabled}>{option.show ?? option.label}</SelectItem>)}</SelectContent>
  </Select>;
}
