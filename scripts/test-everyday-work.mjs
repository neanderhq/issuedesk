// Everyday work in the browser: moving, editing, planning and finding issues, and never losing typed text.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { Client } from 'pg';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { deleteApp, initializeApp } from 'firebase/app';
import { applyActionCode, connectAuthEmulator, getAuth } from 'firebase/auth';
import { nativeLogin, verificationCode } from './testing/native-auth.mjs';
import { holds, says, write } from './testing/text-editor.mjs';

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

const crumbs = page => page.getByRole('navigation', { name: 'Breadcrumb' });
const destination = (page, name) => page.getByRole('navigation', { name: /^(Main navigation|Manage)$/ }).getByRole('link', { name, exact: true });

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
  await check('letting go of a card after Escape opens nothing', async page => {
    await page.goto(origin + '/board');
    const card = page.locator('[data-kanban] article').first(), at = await card.boundingBox();
    await page.mouse.move(at.x + 60, at.y + 20);
    await page.mouse.down();
    await page.mouse.move(at.x + 80, at.y + 40, { steps: 6 });
    await expect(page.locator('[data-carried-card]')).toHaveCSS('opacity', '0.6');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await card.getByRole('link').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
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
  const pick = async (page, target, value) => {
    await page.getByRole('combobox', { name: `Priority for ${target.identifier}`, exact: true }).click({ delay: 40 });
    await page.getByRole('option', { name: value, exact: true }).click();
  };
  const oldRow = async (page, target) => {
    // Without the refresh that runs every few seconds, so the row is as old as somebody's page can be.
    await page.route('**/api/changes', route => route.abort());
    await page.goto(origin + '/backlog');
    await expect(page.getByRole('row', { name: `${target.identifier}: ` })).toBeVisible();
    return page.getByRole('row', { name: `${target.identifier}: ` });
  };
  await check('a card moved above does not block a change', async page => {
    const mine = await newIssue('Edit me');
    const other = await newIssue('Move me');
    await oldRow(page, mine);
    await api(`/api/issues/${other.id}/position`, 'PATCH', { status: 'Backlog', placement: 'top', version: other.version });
    assert.equal((await issue(mine.id)).version, mine.version);
    assert.equal((await issue(mine.id)).updatedAt, mine.updatedAt);
    await pick(page, mine, 'High');
    await expect.poll(async () => (await issue(mine.id)).priority).toBe('High');
  });
  await check('another field changed before I change mine', async page => {
    const mine = await newIssue('Edit me too');
    await oldRow(page, mine);
    await api('/api/issues/' + mine.id, 'PATCH', { title: `Their second title ${run}`, version: mine.version });
    await pick(page, mine, 'High');
    await expect.poll(async () => (await issue(mine.id)).priority).toBe('High');
    assert.equal((await issue(mine.id)).title, `Their second title ${run}`);
  });
  await check('the same value changed twice can be settled', async page => {
    const mine = await newIssue('Both edit me');
    const row = await oldRow(page, mine);
    await api('/api/issues/' + mine.id, 'PATCH', { priority: 'Low', version: mine.version });
    await pick(page, mine, 'High');
    await expect(row.getByRole('alert')).toContainText('Saved now: Low');
    assert.equal((await issue(mine.id)).priority, 'Low');
    await row.getByRole('button', { name: 'Keep my change', exact: true }).click();
    await expect.poll(async () => (await issue(mine.id)).priority).toBe('High');
  });

  // The database ends one of two saves that wait for each other. That one runs again and nobody notices.
  await check('two saves that block each other both arrive', async () => {
    const mine = await newIssue('Blocked save');
    await db.query('BEGIN');
    try {
      await db.query('UPDATE workspace_change_cursors SET updated_at=now() WHERE workspace_id=(SELECT workspace_id FROM issues WHERE id=$1)', [mine.id]);
      const saving = api('/api/issues/' + mine.id, 'PATCH', { priority: 'High', version: mine.version });
      saving.catch(() => undefined);
      await new Promise(resolve => setTimeout(resolve, 400));
      await db.query('UPDATE issues SET title=title WHERE id=$1', [mine.id]);
      await db.query('ROLLBACK');
      assert.equal((await saving).priority, 'High');
    } finally { await db.query('ROLLBACK').catch(() => undefined); }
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
      await page.getByRole('option', { name: 'No cycle' }).click();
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
    await write(page.getByRole('textbox', { name: 'Write a comment' }), 'Posted once');
    await page.getByRole('button', { name: 'Post comment' }).dblclick();
    await says(page.getByRole('textbox', { name: 'Write a comment' }), '');
    await page.waitForTimeout(900);
    assert.equal((await comments()).length, 1);
    await page.getByRole('button', { name: 'Delete comment' }).click();
    const box = page.getByRole('alertdialog', { name: 'Delete this comment?' });
    await box.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await comments()).length, 1);
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await box.getByRole('button', { name: 'Delete comment' }).click();
    await expect.poll(async () => (await comments()).length).toBe(0);
    await expect(page.getByText('Posted once')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Comments', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  // Closing the box about a clash keeps the text and the open editor.
  const closeClash = async page => {
    const box = page.getByRole('dialog', { name: 'Someone else changed this' });
    await expect(box).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
  };
  await check('closing the clash box keeps a description', async page => {
    const mine = await newIssue('Describe me', { description: 'Start' });
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('button', { name: 'Edit description' }).click();
    const editor = page.getByRole('textbox', { name: 'Description', exact: true });
    await write(editor, 'My description');
    await api('/api/issues/' + mine.id, 'PATCH', { description: 'Their description', version: mine.version });
    await page.keyboard.press('ControlOrMeta+Enter');
    await closeClash(page);
    const kept = page.getByRole('region', { name: 'Description' });
    await expect(kept).toContainText('My description');
    assert.equal((await issue(mine.id)).description, 'Their description');
    await page.getByRole('alert').filter({ hasText: 'The description isn’t saved yet' }).getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Keep my value' }).click();
    await expect.poll(async () => (await issue(mine.id)).description).toBe('My description');
  });
  await check('closing the clash box keeps a comment', async page => {
    const mine = await newIssue('Comment clash');
    const comment = await api(`/api/issues/${mine.id}/comments`, 'POST', { body: 'Start', mentionedUserIds: [] }, 201);
    const body = async () => (await api(`/api/issues/${mine.id}/comments`)).comments[0].body;
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('button', { name: 'Edit comment' }).click();
    const editor = page.getByRole('textbox', { name: 'Edit comment' });
    await write(editor, 'My comment');
    await api('/api/comments/' + comment.id, 'PATCH', { body: 'Their comment', version: comment.version });
    // Also after the page itself has loaded the newer comment.
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Save comment' }).click();
    await closeClash(page);
    await says(editor, 'My comment');
    assert.equal(await body(), 'Their comment');
    await page.getByRole('button', { name: 'Save comment' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Keep my text' }).click();
    await expect.poll(body).toBe('My comment');
  });
  await check('closing the clash box keeps project and cycle text', async page => {
    // On a slow computer, Escape right after the box has appeared must not reach the window behind it.
    const computer = await context.newCDPSession(page);
    await computer.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    page.setDefaultTimeout(20_000);
    const project = await api('/api/projects', 'POST', { name: 'Clash ' + run, description: 'Start' }, 201);
    const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const created = await api('/api/cycles', 'POST', { name: 'Clash ' + run, goal: 'Start', startDate: day(730), endDate: day(737) }, 201);
    const cycle = created.cycle ?? created;
    try {
      for (const [path, url, label, field, record] of [['/projects/', '/api/projects/', 'Description', 'description', project], ['/cycles/', '/api/cycles/', 'Goal', 'goal', cycle]]) {
        await page.goto(origin + path + record.id);
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
        const editor = page.getByLabel(label, { exact: true }).first();
        await editor.fill('Mine');
        await api(url + record.id, 'PATCH', { [field]: 'Theirs', version: record.version });
        await page.waitForTimeout(1500);
        const save = page.getByRole('button', { name: /^Save (project|cycle|details|changes)/ }).first();
        await save.click();
        await closeClash(page);
        await expect(editor).toHaveValue('Mine');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        const saved = async () => { const value = await api(url + record.id); return (value.cycle ?? value)[field]; };
        assert.equal(await saved(), 'Theirs');
        await save.click();
        await page.getByRole('dialog').getByRole('button', { name: 'Keep my changes' }).click();
        await expect.poll(saved).toBe('Mine');
      }
    } finally {
      await db.query('DELETE FROM projects WHERE id=$1', [project.id]);
      await db.query('DELETE FROM cycles WHERE id=$1', [cycle.id]);
    }
  });

  // One press of Enter, one sub-issue.
  await check('a sub-issue is created once', async page => {
    const mine = await newIssue('Parent');
    await page.route('**/sub-issues', async route => { await new Promise(resolve => setTimeout(resolve, 400)); await route.continue(); });
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('button', { name: 'Add sub-issue' }).click();
    await page.getByLabel('New sub-issue title').fill('Child ' + run);
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('New sub-issue title')).toHaveValue('');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('New sub-issue title')).toHaveCount(0);
    await page.waitForTimeout(900);
    assert.equal((await api(`/api/issues/${mine.id}/sub-issues`)).issues.length, 1);
  });

  // The app asks before it leaves a page with typed text, and stays quiet when nothing would be lost.
  const leave = page => page.getByRole('alertdialog', { name: 'Leave without saving?' });
  const stays = async (page, field, text) => {
    await expect(leave(page)).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(leave(page)).toHaveCount(0);
    await holds(field, text);
  };
  const reloadAsks = async page => {
    const asked = page.waitForEvent('dialog');
    const reload = page.reload().catch(() => {});
    const box = await asked;
    assert.equal(box.type(), 'beforeunload');
    await box.dismiss();
    await reload;
  };
  const issueForms = {
    comment: async page => page.getByRole('textbox', { name: 'Write a comment' }),
    'sub-issue': async page => { await page.getByRole('button', { name: 'Add sub-issue' }).click(); return page.getByLabel('New sub-issue title'); },
  };
  for (const [name, open] of Object.entries(issueForms)) await check(`leaving with a typed ${name}`, async page => {
    const mine = await newIssue('Leave me', { description: 'Start' });
    await page.goto(origin + '/list');
    await page.goto(origin + '/issue/' + mine.identifier);
    const field = await open(page);
    if (name === 'sub-issue') await field.fill('Typed ' + run);
    else await write(field, 'Typed ' + run);
    await crumbs(page).getByRole('link', { name: 'Backlog' }).click();
    await stays(page, field, 'Typed ' + run);
    await destination(page, 'Projects').click();
    await stays(page, field, 'Typed ' + run);
    await reloadAsks(page);
    await holds(field, 'Typed ' + run);
    await destination(page, 'Projects').click();
    await leave(page).getByRole('button', { name: 'Leave' }).click();
    await page.waitForURL('**/projects');
    await expect(leave(page)).toHaveCount(0);
  });
  // A description is saved on leaving it. Only one that could not be saved is asked about.
  await check('leaving with a typed description', async page => {
    const mine = await newIssue('Leave me', { description: 'Start' });
    const start = async words => {
      await page.goto(origin + '/issue/' + mine.identifier);
      await page.getByRole('button', { name: 'Edit description' }).click();
      const field = page.getByRole('textbox', { name: 'Description', exact: true });
      await write(field, words);
      return field;
    };
    const slowly = route => route.request().method() === 'PATCH' ? new Promise(resolve => setTimeout(resolve, 500)).then(() => route.continue()) : route.continue();
    await page.goto(origin + '/list');
    await holds(await start('Typed once ' + run), 'Typed once ' + run);
    await reloadAsks(page);
    await page.route('**/api/issues/' + mine.id, slowly);
    await destination(page, 'Projects').click();
    await page.waitForURL('**/projects');
    await expect(leave(page)).toHaveCount(0);
    assert.equal((await issue(mine.id)).description, 'Typed once ' + run, 'The page waited for the save');
    // Going back is leaving, too.
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    await page.getByRole('link', { name: mine.identifier }).first().click();
    await page.getByRole('button', { name: 'Edit description' }).click();
    await write(page.getByRole('textbox', { name: 'Description', exact: true }), 'Typed twice ' + run);
    await page.evaluate(() => { history.back(); });
    await page.waitForURL(url => !url.searchParams.has('issue'));
    await expect(leave(page)).toHaveCount(0);
    assert.equal((await issue(mine.id)).description, 'Typed twice ' + run);
    await page.unroute('**/api/issues/' + mine.id, slowly);
    await page.route('**/api/issues/' + mine.id, route => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Not available right now"}' }) : route.continue());
    await start('Typed again ' + run);
    await destination(page, 'Projects').click();
    await expect(leave(page)).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(leave(page)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Description' })).toContainText('Typed again ' + run);
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(async () => (await issue(mine.id)).description).toBe('Typed again ' + run);
    await destination(page, 'Projects').click();
    await page.waitForURL('**/projects');
    await expect(leave(page)).toHaveCount(0);
    // Whoever agrees to lose the text gets away with one press: after a failed save, and with a text that is too long.
    await page.route('**/api/issues/' + mine.id, route => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Not available right now"}' }) : route.continue());
    for (const [words, back] of [['Not saved', false], ['Not saved', true], ['word '.repeat(4100), false]]) {
      await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
      await page.getByRole('link', { name: mine.identifier }).first().click();
      await page.getByRole('button', { name: 'Edit description' }).click();
      await write(page.getByRole('textbox', { name: 'Description', exact: true }), words);
      if (back) await page.evaluate(() => { history.back(); });
      else await page.getByRole('button', { name: 'Close', exact: true }).click();
      await leave(page).getByRole('button', { name: 'Leave' }).click();
      await page.waitForURL(url => !url.searchParams.has('issue'));
      await expect(leave(page)).toHaveCount(0);
    }
    await start('Not saved either');
    await destination(page, 'Projects').click();
    await leave(page).getByRole('button', { name: 'Leave' }).click();
    await page.waitForURL('**/projects');
    assert.equal((await issue(mine.id)).description, 'Typed again ' + run);
  });
  await check('going back with typed text', async page => {
    const mine = await newIssue('Go back');
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    await page.getByRole('link', { name: mine.identifier }).first().click();
    await page.waitForURL(url => url.searchParams.get('issue') === mine.identifier);
    const field = page.getByRole('textbox', { name: 'Write a comment' });
    await field.click();
    await page.keyboard.type('Typed text');
    await page.evaluate(() => { history.back(); });
    await stays(page, field, 'Typed text');
    assert.equal(new URL(page.url()).searchParams.get('issue'), mine.identifier);
    await field.click();
    await page.keyboard.type('!');
    await page.evaluate(() => { history.back(); });
    await leave(page).getByRole('button', { name: 'Leave' }).click();
    await page.waitForURL(url => url.pathname === '/list' && !url.searchParams.has('issue') && url.searchParams.get('q') === mine.title);
  });
  await check('leaving without typing asks nothing', async page => {
    const mine = await newIssue('Leave me quietly', { description: 'Start' });
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('button', { name: 'Edit description' }).click();
    await write(page.getByRole('textbox', { name: 'Write a comment' }), 'Posted');
    await page.getByRole('button', { name: 'Post comment' }).click();
    await says(page.getByRole('textbox', { name: 'Write a comment' }), '');
    await destination(page, 'Projects').click();
    await page.waitForURL('**/projects');
    await expect(leave(page)).toHaveCount(0);
  });
  await check('leaving other pages with typed text', async page => {
    const forms = [
      ['/list', async () => { await page.getByRole('button', { name: 'New issue', exact: true }).click(); return page.getByRole('dialog').getByLabel('Title', { exact: true }); }],
      ['/projects', async () => { await page.getByRole('button', { name: 'New project' }).click(); return page.getByRole('dialog').getByLabel('Name', { exact: true }); }],
      ['/cycles', async () => { await page.getByRole('button', { name: 'New cycle' }).first().click(); return page.getByRole('dialog').getByLabel('Name', { exact: true }); }],
      ['/settings/templates', async () => { await page.getByRole('button', { name: 'New template' }).click(); return page.getByRole('dialog').getByLabel('Template name'); }],
      ['/settings/workspace', async () => { await expect(page.getByLabel('Workspace name')).not.toHaveValue(''); return page.getByLabel('Workspace name'); }],
      ['/settings/members', async () => { await page.getByRole('button', { name: 'Invite teammate' }).click(); return page.getByRole('dialog').getByLabel('Email address'); }],
    ];
    for (const [path, open] of forms) {
      await page.goto(origin + path);
      const field = await open();
      await field.fill('typed@example.invalid');
      await reloadAsks(page);
      await expect(field).toHaveValue('typed@example.invalid');
      await field.fill('');
      if (path !== '/settings/workspace') await page.reload();
      else page.once('dialog', box => void box.accept());
    }
  });
  await check('closing a form asks once before the text is lost', async page => {
    for (const [path, name, label] of [['/projects', 'New project', 'Name'], ['/cycles', 'New cycle', 'Name'], ['/templates', 'New template', 'Template name']]) {
      await page.goto(origin + path);
      await page.getByRole('button', { name }).first().click();
      const field = page.getByRole('dialog').getByLabel(label, { exact: true });
      await field.fill('Typed ' + run);
      await page.keyboard.press('Escape');
      await expect(leave(page)).toBeVisible();
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await expect(leave(page)).toHaveCount(0);
      await expect(field).toHaveValue('Typed ' + run);
      await page.keyboard.press('Escape');
      await leave(page).getByRole('button', { name: 'Leave' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.reload();
    }
  });
  await check('signing out says that typed text will be lost', async page => {
    const mine = await newIssue('Sign out');
    await page.goto(origin + '/issue/' + mine.identifier);
    await write(page.getByRole('textbox', { name: 'Write a comment' }), 'Typed');
    await page.getByRole('button', { name: /User menu for/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('What you typed on this page isn’t saved and will be lost.');
  });
  await check('reloading the sign-up page asks first', async page => {
    const visitor = await browser.newContext();
    try {
      const form = await visitor.newPage();
      await form.goto(origin + '/signup');
      await form.getByLabel('Your name').fill('Alex Example');
      await reloadAsks(form);
      await expect(form.getByLabel('Your name')).toHaveValue('Alex Example');
      await form.getByRole('link', { name: 'Back to sign in' }).click();
      await stays(form, form.getByLabel('Your name'), 'Alex Example');
    } finally { await visitor.close(); }
  });

  // A link opened while signed out leads to its page after sign-in.
  await check('a link opened while signed out', async () => {
    const target = await newIssue('Linked');
    const visitor = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.172' } });
    try {
      const page = await visitor.newPage();
      page.setDefaultTimeout(8000);
      const signIn = async () => {
        await page.getByLabel('Email address').fill(DEMO_EMAIL);
        await page.getByLabel('Password', { exact: true }).fill(process.env.DEMO_OWNER_PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      };
      for (const path of ['/issue/' + target.identifier, '/list?q=Linked']) {
        await visitor.clearCookies();
        await page.goto(origin + path);
        await page.waitForURL(url => url.pathname === '/login');
        await signIn();
        await page.waitForURL(origin + path);
      }
      for (const next of ['https://example.invalid/', '//example.invalid', '/api/me']) {
        await visitor.clearCookies();
        await page.goto(origin + '/login?next=' + encodeURIComponent(next));
        await signIn();
        await page.waitForURL(origin + '/my-issues');
      }
    } finally { await visitor.close(); }
  });

  // An issue opens from its title in every list.
  for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 420 }, phone: { width: 390, height: 560 } })) {
    await check(`every page scrolls to its end on a ${size}`, async page => {
      for (const path of ['/my-issues', '/backlog', '/list', '/cycles', '/board', '/settings/workspace']) {
        await page.goto(origin + path);
        const main = page.getByRole('main');
        await expect(main.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await page.mouse.move(viewport.width * 0.6, viewport.height * 0.75);
        await expect(async () => {
          await page.mouse.wheel(0, 5000);
          // Nothing that can be used may stay below the visible area.
          const hidden = await main.evaluate(element => {
            const end = Math.min(element.getBoundingClientRect().bottom, innerHeight);
            return [...element.querySelectorAll('a, button, input')].filter(control => control.checkVisibility() && control.getBoundingClientRect().bottom > end + 1).length;
          });
          assert.equal(hidden, 0, `${path} hides ${hidden} controls below its end`);
        }).toPass({ timeout: 5000 });
      }
    }, viewport);
  }
  // The menu, header and page heading share their edges, and every page says where it is.
  await check('every page has its place in the menu and the breadcrumbs', async page => {
    const backlog = await newIssue('In the backlog');
    const todo = await newIssue('On the board', { status: 'Todo' });
    const archived = await newIssue('Put away');
    await api('/api/issues/' + archived.id, 'DELETE', { version: archived.version });
    const project = await api('/api/projects', 'POST', { name: 'Place project ' + run }, 201);
    const view = await api('/api/saved-views', 'POST', { name: 'Place view ' + run, layout: 'List', shared: false, filters: { priority: 'High' } }, 201);
    const cycle = (await api('/api/cycles')).cycles[0];
    try {
      const places = [
        ['/my-issues', ['Workspace', 'My issues'], 'My issues'], ['/board', ['Workspace', 'Board'], 'Board'],
        ['/list', ['Workspace', 'List'], 'List'], ['/backlog', ['Workspace', 'Backlog'], 'Backlog'], ['/projects', ['Workspace', 'Projects'], 'Projects'],
        ['/cycles', ['Workspace', 'Cycles'], 'Cycles'], ['/settings/templates', ['Workspace', 'Settings', 'Issue templates'], 'Settings'], ['/archive', ['Workspace', 'Archive'], 'Archive'], ['/archive/deleted', ['Workspace', 'Archive', 'Deleted issues'], 'Archive'],
        ['/settings/members', ['Workspace', 'Settings', 'Members'], 'Settings'], ['/settings/labels', ['Workspace', 'Settings', 'Labels'], 'Settings'], ['/settings/github', ['Workspace', 'Settings', 'GitHub'], 'Settings'],
        ['/settings/workspace', ['Workspace', 'Settings', 'Workspace'], 'Settings'],
        ['/projects/' + project.id, ['Workspace', 'Projects', project.name], 'Projects'], ['/cycles/' + cycle.id, ['Workspace', 'Cycles', cycle.name], 'Cycles'],
        ['/saved-views/' + view.id, ['Workspace', view.name], view.name],
        ['/issue/' + backlog.identifier, ['Workspace', 'Backlog', backlog.identifier], 'Backlog'], ['/issue/' + todo.identifier, ['Workspace', 'Board', todo.identifier], 'Board'],
        ['/issue/' + archived.identifier, ['Workspace', 'Archive', archived.identifier], 'Archive'],
      ];
      for (const [path, trail, active] of places) {
        await page.goto(origin + path);
        await expect(crumbs(page).getByRole('listitem'), path).toHaveText(trail);
        await expect(crumbs(page).getByRole('link'), path).toHaveCount(trail.length - 1);
        await expect(destination(page, active), path).toHaveAttribute('aria-current', 'page');
        const heading = page.getByRole('main').getByRole('heading', { level: 1 });
        await expect(heading, path).toHaveCount(1);
        const left = async part => Math.round((await part.boundingBox()).x);
        const sections = page.getByRole('navigation', { name: 'Settings', exact: true });
        if (active === 'Settings') await expect(sections.getByRole('link', { name: trail.at(-1), exact: true }), path).toHaveAttribute('aria-current', 'page');
        // An issue's own title is a field, so its words start inside it.
        const title = path.endsWith(archived.identifier) ? page.getByRole('main').getByRole('paragraph').filter({ hasText: archived.title }) : page.getByRole('textbox', { name: 'Issue title', exact: true });
        const start = path.startsWith('/issue/') ? await left(title) + await title.evaluate(field => parseFloat(getComputedStyle(field).paddingLeft)) : await left(active === 'Settings' ? sections : heading);
        assert.equal(start, await left(crumbs(page)), `${path}: the page starts under the breadcrumbs`);
      }
      await crumbs(page).getByRole('link', { name: 'Archive' }).click();
      await page.waitForURL('**/archive');
      const [search, row] = await Promise.all([page.getByRole('button', { name: 'Search', exact: true }), destination(page, 'Inbox')].map(part => part.boundingBox()));
      assert.deepEqual([search.x, search.width], [row.x, row.width], 'Search has the edges of the rows');
    } finally {
      await db.query('DELETE FROM saved_views WHERE id=$1', [view.id]);
      await db.query('DELETE FROM projects WHERE id=$1', [project.id]);
    }
  });
  await check('the menu ends with the person, and can be made narrow', async page => {
    await page.goto(origin + '/list');
    const person = page.getByRole('button', { name: /User menu for/ });
    assert.ok((await person.boundingBox()).y > 760, 'The person is near the bottom, above the product');
    await expect(page.getByRole('banner').getByText(/@/)).toHaveCount(0);
    await person.click();
    await expect(page.getByRole('menu')).toContainText('@');
    // In a short window the panel is longer than the screen. Closing the menu leaves it where it was.
    const { width, height } = page.viewportSize();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width, height: 560 });
    const panel = page.locator('#app-sidebar');
    await panel.evaluate(node => node.scrollTo(0, 0));
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(person).toBeInViewport({ ratio: 1 });
    const row = await person.boundingBox();
    await page.mouse.click(row.x + 60, row.y + 20);
    await expect(page.getByRole('menu')).toBeVisible();
    await page.mouse.move(700, 300);
    await expect(person, 'The row stays lit while its menu is open').not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.keyboard.press('Escape');
    await expect(person).toBeFocused();
    assert.equal(await panel.evaluate(node => node.scrollTop), 0, 'The panel does not move');
    await page.setViewportSize({ width, height });
    await person.click();
    await page.getByRole('menuitem', { name: 'Dark theme' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await destination(page, 'Cycles').click();
    await page.waitForURL('**/cycles');
    // Narrow, the picture stays and opens the same menu beside the panel. Changing your mind leads back to it.
    await expect(person.locator('[data-ui="avatar"]')).toBeInViewport({ ratio: 1 });
    await person.click();
    await expect(page.getByRole('menuitem').last()).toHaveText('Sign out');
    assert.ok((await page.getByRole('menu').boundingBox()).x >= 76, 'The menu opens beside the panel');
    await page.getByRole('menuitem').last().click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(person).toBeFocused();
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(person).toBeVisible();
  });
  await check('the panel starts with the workspace and ends with the product', async page => {
    await page.goto(origin + '/list');
    const panel = page.locator('[data-app-sidebar]');
    const name = (await api('/api/me')).workspace.name;
    await expect(panel.locator('[data-side-home]')).toContainText(name);
    await expect(panel.locator('[data-side-brand]')).toContainText('Neander Project & Issue Tracking');
    const tops = await panel.evaluate(node => ['[data-side-home]', '[data-side-account]', '[data-side-brand]'].map(part => node.querySelector(part)?.getBoundingClientRect().top));
    assert.deepEqual([...tops].sort((a, b) => a - b), tops, 'Workspace, person, product: ' + tops);
  });
  await check('the narrow panel shows one hint at a time', async page => {
    await page.goto(origin + '/list');
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    // The rows are measured below, so the panel has to stand still first.
    await expect.poll(() => page.locator('[data-app-sidebar]').evaluate(node => node.getBoundingClientRect().width < 100 && !node.getAnimations({ subtree: true }).length)).toBe(true);
    await page.evaluate(() => {
      window.most = 0; window.seen = 0;
      const look = () => { const now = [...document.querySelectorAll('[data-side-hint]')].filter(hint => hint.checkVisibility() && Number(getComputedStyle(hint).opacity) > .2).length; window.most = Math.max(window.most, now); window.seen += now; requestAnimationFrame(look); };
      look();
    });
    const places = await page.locator('[data-app-sidebar] [data-ui="destination"]').evaluateAll(all => all.map(one => { const at = one.getBoundingClientRect(); return [at.x + at.width / 2, at.y + at.height / 2]; }));
    await page.mouse.move(...places[0]);
    await page.waitForTimeout(700);
    for (const place of places) await page.mouse.move(...place, { steps: 4 });
    await page.waitForTimeout(700);
    await page.mouse.move(700, 450, { steps: 6 });
    await expect(page.locator('[data-side-hint]')).toHaveCount(0);
    const { most, seen } = await page.evaluate(() => ({ most: window.most, seen: window.seen }));
    assert.ok(seen > 0, 'A hint is shown');
    assert.equal(most, 1);
  });
  await check('the menu on a phone', async page => {
    await page.goto(origin + '/list');
    const drawer = page.getByRole('dialog', { name: 'Workspace menu' });
    const open = page.getByRole('button', { name: 'Open menu' });
    await open.click();
    const person = drawer.getByRole('button', { name: /User menu for/ });
    await expect(person).toBeInViewport({ ratio: 1 });
    await person.click();
    await expect(page.getByRole('menuitem').last()).toHaveText('Sign out');
    await expect(page.getByRole('menuitem').last()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(drawer, 'Escape closes the user menu first').toBeVisible();
    // So does a press beside the panel. The second one closes the panel.
    await person.click();
    await page.waitForTimeout(250);
    await page.mouse.click(370, 400);
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await page.mouse.click(370, 400);
    await expect(drawer).toHaveCount(0);
    await open.click();
    await person.click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(open, 'The panel is closed, so its button has the focus').toBeFocused();
    await open.click();
    await destination(page, 'Settings').focus();
    const last = await destination(page, 'Settings').boundingBox();
    assert.ok(last.y + last.height <= (await drawer.getByRole('button', { name: /User menu for/ }).boundingBox()).y, 'The last row can be reached above the person');
    for (const row of await drawer.getByRole('link').all()) if (await row.getAttribute('data-ui') === 'destination') assert.ok((await row.boundingBox()).height >= 44, 'Rows are touch targets');
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(open).toBeFocused();
    await open.click();
    // Nobody presses beside the menu before it has slid in.
    await expect.poll(() => drawer.evaluate(node => node.getAnimations().length)).toBe(0);
    await page.mouse.click(370, 400);
    await expect(drawer).toHaveCount(0);
    await open.click();
    await drawer.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('combobox')).toBeFocused();
    await page.keyboard.press('Escape');
    await open.click();
    await drawer.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.waitForURL('**/projects');
    await expect(drawer).toHaveCount(0);
  }, { width: 390, height: 844 });
  await check('a title in the list opens the issue', async page => {
    const mine = await newIssue('Open me by title');
    await page.goto(origin + '/list');
    await page.getByRole('link', { name: new RegExp(mine.title) }).click();
    await page.waitForURL(url => url.pathname === '/list' && url.searchParams.get('issue') === mine.identifier);
    await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(mine.title);
  });

  // The main search finds issues and projects by name and number.
  await check('the main search finds issues and projects', async page => {
    const mine = await newIssue('Findable needle');
    const project = await api('/api/projects', 'POST', { name: 'Needle project ' + run }, 201);
    try {
      await page.goto(origin + '/board');
      const box = page.getByRole('dialog', { name: 'Search' });
      const search = async text => { await page.keyboard.press('ControlOrMeta+k'); await box.getByRole('combobox').fill(text); };
      await search('findable needle ' + run);
      await box.getByRole('option', { name: new RegExp(mine.identifier) }).click();
      await page.waitForURL(url => url.searchParams.get('issue') === mine.identifier);
      await expect(box).toHaveCount(0);
      await search(mine.identifier.toLowerCase());
      await expect(box.getByRole('option', { name: new RegExp(mine.title) })).toBeVisible();
      await box.getByRole('combobox').fill('needle project ' + run);
      await expect(box.getByRole('option', { name: new RegExp('Needle project ' + run) })).toBeVisible();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/projects/' + project.id);
      await search('nothing-like-this-' + run);
      await expect(box.getByText('No results for')).toBeVisible();
      await expect(box.getByText('Records and work')).toHaveCount(0);
      // A long title is shortened, so nothing leaves the box on a phone.
      await page.setViewportSize({ width: 390, height: 844 });
      const long = await newIssue('A very long title that does not fit on one line of a phone needle');
      await box.getByRole('combobox').fill('needle ' + run);
      const edge = async part => { const area = await part.boundingBox(); return area.x + area.width; };
      await expect(box.getByRole('option', { name: new RegExp(long.identifier) })).toBeVisible();
      for (const part of [box.getByRole('combobox'), box.getByRole('option', { name: new RegExp(long.identifier) })]) assert.ok(await edge(part) <= await edge(box) - 8, 'The results stay inside the box');
      await page.setViewportSize({ width: 1440, height: 900 });
      await box.getByRole('combobox').fill('cycles');
      await expect(box.getByRole('option', { name: 'Cycles', exact: true })).toBeVisible();
      await expect(box.getByText('No results for')).toHaveCount(0);
    } finally { await db.query('DELETE FROM projects WHERE id=$1', [project.id]); }
  });

  // Two Admins changing the workspace details lose nothing.
  const workspace = async () => (await api('/api/settings/workspace')).workspace;
  const original = await workspace();
  const setWorkspace = (name, issueKeyPrefix) => api('/api/settings/workspace', 'PUT', { name, issueKeyPrefix });
  const restore = () => setWorkspace(original.name, original.issueKeyPrefix);
  const openSettings = async page => {
    await page.goto(origin + '/settings/workspace');
    await expect(page.getByLabel('Workspace name')).toHaveValue(original.name);
  };
  await check('workspace details changed by two people', async page => {
    try {
      await openSettings(page);
      await page.getByLabel('Workspace name').fill('Mine ' + run);
      await setWorkspace(original.name, 'OTHER');
      await page.getByRole('button', { name: 'Save workspace' }).click();
      await expect(page.getByText('Workspace settings saved.')).toBeVisible();
      assert.deepEqual([(await workspace()).name, (await workspace()).issueKeyPrefix], ['Mine ' + run, 'OTHER']);
      await expect(page.getByLabel('Issue key prefix')).toHaveValue('OTHER');
      await page.getByLabel('Workspace name').fill('Mine again ' + run);
      await setWorkspace('Theirs ' + run, 'OTHER');
      await page.getByRole('button', { name: 'Save workspace' }).click();
      const box = page.getByRole('dialog', { name: 'Someone else changed this' });
      await expect(box).toContainText('Theirs ' + run);
      assert.equal((await workspace()).name, 'Theirs ' + run);
      await page.keyboard.press('Escape');
      await expect(page.getByLabel('Workspace name')).toHaveValue('Mine again ' + run);
      await page.getByRole('button', { name: 'Save workspace' }).click();
      await box.getByRole('button', { name: 'Keep my changes' }).click();
      await expect.poll(async () => (await workspace()).name).toBe('Mine again ' + run);
    } finally { await restore(); }
  });

  // A new prefix is explained first, and links with the old one keep working.
  await check('changing the issue prefix keeps old links', async page => {
    const mine = await newIssue('Old link');
    try {
      await openSettings(page);
      await page.getByLabel('Issue key prefix').fill('NEW');
      await page.getByRole('button', { name: 'Save workspace' }).click();
      const box = page.getByRole('alertdialog', { name: 'Change the issue prefix?' });
      await expect(box).toContainText(`${original.issueKeyPrefix}-12 becomes NEW-12`);
      await box.getByRole('button', { name: 'Cancel' }).click();
      assert.equal((await workspace()).issueKeyPrefix, original.issueKeyPrefix);
      await page.getByRole('button', { name: 'Save workspace' }).click();
      await box.getByRole('button', { name: 'Change prefix' }).click();
      await expect.poll(async () => (await workspace()).issueKeyPrefix).toBe('NEW');
      await page.goto(origin + '/issue/' + mine.identifier);
      await page.waitForURL('**/issue/NEW-' + mine.issueNumber);
      await expect(page.getByLabel('Issue title', { exact: true })).toHaveValue(mine.title);
      assert.equal((await issue(mine.identifier)).id, mine.id);
      await api('/api/issues/not-an-issue', 'GET', undefined, 400);
      await api('/api/issues/NEW-999999', 'GET', undefined, 404);
    } finally { await restore(); }
  });

  // Signing in and creating an account are two clear steps, in plain words.
  await check('creating an account from the sign-in page', async () => {
    const outside = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.172' } });
    const page = await outside.newPage();
    page.setDefaultTimeout(8000);
    const plain = async () => {
      const title = 'Neander Project & Issue Tracking';
      const brand = page.locator('[data-ui="auth-brand"] [data-ui="brand-name"]');
      await expect(brand).toBeVisible();
      assert.equal(await brand.innerText(), title);
      const [firstLine, ...rest] = (await page.locator('body').innerText()).split('\n');
      assert.equal(firstLine, title);
      assert.doesNotMatch(rest.join('\n'), /managed|identity|neander/i);
    };
    const password = 'Fictional-Everyday-Work-20261228!';
    const config = await fetch(origin + '/api/auth/managed').then(response => response.json());
    const create = async email => {
      await page.goto(origin + '/login');
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
      await page.getByRole('button', { name: 'Invited, but no account yet?' }).click();
      await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      await expect(page.getByText('For people an Admin has invited')).toBeVisible();
      await plain();
      await page.getByLabel('Email address', { exact: true }).fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Verify your email' })).toBeVisible();
      await plain();
      const { oobCode } = await verificationCode(config, email);
      const app = initializeApp(config, randomUUID());
      try {
        const auth = getAuth(app);
        auth.tenantId = config.tenantId;
        connectAuthEmulator(auth, config.emulatorUrl, { disableWarnings: true });
        await applyActionCode(auth, oobCode);
      } finally { await deleteApp(app); }
      await page.getByRole('button', { name: 'I’ve verified my email' }).click();
    };
    const invited = `invited-${run}@example.invalid`;
    const { invitation } = await api('/api/settings/invitations', 'POST', { email: invited, role: 'Member' }, 201);
    try {
      // Typed while the page is still loading: the fields keep it and the button waits.
      let arrive;
      const loaded = new Promise(resolve => { arrive = resolve; });
      await page.route('**/_next/static/**/*.js*', async route => { await loaded; await route.continue(); });
      await page.goto(origin + '/login', { waitUntil: 'commit' });
      await page.getByLabel('Email address', { exact: true }).fill(invited);
      await page.getByLabel('Password', { exact: true }).fill('typed-early');
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
      arrive();
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
      await expect(page.getByRole('button', { name: 'Invited, but no account yet?' })).toBeVisible();
      await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(invited);
      await expect(page.getByLabel('Password', { exact: true })).toHaveValue('typed-early');
      await page.unroute('**/_next/static/**/*.js*');
      await create(`uninvited-${run}@example.invalid`);
      await expect(page.locator('#auth-error')).toContainText('Ask an Admin to invite you');
      await plain();
      await create(invited);
      await expect(page.getByRole('heading', { name: /^You are invited to / })).toBeVisible();
      await page.goto(origin + '/login');
      await page.getByLabel('Email address', { exact: true }).fill(invited);
      await page.getByLabel('Password', { exact: true }).fill('not-the-password');
      await page.getByRole('button', { name: 'Show password', exact: true }).click();
      await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
      await expect(page.getByLabel('Password', { exact: true })).toHaveValue('not-the-password');
      await page.getByRole('button', { name: 'Hide password', exact: true }).click();
      await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.locator('#auth-error')).toContainText('The email or password is wrong');
      await plain();
      await page.goto(origin + '/forgot-password');
      await plain();
    } finally {
      await outside.close();
      await api('/api/settings/invitations/' + invitation.id, 'DELETE', {});
    }
  });
  assert.deepEqual(failures, [], 'Everyday work checks failed');
  console.log('Everyday work passed.');
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', ['%' + run + '%']);
  await browser.close();
  await db.end();
}
