// The schedule for background work: created once, brought up to date, never fatal. The platform's scheduler is a local stand-in.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";

const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
let saved: Record<string, unknown> | null = null;
let broken = false;
const server = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = text ? JSON.parse(text) as Record<string, unknown> : {};
  calls.push({ method: request.method!, body });
  response.setHeader("content-type", "application/json");
  const fail = (status: number, name: string) => { response.statusCode = status; response.setHeader("x-amzn-errortype", name); response.end("{}"); };
  if (broken) return fail(403, "AccessDeniedException");
  if (request.method === "GET") return saved ? response.end(JSON.stringify(saved)) : fail(404, "ResourceNotFoundException");
  saved = body;
  response.end(JSON.stringify({ ScheduleArn: "arn:aws:scheduler:us-east-1:000000000000:schedule/fictional/issuedesk-jobs" }));
});

const settings = {
  ISSUEDESK_APP_URL: "https://issuedesk.example.test", ISSUEDESK_MAIL_SECRET: "fictional-secret-for-the-schedule-test-only",
  ISSUEDESK_JOBS_FUNCTION_ARN: "arn:aws:lambda:us-east-1:000000000000:function:fictional-jobs", AWS_SCHEDULER_GROUP: "fictional",
  AWS_SCHEDULER_EXECUTION_ROLE_ARN: "arn:aws:iam::000000000000:role/fictional", AWS_REGION: "us-east-1",
  AWS_ACCESS_KEY_ID: "FICTIONAL", AWS_SECRET_ACCESS_KEY: "fictional",
};
/** A new server process: the module remembers that the schedule is in place. */
let copy = 0;
const freshServer = async () => { calls.length = 0; return await import(`../server/jobs.ts?copy=${copy++}`) as typeof import("../server/jobs"); };

test.before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  process.env.AWS_ENDPOINT_URL_SCHEDULER = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.after(() => { server.closeAllConnections(); server.close(); });

test("without the platform's settings nothing is scheduled", async () => {
  const { ensureJobs, jobsConfigured } = await freshServer();
  assert.equal(jobsConfigured(), false);
  await ensureJobs();
  assert.equal(calls.length, 0);
});

test("the schedule is created, kept, and brought up to date", async () => {
  Object.assign(process.env, settings);
  let jobs = await freshServer();
  assert.equal(jobs.jobsConfigured(), true);
  await jobs.ensureJobs();
  assert.deepEqual(calls.map(({ method }) => method), ["GET", "POST"]);
  const target = calls[1].body.Target as { Arn: string; Input: string };
  assert.equal(calls[1].body.ScheduleExpression, "rate(5 minutes)");
  assert.equal(target.Arn, settings.ISSUEDESK_JOBS_FUNCTION_ARN);
  const { credential } = JSON.parse(target.Input) as { credential: string };
  assert.match(credential, /^[a-f0-9]{64}$/);
  const knock = (value: string) => new Request("https://issuedesk.example.test/api/jobs", { method: "POST", headers: { authorization: value } });
  assert.equal(jobs.isJobsRequest(knock(`Bearer ${credential}`)), true);
  assert.equal(jobs.isJobsRequest(knock(`Bearer ${"0".repeat(64)}`)), false);
  assert.equal(jobs.isJobsRequest(new Request("https://issuedesk.example.test/api/jobs", { method: "POST" })), false);
  await jobs.ensureJobs();
  assert.equal(calls.length, 2, "The same server does not ask again");
  jobs = await freshServer();
  await jobs.ensureJobs();
  assert.deepEqual(calls.map(({ method }) => method), ["GET"], "Another server finds it in place");
  process.env.ISSUEDESK_JOBS_FUNCTION_ARN = settings.ISSUEDESK_JOBS_FUNCTION_ARN + "-2";
  jobs = await freshServer();
  await jobs.ensureJobs();
  assert.deepEqual(calls.map(({ method }) => method), ["GET", "PUT"]);
});

test("a refusal is not fatal and the next piece of work tries again", async () => {
  broken = true;
  const jobs = await freshServer();
  await jobs.ensureJobs();
  broken = false;
  calls.length = 0;
  await jobs.ensureJobs();
  assert.deepEqual(calls.map(({ method }) => method), ["GET"]);
});

test("the scheduled function knocks on the app and nowhere else", async (context) => {
  const { handler } = await import("../lambda/jobs.mjs") as { handler: (event: unknown) => Promise<unknown> };
  const seen: Array<{ url: string; init: RequestInit }> = [];
  let status = 200;
  context.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => { seen.push({ url: String(url), init }); return Response.json({ ok: true }, { status }); });
  process.env.ISSUEDESK_ORIGIN = "https://issuedesk.example.test";
  const event = { credential: "a".repeat(64) };
  assert.deepEqual(await handler(event), { ok: true });
  assert.equal(seen[0].url, "https://issuedesk.example.test/api/jobs");
  assert.equal(seen[0].init.redirect, "error");
  await assert.rejects(handler({}));
  status = 404;
  await assert.rejects(handler(event));
  process.env.ISSUEDESK_ORIGIN = "http://issuedesk.example.test";
  await assert.rejects(handler(event));
  assert.equal(seen.length, 2);
});
