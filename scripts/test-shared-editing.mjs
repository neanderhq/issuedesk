// Two people change the same record. The page stays usable and nobody's saved text is replaced unnoticed.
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
async function checkForm({ kind, page: pagePath, record, loads, text, other, save }) {
  const read = async () => { const value = await api(record); return value.cycle ?? value; };
  const change = async fields => api(record, 'PATCH', { ...fields, version: (await read()).version });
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
      await expect(text.field(page)).toHaveValue(`${kind} text at start`);
      await expect(other.field(page)).toHaveValue(other.start);
      await work(page, async fields => { const seen = reloaded(); await change(fields); await (await seen).finished(); await page.waitForTimeout(150); });
      assert.deepEqual(errors, []);
      console.log(`ok   ${kind}: ${name}`);
    } catch (error) {
      failures.push(`${kind}: ${name}`);
      console.log(`FAIL ${kind}: ${name}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}${errors.length ? '\n     page error: ' + errors[0] : ''}`);
    } finally { await page.close(); }
  }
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
    await expect(text.field(page)).toHaveValue('My own words');
  });
  await check('the same text, then take the other values', async page => {
    await text.field(page).fill('My own words');
    await change({ [text.key]: 'Their words' });
    await save(page).click();
    await conflict(page).getByRole('button', { name: 'Take the other values', exact: true }).click();
    await expect(text.field(page)).toHaveValue('Their words');
    assert.equal((await read())[text.key], 'Their words');
  });
  await check('they changed both fields, I changed one', async (page, changeAndWait) => {
    await text.field(page).fill('My own words');
    await changeAndWait({ [text.key]: 'Their words', [other.key]: other.theirs });
    await expect(other.field(page)).toHaveValue(other.theirs);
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
    await expect(other.field(page)).toHaveValue(other.theirs);
    await expect(conflict(page)).toHaveCount(0);
    assert.equal((await read())[other.key], other.theirs);
  });
  await check('different fields while I am typing', async (page, changeAndWait) => {
    await text.field(page).fill('My own words');
    await changeAndWait({ [other.key]: other.theirs });
    await expect(other.field(page)).toHaveValue(other.theirs);
    await expect(text.field(page)).toHaveValue('My own words');
    await save(page).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    assert.equal((await read())[other.key], other.theirs);
    await expect(conflict(page)).toHaveCount(0);
    await expect(other.field(page)).toHaveValue(other.theirs);
  });
  await check('another field before I start typing', async (page, changeAndWait) => {
    await changeAndWait({ [other.key]: other.theirs });
    await text.field(page).fill('My own words');
    await save(page).click();
    await expect.poll(async () => (await read())[text.key]).toBe('My own words');
    assert.equal((await read())[other.key], other.theirs, 'My save must not put the old value back');
    await expect(other.field(page)).toHaveValue(other.theirs);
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

  const field = selector => ({ selector, field: page => page.locator(selector) });
  await checkForm({
    kind: 'project', page: '/projects/' + project.id, record: '/api/projects/' + project.id, loads: '/api/projects/' + project.id,
    text: { key: 'description', ...field('#edit-project-description') },
    other: { key: 'name', start: 'Fictional name ' + run, theirs: 'Their project name ' + run, ...field('#edit-project-name') },
    save: page => page.getByRole('button', { name: 'Save changes', exact: true }),
  });
  await checkForm({
    kind: 'milestone', page: '/projects/' + project.id, record: '/api/milestones/' + milestone.id, loads: '/api/projects/' + project.id,
    text: { key: 'name', ...field(`#milestone-name-${milestone.id}`) },
    other: { key: 'targetDate', start: '2041-02-01', theirs: '2041-02-20', ...field(`#milestone-date-${milestone.id}`) },
    save: page => page.getByRole('button', { name: 'Save', exact: true }),
  });
  await checkForm({
    kind: 'cycle', page: '/cycles/' + cycle.id, record: '/api/cycles/' + cycle.id, loads: '/api/cycles/' + cycle.id,
    text: { key: 'goal', ...field('#cycle-detail-goal') },
    other: { key: 'name', start: 'Fictional cycle ' + run, theirs: 'Their cycle name ' + run, ...field('#cycle-detail-name') },
    save: page => page.getByRole('button', { name: 'Save details', exact: true }),
  });

  if (!only || 'template'.includes(only)) {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/templates');
    await page.getByRole('button', { name: 'Edit ' + template.name, exact: true }).click();
    const words = page.getByLabel('Description prompts', { exact: true });
    await words.fill('My own words');
    const { version, name, title, priority, projectId, labelIds } = template;
    await api('/api/issue-templates/' + template.id, 'PATCH', { version, name, title, priority, projectId, labelIds, description: 'Their words' });
    await page.getByRole('button', { name: 'Save template', exact: true }).click();
    await page.getByRole('button', { name: 'Keep my draft and use latest version', exact: true }).click();
    await expect(words).toHaveValue('My own words');
    await page.getByRole('button', { name: 'Save template', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const saved = (await api('/api/issue-templates')).templates.find(row => row.id === template.id);
    assert.equal(saved.description, 'My own words');
    assert.deepEqual(errors, []);
    console.log('ok   template: the same text, then keep my draft');
  }
  assert.deepEqual(failures, [], 'Shared editing checks failed');
  console.log('Shared editing passed: projects, milestones, cycles and templates keep both people\'s text and offer the choice.');
} finally {
  for (const [table, ids] of Object.entries(created)) if (ids.length) await db.query(`DELETE FROM ${table} WHERE id=ANY($1::uuid[])`, [ids]);
  await browser.close();
  await db.end();
}
