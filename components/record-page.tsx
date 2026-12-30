"use client";

// The page of a record that holds other records: what it is, how far it is, and one list at a time.
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { CountBadge, RecordsCard } from "@/components/family";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The facts everybody asks for first, in one quiet row. */
export function RecordFacts({ label, children }: { label: string; children: ReactNode }) {
  return <dl className="record-facts" aria-label={label}>{children}</dl>;
}

export function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <div data-wide={wide || undefined}><dt>{label}</dt><dd>{children}</dd></div>;
}

/** How much is done: the words say it, the bar shows it. */
export function ProgressLine({ done, total, what = "issue" }: { done: number; total: number; what?: string }) {
  return <span className="progress-line">
    <span>{total ? `${done} of ${total} ${what}${total === 1 ? "" : "s"} done` : `No ${what}s yet`}</span>
    <span data-progress-track="" aria-hidden="true"><i data-progress-fill="neutral" style={{ width: `${total ? done / total * 100 : 0}%` }} /></span>
  </span>;
}

export type RecordTab = { value: string; label: string; count?: number; /** What there is to do in this tab. */ action?: ReactNode; content: ReactNode };

/** One card with a tab for each kind of content. The address remembers the tab, so a reload and a shared link open the same one. */
export function RecordTabs({ label, tabs }: { label: string; tabs: RecordTab[] }) {
  const search = useSearchParams();
  const asked = search.get("tab");
  const open = tabs.find((tab) => tab.value === asked) ?? tabs[0];
  function show(value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value === tabs[0].value) next.delete("tab"); else next.set("tab", value);
    window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next}` : ""}`);
  }
  return <RecordsCard className="record-tabs">
    <Tabs value={open.value} onValueChange={show} className="gap-0">
      <div className="record-tabs-head">
        <TabsList aria-label={label}>{tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value}>{tab.label}{Boolean(tab.count) && <CountBadge value={tab.count!} />}</TabsTrigger>)}</TabsList>
        {open.action && <div className="section-actions">{open.action}</div>}
      </div>
      {tabs.map((tab) => <TabsContent key={tab.value} value={tab.value}>{tab.content}</TabsContent>)}
    </Tabs>
  </RecordsCard>;
}
