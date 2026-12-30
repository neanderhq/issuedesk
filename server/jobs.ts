import { createHmac, timingSafeEqual } from "node:crypto";
import { CreateScheduleCommand, GetScheduleCommand, SchedulerClient, UpdateScheduleCommand } from "@aws-sdk/client-scheduler";
import { and, inArray, lt, sql } from "drizzle-orm";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { appOrigin } from "./auth";
import { getDb } from "./db";
import { accountMailAttempts, comments, issues } from "./schema";

/** The settings the platform gives an app with scheduled work, or null when there is none. */
function schedulerSettings() {
  const functionArn = process.env.ISSUEDESK_JOBS_FUNCTION_ARN;
  const group = process.env.AWS_SCHEDULER_GROUP;
  const role = process.env.AWS_SCHEDULER_EXECUTION_ROLE_ARN;
  const secret = process.env.ISSUEDESK_MAIL_SECRET;
  const platformRole = process.env.NEANDER_PUBLISHED_RUNTIME_SCHEDULING === "1" || Boolean(process.env.NEANDER_PREVIEW_SCHEDULER_SOCKET);
  return functionArn && group && secret && (role || platformRole) ? { functionArn, group, role: role ?? "" } : null;
}

export const jobsConfigured = () => schedulerSettings() !== null;

function credential() {
  const secret = process.env.ISSUEDESK_MAIL_SECRET;
  return secret ? createHmac("sha256", secret).update(`jobs:${appOrigin()}`).digest("hex") : null;
}

export function isJobsRequest(request: Request) {
  const expected = credential();
  if (!expected) return false;
  const [wanted, given] = [Buffer.from(`Bearer ${expected}`), Buffer.from(request.headers.get("authorization") ?? "")];
  return wanted.length === given.length && timingSafeEqual(wanted, given);
}

let ensured = false;

/** Makes sure the platform calls the jobs route every few minutes. Work that needs it asks for it, once per server. */
export async function ensureJobs() {
  const settings = schedulerSettings();
  if (!settings || ensured) return;
  const client = new SchedulerClient({ maxAttempts: 2 });
  const wanted = {
    Name: "issuedesk-jobs", GroupName: settings.group, State: "ENABLED" as const,
    ScheduleExpression: "rate(5 minutes)", FlexibleTimeWindow: { Mode: "OFF" as const },
    Target: { Arn: settings.functionArn, RoleArn: settings.role, Input: JSON.stringify({ credential: credential() }), RetryPolicy: { MaximumEventAgeInSeconds: 300, MaximumRetryAttempts: 1 } },
  };
  const send = <T,>(work: (signal: AbortSignal) => Promise<T>) => work(AbortSignal.timeout(6000));
  try {
    const current = await send((abortSignal) => client.send(new GetScheduleCommand({ Name: wanted.Name, GroupName: wanted.GroupName }), { abortSignal }))
      .catch((error: Error) => { if (error.name === "ResourceNotFoundException") return null; throw error; });
    const same = current && current.State === wanted.State && current.ScheduleExpression === wanted.ScheduleExpression
      && current.Target?.Arn === wanted.Target.Arn && current.Target.Input === wanted.Target.Input;
    if (!same) {
      const update = () => send((abortSignal) => client.send(new UpdateScheduleCommand(wanted), { abortSignal }));
      if (current) await update();
      else await send((abortSignal) => client.send(new CreateScheduleCommand(wanted), { abortSignal }))
        // Another server created it at the same moment.
        .catch((error: Error) => { if (error.name === "ConflictException") return update(); throw error; });
    }
    ensured = true;
  } catch (error) {
    console.warn("The schedule for background work could not be set", { name: error instanceof Error ? error.name : "Unknown" });
  } finally { client.destroy(); }
}

/** Removes for good what was deleted more than 30 days ago: issues with everything on them, and single comments. */
export async function removeExpired() {
  const database = getDb();
  const expired = sql`now() - make_interval(days => ${deletedIssueDays})`;
  const oldIssues = database.select({ id: issues.id }).from(issues).where(lt(issues.deletedAt, expired)).orderBy(issues.deletedAt).limit(200);
  // Asked again while deleting, in case somebody restores one right now.
  const removedIssues = await database.delete(issues).where(and(inArray(issues.id, oldIssues), lt(issues.deletedAt, expired))).returning({ id: issues.id });
  const oldComments = database.select({ id: comments.id }).from(comments).where(lt(comments.deletedAt, expired)).orderBy(comments.deletedAt).limit(500);
  const removedComments = await database.delete(comments).where(inArray(comments.id, oldComments)).returning({ id: comments.id });
  // What is kept about sent emails: no address and no text, only that they went out.
  await database.delete(accountMailAttempts).where(lt(accountMailAttempts.updatedAt, expired));
  return { issues: removedIssues.length, comments: removedComments.length };
}
