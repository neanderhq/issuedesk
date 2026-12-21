import { isTerminalIssueStatus } from "./issue-status";

export type BurndownPoint = { at: string; remainingPoints: number; inferredStart?: boolean };

type IssueState = { id: string; inCycle: boolean; status: string; estimate: number | null };

export type BurndownChange = { at: string; issueId: string } & (
  | { field: "membership"; before: boolean }
  | { field: "status"; before: string }
  | { field: "estimate"; before: number | null }
);

function remaining(issue: IssueState) {
  return issue.inCycle && !isTerminalIssueStatus(issue.status) ? issue.estimate ?? 0 : 0;
}

// Only scope events prove that a legacy sprint was already active.
// Status and estimate edits can also happen during planning.
export function inferBurndownStart(fallback: string, firstChange: string | null) {
  if (!firstChange || firstChange > fallback) return fallback;
  // Keep the first recorded change as its own point, even at the cutoff.
  const microseconds = Number(firstChange.slice(-4, -1));
  if (microseconds > 0) return firstChange.slice(0, -4) + String(microseconds - 1).padStart(3, "0") + "Z";
  return new Date(Date.parse(firstChange) - 1).toISOString().replace("Z", "999Z");
}

// Rewind stored changes from the loaded issue state. A transaction that changes
// membership, estimate and status contributes one point for its net effect.
export function buildBurndown(startedAt: string, issues: IssueState[], changes: BurndownChange[], closedAt?: string): BurndownPoint[] {
  const states = new Map(issues.map(issue => [issue.id, { ...issue }]));
  const byTime = new Map<string, BurndownChange[]>();
  for (const change of changes) {
    if (change.at <= startedAt || !states.has(change.issueId)) continue;
    const group = byTime.get(change.at) ?? [];
    group.push(change);
    byTime.set(change.at, group);
  }

  let total = issues.reduce((sum, issue) => sum + remaining(issue), 0);
  const points: BurndownPoint[] = [];
  for (const at of [...byTime.keys()].sort().reverse()) {
    const laterTotal = total;
    const afterClose = closedAt !== undefined && at >= closedAt;
    for (const change of byTime.get(at) ?? []) {
      const issue = states.get(change.issueId)!;
      const later = remaining(issue);
      switch (change.field) {
        case "membership":
          if (!afterClose) issue.inCycle = change.before;
          break;
        case "status":
          issue.status = change.before;
          break;
        case "estimate":
          issue.estimate = change.before;
          break;
      }
      total += remaining(issue) - later;
    }
    if (!afterClose && total !== laterTotal) points.push({ at, remainingPoints: laterTotal });
  }
  points.push({ at: startedAt, remainingPoints: total });
  return points.reverse();
}
