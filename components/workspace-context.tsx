"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useLayoutEffect } from "react";
import type { PlaceId, RecordPlace } from "@/components/navigation";
import { useTabTitle } from "@/components/tab-title";

/** The signed-in person and their workspace, as the server found them. */
export type Viewer = { userId: string; name: string; email: string; role: "Admin" | "Member"; workspace: string; logo: string | null; pictures: Record<string, string> };
type Workspace = { viewer: Viewer; refreshUnread: () => void; refreshViewer: () => Promise<void>; showRecord: (record: RecordPlace | null) => void };

export const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("This belongs inside the workspace shell.");
  return workspace;
}
export const useViewer = () => useWorkspace().viewer;

/** Puts an open record's name and place in the breadcrumbs, and its name in the browser tab. Until it has loaded they show a general word. */
export function useRecordPlace(label: string | undefined, parent?: PlaceId, tab = label) {
  useTabTitle(tab);
  const { showRecord } = useWorkspace();
  const path = usePathname();
  useLayoutEffect(() => {
    if (!label) return;
    showRecord({ path, label, parent });
    return () => showRecord(null);
  }, [showRecord, path, label, parent]);
}
