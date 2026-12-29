"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { GripVertical } from "lucide-react";
import type { IssueMovePlacement, IssueRecord, IssueStatus } from "./issue-api";
import type { IssueGroup } from "./issue-table";

type Place = { status: IssueStatus; placement: IssueMovePlacement; relativeId?: string };
type Move = (issue: IssueRecord, status: IssueStatus, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;

/** The handle of a row. It is there under the pointer and for the keyboard: the arrow keys move the row. */
export function RowHandle({ issue }: { issue: IssueRecord }) {
  return <button type="button" className="row-handle" data-drag={issue.id} aria-label={`Move ${issue.identifier}`} aria-description="Drag it, or press the up and down arrow keys" aria-keyshortcuts="ArrowUp ArrowDown"><GripVertical aria-hidden="true" /></button>;
}

/** Rows that are put in order by dragging. One set of listeners serves the whole table, so a long list stays as light as before. */
export function useRowDrag({ table, groups, grouped, locked, move }: { table: RefObject<HTMLTableElement | null>; groups: IssueGroup[]; grouped: boolean; locked: boolean; move: Move }) {
  const line = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<IssueRecord | null>(null);
  const [said, setSaid] = useState("");
  const now = useRef({ groups, grouped, locked, move });
  useEffect(() => { now.current = { groups, grouped, locked, move }; });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const find = (id?: string) => now.current.groups.flatMap((group) => group.issues).find((issue) => issue.id === id);
  /** The rows an issue is in order with. Without headings a list can hold several statuses, and a drag does not change them. */
  const peers = (issue: IssueRecord) => now.current.groups.flatMap((group) => group.issues).filter((item) => item.status === issue.status);

  async function go(issue: IssueRecord, place: Place) {
    if (!await now.current.move(issue, place.status, place.placement, place.relativeId)) return;
    const saved = find(issue.id);
    const list = saved ? peers(saved) : [];
    if (saved) setSaid(`${saved.identifier} is now ${list.indexOf(saved) + 1} of ${list.length} in ${saved.status}.`);
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    const handle = (event.target as Element).closest<HTMLElement>("[data-drag]");
    const issue = find(handle?.dataset.drag);
    if (!handle || !issue || event.button || now.current.locked || stop.current) return;
    const from = { x: event.clientX, y: event.clientY };
    const row = handle.closest("tr")!;
    let at = from, place: Place | null = null, moving = false, frame = 0;

    const look = () => {
      const box = table.current!.getBoundingClientRect();
      // Over the names, wherever the pointer went sideways.
      const over = document.elementFromPoint(Math.min(box.left + 80, window.innerWidth - 1), Math.max(0, Math.min(at.y, window.innerHeight - 1)))?.closest<HTMLElement>("tr");
      if (!over || !table.current!.contains(over)) return;
      place = null;
      const edges = over.getBoundingClientRect();
      const group = now.current.groups.find((item) => item.name === over.closest("tbody")?.dataset.group);
      const other = find(over.dataset.issue);
      let y = 0;
      if (other && (now.current.grouped || other.status === issue.status)) {
        const after = at.y > edges.top + edges.height / 2;
        const status = now.current.grouped ? group!.name as IssueStatus : issue.status;
        const list = peers(other), before = list[list.indexOf(other) + (after ? 1 : -1)];
        if (other.id !== issue.id && before?.id !== issue.id) place = { status, placement: after ? "after" : "before", relativeId: other.id };
        y = after ? edges.bottom : edges.top;
      } else if (!other && group && group.issues[0]?.id !== issue.id) {
        place = { status: group.name as IssueStatus, placement: "top" };
        y = edges.bottom;
      }
      line.current!.style.cssText = place ? `display:block;left:${box.left}px;width:${box.width}px;top:${y - 1}px` : "";
    };
    const step = () => {
      frame = requestAnimationFrame(step);
      const edge = 72, speed = at.y < edge + 56 ? (at.y - edge - 56) / 6 : at.y > window.innerHeight - edge ? (at.y - window.innerHeight + edge) / 6 : 0;
      if (speed) { window.scrollBy(0, Math.max(-14, Math.min(14, speed))); look(); }
    };
    const follow = (next: globalThis.PointerEvent) => {
      at = { x: next.clientX, y: next.clientY };
      if (!moving) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < 4) return;
        moving = true;
        setHeld(issue);
        row.dataset.held = "";
        document.documentElement.dataset.dragging = "";
        frame = requestAnimationFrame(step);
      }
      if (card.current) card.current.style.transform = `translate(${at.x + 14}px, ${at.y - 18}px)`;
      look();
    };
    const end = (drop: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      delete row.dataset.held;
      delete document.documentElement.dataset.dragging;
      if (line.current) line.current.style.cssText = "";
      stop.current = null;
      setHeld(null);
      if (drop && moving && place) void go(issue, place);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (pressed: globalThis.KeyboardEvent) => { if (pressed.key === "Escape") { pressed.preventDefault(); pressed.stopPropagation(); end(false); } };
    stop.current = cancel;
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const id = (event.target as HTMLElement).dataset?.drag;
    if (!id || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const issue = find(id);
    if (!issue || now.current.locked) return;
    const list = peers(issue), next = list[list.indexOf(issue) + (event.key === "ArrowUp" ? -1 : 1)];
    if (!next) return setSaid(`${issue.identifier} is ${event.key === "ArrowUp" ? "first" : "last"} in ${issue.status}.`);
    void go(issue, { status: issue.status, placement: event.key === "ArrowUp" ? "before" : "after", relativeId: next.id });
    // The row changed its place in the page, which takes the focus away.
    requestAnimationFrame(() => table.current?.querySelector<HTMLElement>(`[data-drag="${CSS.escape(id)}"]`)?.focus());
  }

  const shown = <>
    <div ref={line} className="drop-line" aria-hidden="true" />
    <div ref={card} className="held-row" data-shown={held ? "" : undefined} aria-hidden="true">{held && <><small>{held.identifier}</small><span>{held.title}</span></>}</div>
    <p className="sr-only" role="status">{said}</p>
  </>;
  return { onPointerDown, onKeyDown, shown };
}
