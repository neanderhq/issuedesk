import type { ReactNode } from "react";
import { TeamTrackerShell } from "@/components/team-tracker-shell";
import { findViewer } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const viewer = await findViewer();
  // Without a person the page itself leads to sign-in.
  return viewer ? <TeamTrackerShell viewer={viewer}>{children}</TeamTrackerShell> : children;
}
