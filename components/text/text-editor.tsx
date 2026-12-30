"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { afterPress } from "@/lib/after-press";
import { picturesIn } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { FormattedText } from "./formatted-text";
import { useAddedPictures } from "./pictures";
import type { Start, WriterProps } from "./writer";

type Ready = ComponentType<WriterProps & { start: Start }>;
// The editor is large, so nobody loads it for reading. It arrives when somebody starts to write, and only once.
let ready: Ready | null = null;
let arriving: Promise<Ready> | null = null;
const load = () => arriving ??= import("./writer").then((module) => (ready = module.default), (cause: unknown) => { arriving = null; throw cause; });

export const longestText = 20_000;

/** What stands in the way of saving a text, or nothing. */
export function useTextProblem(value: string) {
  const added = useAddedPictures();
  if (value.length > longestText) return { text: `This text is ${(value.length - longestText).toLocaleString("en-US")} characters too long.`, wait: false };
  const own = added.size ? [...picturesIn(value)].map((id) => added.get(id)) : [];
  if (own.some((picture) => picture?.state === "sending")) return { text: "A picture is still uploading.", wait: true };
  if (own.some((picture) => picture?.state === "failed")) return { text: "A picture is not uploaded. Try it again or remove it.", wait: false };
  return null;
}

/**
 * The one editor of every long text. Until its larger part has arrived, a plain box takes its place,
 * and it stays the place to write if that part cannot be loaded.
 */
export function TextEditor({ title, className, focusOnStart = false, startAt = null, ...props }: WriterProps & { title?: ReactNode; className?: string; /** Goes to the text as soon as it is there. */ focusOnStart?: boolean; /** Where the text was pressed, from the top left corner of its words: the cursor goes there. */ startAt?: { left: number; top: number } | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [Writer, setWriter] = useState<Ready | null>(() => ready);
  // Where somebody writes in the plain box, up to the moment the editor takes over.
  const start = useRef<{ focus: boolean; caret: number | null; point: { left: number; top: number } | null; typed?: boolean }>({ focus: focusOnStart, caret: null, point: startAt });
  const [wanted, setWanted] = useState(!props.compact || focusOnStart);
  const [failed, setFailed] = useState(false);
  const [writing, setWriting] = useState(focusOnStart);
  // The menus and windows of the toolbar belong to the text, wherever they are drawn.
  const inside = useRef(focusOnStart);
  // The toolbar already stood there when the editor arrived, so it does not come in a second time.
  const [late, setLate] = useState(false);
  const composing = useRef(false);
  const problem = useTextProblem(props.value);

  useEffect(() => {
    if (Writer || !wanted) return;
    let here = true;
    const swap = (next: Ready) => {
      if (!here) return;
      // A word that is being put together with an input method is finished first.
      if (composing.current) { box.current?.addEventListener("compositionend", () => setTimeout(() => swap(next)), { once: true }); return; }
      setLate(inside.current);
      setWriter(() => next);
    };
    load().then(swap, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [Writer, wanted]);

  const leave = () => {
    inside.current = false;
    afterPress(() => { if (!inside.current && document.hasFocus()) { setWriting(false); setLate(false); } });
  };
  const focus = () => frame.current?.querySelector<HTMLElement>("[role=textbox], textarea")?.focus();
  return <>
    {title && <Label asChild><span onClick={focus}>{title}</span></Label>}
    <div ref={frame} className={cn("text-editor", className)} data-compact={props.compact || undefined} data-flat={props.flat || undefined} data-active={writing || undefined} data-late={late || undefined} data-empty={!props.value || undefined} data-writing={!props.compact || writing || props.value ? "" : undefined} data-disabled={props.disabled || undefined}
      onFocus={() => { inside.current = true; setWriting(true); setWanted(true); }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) leave(); }}>
      {Writer ? <Writer {...props} invalid={props.invalid || Boolean(problem && !problem.wait)} start={start} />
        : <>
          {!props.compact && !failed && <div className="text-toolbar" aria-hidden="true" />}
          {/* A saved text is shown as it looks until it can be changed. */}
          {props.value && !failed && !focusedBox(box.current)
            ? <div className="writing-area" aria-busy="true" aria-label={props.label}><FormattedText value={props.value} /></div>
            : <Textarea ref={box} id={props.id} aria-label={props.label} aria-describedby={props.describedBy} placeholder={props.placeholder} disabled={props.disabled} value={props.value} autoFocus={focusOnStart}
              onFocus={() => { start.current.focus = true; }} onBlur={() => { start.current.focus = false; }} onSelect={(event) => { start.current.caret = event.currentTarget.selectionEnd; }}
              onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
              onChange={(event) => { start.current.typed = true; start.current.caret = event.target.selectionEnd; props.onChange(event.target.value); }} onKeyDown={(event) => { if (props.onSubmit && (event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); props.onSubmit(); } }} />}
          {failed && <p className="writing-problem">Formatting could not be loaded. You can write without it.</p>}
        </>}
    </div>
    {problem && !problem.wait && <p role="alert" className="text-xs text-destructive">{problem.text}</p>}
  </>;
}

const focusedBox = (box: HTMLTextAreaElement | null) => box !== null && document.activeElement === box;
