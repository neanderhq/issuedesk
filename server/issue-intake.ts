import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { jsonError, requireWorkspaceAccess, validateMutationAndParse, withWorkspaceAdminLock } from "./http";
import { issueIntakeSettings, projects } from "./schema";

export const intakeDestinationFields = { id: projects.id, name: projects.name };

export function activeIntakeProject(workspaceId: string) {
  return and(eq(projects.workspaceId, workspaceId), isNull(projects.archivedAt));
}

const intakeSettingsSchema = z.object({ projectId: z.uuid().toLowerCase() }).strict();

export async function updateIntakeDestination(request: Request) {
  const access = await requireWorkspaceAccess(request, true);
  if ("response" in access) return access.response;
  const parsed = await validateMutationAndParse(request, intakeSettingsSchema);
  if ("response" in parsed) return parsed.response;
  const { workspaceId } = access.membership;
  return withWorkspaceAdminLock(access, async (transaction) => {
    await transaction.execute(sql`SELECT id FROM workspaces WHERE id = ${workspaceId} FOR UPDATE`);
    const [project] = await transaction.select(intakeDestinationFields).from(projects)
      .where(and(eq(projects.id, parsed.data.projectId), activeIntakeProject(workspaceId))).for("share");
    if (!project) return jsonError("Choose an active project in this workspace", 400);
    await transaction.insert(issueIntakeSettings).values({ workspaceId, projectId: project.id })
      .onConflictDoUpdate({ target: issueIntakeSettings.workspaceId, set: { projectId: project.id } });
    return Response.json({ project });
  });
}
