"use client";

import { useCallback, useEffect, useState } from "react";
import { issueFiltersFromSearch, issueFiltersToSearch, normalizeIssueFilters, type IssueFilters } from "./issue-filters";
import { hasExplicitlyClearedSavedViewFilters, writeIssueFiltersToSearch } from "./issue-filter-url";

const keys = ["q", "projectId", "status", "priority", "assigneeId", "labelId", "cycleId"] as const;
const emptyFilters: IssueFilters = {};

export function useIssueFilters(initialFilters: IssueFilters = emptyFilters, persistClearedFilters = false, allowProjectStatuses = false) {
  const [filters, setFiltersState] = useState<IssueFilters>(() => normalizeIssueFilters(initialFilters, allowProjectStatuses));

  useEffect(() => {
    const readLocation = () => {
      const search = new URLSearchParams(window.location.search);
      const hasUrlFilters = keys.some((key) => search.has(key));
      const explicitlyCleared = hasExplicitlyClearedSavedViewFilters(search, persistClearedFilters);
      setFiltersState(explicitlyCleared ? {} : hasUrlFilters ? issueFiltersFromSearch(search, allowProjectStatuses) : normalizeIssueFilters(initialFilters, allowProjectStatuses));
    };
    readLocation();
    window.addEventListener("popstate", readLocation);
    return () => window.removeEventListener("popstate", readLocation);
  }, [initialFilters, persistClearedFilters, allowProjectStatuses]);

  const setFilters = useCallback((next: IssueFilters) => {
    const normalized = normalizeIssueFilters(next, allowProjectStatuses);
    setFiltersState(normalized);
    const search = new URLSearchParams(window.location.search);
    writeIssueFiltersToSearch(search, keys, issueFiltersToSearch(normalized), persistClearedFilters);
    const query = search.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [persistClearedFilters, allowProjectStatuses]);

  return [filters, setFilters] as const;
}
