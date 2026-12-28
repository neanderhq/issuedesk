"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Form = { what: string };
type Question = { what: string; leave: () => void };
type HistoryEvent = Event & { navigationType: string; destination: { key: string } };
type BrowserHistory = EventTarget & { traverseTo: (key: string) => void };

// Every form with typed text, so that closing one never unprotects another.
const unsaved = new Set<Form>();
let ask: ((question: Question) => void) | null = null;

/** Marks a form while it holds typed text. The returned function asks before this form closes. */
export function useUnsaved(changed: boolean, what: string) {
  const form = useRef<Form | null>(null);
  useEffect(() => {
    if (!changed) return;
    const mine = { what };
    form.current = mine;
    unsaved.add(mine);
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.has(mine)) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => {
      unsaved.delete(mine);
      window.removeEventListener("beforeunload", warn);
    };
  }, [changed, what]);
  return useCallback((close: () => void) => {
    if (form.current && unsaved.has(form.current) && ask) ask({ what: form.current.what, leave: close });
    else close();
  }, []);
}

export function hasUnsaved() {
  return unsaved.size > 0;
}

/** For leaving on purpose, after a save or after the person has agreed. */
export function forgetUnsaved() {
  unsaved.clear();
}

/** Asks before the page goes away, if a form on it holds typed text. */
export function beforeLeaving(leave: () => void) {
  if (!unsaved.size || !ask) { leave(); return; }
  const what = [...new Set([...unsaved].map((form) => form.what))].join(" and ");
  ask({ what, leave: () => { forgetUnsaved(); leave(); } });
}

export function LeaveGuard() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<Element | null>(null);

  useEffect(() => {
    ask = (next) => { setQuestion(next); setOpen(true); };
    // Before the router sees the click.
    const click = (event: MouseEvent) => {
      if (!unsaved.size || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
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
      if (navigationType !== "traverse" || !event.cancelable || !unsaved.size) return;
      event.preventDefault();
      beforeLeaving(() => history?.traverseTo(destination.key));
    };
    window.addEventListener("click", click, true);
    history?.addEventListener("navigate", travel);
    return () => {
      ask = null;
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
