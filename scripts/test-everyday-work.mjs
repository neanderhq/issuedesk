// Everyday work in the browser: moving, editing, planning and finding issues, and never losing typed text.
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'UTC', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.171' } });
const only = process.env.EVERYDAY_WORK_ONLY;
const run = randomUUID().slice(0, 8);
const failures = [];

async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}
const newIssue = (title, fields = {}) => api('/api/issues', 'POST', { title: `${title} ${run}`, ...fields }, 201);
const issue = id => api('/api/issues/' + id);

async function check(name, work, viewport) {
  if (only && !name.includes(only)) return;
  const page = await context.newPage();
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

try {
  await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password: process.env.DEMO_OWNER_PASSWORD });

  // A dragged card lands in the column under the pointer.
  for (const width of [1280, 1440, 1680]) await check(`drag a card at ${width}`, async page => {
    const card = await newIssue(`Drag me at ${width}`, { status: 'Todo' });
    await api(`/api/issues/${card.id}/position`, 'PATCH', { status: 'Todo', placement: 'top', version: card.version });
    await page.goto(origin + '/board');
    const board = page.getByRole('region', { name: 'Issue status columns' });
    const from = await page.getByRole('link', { name: card.title }).locator('xpath=ancestor::*[contains(@class,"rounded-xl")][1]').boundingBox();
    const area = await board.boundingBox();
    const column = () => page.locator('section[aria-label^="In Review:"]').boundingBox();
    const start = await column();
    const x = Math.min(start.x + start.width / 2, area.x + area.width - 12);
    await page.mouse.move(from.x + from.width / 2, from.y + from.height - 12);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height - 6, { steps: 3 });
    for (let step = 1; step <= 25; step += 1) {
      await page.mouse.move(from.x + from.width / 2 + (x - from.x - from.width / 2) * step / 25, start.y + 90);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(250);
    const now = await column();
    assert.ok(now.x <= x && x <= now.x + now.width, `In Review is under the pointer (${Math.round(now.x)} to ${Math.round(now.x + now.width)}, pointer ${Math.round(x)})`);
    await page.mouse.up();
    await expect.poll(async () => (await issue(card.id)).status).toBe('In Review');
  }, { width, height: 900 });
  await check('drag a card on a phone to a hidden column', async page => {
    const card = await newIssue('Drag me on a phone', { status: 'Todo' });
    await api(`/api/issues/${card.id}/position`, 'PATCH', { status: 'Todo', placement: 'top', version: card.version });
    await page.goto(origin + '/board');
    const link = page.getByRole('link', { name: card.title });
    await link.scrollIntoViewIfNeeded();
    const from = await link.boundingBox();
    const finger = await page.context().newCDPSession(page);
    const touch = (type, x, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', from.x + 40, from.y + 40);
    await page.waitForTimeout(350);
    for (let x = from.x + 50; x < 375; x += 12) { await touch('touchMove', x, from.y + 45); await page.waitForTimeout(16); }
    // Hold at the edge until the wanted column is on screen, then move back over it.
    const column = () => page.locator('section[aria-label^="In Review:"]').boundingBox();
    for (let i = 0; i < 200 && (await column()).x > 90; i += 1) { await touch('touchMove', 374 + i % 2, from.y + 45); await page.waitForTimeout(16); }
    await touch('touchMove', 200, from.y + 45);
    await page.waitForTimeout(250);
    const now = await column();
    assert.ok(now.x <= 200 && 200 <= now.x + now.width, `In Review is under the finger (${Math.round(now.x)})`);
    await touch('touchEnd');
    await expect.poll(async () => (await issue(card.id)).status).toBe('In Review');
  }, { width: 390, height: 844 });

  // Moving one card is no change to its neighbours, and a clash can always be settled.
  const editRow = async (page, target, title) => {
    await page.goto(origin + '/backlog');
    const row = page.getByRole('article', { name: `${target.identifier}: ` });
    await row.getByRole('button', { name: /More actions/ }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await row.getByLabel(`Edit title for ${target.identifier}`).fill(title);
    return row;
  };
  await check('a card moved above does not block a title', async page => {
    const mine = await newIssue('Edit me');
    const other = await newIssue('Move me');
    const row = await editRow(page, mine, `My title ${run}`);
    await api(`/api/issues/${other.id}/position`, 'PATCH', { status: 'Backlog', placement: 'top', version: other.version });
    assert.equal((await issue(mine.id)).version, mine.version);
    assert.equal((await issue(mine.id)).updatedAt, mine.updatedAt);
    await row.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(async () => (await issue(mine.id)).title).toBe(`My title ${run}`);
  });
  await check('another field changed while I edit a title', async page => {
    const mine = await newIssue('Edit me too');
    const row = await editRow(page, mine, `My second title ${run}`);
    await api('/api/issues/' + mine.id, 'PATCH', { priority: 'High', version: mine.version });
    await row.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(async () => (await issue(mine.id)).title).toBe(`My second title ${run}`);
    assert.equal((await issue(mine.id)).priority, 'High');
  });
  await check('the same title changed twice can be settled', async page => {
    const mine = await newIssue('Both edit me');
    const row = await editRow(page, mine, `My third title ${run}`);
    await api('/api/issues/' + mine.id, 'PATCH', { title: `Their title ${run}`, version: mine.version });
    await row.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(row.getByRole('alert')).toContainText(`Their title ${run}`);
    assert.equal((await issue(mine.id)).title, `Their title ${run}`);
    await row.getByRole('button', { name: 'Keep my change', exact: true }).click();
    await expect.poll(async () => (await issue(mine.id)).title).toBe(`My third title ${run}`);
  });

  // An open issue can always be planned again, and the finished cycle keeps its result.
  await check('a reopened issue leaves its finished cycle', async page => {
    const days = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const old = await api('/api/cycles', 'POST', { name: 'Finished ' + run, goal: '', startDate: days(700), endDate: days(707) }, 201);
    const next = await api('/api/cycles', 'POST', { name: 'Next ' + run, goal: '', startDate: days(710), endDate: days(717) }, 201);
    const cycleIds = [old, next].map(value => (value.cycle ?? value).id);
    const work = await Promise.all(['first', 'second', 'third'].map(name => newIssue('Reopened ' + name, { cycleId: cycleIds[0], status: 'Done' })));
    try {
      await db.query("UPDATE cycles SET status='Completed' WHERE id=$1", [cycleIds[0]]);
      await db.query("INSERT INTO cycle_membership_history (workspace_id, cycle_id, issue_id, action) SELECT workspace_id, cycle_id, id, 'snapshot_completed' FROM issues WHERE cycle_id=$1", [cycleIds[0]]);
      const result = async () => (await api('/api/cycles/' + cycleIds[0])).stats.completed.issueCount;
      assert.equal(await result(), 3);
      // Finished work stays where it was finished.
      await api(`/api/issues/${work[2].id}`, 'PATCH', { cycleId: null, version: work[2].version }, 409);
      const [a, b] = await Promise.all(work.slice(0, 2).map(item => api('/api/issues/' + item.id, 'PATCH', { status: 'Todo', version: item.version })));
      await page.goto(origin + '/issue/' + a.identifier);
      await page.getByRole('combobox', { name: 'Cycle', exact: true }).click();
      await page.getByRole('option', { name: 'Next ' + run }).click();
      await expect.poll(async () => (await issue(a.id)).cycleId).toBe(cycleIds[1]);
      await page.goto(origin + '/issue/' + b.identifier);
      await page.getByRole('combobox', { name: 'Cycle', exact: true }).click();
      await page.getByRole('option', { name: /Backlog/ }).click();
      await expect.poll(async () => (await issue(b.id)).cycleId).toBe(null);
      assert.equal(await result(), 3, 'The finished cycle keeps its result');
    } finally {
      await db.query('DELETE FROM issues WHERE id=ANY($1)', [work.map(item => item.id)]);
      await db.query('DELETE FROM cycles WHERE id=ANY($1)', [cycleIds]);
    }
  });

  // The import preview names every value that will be left out.
  await check('an import warns about each value it leaves out', async page => {
    await page.goto(origin + '/list');
    await page.getByRole('button', { name: 'Import CSV' }).click();
    const file = text => ({ name: 'issues.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await page.getByLabel('Choose a CSV file').setInputFiles(file(`title,project,milestone,cycle,parent identifier\nImported ${run},Product Launch,Fondation,Cycel 2,ID-99999\nPlain ${run},,,,\nAlone ${run},,Foundation,,\n`));
    await page.getByRole('button', { name: 'Preview file' }).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('3 ready to import; 0 will be skipped. 2 rows will be imported without some values.');
    const row = box.getByRole('row', { name: new RegExp(`Imported ${run}`) });
    for (const value of ['Fondation', 'Cycel 2', 'ID-99999']) await expect(row.getByRole('cell').last()).toContainText(value);
    await expect(box.getByRole('row', { name: new RegExp(`Alone ${run}`) }).getByRole('cell').last()).toContainText('Foundation');
    await expect(box.getByRole('row', { name: new RegExp(`Plain ${run}`) }).getByRole('cell').last()).toHaveText('—');
  });
  // One press, one comment. Its author or an Admin can delete it.
  await check('a comment is posted once and can be deleted', async page => {
    const mine = await newIssue('Comment on me');
    const comments = async () => (await api(`/api/issues/${mine.id}/comments`)).comments;
    await page.route('**/comments', async route => { await new Promise(resolve => setTimeout(resolve, 400)); await route.continue(); });
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('textbox', { name: 'Write a comment' }).fill('Posted once');
    await page.getByRole('button', { name: 'Post comment' }).dblclick();
    await expect(page.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('');
    await page.waitForTimeout(900);
    assert.equal((await comments()).length, 1);
    await page.getByRole('button', { name: 'Delete comment' }).click();
    const box = page.getByRole('alertdialog', { name: 'Delete this comment?' });
    await box.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await comments()).length, 1);
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await box.getByRole('button', { name: 'Delete comment' }).click();
    await expect.poll(async () => (await comments()).length).toBe(0);
    await expect(page.getByText('No comments yet.')).toBeVisible();
  });
  assert.deepEqual(failures, [], 'Everyday work checks failed');
  console.log('Everyday work passed.');
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', ['%' + run + '%']);
  await browser.close();
  await db.end();
}
