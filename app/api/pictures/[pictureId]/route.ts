import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db";
import { jsonError, requireWorkspaceAccess, runRoute } from "@/server/http";
import { memberships, userPictures } from "@/server/schema";

export const dynamic = "force-dynamic";

/** A person's picture, for the people of their workspace only. */
export async function GET(request: Request, context: { params: Promise<{ pictureId: string }> }) {
  return runRoute("picture-read", async () => {
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    const id = z.uuid().safeParse((await context.params).pictureId);
    const [picture] = id.success ? await getDb().select({ bytes: userPictures.bytes }).from(userPictures)
      .innerJoin(memberships, and(eq(memberships.userId, userPictures.userId), eq(memberships.workspaceId, access.membership.workspaceId)))
      .where(eq(userPictures.id, id.data)).limit(1) : [];
    if (!picture) return jsonError("Picture not found", 404);
    return new Response(Buffer.from(picture.bytes), { headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(picture.bytes.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
    } });
  });
}
