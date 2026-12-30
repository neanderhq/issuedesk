import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Viewer } from "@/components/workspace-context";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { memberships, workspaceLogos, workspaces } from "@/server/schema";
import { peoplePictures } from "@/server/user-picture";
import { issueNumberOf } from "@/server/validation";
import { logoAddress } from "@/server/workspace-logo";

// The shell and an issue's page ask in the same request, so this looks once.
const findAccess = cache(async () => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const [access] = await getDb().select({ role: memberships.role, workspaceId: workspaces.id, workspace: workspaces.name, logo: logoAddress, prefix: workspaces.issueKeyPrefix })
    .from(memberships)
    .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
    .leftJoin(workspaceLogos, eq(workspaceLogos.workspaceId, workspaces.id))
    .where(and(eq(memberships.userId, session.user.id), eq(memberships.active, true)))
    .limit(1);
  if (!access) return null;
  const { id: userId, name, email } = session.user;
  const viewer: Viewer = { userId, name, email, role: access.role, workspace: access.workspace, logo: access.logo, pictures: await peoplePictures(access.workspaceId) };
  return { viewer, prefix: access.prefix };
});

const openAccess = cache(async () => {
  const access = await findAccess();
  if (access) return access;
  const path = (await headers()).get("x-page-path");
  redirect(path && path !== "/my-issues" ? `/login?next=${encodeURIComponent(path)}` : "/login");
});

/** The person this page is for. Everyone else goes to sign in and comes back here. */
export async function findViewer() {
  return (await openAccess()).viewer;
}

/** A link from before the prefix changed leads to the same issue. */
export async function openIssuePage(identifier: string) {
  const { prefix } = await openAccess();
  const number = issueNumberOf(identifier);
  if (number && identifier.toUpperCase() !== `${prefix}-${number}`) redirect(`/issue/${prefix}-${number}`);
}
