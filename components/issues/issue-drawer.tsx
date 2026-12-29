"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useContext, useEffect, useRef, useState } from "react";
import { announceChange } from "@/components/live-updates/use-live-updates";
import { beforeLeaving, forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { closeIssue, IssueOrigin, newIssue, openedIssue, openIssue } from "./issue-address";
import { IssueDetail } from "./issue-detail";
import { hasOwnEscape } from "./inline";
import { emptyIssue, NewIssueForm } from "./new-issue-form";

/** The issue in the address, open over the page it was found on. `?issue=new` holds the form for a new one. */
export function IssueDrawer() {
  const asked = openedIssue(useSearchParams());
  const path = usePathname();
  const origin = useContext(IssueOrigin);
  // While it slides away it still shows what it held.
  const [last, setLast] = useState(asked);
  if (asked && asked !== last) setLast(asked);
  const [draft, setDraft] = useState(emptyIssue);
  const [creating, setCreating] = useState(false);
  const [session, setSession] = useState(0);
  const created = useRef<string | null>(null);
  useUnsaved(JSON.stringify(draft) !== JSON.stringify(emptyIssue()), "the new issue", true);
  // Another page has other rows, so the control that opened this one is gone.
  useEffect(() => { origin.trigger = null; }, [origin, path]);

  const settled = useRef<(() => Promise<void>) | null>(null);
  // Leaving a text saves it, and closing is leaving. Only what could not be saved is asked about.
  const close = () => {
    if (creating) return;
    if (!settled.current) { beforeLeaving(closeIssue); return; }
    void settled.current().then(() => setTimeout(() => beforeLeaving(closeIssue)));
  };
  return <Dialog open={Boolean(asked)} onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent variant="drawer" showCloseButton={false} aria-describedby={undefined}
      // With the list of people open, Escape closes only that list. A field that is being changed answers it, too.
      onEscapeKeyDown={(event) => { if (hasOwnEscape(event.target) || (event.target as HTMLElement).closest?.("[role=textbox][aria-activedescendant]")) event.preventDefault(); }}
      onOpenAutoFocus={(event) => { if (last !== newIssue) { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); } }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const row = [created.current, last].filter(Boolean).map((id) => document.querySelector<HTMLElement>(`[data-app-content] a[href="/issue/${CSS.escape(id!)}"]`)).find(Boolean);
        created.current = null;
        const target = origin.trigger?.isConnected ? origin.trigger : row ?? document.querySelector<HTMLElement>("[data-app-content] .search-input input");
        origin.trigger = null;
        target?.focus({ preventScroll: true });
      }}>
      {last === newIssue
        ? <NewIssueForm key={session} form={draft} setForm={setDraft} onBusy={setCreating} onClose={close} onCreated={(issue, open) => {
          created.current = issue.identifier;
          setDraft(emptyIssue());
          setSession((value) => value + 1);
          forgetUnsaved();
          // A picture that did not arrive is waiting there, ready to be sent again.
          if (open) openIssue(issue.identifier); else closeIssue();
          announceChange();
        }} />
        : last && <IssueDetail key={last} identifier={last} drawer={{ close, settled }} />}
    </DialogContent>
  </Dialog>;
}
