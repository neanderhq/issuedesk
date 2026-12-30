import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db";
import { jsonError, runRoute } from "@/server/http";
import { workspaceLogos } from "@/server/schema";

export const dynamic = "force-dynamic";

/** Emails and the invitation page show the logo to people who are not signed in. Its address cannot be guessed. */
export async function GET(_request: Request, context: { params: Promise<{ logoId: string }> }) {
  return runRoute("logo-read", async () => {
    const id = z.uuid().safeParse((await context.params).logoId);
    const [logo] = id.success ? await getDb().select({ bytes: workspaceLogos.bytes }).from(workspaceLogos).where(eq(workspaceLogos.id, id.data)).limit(1) : [];
    if (!logo) return jsonError("Logo not found", 404);
    return new Response(Buffer.from(logo.bytes), { headers: {
      "Content-Type": "image/png",
      "Content-Length": String(logo.bytes.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600",
    } });
  });
}
