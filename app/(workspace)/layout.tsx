import type { ReactNode } from "react";
import { TeamTrackerShell } from "@/components/team-tracker-shell";
import { findViewer } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

/** Everyone who is not signed in leaves here, before any page inside is shown. */
export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <TeamTrackerShell viewer={await findViewer()}>{children}</TeamTrackerShell>;
}
