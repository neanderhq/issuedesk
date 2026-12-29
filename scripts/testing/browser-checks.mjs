// Shared by the browser checks of one feature: a signed-in Admin, more people when needed, and a clear result per check.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import { Client } from 'pg';
import { DEMO_EMAIL } from '../../.neander/seed.mjs';
import { nativeLogin } from './native-auth.mjs';

export async function openChecks(address = process.argv[2] || process.env.ISSUEDESK_APP_URL) {
  const origin = new URL(address).origin;
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
  assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
  assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const run = randomUUID().slice(0, 8);
  const failures = [];
  const people = [];
  let address4 = 10 + Math.floor(Math.random() * 200);
  const newContext = (options = {}) => browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'UTC', extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${address4++ % 250}` }, ...options });
  const caller = context => async (path, method = 'GET', data, status = 200) => {
    const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
    assert.equal(response.status(), status, `${method} ${path}: ${await response.text()}`);
    return response.json();
  };
  const context = await newContext();
  await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password: process.env.DEMO_OWNER_PASSWORD });
  const api = caller(context);

  /** Invites a fictional person, creates their account and signs them in. */
  async function person(name, role = 'Member') {
    const email = `${name.toLowerCase().replaceAll(' ', '.')}.${run}@example.test`;
    const { inviteUrl } = await api('/api/settings/invitations', 'POST', { email, role }, 201);
    const own = await newContext();
    const { user } = await nativeLogin(own.request, origin, { email, password: `Fictional-${randomUUID()}`, name, invitationToken: new URL(inviteUrl).searchParams.get('token') }, true);
    const created = { id: user.id, name, email, context: own, api: caller(own) };
    people.push(created);
    return created;
  }

  async function check(name, work, { viewport, as = context } = {}) {
    if (process.env.CHECKS_ONLY && !name.includes(process.env.CHECKS_ONLY)) return;
    const page = await as.newPage();
    if (viewport) await page.setViewportSize(viewport);
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await work(page);
      assert.deepEqual(errors, []);
      console.log('ok   ' + name);
    } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}${errors.length ? '\n     page error: ' + errors[0] : ''}`);
    } finally { await page.close(); }
  }

  /** What the platform's schedule does every few minutes. */
  async function runJobs(status = 200, credential = createHmac('sha256', process.env.ISSUEDESK_MAIL_SECRET || 'fictional-issuedesk-runtime-mail-secret-20261209').update('jobs:' + origin).digest('hex')) {
    const response = await fetch(origin + '/api/jobs', { method: 'POST', headers: { authorization: 'Bearer ' + credential } });
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }

  async function finish(title) {
    if (people.length) await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])', [people.map(({ id }) => id)]);
    await browser.close();
    await db.end();
    if (failures.length) { console.log(`${failures.length} failed: ${failures.join('; ')}`); process.exitCode = 1; }
    else console.log(title);
    return failures.length === 0;
  }
  return { origin, db, run, api, context, person, check, runJobs, finish };
}
