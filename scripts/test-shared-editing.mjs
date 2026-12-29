// Two people change the same record. The page stays usable and nobody's saved text is replaced unnoticed.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { Client } from 'pg';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { nativeLogin } from './testing/native-auth.mjs';
import { says } from './testing/text-editor.mjs';

const origin = new URL(process.argv[2] || process.env.ISSUEDESK_APP_URL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL, 'An explicitly disposable database is required');
assert.equal(process.env.DATABASE_URL, process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'UTC' });
const only = process.env.SHARED_EDITING_ONLY;
const run = randomUUID().slice(0, 8);
const created = { projects: [], cycles: [], issue_templates: [] };
const failures = [];

async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}

// `text` is the long field both people edit, `other` a second field of the same form.
async function checkForm({ kind, page: pagePath, record, loads, text, other, open, save }) {
  const read = async () => { const value = await api(record); return value.cycle ?? value; };
  const change = async fields => api(record, 'PATCH', { ...fields, version: (await read()).version });
  // A date is typed and shown in words.
  const seen = value => /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : value;
  async function check(name, work) {
    if (only && !`${kind}: ${name}`.includes(only)) return;
    await change({ [text.key]: `${kind} text at start`, [other.key]: other.start });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const reloaded = () => page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === loads);
    try {
      await page.goto(origin + pagePath);
      await open(page);
      await expect(text.field(page)).toHaveValue(`${kind} text at start`);
      await expect(other.field(page)).toHaveValue(seen(other.start));
      await work(page, async fields => { const reply = reloaded(); await change(fields); await (await reply).finished(); await page.waitForTimeout(150); });
      assert.deepEqual(errors, []);
      console.log(`ok   ${kind}: ${name}`);
    } catch (error) {
      failures.push(`${kind}: ${name}`);
      console.log(`FAIL ${kind}: ${name}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}${errors.length ? '\n     page error: ' + errors[0] : ''}`);
    } finally { await page.close(); }
  }
  // Saving closes the form. Opening it again shows what is saved.
  const again = async page => { await expect(text.field(page)).toHaveCount(0); await open(page); };
  const conflict = page => page.getByRole('dialog', { name: 'Someone else changed this', exact: true });
  await check('the same text, then keep my changes', async (page, changeAndWait) => {
    await text.field(page).fill('My own words');
    await changeAndWait({ [text.key]: 'Their words' });
    await expect(text.field(page)).toHaveValue('My own words');
    await save(page).click();
    await expect(conflict(page)).toContainText('My own words');
    await expect(conflict(page)).toContainText('Their words');
    await expect(page.locator(text.selector)).toHaveValue('My own words');
    await conflict(page).getByRole('button', { name: 'Keep my changes', exact: true }).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    await again(page);
    await expect(text.field(page)).toHaveValue('My own words');
  });
  await check('the same text, then take the other values', async page => {
    await text.field(page).fill('My own words');
    await change({ [text.key]: 'Their words' });
    await save(page).click();
    await conflict(page).getByRole('button', { name: 'Take the other values', exact: true }).click();
    await again(page);
    await expect(text.field(page)).toHaveValue('Their words');
    assert.equal((await read())[text.key], 'Their words');
  });
  await check('they changed both fields, I changed one', async (page, changeAndWait) => {
    await text.field(page).fill('My own words');
    await changeAndWait({ [text.key]: 'Their words', [other.key]: other.theirs });
    await expect(other.field(page)).toHaveValue(seen(other.theirs));
    await save(page).click();
    await expect(conflict(page)).toContainText('Their words');
    await expect(conflict(page)).not.toContainText(other.start);
    await expect(conflict(page)).not.toContainText(other.theirs);
    await conflict(page).getByRole('button', { name: 'Keep my changes', exact: true }).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    assert.equal((await read())[other.key], other.theirs);
  });
  await check('both typed the same', async page => {
    await text.field(page).fill('The same words');
    await change({ [text.key]: 'The same words', [other.key]: other.theirs });
    await save(page).click();
    await again(page);
    await expect(other.field(page)).toHaveValue(seen(other.theirs));
    await expect(conflict(page)).toHaveCount(0);
    assert.equal((await read())[other.key], other.theirs);
  });
  await check('different fields while I am typing', async (page, changeAndWait) => {
    await text.field(page).fill('My own words');
    await changeAndWait({ [other.key]: other.theirs });
    await expect(other.field(page)).toHaveValue(seen(other.theirs));
    await expect(text.field(page)).toHaveValue('My own words');
    await save(page).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    assert.equal((await read())[other.key], other.theirs);
    await expect(conflict(page)).toHaveCount(0);
    await again(page);
    await expect(other.field(page)).toHaveValue(seen(other.theirs));
  });
  await check('another field before I start typing', async (page, changeAndWait) => {
    await changeAndWait({ [other.key]: other.theirs });
    await text.field(page).fill('My own words');
    await save(page).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    assert.equal((await read())[other.key], other.theirs, 'My save must not put the old value back');
    await again(page);
    await expect(other.field(page)).toHaveValue(seen(other.theirs));
  });
}

