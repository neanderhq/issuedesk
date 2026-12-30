"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ApiError, moveIssue, optimisticallyMoveIssue, updateIssueField, type IssueRecord } from "./issue-api";
import type { RowActions } from "./issue-table";

type Rows = {
  issues: IssueRecord[]; setIssues: Dispatch<SetStateAction<IssueRecord[]>>;
  /** Reads the rows again. Fails when they could not be read. */ refresh: () => Promise<void>;
  onSaved?: () => void;
  remove?: RowActions["remove"];
};

/** What a row can do, for every page that lists issues. The functions stay the same, and each call sees the page as it is now. */
export function useIssueRows(rows: Rows) {
  const [moveError, setMoveError] = useState("");
  const [moving, setMoving] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const now = useRef({ ...rows, moving });
  useEffect(() => { now.current = { ...rows, moving }; });
  const removeLabel = rows.remove?.label;
  const actions = useMemo<RowActions>(() => ({
    issues: () => now.current.issues,
    refresh: () => now.current.refresh(),
    latest: (latest) => now.current.setIssues((all) => all.map((row) => row.id === latest.id ? { ...row, ...latest } : row)),
    select: (id, on) => setSelected((current) => on ? [...new Set([...current, id])] : current.filter((item) => item !== id)),
    remove: removeLabel ? { label: removeLabel, run: (issue) => now.current.remove?.run(issue) } : undefined,
    async save(issue, field, value, version) {
      try {
        const updated = await updateIssueField({ ...issue, version }, field, value);
        now.current.setIssues((all) => all.map((row) => row.id === updated.id ? { ...row, ...updated } : row));
        now.current.onSaved?.();
        return { ok: true, current: updated };
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 409 && cause.current) return { ok: false, message: "Someone else changed this", current: cause.current as IssueRecord };
        return { ok: false, message: cause instanceof Error ? cause.message : "The change could not be saved." };
      }
    },
    async move(issue, status, placement, relativeIssueId) {
      const { issues: previous, moving: busy, setIssues } = now.current;
      if (busy) return false;
      setMoveError("");
      setMoving(true);
      setIssues(optimisticallyMoveIssue(previous, issue.id, status, placement, relativeIssueId));
      try {
        await moveIssue(issue, status, placement, relativeIssueId);
        try { await now.current.refresh(); }
        catch { setMoveError("The move was saved, but the latest order could not be refreshed. Refresh this page to verify it."); }
        return true;
      } catch (cause) {
        setIssues(previous);
        setMoveError(cause instanceof ApiError
          ? `The move could not be saved: ${cause.message}. Your issue was put back.`
          : "Could not reach the server. Your move was reverted; check your connection and try again.");
        return false;
      } finally { setMoving(false); }
    },
  }), [removeLabel]);
  return { actions, moving, moveError, selectedIds, setSelected };
}
