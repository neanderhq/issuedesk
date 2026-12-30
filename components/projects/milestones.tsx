"use client";

import { ArrowDown, ArrowUp, Ellipsis, Pencil, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/family";
import { ProgressLine } from "@/components/record-page";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateValue, formatDate } from "@/lib/date-format";
import type { ProjectMilestone } from "./project-detail";

/** The stages of a project in their order: read here, changed in a window. */
export function Milestones({ milestones, locked, busy, onEdit, onMove, onDelete }: {
  milestones: ProjectMilestone[]; locked: boolean; busy: boolean; onEdit: (milestone: ProjectMilestone) => void; onMove: (index: number, direction: -1 | 1) => void; onDelete: (milestone: ProjectMilestone) => void;
}) {
  if (!milestones.length) return <EmptyState title="No milestones yet">Milestones split the project into stages, each with its own date and issues.</EmptyState>;
  const today = dateValue();
  return <Table aria-label="Milestones" className="milestone-table">
    <TableHeader><TableRow><TableHead>Milestone</TableHead><TableHead>Target date</TableHead><TableHead>Issues</TableHead><TableHead>Points</TableHead>{!locked && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
    <TableBody>{milestones.map((milestone, index) => {
      const { doneIssues, totalIssues, donePoints, totalPoints } = milestone.progress;
      const late = Boolean(milestone.targetDate && milestone.targetDate < today && doneIssues < totalIssues);
      const name = <span><strong>{milestone.name}</strong></span>;
      return <TableRow key={milestone.id}>
        <TableCell>{locked ? <span className="record-link">{name}</span> : <button type="button" className="record-link" onClick={() => onEdit(milestone)}>{name}</button>}</TableCell>
        <TableCell className={late ? "late-cell" : milestone.targetDate ? undefined : "quiet-cell"}>{milestone.targetDate ? formatDate(milestone.targetDate) : "No date"}{late && " · Late"}</TableCell>
        <TableCell><ProgressLine done={doneIssues} total={totalIssues} /></TableCell>
        <TableCell className="quiet-cell">{donePoints} of {totalPoints}<span className="phone-only"> points</span></TableCell>
        {!locked && <TableCell className="row-actions"><DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="row-more" data-more={milestone.id} data-hint="More actions" aria-label={`More actions for ${milestone.name}`} disabled={busy}><Ellipsis /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onEdit(milestone)}><Pencil />Edit</DropdownMenuItem>
            <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index, -1)}><ArrowUp />Move up</DropdownMenuItem>
            <DropdownMenuItem disabled={index === milestones.length - 1} onSelect={() => onMove(index, 1)}><ArrowDown />Move down</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(milestone)}><Trash2 />Delete milestone</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu></TableCell>}
      </TableRow>;
    })}</TableBody>
  </Table>;
}
