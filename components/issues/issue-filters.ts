import { earliestSupportedDate, isCalendarDate, latestSupportedDate } from "../../lib/date-format";
import { issuePriorities, issueStatuses, type IssuePriority } from "./issue-api";

export const issueFilterKeys = ["q", "projectId", "status", "priority", "assigneeId", "labelId", "cycleId", "dueFrom", "dueTo"] as const;

export type IssueFilters = {
  q?: string;
  projectId?: string;
  status?: string[];
  priority?: IssuePriority[];
  assigneeId?: string[];
  labelId?: string[];
  cycleId?: string;
  dueFrom?: string;
  dueTo?: string;
};

/** These take several values: the address repeats them, and older addresses and saved views have one. */
const severalKeys: ReadonlySet<string> = new Set(["status", "priority", "assigneeId", "labelId"]);
const allOf = (value: unknown) => [...new Set((Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string"))];
const some = <T,>(values: T[]) => values.length ? values : undefined;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeIssueFilters(value: unknown, allowProjectStatuses = false): IssueFilters {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const candidate = value as Record<string, unknown>;
  const filters: IssueFilters = {};
  if (typeof candidate.q === "string" && candidate.q.length <= 200 && !/[\u0000-\u001f\u007f-\u009f]/.test(candidate.q)) filters.q = candidate.q;
  for (const key of ["projectId", "cycleId"] as const) {
    const value = candidate[key];
    if (value === "none" || (typeof value === "string" && uuidPattern.test(value))) filters[key] = value;
  }
  const assignees = some(allOf(candidate.assigneeId).filter((id) => id.length > 0 && id.length <= 200 && !/[\u0000-\u001f\u007f-\u009f]/.test(id)));
  if (assignees) filters.assigneeId = assignees;
  const status = some(allOf(candidate.status).filter((name) => issueStatuses.some((builtin) => builtin === name) ||
    (allowProjectStatuses && filters.projectId && filters.projectId !== "none" && name.trim() === name &&
      name.length > 0 && name.length <= 80 && !/[\u0000-\u001f\u007f-\u009f]/.test(name) && name.toLowerCase() !== "all")));
  if (status) filters.status = status;
  const priority = some(allOf(candidate.priority).filter((name): name is IssuePriority => issuePriorities.includes(name as IssuePriority)));
  if (priority) filters.priority = priority;
  const labels = some(allOf(candidate.labelId).filter((id) => uuidPattern.test(id)));
  if (labels) filters.labelId = labels;
  for (const key of ["dueFrom", "dueTo"] as const) {
    const date = candidate[key];
    if (typeof date === "string" && date >= earliestSupportedDate && date <= latestSupportedDate && isCalendarDate(date)) filters[key] = date;
  }
  return filters;
}

export function issueFiltersFromSearch(search: URLSearchParams, allowProjectStatuses = false) {
  const values: Record<string, string | string[]> = {};
  for (const key of issueFilterKeys) if (search.has(key)) values[key] = severalKeys.has(key) ? search.getAll(key) : search.get(key)!;
  return normalizeIssueFilters(values, allowProjectStatuses);
}

export function issueFiltersToSearch(filters: IssueFilters) {
  const search = new URLSearchParams();
  for (const key of issueFilterKeys) {
    const value = filters[key];
    if (Array.isArray(value)) for (const one of value) search.append(key, one);
    else if (value) search.set(key, value);
  }
  return search;
}

export function hasIssueFilters(filters: IssueFilters) {
  return Object.values(filters).some((value) => value !== undefined && value !== "");
}
