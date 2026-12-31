// Moving between pages: nothing feels like a reload, and what was changed is there on the next page.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { nativeLogin } from './testing/native-auth.mjs';

const origin = new URL(process.argv[2] || process.env.ISSUEDESK_APP_URL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', timezoneId: 'UTC', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.191' } });
const only = process.env.CHECKS_ONLY;
const run = randomUUID().slice(0, 8);
const failures = [];

async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}

/** While it is held, no answer arrives: neither data nor a page. `asked` lists what was asked for. */
async function network(page) {
  let gate = null, open = () => {};
  const asked = [];
  await page.route('**/*', async route => {
    const request = route.request();
    if (!['fetch', 'xhr'].includes(request.resourceType())) return route.continue();
    asked.push((request.headers().rsc ? 'page ' : '') + new URL(request.url()).pathname);
    if (gate) await gate;
    await route.continue().catch(() => {});
  });
  return { asked, hold() { asked.length = 0; gate = new Promise(done => { open = done; }); }, release() { open(); gate = null; } };
}
const menu = (page, name) => page.locator('[data-app-sidebar]').getByRole('link', { name: new RegExp('^' + name) }).first();
const loaders = page => page.locator('main :is([data-page-loader], [data-part-loader], [data-slot="skeleton"]):visible');
const words = page => page.locator('main').innerText();

async function check(name, work) {
  if (only && !name.includes(only)) return;
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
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

const project = await (async () => {
  await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password: process.env.DEMO_OWNER_PASSWORD });
  return api('/api/projects', 'POST', { name: 'Quay ' + run, description: 'Fictional quay works.' }, 201);
})();
const issue = await api('/api/issues', 'POST', { title: 'Sweep the quay ' + run, projectId: project.id, status: 'Todo' }, 201);
const later = expect.configure({ timeout: 20_000 });

