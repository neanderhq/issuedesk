// The lists, their filters, editing in place, and the windows that open over them.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { choose, filterBy, tick } from './testing/choose.mjs';
import { nativeLogin } from './testing/native-auth.mjs';

const origin = new URL(process.argv[2] || process.env.ISSUEDESK_APP_URL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', timezoneId: 'UTC', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.187' } });
const only = process.env.CHECKS_ONLY;
const run = randomUUID().slice(0, 8);
const failures = [];

async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}
const made = [];
const newIssue = async (title, fields = {}) => { const row = await api('/api/issues', 'POST', { title: `${title} ${run}`, ...fields }, 201); made.push(row.id); return row; };
const issue = id => api('/api/issues/' + id);
const crumbs = page => page.getByRole('navigation', { name: 'Breadcrumb' });
const destination = (page, name) => page.getByRole('navigation', { name: /^(Main navigation|Manage)$/ }).getByRole('link', { name, exact: true });
const row = (page, target) => page.getByRole('row', { name: `${target.identifier}: ${target.title}` });
const drawer = page => page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: /^(Issue title|Title)$/ }) });
const opened = page => new URL(page.url()).searchParams.get('issue');
// Where a part rests, after the page or window has moved in.
const box = async part => {
  await part.evaluate(node => Promise.all(document.getAnimations().filter(move => move.effect?.getComputedTiming().iterations !== Infinity && move.effect?.target?.contains(node)).map(move => move.finished.catch(() => {}))));
  const area = await part.boundingBox();
  assert.ok(area);
  return Object.fromEntries(Object.entries(area).map(([key, value]) => [key, Math.round(value)]));
};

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
  const me = await api('/api/me');

  await check('every page has the product icon', async page => {
    const guest = await browser.newContext();
    try {
      const outside = await guest.newPage();
      for (const [tab, path] of [[outside, '/login'], [page, '/my-issues'], [page, '/settings/members']]) {
        await tab.goto(origin + path);
        const icon = await tab.locator('link[rel="icon"]').first().getAttribute('href', { timeout: 3000 });
        const answer = await tab.request.get(new URL(icon, origin).href);
        assert.equal(answer.status(), 200, path);
        assert.match(answer.headers()['content-type'], /^image\//, path);
      }
    } finally { await guest.close(); }
  });

  await check('one row of filters with one edge on each side', async page => {
    await page.goto(origin + '/my-issues');
    const bar = [page.getByRole('textbox', { name: 'Search issues' }), filterBy(page, 'Status'), filterBy(page, 'Priority'), page.getByRole('button', { name: 'Filters', exact: true }), page.getByRole('button', { name: 'Save view' })];
    await expect(bar[3]).toBeVisible();
    const areas = await Promise.all(bar.map(box));
    for (const area of areas) assert.deepEqual([area.y, area.height], [areas[0].y, 36], 'The filters share one row and one height');
    const button = await box(page.getByRole('button', { name: 'New issue' }));
    assert.equal(button.height, 36);
    const all = await box(page.getByRole('checkbox', { name: 'Select all visible issues' }));
    const title = await box(page.getByRole('main').getByRole('heading', { level: 1 }));
    const trail = await box(crumbs(page));
    assert.deepEqual([title.x, areas[0].x, all.x], [trail.x, trail.x, trail.x], 'Breadcrumbs, title, filters and table start at the same edge');
    assert.equal(areas[4].x + areas[4].width, button.x + button.width, 'Title and filters end at the same edge');
  });

  await check('a filter that is on can be seen, counted and removed', async page => {
    const mine = await newIssue('Filter me', { priority: 'High', dueDate: '2041-05-05' });
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await tick(page, 'Priority', 'High');
    await page.getByLabel('Due from', { exact: true }).fill('May 5, 2041');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('button', { name: 'Filters, 2 active' })).toBeVisible();
    await expect(page).toHaveURL(/dueFrom=2041-05-05/);
    await expect(row(page, mine)).toBeVisible();
    await page.getByRole('button', { name: 'Remove filter Priority: High' }).click();
    await expect(page.getByRole('button', { name: 'Filters, 1 active' })).toBeVisible();
    await expect(page).not.toHaveURL(/priority=/);
    await page.getByRole('button', { name: 'Remove filter Due from: May 5, 2041' }).click();
    await expect(page.getByRole('group', { name: 'Active filters' })).toHaveCount(0);
    await expect(page).toHaveURL(url => url.searchParams.get('q') === mine.title);
  });

  await check('select all sits in the table and the bar comes with a selection', async page => {
    const [first] = [await newIssue('Select me'), await newIssue('Select me too')];
    await page.goto(origin + '/list?q=' + encodeURIComponent(run));
    await expect(row(page, first)).toBeVisible();
    const all = page.getByRole('columnheader').getByRole('checkbox', { name: 'Select all visible issues' });
    const bar = page.getByRole('region', { name: 'Bulk issue actions' });
    await expect(all).toHaveAttribute('aria-checked', 'false');
    await expect(bar).toHaveCount(0);
    await row(page, first).getByRole('checkbox').click();
    await expect(all).toHaveAttribute('aria-checked', 'mixed');
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole('status')).toHaveText('1 selected');
    await all.click();
    await expect(all).toHaveAttribute('aria-checked', 'true');
    const count = await page.getByRole('row').getByRole('checkbox', { name: /^Select ID-|^Select [A-Z]+-\d+$/ }).count();
    await expect(bar.getByRole('status')).toHaveText(`${count} selected`);
    await all.click();
    await expect(bar).toHaveCount(0);
  });

  await check('a value is changed where it stands', async page => {
    const mine = await newIssue('Edit in place', { status: 'Todo', priority: 'Low' });
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    const line = row(page, mine);
    const status = line.getByRole('combobox', { name: `Status for ${mine.identifier}` });
    await expect(status).toBeVisible();
    await page.mouse.move(0, 0);
    for (const name of [`Status for ${mine.identifier}`, `Priority for ${mine.identifier}`, `Assignee for ${mine.identifier}`]) await expect(line.getByLabel(name)).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
    assert.ok((await box(line)).height <= 72, 'A row stays calm');
    // The new value is there before the server has answered.
    let release;
    const held = new Promise(done => { release = done; });
    await page.route('**/api/issues/' + mine.id, async route => { if (route.request().method() === 'PATCH') await held; await route.continue(); });
    await choose(page, status, 'In Review');
    await expect(status).toHaveText('In Review');
    assert.equal((await issue(mine.id)).status, 'Todo');
    release();
    await expect.poll(async () => (await issue(mine.id)).status).toBe('In Review');
    // Only the keyboard.
    const priority = line.getByRole('combobox', { name: `Priority for ${mine.identifier}` });
    await priority.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: 'Low' })).toBeFocused();
    await page.keyboard.type('Urg');
    await expect(page.getByRole('option', { name: 'Urgent' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await issue(mine.id)).priority).toBe('Urgent');
    await expect(priority).toBeFocused();
    await line.getByRole('button', { name: `Due date for ${mine.identifier}` }).click();
    const typed = page.getByRole('dialog').getByRole('textbox');
    await typed.fill('27 Nov 2041');
    await page.getByRole('button', { name: 'Save date' }).click();
    await expect.poll(async () => (await issue(mine.id)).dueDate).toBe('2041-11-27');
    await expect(line.getByRole('button', { name: `Due date for ${mine.identifier}` })).toHaveText('Nov 27, 2041');
    await line.getByRole('button', { name: `Estimate for ${mine.identifier}` }).click();
    await page.getByRole('dialog').getByRole('spinbutton').fill('8');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await issue(mine.id)).estimate).toBe(8);
    assert.equal(opened(page), null, 'Changing a value does not open the issue');
  });

  await check('a value goes back with a message when it could not be saved', async page => {
    const mine = await newIssue('Do not save me', { status: 'Todo' });
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    const line = row(page, mine);
    const status = line.getByRole('combobox', { name: `Status for ${mine.identifier}` });
    await page.route('**/api/issues/' + mine.id, route => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The database is resting"}' }) : route.continue());
    await choose(page, status, 'Done');
    await expect(line.getByRole('alert')).toContainText('Not saved. The status is back to what it was.');
    await expect(status).toHaveText('Todo');
    await page.unroute('**/api/issues/' + mine.id);
    await line.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(async () => (await issue(mine.id)).status).toBe('Done');
    await expect(line.getByRole('alert')).toHaveCount(0);
  });

  await check('a new issue is written in a drawer', async page => {
    await page.goto(origin + '/list');
    const button = page.getByRole('button', { name: 'New issue', exact: true });
    await button.click();
    const panel = drawer(page);
    await expect(panel.getByRole('textbox', { name: 'Title', exact: true })).toBeFocused();
    // It stands 12 px from the edges of the window.
    await expect.poll(async () => { const area = await box(panel); return [Math.round(area.x + area.width), Math.round(area.height), Math.round(area.width)]; }).toEqual([1428, 876, 560]);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
    assert.equal(opened(page), null);
  });

  await check('a long description leaves the details in reach', async page => {
    await page.goto(origin + '/list?issue=new');
    const panel = drawer(page), text = panel.getByRole('textbox', { name: 'Description', exact: true });
    await expect(panel.locator('.writing-area [contenteditable="true"]')).toBeVisible();
    const lefts = await panel.evaluate(node => ['.issue-title textarea', '.new-issue-details'].map(part => node.querySelector(part).getBoundingClientRect()).map(at => [at.left, at.width]));
    assert.ok(Math.abs(lefts[0][0] - lefts[1][0]) <= 8, 'One column: ' + lefts);
    await text.click();
    for (let line = 0; line < 30; line += 1) { await page.keyboard.insertText('Line ' + line); await page.keyboard.press('Enter'); }
    const area = await panel.locator('.writing-area').evaluate(node => ({ height: node.clientHeight, inner: node.scrollHeight }));
    assert.ok(area.height <= 240 && area.inner > area.height, 'The description scrolls in its own place: ' + JSON.stringify(area));
    await expect(panel.getByRole('combobox', { name: 'Priority', exact: true })).toBeInViewport({ ratio: 1 });
  });

  const order = async rows => { const all = (await api('/api/issues')).issues.map(item => item.id); return rows.map(item => all.indexOf(item.id)); };
  const rising = places => places.every((place, at) => !at || place > places[at - 1]);
  const drag = async (page, from, onto, { after = true, drop = true } = {}) => {
    await row(page, from).scrollIntoViewIfNeeded();
    await row(page, from).hover();
    const handle = await page.getByRole('button', { name: `Move ${from.identifier}`, exact: true }).boundingBox();
    const place = await onto.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, handle.y + 30, { steps: 4 });
    await page.mouse.move(place.x + 240, place.y + (after ? place.height - 8 : 8), { steps: 10 });
    if (drop) await page.mouse.up();
  };
  await check('rows are put in order by dragging', async page => {
    const rows = [];
    for (const name of ['one', 'two', 'three']) rows.push(await newIssue('Order' + run + ' ' + name, { status: 'Todo' }));
    await page.goto(origin + '/list?q=' + encodeURIComponent('Order' + run));
    const handle = page.getByRole('button', { name: `Move ${rows[0].identifier}`, exact: true });
    await expect(row(page, rows[0])).toBeVisible();
    await page.mouse.move(700, 20);
    await expect(handle).toHaveCSS('opacity', '0');
    await row(page, rows[0]).hover();
    await expect(handle).toHaveCSS('opacity', '1');
    // Escape puts it back.
    await drag(page, rows[0], row(page, rows[2]), { drop: false });
    await expect(page.locator('.drop-line')).toBeVisible();
    // The whole row travels, faded, and its place stays empty.
    const carried = page.locator('[data-carried]'), own = await row(page, rows[0]).boundingBox(), copy = await carried.boundingBox();
    assert.ok(Math.abs(copy.width - own.width) < 2 && Math.abs(copy.height - own.height) < 2, 'The whole row is carried: ' + JSON.stringify([own, copy]));
    await expect(carried).toHaveCSS('opacity', '0.6');
    await expect(carried).toContainText(rows[0].title);
    await expect(row(page, rows[0]).locator('.record-link')).toBeHidden();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.drop-line')).toBeHidden();
    await expect(carried).toHaveCount(0);
    await expect(row(page, rows[0]).locator('.record-link')).toBeVisible();
    const [one, two, three] = rows;
    await drag(page, one, row(page, three));
    await expect.poll(async () => rising(await order([two, three, one]))).toBe(true);
    await page.reload();
    await expect.poll(async () => (await page.locator('tr[data-issue]').evaluateAll(all => all.map(item => item.dataset.issue))).filter(id => rows.some(item => item.id === id))).toEqual([two.id, three.id, one.id]);
    // Under another heading it takes that status, also where nothing is yet.
    await drag(page, one, page.getByRole('rowheader', { name: /^In Progress/ }));
    await expect.poll(async () => (await api('/api/issues/' + one.id)).issue?.status ?? (await api('/api/issues')).issues.find(item => item.id === one.id).status).toBe('In Progress');
  });
  await check('rows are put in order with the arrow keys', async page => {
    const [one, two] = [await newIssue('Keys' + run + ' one', { status: 'Todo' }), await newIssue('Keys' + run + ' two', { status: 'Todo' })];
    await page.goto(origin + '/list?q=' + encodeURIComponent('Keys' + run));
    const handle = page.getByRole('button', { name: `Move ${one.identifier}`, exact: true });
    await handle.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => rising(await order([two, one]))).toBe(true);
    await expect(handle).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: `${one.identifier} is now 2 of 2 in Todo.` })).toHaveCount(1);
  });
  await check('the menu of a row is a plain list', async page => {
    const [one, two] = [await newIssue('Menu one', { status: 'Todo' }), await newIssue('Menu two', { status: 'Todo' })];
    await page.goto(origin + '/list?q=' + encodeURIComponent('menu'));
    const open = target => page.getByRole('button', { name: `More actions for ${target.identifier}`, exact: true }).click();
    await open(one);
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Open as a page', 'Move to top', 'Move to bottom', 'Archive', 'Delete issue']);
    await expect(menu.getByRole('menuitem', { name: 'Move to top' })).toBeDisabled();
    await menu.getByRole('menuitem', { name: 'Move to bottom' }).click();
    await expect.poll(async () => rising(await order([two, one]))).toBe(true);
    await open(one);
    await menu.getByRole('menuitem', { name: 'Archive' }).click();
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText(`Archive ${one.identifier}?`);
    await question.getByRole('button', { name: 'Archive issue' }).click();
    await expect(row(page, one)).toHaveCount(0);
    await expect(page.getByRole('button', { name: `More actions for ${two.identifier}`, exact: true })).toBeFocused();
    await open(two);
    await menu.getByRole('menuitem', { name: 'Delete issue' }).click();
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(row(page, two)).toBeVisible();
  });
  await check('a filter takes several values, on the page, in its address and in a saved view', async page => {
    const text = 'Several values', [todo, doing, done] = [await newIssue(text + ' one', { status: 'Todo', priority: 'High' }), await newIssue(text + ' two', { status: 'In Progress', priority: 'Low', assigneeId: me.user.id }), await newIssue(text + ' three', { status: 'Done', priority: 'High', assigneeId: me.user.id })];
    const shows = async (...wanted) => { for (const one of [todo, doing, done]) await expect(row(page, one)).toHaveCount(wanted.includes(one) ? 1 : 0); };
    await page.goto(origin + '/list?q=' + encodeURIComponent(text));
    await shows(todo, doing, done);
    await expect(filterBy(page, 'Status')).toHaveText('All statuses');
    // The list stays open while somebody ticks, and each tick counts at once.
    await filterBy(page, 'Status').click({ delay: 40 });
    const value = name => page.getByRole('menuitemcheckbox', { name, exact: true });
    await value('Todo').click();
    await shows(todo);
    await expect(filterBy(page, 'Status')).toHaveText('Todo');
    await value('In Progress').click();
    await shows(todo, doing);
    await expect(filterBy(page, 'Status')).toHaveText('2 statuses');
    await page.keyboard.press('Escape');
    assert.deepEqual(new URL(page.url()).searchParams.getAll('status'), ['Todo', 'In Progress']);
    await page.reload();
    await shows(todo, doing);
    await tick(page, 'Assignee', 'Unassigned', me.user.name);
    await shows(todo, doing);
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await tick(page.getByRole('dialog', { name: 'Filter issues' }), 'Priority', 'High', 'Urgent');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('button', { name: 'Remove filter Priority: Urgent, High' })).toBeVisible();
    await shows(todo);
    // The view and the export keep every value.
    await page.getByRole('button', { name: 'Save view' }).click();
    // It opens at its button, and typed text is not lost without a question.
    const save = page.getByRole('button', { name: 'Save view', includeHidden: true }).first(), near = page.getByRole('dialog', { name: 'Save this view' });
    await expect.poll(async () => { const [button, box] = [await save.boundingBox(), await near.boundingBox()]; return Math.abs(button.x + button.width - box.x - box.width) < 2 && Math.abs(box.y - button.y - button.height) < 12; }).toBe(true);
    await page.getByLabel('Name', { exact: true }).fill('Several');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(near).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill('Several ' + run);
    await page.getByRole('dialog').getByRole('button', { name: 'Save view' }).click();
    await page.waitForURL('**/saved-views/*');
    const id = page.url().split('/').at(-1);
    try {
      await shows(todo);
      await expect(filterBy(page, 'Status')).toHaveText('2 statuses');
      const saved = await api('/api/saved-views/' + id);
      assert.deepEqual([saved.filters.status, saved.filters.priority], [['Todo', 'In Progress'], ['Urgent', 'High']]);
      const exported = await (await context.request.get(origin + '/api/issues/csv/export?' + new URLSearchParams([['q', text], ['status', 'Done'], ['status', 'Todo']]))).text();
      assert.deepEqual([todo, doing, done].map(one => exported.includes(one.title)), [true, false, true]);
      await filterBy(page, 'Status').click({ delay: 40 });
      await page.getByRole('menuitem', { name: 'Clear', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(filterBy(page, 'Status')).toHaveText('All statuses');
      await shows(todo, done);
      await api('/api/issues?status=Todo&status=Nowhere', 'GET', undefined, 400);
      await api('/api/issues?q=one&q=two', 'GET', undefined, 400);
    } finally {
      const { version } = await api('/api/saved-views/' + id);
      await api('/api/saved-views/' + id, 'DELETE', { version });
    }
  });

  await check('filter names share one column', async page => {
    await page.goto(origin + '/list');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const edges = await page.locator('.filter-field').evaluateAll(all => all.map(field => [...field.children].slice(0, 2).map(part => Math.round(part.getBoundingClientRect().left))));
    assert.equal(edges.length, 6);
    assert.equal(new Set(edges.map(String)).size, 1, JSON.stringify(edges));
  });

  await check('a new project can be chosen in the next form', async page => {
    const name = 'Fresh project ' + run;
    try {
      await page.goto(origin + '/projects');
      await page.getByRole('button', { name: 'New project', exact: true }).click();
      await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill(name);
      await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // Without the refresh that runs every few seconds.
      await page.route('**/api/changes', route => route.abort());
      await destination(page, 'List').click();
      await page.waitForURL('**/list');
      await page.getByRole('button', { name: 'New issue', exact: true }).click();
      await choose(drawer(page), 'Project', name);
      await expect(drawer(page).getByRole('combobox', { name: 'Project', exact: true })).toHaveText(name);
    } finally {
      const project = (await api('/api/projects')).projects.find(item => item.name === name);
      if (project) await api('/api/projects/' + project.id, 'PATCH', { version: project.version, archived: true });
    }
  });

  await check('an issue opens over its list and goes back to the same place', async page => {
    const rows = [];
    for (let at = 0; at < 18; at += 1) rows.push(await newIssue('Scroll ' + String(at).padStart(2, '0'), { status: 'Todo' }));
    await page.goto(origin + '/list?q=' + encodeURIComponent('scroll'));
    const target = rows.at(-1);
    const link = row(page, target).getByRole('link');
    await link.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    assert.ok(before > 100, 'The list is scrolled');
    await link.click();
    await expect.poll(() => opened(page)).toBe(target.identifier);
    const panel = drawer(page);
    await expect(panel.getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(target.title);
    await expect(panel.getByText(new RegExp('^' + target.identifier + '\\b'))).toHaveCount(1);
    await expect.poll(async () => { const area = await box(panel); return Math.round(area.x + area.width); }).toBe(1428);
    await page.goBack();
    await expect(panel).toHaveCount(0);
    assert.equal(new URL(page.url()).searchParams.get('q'), 'scroll');
    assert.equal(await page.evaluate(() => scrollY), before, 'The list did not move');
    await expect(link).toBeFocused();
    // Closing it by hand is the same step back.
    await link.click();
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(panel).toHaveCount(0);
    assert.equal(opened(page), null);
    assert.equal(await page.evaluate(() => scrollY), before);
    // The address with an issue in it opens the same drawer.
    await page.goto(origin + '/list?q=scroll&issue=' + target.identifier);
    await expect(panel.getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(target.title);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(origin + '/list?q=scroll');
  });

  await check('a direct link is a page that remembers the way back', async page => {
    const mine = await newIssue('Where from', { status: 'Todo', assigneeId: me.user.id });
    await page.goto(origin + '/issue/' + mine.identifier);
    await expect(page.getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(mine.title);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('main').getByText(mine.identifier, { exact: true })).toHaveCount(0);
    await expect(crumbs(page).getByRole('listitem')).toHaveText(['Workspace', 'Board', mine.identifier]);
    await page.goto(origin + '/my-issues?q=' + encodeURIComponent(mine.title));
    await row(page, mine).getByRole('link').click();
    await drawer(page).getByRole('link', { name: 'Open as a page' }).click();
    await page.waitForURL('**/issue/' + mine.identifier);
    await expect(crumbs(page).getByRole('listitem')).toHaveText(['Workspace', 'My issues', mine.identifier]);
    await expect(destination(page, 'My issues')).toHaveAttribute('aria-current', 'page');
    await expect(destination(page, 'Board')).not.toHaveAttribute('aria-current', 'page');
  });

  await check('a page seen before is there at once', async page => {
    const mine = await newIssue('Seen before', { assigneeId: me.user.id });
    await page.goto(origin + '/my-issues');
    await expect(row(page, mine)).toBeVisible();
    await destination(page, 'Projects').click();
    await page.waitForURL('**/projects');
    await expect(page.getByText('Product Launch', { exact: true }).first()).toBeVisible();
    // From here on the server never answers, so only what is already known can be shown.
    await page.route('**/api/**', () => {});
    await page.evaluate(() => { window.loaders = 0; new MutationObserver(() => { window.loaders += document.querySelectorAll('main :is([data-slot="skeleton"], [data-page-loader], [data-part-loader], [class*="animate-pulse"])').length; }).observe(document.body, { childList: true, subtree: true }); });
    await destination(page, 'My issues').click();
    await expect(row(page, mine)).toBeVisible({ timeout: 1500 });
    await destination(page, 'Projects').click();
    await expect(page.getByText('Product Launch', { exact: true }).first()).toBeVisible({ timeout: 1500 });
    assert.equal(await page.evaluate(() => window.loaders), 0, 'No loader on a page seen before');
  });

  await check('a page rises in and the drawer slides', async page => {
    await page.goto(origin + '/my-issues');
    await page.evaluate(() => { window.moves = []; document.addEventListener('animationstart', event => { const time = getComputedStyle(event.target).animationDuration; window.moves.push([event.animationName, parseFloat(time) * 1000]); }, true); });
    await destination(page, 'Cycles').click();
    await page.waitForURL('**/cycles');
    await expect.poll(() => page.evaluate(() => window.moves.find(([name]) => name === 'ui-rise')?.[1])).toBe(280);
    await page.goto(origin + '/list');
    await page.getByRole('button', { name: 'New issue', exact: true }).click();
    assert.equal(await drawer(page).evaluate(node => parseFloat(getComputedStyle(node).animationDuration) * 1000), 300);
  });

  await check('a missing page keeps the menu and offers a way back', async page => {
    const answer = await page.goto(origin + '/nothing/here');
    assert.equal(answer.status(), 404);
    await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
    await expect(destination(page, 'Board')).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Go to My issues' }).click();
    await page.waitForURL('**/my-issues');
  });

  await check('a view saved from My issues or the Backlog keeps what that page shows', async page => {
    const me = (await api('/api/me')).user;
    await newIssue('Kept in both views', { status: 'Backlog', priority: 'High', assigneeId: me.id });
    await newIssue('In neither view', { status: 'Todo', priority: 'High' });
    for (const [path, name, extra] of [['/my-issues', 'Mine', { assigneeId: me.id }], ['/backlog', 'Later', { status: 'Backlog' }]]) {
      await page.goto(origin + path + '?priority=High');
      const rows = page.locator('.issue-table .record-link');
      await expect(rows.first()).toBeVisible();
      const before = await rows.evaluateAll(links => links.map(link => link.getAttribute('href')).sort());
      await page.getByRole('button', { name: 'Save view', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Save this view' });
      await dialog.getByLabel('Name', { exact: true }).fill(`${name} ${run}`);
      await dialog.getByRole('button', { name: 'Save view', exact: true }).click();
      await page.waitForURL('**/saved-views/*');
      const id = page.url().split('/').pop();
      try {
        assert.deepEqual((await api('/api/saved-views/' + id)).filters, { priority: 'High', ...extra });
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} ${run}`);
        await expect.poll(() => rows.evaluateAll(links => links.map(link => link.getAttribute('href')).sort())).toEqual(before);
      } finally { await api('/api/saved-views/' + id, 'DELETE', { version: 1 }); }
    }
  });

  await check('settings are sections and old addresses still work', async page => {
    for (const [from, to, heading] of [['/settings', '/settings/workspace', 'Workspace'], ['/templates', '/settings/templates', 'Issue templates']]) {
      await page.goto(origin + from);
      await expect(page).toHaveURL(origin + to);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(heading);
    }
    const sections = page.getByRole('navigation', { name: 'Settings', exact: true });
    await expect(sections.getByRole('link')).toHaveText(['Workspace', 'Members', 'Labels', 'Issue templates', 'GitHub']);
    // Each has its own icon, and no name is cut off, also in the columns of a phone. The narrowest one may use two lines.
    for (const width of [1440, 1000, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      const looks = await sections.getByRole('link').evaluateAll(all => all.map(link => ({ icon: link.querySelector('svg')?.getBoundingClientRect().width, drawn: link.querySelector('svg')?.innerHTML, fits: link.scrollWidth <= link.clientWidth + 1, lines: Math.round(link.querySelector('span').offsetHeight / 21) })));
      assert.equal(new Set(looks.map(look => look.drawn)).size, looks.length, 'No icon twice');
      for (const look of looks) assert.deepEqual([look.icon, look.fits, look.lines <= (width < 360 ? 2 : 1)], [16, true, true], width + ' px: ' + JSON.stringify(look));
    }
    await page.setViewportSize({ width: 1440, height: 960 });
    await sections.getByRole('link', { name: 'Members' }).click();
    await page.waitForURL('**/settings/members');
    await page.getByRole('button', { name: 'Invite teammate' }).click();
    await expect(page.getByRole('dialog').getByLabel('Email address')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Invite teammate' })).toBeFocused();
  });

  await check('the focus comes back and the search opens in front', async page => {
    const template = await api('/api/issue-templates', 'POST', { name: 'Keep me ' + run, title: '', description: 'Start', priority: 'No priority', projectId: null, labelIds: [] }, 201);
    try {
      await page.goto(origin + '/settings/templates');
      const remove = page.getByRole('button', { name: 'Delete ' + template.name, exact: true });
      await remove.click();
      await page.getByRole('alertdialog').getByRole('button', { name: /^(Cancel|Keep)/ }).click();
      await expect(remove).toBeFocused();
    } finally { await api('/api/issue-templates/' + template.id, 'DELETE', { version: template.version }); }
    const mine = await newIssue('Search over me');
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title) + '&issue=' + mine.identifier);
    await expect(drawer(page).getByRole('textbox', { name: 'Issue title', exact: true })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    const search = page.getByRole('dialog', { name: 'Search', exact: true }).getByRole('combobox');
    await expect(search).toBeFocused();
    // Enter before the answer is there opens the first result when it arrives.
    await search.fill(mine.identifier);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Search', exact: true })).toHaveCount(0);
    assert.equal(opened(page), mine.identifier);
  });

  await check('a phone keeps every action of the list', async page => {
    const mine = await newIssue('On a phone', { status: 'Todo' });
    await page.goto(origin + '/list?q=' + encodeURIComponent(mine.title));
    const line = row(page, mine);
    await expect(line).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Nothing is wider than the phone');
    await expect(page.getByRole('checkbox', { name: 'Select all visible issues' })).toBeInViewport({ ratio: 1 });
    for (const name of [`Status for ${mine.identifier}`, `Due date for ${mine.identifier}`, `Estimate for ${mine.identifier}`]) assert.ok((await box(line.getByLabel(name))).height >= 44, name);
    // A number alone says nothing beside a date.
    const estimate = line.getByRole('button', { name: `Estimate for ${mine.identifier}` });
    await expect(estimate).toHaveText('No estimate', { useInnerText: true });
    for (const [value, text] of [['1', '1 point'], ['3', '3 points']]) {
      await estimate.click();
      await page.getByRole('spinbutton', { name: `Estimate for ${mine.identifier}` }).fill(value);
      await page.getByRole('button', { name: 'Save estimate' }).click();
      await expect(estimate).toHaveText(text, { useInnerText: true });
    }
    await choose(page, line.getByRole('combobox', { name: `Status for ${mine.identifier}` }), 'Done');
    await expect.poll(async () => (await issue(mine.id)).status).toBe('Done');
    await page.getByRole('button', { name: 'New issue', exact: true }).click();
    // Plain typing under the title: no box, and a target that a finger hits.
    await expect.poll(async () => (await box(drawer(page).getByRole('textbox', { name: 'Description', exact: true }))).height).toBeGreaterThanOrEqual(40);
    await page.keyboard.press('Escape');
    await page.goto(origin + '/archive');
    await expect(page.getByRole('checkbox', { name: 'Select all visible issues' }).or(page.getByText('Nothing archived'))).toBeInViewport({ ratio: 1 });
    await page.goBack();
    await line.getByRole('link').click();
    const area = await box(drawer(page));
    assert.equal(area.width, 390);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 740 });
      for (const name of ['More actions', 'Close']) await expect(drawer(page).getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      await expect(drawer(page).getByRole('heading', { name: new RegExp('^' + mine.identifier) })).toBeInViewport({ ratio: 1 });
      // What does not fit beside them is in the menu.
      await drawer(page).getByRole('button', { name: 'More actions', exact: true }).click();
      for (const name of ['Attach files', 'Unfollow', 'Open as a page', 'Archive', 'Delete issue']) await expect(page.getByRole('menuitem', { name, exact: true })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  }, { viewport: { width: 390, height: 844 } });
} finally {
  for (const id of made) { const saved = await issue(id).catch(() => null); if (saved && !saved.archivedAt) await api('/api/issues/' + id, 'DELETE', { version: saved.version }).catch(() => {}); }
  await browser.close();
}
assert.deepEqual(failures, [], 'Lists and windows failed');
if (!only) console.log('Lists and windows passed: icon, filters, selection, editing in place, drawers, the way back, known pages, motion, settings and phone.');
