import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Viewer } from "@/components/workspace-context";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { memberships, workspaces } from "@/server/schema";
import { issueNumberOf } from "@/server/validation";

// The shell and its page ask in the same request, so this looks once.
const findAccess = cache(async () => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const [access] = await getDb().select({ role: memberships.role, workspace: workspaces.name, prefix: workspaces.issueKeyPrefix })
    .from(memberships)
    .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
    .where(and(eq(memberships.userId, session.user.id), eq(memberships.active, true)))
    .limit(1);
  if (!access) return null;
  const { id: userId, name, email } = session.user;
  const viewer: Viewer = { userId, name, email, role: access.role, workspace: access.workspace };
  return { viewer, prefix: access.prefix };
});

/** The person for the shell, or nothing when the page is about to send them to sign in. */
export async function findViewer() {
  return (await findAccess())?.viewer;
}

/** The person this page is for. Everyone else goes to sign in and comes back here. */
export async function openPage(issueIdentifier?: string) {
  const access = await findAccess();
  const path = (await headers()).get("x-page-path");
  if (!access) redirect(path && path !== "/inbox" ? `/login?next=${encodeURIComponent(path)}` : "/login");

  // A link from before the prefix changed leads to the same issue.
  const number = issueIdentifier && issueNumberOf(issueIdentifier);
  if (number && issueIdentifier.toUpperCase() !== `${access.prefix}-${number}`) redirect(`/issue/${access.prefix}-${number}`);
  return access.viewer;
}
