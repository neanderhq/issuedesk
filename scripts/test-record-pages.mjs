// The pages of a project and a cycle, and the page of the person who is signed in.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { Client } from 'pg';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { nativeLogin } from './testing/native-auth.mjs';

const origin = new URL(process.argv[2] || process.env.ISSUEDESK_APP_URL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', timezoneId: 'UTC', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.189' } });
const only = process.env.CHECKS_ONLY;
const run = randomUUID().slice(0, 8);
const failures = [];


async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}
const made = { issues: [], projects: [], cycles: [] };
const add = async (kind, data) => { const row = await api('/api/' + kind, 'POST', data, 201); made[kind].push(row.id); return row; };
const fits = page => page.evaluate(() => {
  const wide = document.documentElement.scrollWidth - innerWidth;
  const outside = [...document.querySelectorAll('main :is(button, a, dd, [role="tab"])')].filter(node => node.checkVisibility() && !node.closest('[data-slot="table-container"]') && node.getBoundingClientRect().right > innerWidth + 1).map(node => node.textContent.trim());
  return { wide: Math.max(0, wide), outside };
});
const settled = page => page.evaluate(() => Promise.all(document.getAnimations().filter(move => move.effect?.getComputedTiming().iterations !== Infinity).map(move => move.finished.catch(() => {}))));


