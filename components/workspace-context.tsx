"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect } from "react";
import type { PlaceId, RecordPlace } from "@/components/navigation";

/** The signed-in person and their workspace, as the server found them. */
export type Viewer = { userId: string; name: string; email: string; role: "Admin" | "Member"; workspace: string };
type Workspace = { refreshUnread: () => void; showRecord: (record: RecordPlace | null) => void; showViewer: (viewer: Viewer) => void };

export const WorkspaceContext = createContext<Workspace>({ refreshUnread: () => {}, showRecord: () => {}, showViewer: () => {} });
export const useWorkspace = () => useContext(WorkspaceContext);

/** Puts an open record's name and place in the breadcrumbs. Until it has loaded they show a general word. */
export function useRecordPlace(label: string | undefined, parent?: PlaceId) {
  const { showRecord } = useWorkspace();
  const path = usePathname();
  useEffect(() => {
    if (!label) return;
    showRecord({ path, label, parent });
    return () => showRecord(null);
  }, [showRecord, path, label, parent]);
}
