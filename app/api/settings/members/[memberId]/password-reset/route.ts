import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../../server/db";
import { user, memberships } from "../../../../../../server/schema";
import { jsonError, parseJson, requireWorkspaceAccess, runRoute, validateMutation } from "../../../../../../server/http";
// An Admin can help request native recovery; the provider sends the private link to the member.
export async function POST(request: Request, context: { params: Promise<{ memberId: string }> }) {
  return runRoute("managed-member-reset-request", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true); if ("response" in access) return access.response;
    const parsed = await parseJson(request, z.object({}).strict()); if ("response" in parsed) return parsed.response;
    const id = z.uuid().safeParse((await context.params).memberId); if (!id.success) return jsonError("Member id is invalid", 400);
    const [target] = await getDb().select({ email: user.email }).from(memberships).innerJoin(user, eq(memberships.userId, user.id))
      .where(and(eq(memberships.id, id.data), eq(memberships.workspaceId, access.membership.workspaceId), eq(memberships.active, true))).limit(1);
    return target ? Response.json({ email: target.email, delivery: "not_requested" }) : jsonError("Active member not found", 404);
  });
}
