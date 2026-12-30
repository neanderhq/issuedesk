// A person who confirms the email elsewhere continues from an ordinary sign-in. Starts and ends with an empty database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { Client } from 'pg';
import { deleteApp, initializeApp } from 'firebase/app';
import { applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { nativeToken, verificationCode } from './testing/native-auth.mjs';

export async function testWaitingInvitation(origin) {
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
  assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
  assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const count = async table => (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  assert.equal(await count('workspaces') + await count('"user"'), 0, 'Start from an empty migrated app database');
  const config = await fetch(origin + '/api/auth/managed').then(response => response.json());
  const password = 'Fictional-Waiting-Invitation-20261228!';
  const run = randomUUID().slice(0, 8);
  const address = name => `${name}-${run}@example.invalid`;
  const browser = await chromium.launch();
  let visitors = 0;
  // Every visitor is a separate browser without anything remembered.
  const visitor = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${100 + ++visitors}` } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    return page;
  };
  const provider = async work => {
    const app = initializeApp(config, randomUUID());
    try {
      const auth = getAuth(app);
      auth.tenantId = config.tenantId;
      connectAuthEmulator(auth, config.emulatorUrl, { disableWarnings: true });
      return await work(auth);
    } finally { await deleteApp(app); }
  };
  const confirmEmail = async email => { const { oobCode } = await verificationCode(config, email); await provider(auth => applyActionCode(auth, oobCode)); };
  const signUp = async (page, email, name) => {
    await page.getByLabel('Your name', { exact: true }).fill(name);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.locator('form button[type=submit]').click();
    await expect(page.getByRole('region', { name: 'Verify your email' })).toBeVisible();
    await confirmEmail(email);
  };
  const signIn = async (page, email) => {
    await page.goto(origin + '/login');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  const session = async (page, email, data = {}, create = false) => {
    const response = await page.request.post(origin + '/api/auth/managed', { headers: { origin }, data: { idToken: await nativeToken(origin, { email, password }, create), ...data } });
    return { status: response.status(), body: await response.json() };
  };
  const refused = ({ status, body }) => {
    assert.equal(status, 403, JSON.stringify(body));
    assert.equal(body.invitation, undefined);
    assert.equal(body.setup, undefined);
    assert.ok(!JSON.stringify(body).includes('Fictional Harbor'), 'The workspace is not named to anybody else');
  };
  try {
    // A founder types the workspace, confirms in another browser and signs in there.
    const founder = address('founder');
    const first = await visitor();
    await first.goto(origin + '/signup');
    await first.getByLabel('Workspace name', { exact: true }).fill('Typed in the first tab');
    await first.getByLabel('Email address', { exact: true }).fill(founder);
    await signUp(first, founder, 'Vera Founder');
    const admin = await visitor();
    await signIn(admin, founder);
    await expect(admin.getByRole('heading', { name: 'Create your workspace', exact: true })).toBeVisible();
    assert.equal(await count('workspaces'), 0);
    await expect(admin.getByLabel('Your name', { exact: true })).toHaveValue('Vera Founder');
    await admin.getByLabel('Workspace name', { exact: true }).fill('Fictional Harbor');
    await admin.getByLabel('Issue key prefix', { exact: true }).fill('FH');
    await admin.getByRole('button', { name: 'Create workspace', exact: true }).click();
    await expect(admin).toHaveURL(origin + '/my-issues');
    const me = await (await admin.request.get(origin + '/api/me')).json();
    assert.deepEqual([me.role, me.user.name, me.workspace.name], ['Admin', 'Vera Founder', 'Fictional Harbor']);

    // Nobody can continue as a founder once a workspace exists.
    const late = await visitor();
    refused(await session(late, address('late'), {}, true));
    assert.equal((await session(late, address('late'), { name: 'Late', workspaceName: 'Second', issueKeyPrefix: 'SE' })).status, 409);
    assert.equal(await count('workspaces'), 1);

    const invite = async (email, role = 'Member') => {
      const response = await admin.request.post(origin + '/api/settings/invitations', { headers: { origin }, data: { email, role } });
      assert.equal(response.status(), 201, await response.text());
      return response.json();
    };
    // An invited person confirms in another browser and signs in there, without the link.
    const invited = address('invited');
    const { inviteUrl } = await invite(invited);
    const link = await visitor();
    await link.goto(inviteUrl);
    await expect(link.getByLabel('Email address', { exact: true })).toHaveValue(invited);
    await signUp(link, invited, 'Ines Invited');
    const joining = await visitor();
    await signIn(joining, invited);
    await expect(joining.getByRole('heading', { name: 'You are invited to Fictional Harbor', exact: true })).toBeVisible();
    assert.equal(await count('memberships'), 1, 'Nobody joins without a click');
    await joining.getByRole('button', { name: 'Join Fictional Harbor', exact: true }).click();
    await expect(joining).toHaveURL(origin + '/my-issues');
    const member = await (await joining.request.get(origin + '/api/me')).json();
    assert.deepEqual([member.role, member.user.name, member.user.email], ['Member', 'Ines Invited', invited]);

    // An account that was made without a name is asked for it.
    const nameless = address('nameless');
    await invite(nameless, 'Admin');
    await nativeToken(origin, { email: nameless, password }, true);
    const asks = await visitor();
    await signIn(asks, nameless);
    await asks.getByLabel('Your name', { exact: true }).fill('Noor Named');
    await asks.getByRole('button', { name: 'Join Fictional Harbor', exact: true }).click();
    await expect(asks).toHaveURL(origin + '/my-issues');
    assert.equal((await (await asks.request.get(origin + '/api/me')).json()).role, 'Admin');

    // Only the confirmed email counts, and used, withdrawn and expired invitations stay refused.
    const waiting = address('waiting');
    await invite(waiting);
    const stranger = address('stranger');
    const other = await visitor();
    refused(await session(other, stranger, {}, true));
    refused(await session(other, stranger, { joinInvitation: true, name: 'Stranger' }));
    assert.equal((await session(other, stranger, { joinInvitation: true, name: 'Stranger', email: waiting })).status, 400);
    await provider(auth => createUserWithEmailAndPassword(auth, waiting, password));
    assert.equal((await session(other, waiting, { joinInvitation: true, name: 'Unconfirmed' })).status, 401);
    const people = await count('memberships');
    for (const [state, change] of [['withdrawn', 'revoked_at=NOW()'], ['used', 'accepted_at=NOW()'], ['expired', "expires_at=NOW()-INTERVAL '1 second'"]]) {
      const email = address(state);
      const { invitation } = await invite(email);
      await db.query(`UPDATE invitations SET ${change} WHERE id=$1`, [invitation.id]);
      refused(await session(other, email, {}, true));
      refused(await session(other, email, { joinInvitation: true, name: 'Closed' }));
    }
    assert.equal(await count('memberships'), people);
    const page = await visitor();
    await signIn(page, address('withdrawn'));
    await expect(page.locator('#auth-error')).toContainText('invitation is required to join');
    console.log('Waiting invitation passed: offer by confirmed email, one click to join, founder continues only while no workspace exists, other addresses and closed invitations refused.');
  } finally {
    await browser.close();
    await db.query('DELETE FROM workspaces');
    await db.query('DELETE FROM "user"');
    await db.end();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await testWaitingInvitation(new URL(process.argv[2]).origin);
