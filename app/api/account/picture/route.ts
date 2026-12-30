import { eq } from "drizzle-orm";
import { getDb } from "@/server/db";
import { jsonError, requireWorkspaceAccess, runRoute, validateMutation, validateMultipartMutation } from "@/server/http";
import { userPictures } from "@/server/schema";
import { maxPictureBytes, pictureAddress, pictureProblem } from "@/server/user-picture";

export const dynamic = "force-dynamic";

/** The signed-in person's own picture. */
export async function PUT(request: Request) {
  return runRoute("account-picture-save", async () => {
    const invalid = await validateMultipartMutation(request, maxPictureBytes + 4096, "The picture must be 128 KB or smaller");
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    const file = await request.formData().then((form) => form.get("file"), () => null);
    if (!(file instanceof File)) return jsonError("Choose a picture to upload", 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const problem = pictureProblem(bytes);
    if (problem) return jsonError(problem, 400);
    const [saved] = await getDb().insert(userPictures).values({ userId: access.session.user.id, bytes })
      .onConflictDoUpdate({ target: userPictures.userId, set: { bytes, updatedAt: new Date() } }).returning({ picture: pictureAddress });
    return Response.json(saved);
  });
}

export async function DELETE(request: Request) {
  return runRoute("account-picture-remove", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    await getDb().delete(userPictures).where(eq(userPictures.userId, access.session.user.id));
    return Response.json({ picture: null });
  });
}
