import { eq } from "drizzle-orm";
import { getDb } from "@/server/db";
import { jsonError, requireWorkspaceAccess, runRoute, validateMutation, validateMultipartMutation } from "@/server/http";
import { workspaceLogos } from "@/server/schema";
import { logoAddress, logoProblem, maxLogoBytes } from "@/server/workspace-logo";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  return runRoute("settings-logo-save", async () => {
    const invalid = await validateMultipartMutation(request, maxLogoBytes + 4096, "The logo must be 128 KB or smaller");
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    const file = await request.formData().then((form) => form.get("file"), () => null);
    if (!(file instanceof File)) return jsonError("Choose a picture to upload", 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const problem = logoProblem(bytes);
    if (problem) return jsonError(problem, 400);
    // The address stays the same, so emails that were already sent show the new picture too.
    const [saved] = await getDb().insert(workspaceLogos).values({ workspaceId: access.membership.workspaceId, bytes })
      .onConflictDoUpdate({ target: workspaceLogos.workspaceId, set: { bytes, updatedAt: new Date() } }).returning({ logo: logoAddress });
    return Response.json({ logo: saved.logo });
  });
}

export async function DELETE(request: Request) {
  return runRoute("settings-logo-remove", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true);
    if ("response" in access) return access.response;
    await getDb().delete(workspaceLogos).where(eq(workspaceLogos.workspaceId, access.membership.workspaceId));
    return Response.json({ logo: null });
  });
}
