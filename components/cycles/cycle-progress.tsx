import { PersonPill } from "@/components/family";
import { ProgressLine } from "@/components/record-page";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CycleDetail } from "./cycle-api";
import { CycleBurndownChart } from "./cycle-burndown-chart";

/** Everything about how the work goes: the points left over time, and who has what. */
export function CycleProgress({ detail }: { detail: CycleDetail }) {
  return <div className="record-panels">
    <section aria-labelledby="cycle-burndown"><h2 id="cycle-burndown">Burndown</h2><p>Estimate points left after each change.</p><CycleBurndownChart points={detail.burndown} /></section>
    <section aria-labelledby="cycle-people"><h2 id="cycle-people">By assignee</h2>
      {detail.stats.assignees.length ? <Table aria-label="Work by assignee">
        <TableHeader><TableRow><TableHead>Assignee</TableHead><TableHead>Issues</TableHead><TableHead>Points left</TableHead><TableHead>Blocked</TableHead></TableRow></TableHeader>
        <TableBody>{detail.stats.assignees.map((person) => <TableRow key={person.assigneeId ?? "none"}>
          <TableCell>{person.assigneeId ? <PersonPill id={person.assigneeId} name={person.assigneeName} /> : <span className="quiet-cell">Unassigned</span>}</TableCell>
          <TableCell><ProgressLine done={person.completed.issueCount} total={person.scope.issueCount} /></TableCell>
          <TableCell><span className="phone-only">Points left: </span>{person.remaining.estimatePoints}</TableCell>
          <TableCell className={person.blocked.issueCount ? undefined : "quiet-cell"}><span className="phone-only">Blocked: </span>{person.blocked.issueCount}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : <p>Add issues to this cycle to see who has what.</p>}
    </section>
  </div>;
}
