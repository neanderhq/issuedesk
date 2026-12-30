"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** The details beside an issue. Only a box that scrolls keeps the wheel for itself: over a short one the page scrolls. */
export function DetailsBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const outer = box.current, inner = content.current;
    if (!outer || !inner) return;
    const watch = new ResizeObserver(() => setLong(outer.scrollHeight > outer.clientHeight + 1));
    watch.observe(outer);
    watch.observe(inner);
    return () => watch.disconnect();
  }, []);
  return <aside ref={box} className="issue-details" aria-label="Details" data-long={long || undefined}><div ref={content}>{children}</div></aside>;
}
