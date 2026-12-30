"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { sessionEnded } from "./session";

type Form = { what: string; stays?: boolean };
type Question = { what: string; leave: () => void };
type HistoryEvent = Event & { navigationType: string; destination: { key: string } };
type BrowserHistory = EventTarget & { traverseTo: (key: string) => void };

// Every form with typed text, so that closing one never unprotects another.
const unsaved = new Set<Form>();
const atRisk = () => [...unsaved].filter((form) => !form.stays);
/** Text that is saved on leaving it: `pending` while something of it is not saved yet. */
type Saver = { what: string; pending: () => boolean; /** "asking" when another question about the text is open already. */ finish: () => Promise<"saved" | "refused" | "asking"> };
const savers = new Set<Saver>();
const saving = () => [...savers].filter((saver) => saver.pending());
/** The person has agreed to lose what is typed. It holds until they do anything else. */
let agreed = false;
const held = () => !agreed && atRisk().length + saving().length > 0;
let ask: ((question: Question) => void) | null = null;

/**
 * Marks a form while it holds typed text. The returned function asks before this form closes.
 * A draft that `stays` is still there on every page, so only a reload or signing out can lose it.
 */
export function useUnsaved(changed: boolean, what: string, stays = false) {
  const form = useRef<Form | null>(null);
  // Before the screen is drawn. Escape right after a failed save would find the text unprotected otherwise.
  useLayoutEffect(() => {
    if (!changed) return;
    const mine = { what, stays };
    form.current = mine;
    unsaved.add(mine);
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.has(mine)) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => {
      unsaved.delete(mine);
      window.removeEventListener("beforeunload", warn);
    };
  }, [changed, what, stays]);
  return useCallback((close: () => void) => {
    // The key or click was meant for the sign-in dialog, which is just appearing on top.
    if (sessionEnded()) return;
    if (form.current && unsaved.has(form.current) && ask) ask({ what: form.current.what, leave: close });
    else close();
  }, []);
}

/** Lets the page wait for a text that is saved on leaving it. Only what could not be saved is asked about. */
export function useSavedOnLeaving(saver: Saver) {
  const latest = useRef(saver);
  useEffect(() => { latest.current = saver; });
  useEffect(() => {
    const mine: Saver = { what: latest.current.what, pending: () => latest.current.pending(), finish: () => latest.current.finish() };
    const warn = (event: BeforeUnloadEvent) => { if (!agreed && mine.pending()) event.preventDefault(); };
    savers.add(mine);
    window.addEventListener("beforeunload", warn);
    return () => { savers.delete(mine); window.removeEventListener("beforeunload", warn); };
  }, []);
}

export function hasUnsaved() {
  return unsaved.size > 0;
}

/** For leaving on purpose, after a save or after the person has agreed. */
export function forgetUnsaved() {
  unsaved.clear();
}

/** Asks before the page goes away, if a form on it holds typed text. What is saved on leaving is saved first. */
export function beforeLeaving(leave: () => void) {
  const first = saving();
  // The timeout lets the form take in what has been saved.
  if (first.length) { void Promise.all(first.map((saver) => saver.finish())).then((ends) => { if (!ends.includes("asking")) setTimeout(() => askFirst(leave, first.filter((_, index) => ends[index] === "refused").map((saver) => saver.what))); }); return; }
  askFirst(leave);
}

function askFirst(leave: () => void, notSaved: string[] = []) {
  const forms = atRisk();
  if (!(forms.length + notSaved.length) || !ask) { leave(); return; }
  const what = [...new Set([...forms.map((form) => form.what), ...notSaved])].join(" and ");
  ask({ what, leave: () => { for (const form of forms) unsaved.delete(form); agreed = true; leave(); } });
}

export function LeaveGuard() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<Element | null>(null);

  useEffect(() => {
    ask = (next) => { setQuestion(next); setOpen(true); };
    // Before the router sees the click.
    const click = (event: MouseEvent) => {
      if (!held() || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (!url.protocol.startsWith("http") || (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      beforeLeaving(() => { if (link.isConnected) link.click(); else location.assign(link.href); });
    };
    // Back and Forward. Browsers without this event ask only when the whole page goes away.
    const history = (window as { navigation?: BrowserHistory }).navigation;
    const travel = (event: Event) => {
      const { navigationType, destination } = event as HistoryEvent;
      if (navigationType !== "traverse" || !event.cancelable || !held()) return;
      event.preventDefault();
      beforeLeaving(() => history?.traverseTo(destination.key));
    };
    const again = () => { agreed = false; };
    window.addEventListener("pointerdown", again, true);
    window.addEventListener("keydown", again, true);
    window.addEventListener("click", click, true);
    history?.addEventListener("navigate", travel);
    return () => {
      ask = null;
      window.removeEventListener("pointerdown", again, true);
      window.removeEventListener("keydown", again, true);
      window.removeEventListener("click", click, true);
      history?.removeEventListener("navigate", travel);
    };
  }, []);

  return <AlertDialog open={open} onOpenChange={setOpen}>
    <AlertDialogContent
      onOpenAutoFocus={() => { returnFocus.current = document.activeElement; }}
      onCloseAutoFocus={(event) => { event.preventDefault(); if (returnFocus.current instanceof HTMLElement && returnFocus.current.isConnected) returnFocus.current.focus(); }}>
      <AlertDialogHeader>
        <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
        <AlertDialogDescription>What you typed in {question?.what} isn’t saved and will be lost.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep editing</AlertDialogCancel>
        <AlertDialogAction onClick={() => question?.leave()}>Leave</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
