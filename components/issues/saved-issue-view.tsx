"use client";

import { useCallback, useEffect, useState } from "react";
import { ContentLoader } from "@/components/content-loader";
import { Problem, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { useRecordPlace, useViewer } from "@/components/workspace-context";
import { ApiError, requestJson } from "./issue-api";
import { IssueBoardPage } from "./issue-board";
import { IssueListPage } from "./issue-list";
import type { SavedViewRecord } from "./issue-view-controls";

export function SavedIssueView({ viewId }: { viewId: string }) {
  const { userId } = useViewer();
  const [savedView, setSavedView] = useKnownState<SavedViewRecord | null>(`view:${viewId}`, null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const next = await requestJson<SavedViewRecord>(`/api/saved-views/${encodeURIComponent(viewId)}`);
      // The same version keeps the filters somebody has changed on this page.
      setSavedView((current) => current?.version === next.version ? current : next);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) setSavedView(null);
      setError(cause instanceof ApiError ? cause.message : "This saved view could not be loaded.");
    }
  }, [viewId, setSavedView]);
  useEffect(() => { void load(); }, [load]);
  useRecordPlace(savedView?.name, undefined, savedView?.name ?? (error ? "Saved view unavailable" : undefined));
  const slow = useSlow(!savedView && !error);

  if (!savedView) return error ? <Problem title="Saved view unavailable" retry={() => void load()}>{error}</Problem> : slow ? <ContentLoader label="Loading the saved view" /> : null;
  const props = { savedView, canManageSavedView: savedView.ownerId === userId, onSavedViewChange: setSavedView };
  return savedView.layout === "Board" ? <IssueBoardPage {...props} /> : <IssueListPage view="list" {...props} />;
}
