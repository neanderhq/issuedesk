"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode, useState } from "react";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { choicesChanged } from "@/components/session/session";
import { requestJson, type IssueCycleOption, type IssueLabelOption, type IssueMember, type IssueMilestone, type IssueProject } from "./issue-api";

type Options = { members: IssueMember[]; projects: IssueProject[]; milestones: IssueMilestone[]; labels: IssueLabelOption[]; cycles: IssueCycleOption[] };
type Loaded = Options & { error: boolean; reload: () => Promise<void> };
const none: Options = { members: [], projects: [], milestones: [], labels: [], cycles: [] };
const OptionsContext = createContext<Loaded>({ ...none, error: false, reload: async () => {} });

/** The people, projects, milestones, labels and cycles an issue can have: read once for all pages, and kept up to date. */
export function IssueOptions({ children }: { children: ReactNode }) {
  const [options, setOptions] = useKnownState<Options>("options", none);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const [{ members }, { projects }, { milestones }, { labels }, { cycles }] = await Promise.all([
        requestJson<Pick<Options, "members">>("/api/members"),
        requestJson<Pick<Options, "projects">>("/api/projects"),
        requestJson<Pick<Options, "milestones">>("/api/milestones"),
        requestJson<Pick<Options, "labels">>("/api/labels"),
        requestJson<Pick<Options, "cycles">>("/api/cycles"),
      ]);
      setOptions({ members, projects, milestones, labels, cycles });
      setError(false);
    } catch { setError(true); }
  }, [setOptions]);
  useLiveUpdates(reload);
  useEffect(() => {
    const again = () => { void reload(); };
    again();
    window.addEventListener(choicesChanged, again);
    return () => window.removeEventListener(choicesChanged, again);
  }, [reload]);
  const value = useMemo(() => ({ ...options, error, reload }), [options, error, reload]);
  return <OptionsContext value={value}>{children}</OptionsContext>;
}

/** Nobody is a former member before the list of members has arrived. */
export const nameOf = (members: IssueMember[], id: string | null | undefined) => members.find((member) => member.id === id)?.name ?? (members.length ? "Former member" : "");

export const useIssueOptions = () => useContext(OptionsContext);
