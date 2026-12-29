"use client";

import Link, { useLinkStatus } from "next/link";
import { createContext, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useSlow } from "@/components/family";

type Report = (link: symbol, href: string, pending: boolean) => void;
const ReportContext = createContext<Report>(() => {});
const ComingContext = createContext<string | null>(null);

/** Knows which page a pressed link is still waiting for. */
export function PageLinks({ children }: { children: ReactNode }) {
  const [coming, setComing] = useState<{ link: symbol; path: string } | null>(null);
  const report = useMemo<Report>(() => (link, href, pending) => setComing((current) => pending ? { link, path: href.split(/[?#]/)[0] } : current?.link === link ? null : current), []);
  return <ReportContext value={report}><ComingContext value={coming?.path ?? null}>{children}</ComingContext></ReportContext>;
}

/**
 * The page a link leads to while it is not here yet, and whether that takes long enough for a loader.
 * Until then the open page stays.
 */
export function useComing() {
  const path = usePathname();
  const coming = useContext(ComingContext);
  const waiting = coming !== null && coming !== path;
  return { coming: waiting ? coming : null, slow: useSlow(waiting) };
}

function Waiting({ href }: { href: string }) {
  const { pending } = useLinkStatus();
  const report = useContext(ReportContext);
  const [link] = useState(() => Symbol());
  useEffect(() => {
    report(link, href, pending);
    return () => report(link, href, false);
  }, [report, link, href, pending]);
  return null;
}

/**
 * A link to a page of this app. No page holds data itself, so it is fetched when somebody turns to the link:
 * by the time it is pressed the page is there. `prefetch` fetches it with the page the link is on.
 */
export function PageLink({ href, prefetch, children, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const [near, setNear] = useState(false);
  const come = () => setNear(true);
  return <Link href={href} prefetch={prefetch || near} {...props}
    onPointerEnter={(event) => { come(); props.onPointerEnter?.(event); }} onFocus={(event) => { come(); props.onFocus?.(event); }}>
    {children}<Waiting href={href} />
  </Link>;
}
