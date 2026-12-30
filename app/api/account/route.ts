import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db";
import { parseJson, requireWorkspaceAccess, runRoute, validateMutation } from "@/server/http";
import { user } from "@/server/schema";
import { textInput } from "@/server/validation";

export const dynamic = "force-dynamic";

const nameSchema = z.object({ name: textInput(100, "Use at most 100 characters").min(1, "Enter your name").regex(/^\P{Cc}*$/u, "Write your name on one line") }).strict();

/** The signed-in person's own name. Nobody changes it for somebody else. */
export async function PATCH(request: Request) {
  return runRoute("account-name", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    const parsed = await parseJson(request, nameSchema);
    if ("response" in parsed) return parsed.response;
    const [saved] = await getDb().update(user).set({ name: parsed.data.name, updatedAt: new Date() }).where(eq(user.id, access.session.user.id)).returning({ name: user.name });
    return Response.json(saved);
  });
}
