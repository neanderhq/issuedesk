import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { mailSender } from "../../../../server/account-mail";
import { getDb } from "../../../../server/db";
import { jsonError, parseJson, requireWorkspaceAccess, runRoute, validateMutation } from "../../../../server/http";
import { workspaces } from "../../../../server/schema";
import { textInput } from "../../../../server/validation";

export const dynamic = "force-dynamic";

const workspaceSchema = z.object({
  name: textInput(120, "Workspace name must be 120 characters or fewer").min(1, "Workspace name is required"),
  issueKeyPrefix: textInput(8).regex(/^[A-Z][A-Z0-9]{1,7}$/, "Prefix must be 2 to 8 uppercase letters or numbers"),
});
// What the person started from. The change is refused when somebody else saved in between.
const workspaceChange = workspaceSchema.extend({ from: z.object({ name: z.string(), issueKeyPrefix: z.string() }).strict().optional() });

export async function GET(request: Request) {
  return runRoute("settings-workspace-read", async () => {
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    return Response.json({ workspace: { id: access.membership.workspaceId, name: access.membership.workspaceName, issueKeyPrefix: access.membership.issueKeyPrefix }, role: access.membership.role, ...(access.membership.role === "Admin" && { emailFrom: mailSender() }) });
  });
}

export async function PUT(request: Request) {
  return runRoute("settings-workspace-update", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const parsed = await parseJson(request, workspaceChange);
    if ("response" in parsed) return parsed.response;
    const { from, ...values } = parsed.data;
    const mine = eq(workspaces.id, access.membership.workspaceId);
    const saved = { id: workspaces.id, name: workspaces.name, issueKeyPrefix: workspaces.issueKeyPrefix };
    const [workspace] = await getDb().update(workspaces).set(values)
      .where(from ? and(mine, eq(workspaces.name, from.name), eq(workspaces.issueKeyPrefix, from.issueKeyPrefix)) : mine).returning(saved);
    if (workspace) return Response.json({ workspace });
    const [current] = await getDb().select(saved).from(workspaces).where(mine).limit(1);
    if (!current) return jsonError("Workspace not found", 404);
    return Response.json({ error: "Someone else changed the workspace details.", current }, { status: 409 });
  });
}
