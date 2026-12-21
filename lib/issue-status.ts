export const configurableBoardStatuses = ["Backlog", "Todo", "In Progress", "In Review", "Done"] as const;
export const issueClosureStatuses = ["Duplicate", "Canceled"] as const;
export const terminalIssueStatuses = ["Done", ...issueClosureStatuses] as const;
export const issueStatuses = [...configurableBoardStatuses, ...issueClosureStatuses] as const;
export type IssueStatus = (typeof issueStatuses)[number];

export function isIssueClosure(status: string): status is (typeof issueClosureStatuses)[number] {
  return issueClosureStatuses.some((outcome) => outcome === status);
}

export function isTerminalIssueStatus(status: string) {
  return terminalIssueStatuses.some((terminal) => terminal === status);
}

export function projectBoardColumns(configured: readonly string[] | null): readonly string[] {
  return configured ? [...configured, ...issueClosureStatuses] : issueStatuses;
}
