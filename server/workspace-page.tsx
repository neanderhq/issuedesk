import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TeamTrackerShell } from "@/components/team-tracker-shell";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { memberships, workspaces } from "@/server/schema";
import { issueNumberOf } from "@/server/validation";

export const workspacePages = [
  "issue",
  "inbox",
  "my-issues",
  "backlog",
  "board",
  "list",
  "projects",
  "cycles",
  "archive",
  "templates",
  "settings-github",
  "settings-members",
  "settings-workspace",
] as const;

export type WorkspacePageKey = typeof workspacePages[number];

export async function WorkspacePage({ activePage, issueIdentifier, projectId, cycleId, savedViewId }: { activePage: WorkspacePageKey | `saved-view-${string}`; issueIdentifier?: string; projectId?: string; cycleId?: string; savedViewId?: string }) {
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  const path = requestHeaders.get("x-page-path");
  const signIn = path && path !== "/inbox" ? `/login?next=${encodeURIComponent(path)}` : "/login";
  if (!session) redirect(signIn);

  const [access] = await getDb().select({ role: memberships.role, workspaceName: workspaces.name, prefix: workspaces.issueKeyPrefix })
    .from(memberships)
    .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
    .where(and(eq(memberships.userId, session.user.id), eq(memberships.active, true)))
    .limit(1);
  if (!access) redirect(signIn);

  // A link from before the prefix changed leads to the same issue.
  const number = issueIdentifier && issueNumberOf(issueIdentifier);
  if (number && issueIdentifier.toUpperCase() !== `${access.prefix}-${number}`) redirect(`/issue/${access.prefix}-${number}`);

  const initials = access.workspaceName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "T";
  return <TeamTrackerShell
    activePage={activePage}
    issueIdentifier={issueIdentifier}
    projectId={projectId}
    cycleId={cycleId}
    savedViewId={savedViewId}
    workspace={access.workspaceName}
    initials={initials}
    name={session.user.name}
    email={session.user.email}
    userId={session.user.id}
    role={access.role}
  />;
}