async function check(name, work, options = {}) {
  if (only && !name.includes(only)) return;
  const page = await context.newPage();
  if (options.viewport) await page.setViewportSize(options.viewport);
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

try {
  await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password: process.env.DEMO_OWNER_PASSWORD });
  const me = (await api('/api/me')).user;
  const project = await add('projects', { name: 'Harbor ' + run, description: 'Fictional harbor works.' });
  const milestone = await api('/api/milestones', 'POST', { projectId: project.id, name: 'Pier', targetDate: '2041-02-01' }, 201);
  const cycle = await add('cycles', { name: 'Tide ' + run, goal: 'Fictional goal', startDate: '2041-03-01', endDate: '2041-03-14' });
  const label = await api('/api/labels', 'POST', { name: 'Tide ' + run, color: '#0ea5e9' }, 201);
  const first = await add('issues', { title: 'Paint the pier ' + run, projectId: project.id, milestoneId: milestone.id, assigneeId: me.id, estimate: 3, status: 'Todo', labelIds: [label.id] });
  const second = await add('issues', { title: 'Oil the crane ' + run, projectId: project.id, status: 'Todo' });
  const projectPath = '/projects/' + project.id;
  const cyclePath = '/cycles/' + cycle.id;
  const facts = page => page.locator('.record-facts');
  const tab = (page, name) => page.getByRole('tab', { name: new RegExp('^' + name) });
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const row = (page, issue) => page.getByRole('row', { name: `${issue.identifier}: ${issue.title}` });

  await check('a page shows the facts and one list, and no open form', async page => {
    for (const path of [projectPath, cyclePath]) {
      await page.goto(origin + path);
      await expect(facts(page)).toBeVisible();
      for (const each of await page.getByRole('tab').all()) {
        await each.click();
        assert.equal(await page.locator('main form, main textarea, main input:not([type="checkbox"]), main .writing').count(), 0, path);
        assert.equal(await page.getByRole('tabpanel').count(), 1);
        assert.ok(await page.locator('main button[data-variant="default"]').count() <= 1, 'One main button at most');
      }
    }
  });

  await check('issues are added to a cycle and taken out again', async page => {
    await page.goto(origin + cyclePath);
    await expect(page.getByText('No issues in this cycle', { exact: true })).toBeVisible();
    await button(page, 'Add issues').click();
    const picker = page.getByRole('dialog', { name: 'Add issues to ' + cycle.name });
    await picker.getByRole('combobox', { name: 'Where to add from' }).click();
    await page.getByRole('option', { name: project.name, exact: true }).click();
    await picker.getByRole('textbox', { name: 'Search issues to add' }).fill('pier');
    await expect(picker.getByRole('listitem')).toHaveCount(1);
    // The whole row can be pressed.
    await picker.getByText(first.title, { exact: true }).click();
    await picker.getByRole('button', { name: 'Add 1 issue', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect(row(page, first)).toContainText(label.name);
    await expect(row(page, first)).toContainText('Pier');
    await expect(facts(page)).toContainText('0 of 1 issue done');
    await expect(facts(page)).toContainText('Points left3');
    await row(page, first).getByRole('button', { name: /^More actions/ }).click();
    await page.getByRole('menuitem', { name: 'Return to backlog', exact: true }).click();
    await expect(row(page, first)).toHaveCount(0);
    // The row leaves at once; the answer of the server follows.
    await expect.poll(async () => (await api('/api/issues/' + first.id)).cycleId).toBe(null);
  });

  await check('a value changed in the list counts at once', async page => {
    await page.goto(origin + projectPath);
    await expect(facts(page)).toContainText('0 of 2 issues done');
    await row(page, second).getByRole('button', { name: /^Status/ }).or(row(page, second).getByRole('combobox', { name: /^Status/ })).click();
    await page.getByRole('option', { name: 'Done', exact: true }).click();
    await expect(facts(page)).toContainText('1 of 2 issues done');
  });

  await check('a cycle is edited in a window, and its end follows its start', async page => {
    await page.goto(origin + cyclePath);
    await button(page, 'Edit').click();
    const form = page.getByRole('dialog', { name: 'Edit cycle' });
    await form.getByLabel('Name', { exact: true }).fill('Ebb ' + run);
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
    // The page reads the cycle again after saving. The focus is back on the button before that is done.
    await page.route('**/api/cycles/*', async route => { if (route.request().method() === 'GET') await new Promise(resolve => setTimeout(resolve, 1500)); await route.continue(); });
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form).toHaveCount(0);
    await expect(button(page, 'Edit')).toBeFocused();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ebb ' + run);
    await expect(button(page, 'Edit')).toBeFocused();
    await page.unrouteAll({ behavior: 'wait' });
    await button(page, 'Edit').click();
    await form.getByLabel('Name', { exact: true }).fill('Not this');
    await form.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).click();
    await button(page, 'Edit').click();
    await expect(form.getByLabel('Name', { exact: true })).toHaveValue('Ebb ' + run);
  });

  await check('milestones are added, moved and deleted', async page => {
    await page.goto(origin + projectPath + '?tab=milestones');
    const names = () => page.getByRole('table', { name: 'Milestones' }).locator('tbody tr').evaluateAll(rows => rows.map(item => item.querySelector('strong').textContent));
    await button(page, 'Add milestone').click();
    const form = page.getByRole('dialog', { name: 'Add milestone' });
    await form.getByLabel('Name', { exact: true }).fill('Lighthouse');
    await form.getByRole('button', { name: 'Add milestone' }).click();
    await expect(form).toHaveCount(0);
    await expect.poll(names).toEqual(['Pier', 'Lighthouse']);
    const more = page.getByRole('button', { name: 'More actions for Lighthouse' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Move up' }).click();
    await expect.poll(names).toEqual(['Lighthouse', 'Pier']);
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete milestone' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete milestone' }).click();
    await expect.poll(names).toEqual(['Pier']);
    assert.equal((await api('/api/projects/' + project.id)).milestones.length, 1);
  });

  await check('the address remembers the tab', async page => {
    await page.goto(origin + projectPath);
    await tab(page, 'Milestones').click();
    await expect(page).toHaveURL(/\?tab=milestones$/);
    await page.reload();
    await expect(tab(page, 'Milestones')).toHaveAttribute('aria-selected', 'true');
    await tab(page, 'Issues').click();
    await expect(page).toHaveURL(origin + projectPath);
  });

  await check('a project is archived from its menu and restored', async page => {
    await page.goto(origin + projectPath);
    await button(page, 'More actions for this project').click();
    await page.getByRole('menuitem', { name: 'Archive project' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Archive project' }).click();
    await expect(page.getByText('Archived project', { exact: true })).toBeVisible();
    for (const name of ['Edit', 'More actions for this project']) await expect(button(page, name)).toHaveCount(0);
    await button(page, 'Restore').click();
    await expect(button(page, 'Edit')).toBeVisible();
  });

  await check('a cycle is started and closed, and then only read', async page => {
    await api('/api/cycles/' + cycle.id + '/issues', 'POST', { issues: [(({ id, version }) => ({ id, version }))(await api('/api/issues/' + first.id))] });
    const active = (await api('/api/cycles')).cycles.find(item => item.status === 'Active');
    await page.goto(origin + cyclePath);
    await button(page, 'Start cycle').click();
    if (active) {
      await expect(page.getByRole('alert').first()).toBeVisible();
      return;
    }
    await expect(page.getByText('Active', { exact: true })).toBeVisible();
    await button(page, 'Close cycle').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close cycle' }).click();
    await expect(page.getByText('Completed cycles are read-only', { exact: true })).toBeVisible();
    await expect(page.getByRole('rowgroup', { name: 'Unfinished' })).toContainText(first.title);
    for (const name of ['Edit', 'Add issues', 'Close cycle']) await expect(button(page, name)).toHaveCount(0);
  });

  for (const [width, height] of [[1440, 900], [1000, 700], [900, 700], [390, 844], [320, 700]]) await check(`everything stands inside the window at ${width}`, async page => {
    for (const path of [projectPath, cyclePath]) {
      await page.goto(origin + path);
      await expect(facts(page)).toBeVisible();
      for (const each of await page.getByRole('tab').all()) {
        await each.click();
        await settled(page);
        assert.deepEqual(await fits(page), { wide: 0, outside: [] }, `${path}, ${await each.textContent()}`);
        const bar = await page.getByRole('tablist').boundingBox();
        const on = await each.boundingBox();
        assert.ok(on.y >= bar.y - 1 && on.y + on.height <= bar.y + bar.height + 1, 'The chosen tab stands inside its bar');
      }
    }
  }, { viewport: { width, height } });

  await check('what belongs to the person is not in the workspace settings', async page => {
    await page.goto(origin + '/settings/workspace');
    await expect(page.getByLabel('Workspace name')).toBeVisible();
    const main = page.locator('main');
    await expect(main.getByText(/password|sign out/i)).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Emails' })).toHaveCount(0);
    await page.getByRole('button', { name: /^User menu for/ }).click();
    await page.getByRole('menuitem', { name: 'Your account' }).click();
    await expect(page).toHaveURL(origin + '/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(3);
    await button(page, 'Change password').click();
    const form = page.getByRole('dialog', { name: 'Change password' });
    await expect(form.getByLabel('Current password', { exact: true })).toBeFocused();
    await form.getByLabel('Current password', { exact: true }).fill('Not-the-fictional-password');
    await form.getByLabel('New password', { exact: true }).fill('Fictional-new-password-1');
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(form.getByRole('alert')).toContainText('The current password is wrong');
    await expect(form.getByLabel('New password', { exact: true })).toHaveValue('Fictional-new-password-1');
  });

  await check('the old address of the emails still works', async page => {
    await page.goto(origin + '/settings/emails');
    await expect(page).toHaveURL(origin + '/account');
  });
  await api('/api/labels/' + label.id, 'DELETE', { version: label.version }).catch(() => null);
} finally {
  await db.query('DELETE FROM issues WHERE id=ANY($1::uuid[])', [made.issues]);
  await db.query('DELETE FROM labels WHERE name=$1', ['Tide ' + run]);
  await db.query('DELETE FROM cycles WHERE id=ANY($1::uuid[])', [made.cycles]);
  await db.query('DELETE FROM projects WHERE id=ANY($1::uuid[])', [made.projects]);
  await db.end();
  await browser.close();
}
assert.deepEqual(failures, [], 'Record pages failed');
if (!only) console.log('Record pages passed: facts, tabs, windows for every change, adding issues, milestones, closing, five widths and the own account.');
