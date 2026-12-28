"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { issueFilterKeys, issueFiltersFromSearch, issueFiltersToSearch, normalizeIssueFilters, type IssueFilters } from "./issue-filters";
import { hasExplicitlyClearedSavedViewFilters, writeIssueFiltersToSearch } from "./issue-filter-url";

const emptyFilters: IssueFilters = {};

export function useIssueFilters(initialFilters: IssueFilters = emptyFilters, persistClearedFilters = false, allowProjectStatuses = false) {
  const read = useCallback((search: URLSearchParams) => {
    if (hasExplicitlyClearedSavedViewFilters(search, persistClearedFilters)) return {};
    return issueFilterKeys.some((key) => search.has(key)) ? issueFiltersFromSearch(search, allowProjectStatuses) : normalizeIssueFilters(initialFilters, allowProjectStatuses);
  }, [initialFilters, persistClearedFilters, allowProjectStatuses]);
  // The address is known from the start, so the first request already has its filters.
  const address = useSearchParams();
  const [filters, setFiltersState] = useState<IssueFilters>(() => read(new URLSearchParams(address)));

  useEffect(() => {
    const readLocation = () => {
      const next = read(new URLSearchParams(window.location.search));
      setFiltersState((current) => issueFiltersToSearch(current).toString() === issueFiltersToSearch(next).toString() ? current : next);
    };
    readLocation();
    window.addEventListener("popstate", readLocation);
    return () => window.removeEventListener("popstate", readLocation);
  }, [read]);

  const setFilters = useCallback((next: IssueFilters) => {
    const normalized = normalizeIssueFilters(next, allowProjectStatuses);
    setFiltersState(normalized);
    const search = new URLSearchParams(window.location.search);
    writeIssueFiltersToSearch(search, issueFilterKeys, issueFiltersToSearch(normalized), persistClearedFilters);
    const query = search.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [persistClearedFilters, allowProjectStatuses]);

  return [filters, setFilters] as const;
}