try {
  await check('a page seen before is there at once, without asking who is signed in', async page => {
    const net = await network(page);
    await page.goto(origin + '/projects');
    const openProject = () => page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) }).click();
    const settings = name => page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name, exact: true }).click();
    const places = [
      ['the project', async () => { await menu(page, 'Projects').click(); await openProject(); }, () => page.getByRole('heading', { level: 1, name: 'Quay ' + run })],
      ['the cycles', () => menu(page, 'Cycles').click(), () => page.getByRole('heading', { level: 1, name: 'Cycles' })],
      ['my issues', () => menu(page, 'My issues').click(), () => page.getByRole('heading', { level: 1, name: 'My issues' })],
      ['the labels', async () => { await menu(page, 'Settings').click(); await settings('Labels'); }, () => page.getByRole('heading', { level: 1, name: 'Labels' })],
      ['the workspace', () => settings('Workspace'), () => page.getByLabel('Workspace name')],
    ];
    const seen = {};
    for (const [name, go, sign] of places) {
      await go();
      await later(sign()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await later(loaders(page)).toHaveCount(0);
      // Read once the page stands still: right after a start its content can follow the first quiet moment.
      await later.poll(async () => { const before = await words(page); await page.waitForTimeout(400); return before === await words(page); }).toBe(true);
      seen[name] = await words(page);
    }
    for (const [name, go, sign] of places) {
      net.hold();
      await go();
      await later(sign()).toBeVisible();
      assert.equal(await loaders(page).count(), 0, name + ' shows a loader');
      await later.poll(() => words(page), name + ' is complete while no answer arrives').toBe(seen[name]);
      assert.deepEqual(net.asked.filter(path => path === '/api/me' || path.startsWith('page ')), [], name);
      net.release();
      await page.waitForLoadState('networkidle');
    }
    assert.ok(await page.getByLabel('Workspace name').inputValue());
  });

  await check('a page that takes long keeps the open one for a moment, then shows a loader', async page => {
    let open = () => {};
    const gate = new Promise(done => { open = done; });
    await page.goto(origin + '/projects');
    await page.route('**/projects/**', async route => { if (route.request().headers().rsc) await gate; await route.continue(); });
    const link = page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) });
    await link.click();
    await later(loaders(page).first()).toBeVisible();
    await expect(link).toBeHidden();
    await expect(menu(page, 'Projects')).toHaveAttribute('aria-current', 'page');
    open();
    await later(page.getByRole('heading', { level: 1, name: 'Quay ' + run })).toBeVisible();
    await later(loaders(page)).toHaveCount(0);
  });

  await check('what was changed is on the next page, and can be changed again at once', async page => {
    await page.goto(origin + '/list');
    const link = page.locator('main').getByRole('link', { name: new RegExp('Sweep the quay ' + run) });
    const drawer = page.locator('.record-drawer');
    const status = drawer.getByRole('complementary', { name: 'Details' }).getByRole('combobox', { name: 'Status', exact: true });
    for (const next of ['In Progress', 'In Review']) {
      await link.click();
      await status.click();
      await page.getByRole('option', { name: next }).click();
      await later(status).toContainText(next);
      await later.poll(async () => (await api('/api/issues/' + issue.id)).status).toBe(next);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await later(page.getByRole('row', { name: new RegExp('Sweep the quay ' + run) })).toContainText(next);
      await menu(page, 'Projects').click();
      await page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) }).click();
      await page.getByRole('tab', { name: /^Issues/ }).click();
      await later(page.getByRole('row', { name: new RegExp('Sweep the quay ' + run) })).toContainText(next);
      await menu(page, 'List').click();
    }
  });

  await check('a new workspace name reaches the menu when somebody comes back, and typed text stays', async page => {
    const before = (await api('/api/settings/workspace')).workspace;
    const rename = async name => { const from = (await api('/api/settings/workspace')).workspace; await api('/api/settings/workspace', 'PUT', { name, issueKeyPrefix: from.issueKeyPrefix, from: { name: from.name, issueKeyPrefix: from.issueKeyPrefix } }); };
    await page.goto(origin + '/settings/workspace');
    const name = page.getByLabel('Workspace name');
    await later(name).toHaveValue(before.name);
    try {
      await rename('Quay Studio ' + run);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await later(page.locator('[data-app-sidebar]')).toContainText('Quay Studio ' + run);
      const net = await network(page);
      await page.getByRole('link', { name: 'Labels', exact: true }).click();
      net.hold();
      await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Workspace', exact: true }).click();
      await later(name).toHaveValue(before.name);
      await name.fill('Typed ' + run);
      net.release();
      await page.waitForLoadState('networkidle');
      await expect(name).toHaveValue('Typed ' + run);
      await page.getByRole('button', { name: 'Save workspace' }).click();
      await later(page.getByText('Workspace settings saved.')).toBeVisible();
      await later(page.locator('[data-app-sidebar]')).toContainText('Typed ' + run);
    } finally { await rename(before.name); }
  });

  await check('the keyboard shows where it is with the look of hover and a soft ring', async page => {
    await page.goto(origin + '/cycles');
    const button = page.getByRole('button', { name: 'New cycle' });
    await later(button).toBeEnabled();
    const look = () => button.evaluate(node => { const { outlineStyle, outlineWidth, boxShadow, backgroundColor } = getComputedStyle(node); return { ring: outlineStyle === 'none' ? '0px' : outlineWidth, boxShadow, backgroundColor }; });
    const still = await look();
    await menu(page, 'Cycles').focus();
    for (let press = 0; press < 60 && !await button.evaluate(node => node === document.activeElement); press += 1) await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect(button).not.toHaveCSS('background-color', still.backgroundColor);
    const focused = await look();
    await expect(button).toHaveCSS('outline-width', '2px');
    assert.equal(focused.boxShadow, still.boxShadow);
    // Links are as quiet: those in a list are underlined, those in a menu get the same ring.
    const ring = () => page.evaluate(() => { const { outlineColor, textDecorationLine } = getComputedStyle(document.activeElement); return [outlineColor, textDecorationLine]; });
    const soft = await button.evaluate(node => getComputedStyle(node).outlineColor);
    await page.goto(origin + '/projects');
    await later(page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) })).toBeVisible();
    await page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) }).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await later.poll(ring).toEqual(['rgba(0, 0, 0, 0)', 'underline']);
    await page.goto(origin + '/settings/workspace');
    await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Members', exact: true }).focus();
    await page.keyboard.press('Tab');
    await later.poll(async () => (await ring())[0]).toBe(soft);
  });
  await check('the browser tab names the page or what is open on it', async page => {
    const says = name => later(page).toHaveTitle(`${name} · Neander Project & Issue Tracking`);
    const side = name => menu(page, name).click();
    const named = `${issue.identifier} Sweep the quay ${run}`;
    await page.goto(origin + '/my-issues');
    await says('My issues');
    await side('Projects');
    await says('Projects');
    await page.locator('main').getByRole('link', { name: new RegExp('Quay ' + run) }).click();
    await says('Quay ' + run);
    await page.locator(`main a[href="/issue/${issue.identifier}"]`).first().click();
    await says(named);
    // Both are open: the drawer speaks, whichever of the two was read first.
    await page.reload();
    await says(named);
    await page.keyboard.press('Escape');
    await says('Quay ' + run);
    await side('Cycles');
    await says('Cycles');
    await page.goBack();
    await says('Quay ' + run);
    await side('Settings');
    await says('Workspace');
    await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Labels', exact: true }).click();
    await says('Labels');
    await page.goto(origin + '/list?issue=new');
    await says('New issue');
    await page.goto(`${origin}/issue/${issue.identifier}`);
    await says(named);
    await side('Inbox');
    await says('Inbox');
    await page.goto(origin + '/issue/ID-99999999');
    await says('Issue not found');
    // The server's first answer names no record.
    const first = async (path, status = 200) => {
      const response = await context.request.get(origin + path);
      assert.equal(response.status(), status);
      return page.evaluate(html => new DOMParser().parseFromString(html, 'text/html').title, await response.text());
    };
    assert.equal(await first('/issue/' + issue.identifier), 'Issue · Neander Project & Issue Tracking');
    assert.equal(await first('/no/such/page', 404), 'Page not found · Neander Project & Issue Tracking');
    await page.goto(origin + '/no/such/page');
    await says('Page not found');
    await page.getByRole('link', { name: 'Go to My issues' }).click();
    await says('My issues');
  });
} finally {
  const current = await api('/api/issues/' + issue.id);
  await api(`/api/issues/${issue.id}/deletion`, 'POST', { version: current.version });
  await browser.close();
}
if (failures.length) { console.error(`${failures.length} failed`); process.exitCode = 1; }
