// A session ends while someone works. The page and their text stay; only the same person continues there.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { Client } from 'pg';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { nativeLogin, nativeToken } from './testing/native-auth.mjs';
import { holds, says, write } from './testing/text-editor.mjs';

const origin = new URL(process.argv[2] || process.env.ISSUEDESK_APP_URL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
const password = process.env.DEMO_OWNER_PASSWORD;
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const browser = await chromium.launch();
const run = randomUUID().slice(0, 8);
const typed = 'Typed before the session ended ' + run;
const only = process.env.SESSION_END_ONLY;
const failures = [];
let checks = 0;
const owner = (await db.query('SELECT id FROM "user" WHERE email=$1', [DEMO_EMAIL])).rows[0].id;
const workspace = (await db.query('SELECT workspace_id AS id FROM memberships WHERE user_id=$1', [owner])).rows[0].id;
const teammate = { id: randomUUID(), email: `session-teammate-${run}@example.invalid`, password: 'Fictional-Session-Teammate-20261228!' };
let issue; let project;

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'UTC' });
async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}
const endSession = () => db.query('DELETE FROM session WHERE user_id=$1', [owner]);
const signIn = ({ email, password }) => nativeLogin(context.request, origin, { email, password });
const maya = { email: DEMO_EMAIL, password };
const dialog = page => page.getByRole('dialog', { name: 'You were signed out', exact: true });
async function signInOnTop(page, person = maya) {
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('Sign in to continue. Your work is still here.');
  await expect(dialog(page).getByLabel('Email address', { exact: true })).toHaveValue(DEMO_EMAIL);
  await expect(dialog(page).getByLabel('Password', { exact: true })).toBeFocused();
  await dialog(page).getByLabel('Email address', { exact: true }).fill(person.email);
  await dialog(page).getByLabel('Password', { exact: true }).fill(person.password);
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
}
async function check(name, work) {
  if (only && !name.includes(only)) return;
  // Each check is its own visitor for the sign-in limit.
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `198.51.100.${++checks}` });
  await signIn(maya);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await work(page);
    assert.deepEqual(errors, []);
    console.log('ok   ' + name);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String(error.message).split('\n').slice(0, 7).join('\n     ')}\n     page: ${page.url()}`);
  } finally { for (const open of context.pages()) await open.close(); }
}
// Every form with typed text: open it, type, and save it after signing in again.
const forms = {
  'new issue': {
    path: () => '/list',
    async type(page) { await page.getByRole('button', { name: 'New issue', exact: true }).click(); await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill(typed); },
    field: page => page.getByRole('dialog', { name: 'New issue', exact: true }).getByLabel('Title', { exact: true }),
    save: page => page.getByRole('button', { name: 'Create issue', exact: true }),
    saved: async () => (await api('/api/issues?q=' + encodeURIComponent(typed))).issues.some(row => row.title === typed),
  },
  comment: {
    path: () => '/issue/' + issue.identifier,
    async type(page) { await write(this.field(page), typed); },
    field: page => page.getByRole('textbox', { name: 'Write a comment', exact: true }),
    save: page => page.getByRole('button', { name: 'Post comment', exact: true }),
    saved: async () => (await api(`/api/issues/${issue.id}/comments`)).comments.some(row => row.body === typed),
  },
  'project details': {
    path: () => '/projects/' + project.id,
    async type(page) { await page.getByRole('button', { name: 'Edit', exact: true }).click(); await this.field(page).fill(typed); },
    field: page => page.locator('#edit-project-description'),
    save: page => page.getByRole('button', { name: 'Save changes', exact: true }),
    saved: async () => (await api('/api/projects/' + project.id)).description === typed,
  },
};

try {
  await signIn(maya);
  issue = await api('/api/issues', 'POST', { title: 'Fictional session issue ' + run }, 201);
  project = await api('/api/projects', 'POST', { name: 'Fictional session project ' + run }, 201);
  await nativeToken(origin, teammate, true);
  await db.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)', [teammate.id, 'Fictional Teammate', teammate.email]);
  await db.query("INSERT INTO memberships (workspace_id,user_id,role,active) VALUES ($1,$2,'Member',true)", [workspace, teammate.id]);

  for (const [name, form] of Object.entries(forms)) for (const first of ['the update check', 'saving']) {
    await check(`${name}, noticed by ${first}`, async page => {
      if (first === 'saving') await page.route('**/api/changes', route => route.abort());
      await page.goto(origin + form.path());
      await form.type(page);
      if (first === 'saving') await page.waitForLoadState('networkidle');
      await endSession();
      if (first === 'saving') await form.save(page).click();
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await signInOnTop(page);
      await expect(dialog(page)).toHaveCount(0);
      assert.equal(new URL(page.url()).pathname, form.path());
      await holds(form.field(page), typed);
      if (first === 'the update check') await expect(form.field(page)).toBeFocused();
      assert.equal(await form.saved(), false, 'Nothing is saved by itself');
      if (first === 'saving') await expect(page.getByText('You were signed out, so this wasn’t saved. Try again.')).toBeVisible();
      await form.save(page).click();
      await expect.poll(form.saved).toBe(true);
    });
    if (name === 'new issue') await db.query('DELETE FROM issues WHERE title=$1', [typed]);
    if (name === 'comment') await db.query('DELETE FROM comments WHERE body=$1', [typed]);
    if (name === 'project details') await db.query("UPDATE projects SET description='' WHERE id=$1", [project.id]);
  }
  await check('Escape in the moment the sign-in dialog appears does not close the window under it', async page => {
    const form = forms['project details'];
    for (let time = 0; time < 5; time++) {
      await page.goto(origin + form.path());
      await form.type(page);
      await page.route('**/api/changes', route => route.abort());
      await page.waitForLoadState('networkidle');
      // Escape in every step of drawing the page, from the answer that ends the session until the dialog has the keyboard.
      await page.evaluate(() => {
        const press = () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        new MutationObserver((_, watcher) => {
          if (![...document.querySelectorAll('[role="dialog"]')].some(element => element.textContent.includes('You were signed out'))) return;
          watcher.disconnect(); press(); queueMicrotask(press); setTimeout(press); requestAnimationFrame(press);
        }).observe(document.body, { childList: true, subtree: true });
      });
      await endSession();
      await form.save(page).click();
      await signInOnTop(page);
      await expect(dialog(page)).toHaveCount(0);
      await holds(form.field(page), typed);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await page.unroute('**/api/changes');
      page.once('dialog', question => question.accept());
    }
  });
  await check('a window stays open while it saves, and keeps the text when that fails', async page => {
    const form = forms['project details'], path = '**/api/projects/' + project.id;
    await page.goto(origin + form.path());
    await form.type(page);
    let answer; const held = new Promise(resolve => { answer = resolve; });
    await page.route(path, async route => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await held;
      return route.fulfill({ status: 503, json: { error: 'The workspace is busy. Try again.' } });
    });
    await form.save(page).click();
    await expect(form.field(page)).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.mouse.click(8, 8);
    await page.waitForTimeout(400);
    await expect(form.field(page)).toBeVisible();
    answer();
    await expect(page.getByText('The workspace is busy. Try again.')).toBeVisible();
    await holds(form.field(page), typed);
    await page.unroute(path);
    await form.save(page).click();
    await expect.poll(form.saved).toBe(true);
    await db.query("UPDATE projects SET description='' WHERE id=$1", [project.id]);
  });
  const typeComment = async page => { await page.goto(origin + forms.comment.path()); await forms.comment.type(page); };
  const gone = async page => {
    await expect(page.getByText(typed)).toHaveCount(0);
    await page.goBack().catch(() => null);
    await page.waitForTimeout(500);
    await expect(page.locator('textarea, .writing').filter({ hasText: typed })).toHaveCount(0);
    assert.ok(!(await page.locator('textarea').evaluateAll(all => all.map(one => one.value).join())).includes(typed));
  };
  await check('a wrong password keeps the dialog and the text', async page => {
    await typeComment(page);
    await endSession();
    await signInOnTop(page, { email: DEMO_EMAIL, password: 'Not-the-fictional-password' });
    await expect(dialog(page).getByRole('alert')).toContainText('The email or password is wrong');
    await says(page.locator('.writing').filter({ hasText: typed }), typed);
  });
  await check('another person signs in on top', async page => {
    await typeComment(page);
    await endSession();
    await signInOnTop(page, teammate);
    await expect(page).toHaveURL(origin + '/my-issues');
    await expect(page.getByRole('button', { name: /User menu for Fictional Teammate/ })).toBeVisible();
    await gone(page);
  });
  await check('another person signs in in another tab', async page => {
    await typeComment(page);
    await signIn(teammate);
    await expect(page).toHaveURL(origin + '/my-issues');
    await gone(page);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM comments WHERE body=$1', [typed])).rows[0].n, 0);
  });
  await check('the same person signs in in another tab', async page => {
    await typeComment(page);
    await endSession();
    await expect(dialog(page)).toBeVisible();
    await signIn(maya);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(dialog(page)).toHaveCount(0);
    await says(forms.comment.field(page), typed);
  });
  await check('a person whose access was removed', async page => {
    await signIn(teammate);
    await typeComment(page);
    await db.query('UPDATE memberships SET active=false WHERE user_id=$1', [teammate.id]);
    await db.query('DELETE FROM session WHERE user_id=$1', [teammate.id]);
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByLabel('Password', { exact: true }).fill(teammate.password);
    await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(dialog(page).getByRole('alert')).toContainText('Your workspace access was removed');
    await expect(page.locator('textarea, .writing')).toHaveCount(0);
  });
  await check('signing out on purpose', async page => {
    const other = await context.newPage();
    await typeComment(other);
    await page.goto(origin + '/list');
    const dialogs = [];
    await page.exposeFunction('sawDialog', text => dialogs.push(text));
    await page.evaluate(() => new MutationObserver(() => { if (document.body.innerText.includes('You were signed out')) window.sawDialog('dialog'); }).observe(document.body, { childList: true, subtree: true }));
    await page.getByRole('button', { name: /User menu for/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(origin + '/login');
    assert.deepEqual(dialogs, []);
    await expect(other).toHaveURL(/\/login(?:\?|$)/);
  });
  assert.deepEqual(failures, [], 'Session end checks failed');
  console.log('Session end passed: text stays under the sign-in dialog, nothing saves by itself, another person starts fresh, signing out on purpose is unchanged.');
} finally {
  await db.query('DELETE FROM issues WHERE id=$1', [issue?.id]);
  await db.query('DELETE FROM projects WHERE id=$1', [project?.id]);
  await db.query('DELETE FROM memberships WHERE user_id=$1', [teammate.id]);
  await db.query('DELETE FROM "user" WHERE id=$1', [teammate.id]);
  await browser.close();
  await db.end();
}
