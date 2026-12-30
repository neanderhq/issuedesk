"use client";

import { useEffect, useRef } from "react";
import { sessionFetch } from "@/components/session/session";

type ChangeResponse = { cursor: string };
const changedHere = "records-changed";

/** Something was saved in a window over the page. The page below shows it at once. */
export function announceChange() {
  window.dispatchEvent(new Event(changedHere));
}

/** Runs `onChange` when anybody changed something. `own` also answers to this page's own windows. */
export function useLiveUpdates(onChange: () => void | Promise<void>, own = true) {
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!own) return;
    const here = () => { void onChangeRef.current(); };
    window.addEventListener(changedHere, here);
    return () => window.removeEventListener(changedHere, here);
  }, [own]);

  useEffect(() => watch(() => onChangeRef.current()), []);
}

// The page, the menu and an open window all follow the same changes, so they share one question to the server.
const watchers = new Set<() => void | Promise<void>>();
let stop = () => {};
let ask: () => void = () => {};

function watch(watcher: () => void | Promise<void>) {
  watchers.add(watcher);
  if (watchers.size === 1) start();
  else ask();
  return () => {
    watchers.delete(watcher);
    if (!watchers.size) stop();
  };
}

function start() {
  let cursor: string | null = null;
  let checking = false;
  let active = true;

  async function checkForChanges() {
    if (!active || document.hidden || checking) return;
    checking = true;
    try {
      const response = await sessionFetch("/api/changes", { cache: "no-store" });
      if (!response.ok || !active) return;
      const current = await response.json() as ChangeResponse;
      const changed = cursor !== null && cursor !== current.cursor;
      cursor = current.cursor;
      if (changed) await Promise.allSettled([...watchers].map(async (watcher) => watcher()));
    } catch {
      return;
    } finally {
      checking = false;
    }
  }

  ask = () => { void checkForChanges(); };
  const interval = window.setInterval(ask, 3000);
  document.addEventListener("visibilitychange", ask);
  ask();
  stop = () => {
    active = false;
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", ask);
  };
}
