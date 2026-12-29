"use client";

import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type IssueMovePlacement, type IssueRecord } from "./issue-api";

type MovableIssue = Pick<IssueRecord, "id" | "identifier" | "archivedAt"> & { status: string };

export function IssueMoveControl<T extends MovableIssue>({ issue, issues, statuses, disabled = false, onMove, edit }: {
  issue: T;
  issues: T[] | (() => T[]);
  statuses: readonly T["status"][];
  disabled?: boolean;
  edit?: () => void;
  onMove: (issue: T, status: T["status"], placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
}) {
  // A long list has hundreds of these, so the window exists from the first press on.
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [targetStatus, setTargetStatus] = useState<T["status"]>(issue.status);
  const currentGroup = !open ? [] : (typeof issues === "function" ? issues() : issues).filter((item) => item.status === issue.status && !item.archivedAt);
  const currentIndex = currentGroup.findIndex((item) => item.id === issue.id);
  const sameStatus = targetStatus === issue.status;

  async function move(placement: IssueMovePlacement) {
    let relativeIssueId: string | undefined;
    if (placement === "before" || placement === "after") {
      const relativeIndex = placement === "before" ? currentIndex - 1 : currentIndex + 1;
      relativeIssueId = currentGroup[relativeIndex]?.id;
      if (!relativeIssueId) return;
    }
    if (await onMove(issue, targetStatus, placement, relativeIssueId)) setOpen(false);
  }

  const show = (next: boolean) => { if (next) setTargetStatus(issue.status); setUsed(true); setOpen(next); };
  const button = <Button type="button" variant="ghost" size="icon" className="issue-more" disabled={disabled} aria-haspopup="dialog" aria-label={`More actions for ${issue.identifier}`} onClick={used ? undefined : () => show(true)}><Ellipsis aria-hidden="true" /></Button>;
  if (!used) return button;
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger asChild>{button}</PopoverTrigger>
    <PopoverContent onCloseAutoFocus={event => { if (document.activeElement?.matches("input,textarea")) event.preventDefault(); }} align="end" className="w-64 max-w-[calc(100vw-2rem)] p-3">
      <div className="grid gap-3">
        <PopoverTitle>Actions for {issue.identifier}</PopoverTitle>
        {edit && <Button variant="ghost" onClick={() => { setOpen(false); edit(); }}>Edit</Button>}
        <span className="text-xs text-muted-foreground">Move to</span>
        <Select value={targetStatus} onValueChange={(value) => setTargetStatus(value)}>
          <SelectTrigger aria-label={`Move ${issue.identifier} to status`} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{statuses.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}</SelectContent>
        </Select>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" disabled={disabled || (sameStatus && currentIndex === 0)} onClick={() => void move("top")}>Top</Button>
          <Button type="button" variant="outline" disabled={disabled || !sameStatus || currentIndex <= 0} onClick={() => void move("before")}>Up</Button>
          <Button type="button" variant="outline" disabled={disabled || !sameStatus || currentIndex < 0 || currentIndex >= currentGroup.length - 1} onClick={() => void move("after")}>Down</Button>
          <Button type="button" variant="outline" disabled={disabled || (sameStatus && currentIndex === currentGroup.length - 1)} onClick={() => void move("bottom")}>Bottom</Button>
        </div>
        {!sameStatus && <p className="text-xs text-muted-foreground">Up and down move within the current status. Use top or bottom when changing status.</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
