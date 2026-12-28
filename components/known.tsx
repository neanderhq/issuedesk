"use client";

import { createContext, useCallback, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

// What every page showed last, so returning to it never starts blank.
const KnownContext = createContext<Map<string, unknown>>(new Map());

/** Remount it for another person or role: that also discards everything it remembers. */
export function KnownScope({ children }: { children: ReactNode }) {
  const [known] = useState(() => new Map<string, unknown>());
  return <KnownContext value={known}>{children}</KnownContext>;
}

/**
 * State that outlives its page. `seen` says whether this key has had an answer.
 * A new key without one keeps showing the last value until its own arrives.
 */
export function useKnownState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>, boolean] {
  const known = useContext(KnownContext);
  const read = (fallback: T) => ({ key, seen: known.has(key), value: known.has(key) ? known.get(key) as T : fallback });
  const [state, setState] = useState(() => read(initial));
  let shown = state;
  if (state.key !== key) { shown = read(state.value); setState(shown); }
  const [first] = useState(() => initial);
  const set = useCallback((next: SetStateAction<T>) => {
    const value = typeof next === "function" ? (next as (before: T) => T)(known.has(key) ? known.get(key) as T : first) : next;
    known.set(key, value);
    setState((current) => current.key === key ? { key, seen: true, value } : current);
  }, [known, key, first]);
  return [shown.value, set, shown.seen];
}

/** Finds something another page has already loaded, to show it while the full answer is on its way. */
export function useFindKnown() {
  const known = useContext(KnownContext);
  return useCallback(<T,>(prefix: string, find: (value: T) => boolean): T | undefined => {
    for (const [key, value] of known) if (key.startsWith(prefix) && find(value as T)) return value as T;
  }, [known]);
}