try {
  await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password: process.env.DEMO_OWNER_PASSWORD });
  const project = await api('/api/projects', 'POST', { name: 'Fictional shared project ' + run }, 201);
  created.projects.push(project.id);
  const milestone = await api('/api/milestones', 'POST', { projectId: project.id, name: 'Fictional milestone', targetDate: '2041-02-01' }, 201);
  const cycle = await api('/api/cycles', 'POST', { name: 'Fictional shared cycle ' + run, goal: 'Start', startDate: '2041-03-01', endDate: '2041-03-14' }, 201);
  created.cycles.push(cycle.id);
  const template = await api('/api/issue-templates', 'POST', { name: 'Fictional shared template ' + run, title: '', description: 'Start', priority: 'No priority', projectId: null, labelIds: [] }, 201);
  created.issue_templates.push(template.id);

  const edit = page => page.getByRole('button', { name: 'Edit', exact: true }).click();
  const field = selector => ({ selector, field: page => page.locator(selector) });
  await checkForm({
    kind: 'project', page: '/projects/' + project.id, record: '/api/projects/' + project.id, loads: '/api/projects/' + project.id,
    text: { key: 'description', ...field('#edit-project-description') },
    other: { key: 'name', start: 'Fictional name ' + run, theirs: 'Their project name ' + run, ...field('#edit-project-name') },
    open: edit,
    save: page => page.getByRole('button', { name: 'Save changes', exact: true }),
  });
  await checkForm({
    kind: 'milestone', page: '/projects/' + project.id + '?tab=milestones', record: '/api/milestones/' + milestone.id, loads: '/api/projects/' + project.id,
    text: { key: 'name', ...field('#milestone-name') },
    other: { key: 'targetDate', start: '2041-02-01', theirs: '2041-02-20', ...field('#milestone-date') },
    // Its name is what the test changes, so the row is found by its place.
    open: page => page.getByRole('table', { name: 'Milestones' }).locator('tbody tr').first().getByRole('button').first().click(),
    save: page => page.getByRole('button', { name: 'Save changes', exact: true }),
  });
  await checkForm({
    kind: 'cycle', page: '/cycles/' + cycle.id, record: '/api/cycles/' + cycle.id, loads: '/api/cycles/' + cycle.id,
    text: { key: 'goal', ...field('#cycle-detail-goal') },
    other: { key: 'name', start: 'Fictional cycle ' + run, theirs: 'Their cycle name ' + run, ...field('#cycle-detail-name') },
    open: edit,
    save: page => page.getByRole('button', { name: 'Save changes', exact: true }),
  });

  // Two Admins edit one template: different fields join, the same field asks.
  const latestTemplate = async () => (await api('/api/issue-templates')).templates.find(row => row.id === template.id);
  async function checkTemplate(name, work) {
    if (only && !`template: ${name}`.includes(only)) return;
    const change = async fields => { const { version, name, title, description, priority, projectId, labelIds } = await latestTemplate(); await api('/api/issue-templates/' + template.id, 'PATCH', { version, name, title, description, priority, projectId, labelIds, ...fields }); };
    await change({ title: 'Title at start', description: 'Words at start', priority: 'Low' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(origin + '/templates');
      await page.getByRole('button', { name: 'Edit ' + template.name, exact: true }).click();
      await says(page.locator('#template-description'), 'Words at start');
      await work(page, change);
      assert.deepEqual(errors, []);
      console.log('ok   template: ' + name);
    } catch (error) {
      failures.push('template: ' + name);
      console.log(`FAIL template: ${name}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}`);
    } finally { await page.close(); }
  }
  const saveTemplate = page => page.getByRole('button', { name: 'Save template', exact: true });
  await checkTemplate('different fields join without a question', async (page, change) => {
    await page.locator('#template-title').fill('My own title');
    await change({ description: 'Their words', priority: 'High' });
    await saveTemplate(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const { title, description, priority } = await latestTemplate();
    assert.deepEqual({ title, description, priority }, { title: 'My own title', description: 'Their words', priority: 'High' });
  });
  await checkTemplate('an open form shows their newer values', async (page, change) => {
    await page.locator('#template-title').fill('My own title');
    await change({ description: 'Their words' });
    await says(page.locator('#template-description'), 'Their words');
    await expect(page.locator('#template-title')).toHaveValue('My own title');
  });
  await checkTemplate('the same field, then keep my draft', async (page, change) => {
    await page.locator('#template-title').fill('My own title');
    await change({ title: 'Their title', description: 'Their words', priority: 'High' });
    await saveTemplate(page).click();
    await expect(page.getByRole('dialog')).toContainText('Latest issue title: Their title');
    await page.getByRole('button', { name: 'Keep my draft and use latest version', exact: true }).click();
    await expect(page.locator('#template-title')).toHaveValue('My own title');
    await saveTemplate(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const { title, description, priority } = await latestTemplate();
    assert.deepEqual({ title, description, priority }, { title: 'My own title', description: 'Their words', priority: 'High' });
  });
  assert.deepEqual(failures, [], 'Shared editing checks failed');
  console.log('Shared editing passed: projects, milestones, cycles and templates keep both people\'s text and offer the choice.');
} finally {
  for (const [table, ids] of Object.entries(created)) if (ids.length) await db.query(`DELETE FROM ${table} WHERE id=ANY($1::uuid[])`, [ids]);
  await browser.close();
  await db.end();
}
