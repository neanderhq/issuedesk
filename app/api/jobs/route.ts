import { jsonError, runRoute } from "@/server/http";
import { isJobsRequest, removeExpired } from "@/server/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Called by the platform's schedule every few minutes. Only the schedule knows the credential. */
export async function POST(request: Request) {
  return runRoute("jobs", async () => {
    if (!isJobsRequest(request)) return jsonError("Not found", 404);
    return Response.json({ removed: await removeExpired() });
  });
}
