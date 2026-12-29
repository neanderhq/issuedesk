import { jsonError, runRoute } from "@/server/http";
import { sendNoticeEmails } from "@/server/notice-mail";
import { isJobsRequest, removeExpired } from "@/server/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Called by the platform's schedule every few minutes. Only the schedule knows the credential. */
export async function POST(request: Request) {
  return runRoute("jobs", async () => {
    if (!isJobsRequest(request)) return jsonError("Not found", 404);
    // One kind of work that fails does not hold up the other.
    const [emails, removed] = await Promise.allSettled([sendNoticeEmails(), removeExpired()]);
    for (const work of [emails, removed]) if (work.status === "rejected") throw work.reason;
    return Response.json({ emails: emails.status === "fulfilled" ? emails.value : 0, removed: removed.status === "fulfilled" ? removed.value : null });
  });
}
