"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, RotateCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, requestJson } from "./issue-api";
import { IssueBoardPage } from "./issue-board";
import { IssueListPage } from "./issue-list";
import { IssueViewControls, type SavedViewRecord } from "./issue-view-controls";

export function SavedIssueView({ viewId, userId }: { viewId: string; userId: string }) {
  const [savedView, setSavedView] = useState<SavedViewRecord | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const view = await requestJson<SavedViewRecord>(`/api/saved-views/${encodeURIComponent(viewId)}`);
      setSavedView(view);
    } catch (cause) {
      setSavedView(null);
      setError(cause instanceof ApiError ? cause.message : "This saved view could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [viewId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <section className="mx-auto w-full min-w-0 max-w-7xl px-4 py-6 sm:px-6"><Skeleton className="mb-4 h-24 w-full" /><Skeleton className="h-64 w-full" /></section>;
  if (!savedView) return <main className="mx-auto grid w-full min-w-0 max-w-3xl gap-4 px-4 py-6 sm:px-6"><Alert variant="destructive"><AlertCircle /><AlertTitle>Saved view unavailable</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-2">{error || "This saved view is no longer available."}<Button size="xs" variant="outline" onClick={() => { void load(); }}><RotateCw />Try again</Button></AlertDescription></Alert></main>;

  const canManage = savedView.ownerId === userId;
  const onSavedViewChange = (updated: SavedViewRecord | null) => {
    if (updated && "rollupProjectIds" in updated.filters) void load();
    else setSavedView(updated);
  };
  if (savedView.rollup) {
    const { projects, byStatus, total } = savedView.rollup;
    return <section className="mx-auto w-full min-w-0 max-w-6xl space-y-4 px-4 py-4 sm:px-6 sm:py-6">
      <div>
        <h1 className="break-words text-2xl font-semibold tracking-tight">{savedView.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Status rollup</p>
        {projects.length > 0
          ? <ul aria-label="Projects in this rollup" className="mt-2 flex flex-wrap gap-2">
              {projects.map(({ id, name }) => <li key={id} className="max-w-full break-words rounded-md border px-2 py-1 text-sm">{name}</li>)}
            </ul>
          : <p className="mt-2 text-sm text-muted-foreground">No projects in this saved scope are available.</p>}
      </div>
      <IssueViewControls layout="List" savedView={savedView} canManageSavedView={canManage} onSavedViewChange={onSavedViewChange} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[{ status: "Total issues", count: total }, ...byStatus].map(({ status, count }) => (
          <div key={status} className="rounded-xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{status}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
    </section>;
  }
  return savedView.layout === "Board"
    ? <IssueBoardPage savedView={savedView} canManageSavedView={canManage} onSavedViewChange={onSavedViewChange} />
    : <IssueListPage view="list" userId={userId} savedView={savedView} canManageSavedView={canManage} onSavedViewChange={onSavedViewChange} />;
}
