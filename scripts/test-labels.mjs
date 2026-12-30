// Labels: a page to manage them, a picker that creates them, and who may do what.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, person, check, finish } = await openChecks();
const name = text => `${text} ${run}`;
const label = async (text, color = '#60a5fa') => api('/api/labels', 'POST', { name: name(text), color }, 201);
const newIssue = (title, fields = {}) => api('/api/issues', 'POST', { title: name(title), ...fields }, 201);
const issueLabels = async id => (await api('/api/issues/' + id)).labels.map(item => item.name);
const row = (page, text) => page.getByRole('table', { name: 'Labels' }).getByRole('row').filter({ hasText: text });
const picker = page => page.getByRole('combobox', { name: 'Add labels' });
const templatePicker = page => page.getByRole('combobox', { name: 'Find or create a label' });

try {
  const member = await person('Sam Labels');

  await check('an Admin creates, renames, recolors and deletes a label', async page => {
    await page.goto(origin + '/my-issues');
    await page.getByRole('navigation', { name: 'Manage' }).getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Labels', exact: true }).click();
    await page.waitForURL('**/settings/labels');
    await page.getByRole('button', { name: 'New label' }).click();
    const form = page.getByRole('dialog', { name: 'New label' });
    await form.getByLabel('Name').fill(name('Research'));
    await form.getByRole('radio', { name: 'Purple' }).check();
    await form.getByRole('button', { name: 'Create label' }).click();
    await expect(row(page, name('Research'))).toBeVisible();
    const created = (await api('/api/labels')).labels.find(item => item.name === name('Research'));
    assert.equal(created.color, '#a78bfa');
    const first = await newIssue('With a label', { labelIds: [created.id] });
    const second = await newIssue('Put away with a label', { labelIds: [created.id] });
    await api('/api/issues/' + second.id, 'DELETE', { version: second.version });
    await page.reload();
    await row(page, name('Research')).getByRole('button', { name: /^Edit/ }).click();
    const edit = page.getByRole('dialog', { name: 'Edit label' });
    await edit.getByLabel('Name').fill(name('Discovery'));
    await edit.getByRole('radio', { name: 'Green' }).check();
    await edit.getByRole('button', { name: 'Save label' }).click();
    await expect(row(page, name('Discovery'))).toContainText('1 issue');
    assert.deepEqual((await api('/api/issues/' + first.id)).labels.map(({ name: text, color }) => [text, color]), [[name('Discovery'), '#34d399']]);
    await row(page, name('Discovery')).getByRole('link', { name: /1 issue/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(first.title) })).toBeVisible();
    await page.goBack();
    await row(page, name('Discovery')).getByRole('button', { name: /^Delete/ }).click();
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText('2 issues (1 archived) lose this label. The issues themselves stay.');
    await question.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await issueLabels(first.id), [name('Discovery')]);
    await row(page, name('Discovery')).getByRole('button', { name: /^Delete/ }).click();
    await question.getByRole('button', { name: 'Delete label' }).click();
    await expect(question).toHaveCount(0);
    await expect(row(page, name('Discovery'))).toHaveCount(0);
    assert.deepEqual(await issueLabels(first.id), []);
  });

  await check('the question names templates and views that use the label', async page => {
    const used = await label('Used elsewhere');
    const template = await api('/api/issue-templates', 'POST', { name: name('Template'), title: '', description: '', priority: 'No priority', projectId: null, labelIds: [used.id] }, 201);
    const view = await api('/api/saved-views', 'POST', { name: name('View'), layout: 'List', shared: true, filters: { labelId: used.id } }, 201);
    try {
      await page.goto(origin + '/settings/labels');
      await row(page, used.name).getByRole('button', { name: /^Delete/ }).click();
      await expect(page.getByRole('alertdialog')).toContainText('No issue uses this label. 1 issue template and 1 saved view use it too');
    } finally {
      await db.query('DELETE FROM issue_templates WHERE id=$1', [template.id]);
      await db.query('DELETE FROM saved_views WHERE id=$1', [view.id]);
    }
  });

  await check('a name in use is refused in plain words and the text stays', async page => {
    const taken = await label('Taken');
    await page.goto(origin + '/settings/labels');
    await page.getByRole('button', { name: 'New label' }).click();
    const form = page.getByRole('dialog', { name: 'New label' });
    await form.getByLabel('Name').fill(taken.name.toUpperCase());
    await form.getByRole('button', { name: 'Create label' }).click();
    await expect(form.getByRole('alert')).toHaveText(`A label called “${taken.name}” already exists.`);
    await expect(form.getByLabel('Name')).toHaveValue(taken.name.toUpperCase());
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).click();
    await expect(form).toHaveCount(0);
  });

  await check('two Admins changing one label both keep their part', async page => {
    const shared = await label('Shared');
    const from = { name: shared.name, color: shared.color };
    await page.goto(origin + '/settings/labels');
    await row(page, shared.name).getByRole('button', { name: /^Edit/ }).click();
    const edit = page.getByRole('dialog', { name: 'Edit label' });
    await edit.getByLabel('Name').fill(name('Mine'));
    await api('/api/labels/' + shared.id, 'PATCH', { color: '#f472b6', from });
    await edit.getByRole('button', { name: 'Save label' }).click();
    await expect(edit).toHaveCount(0);
    const joined = await api('/api/labels/' + shared.id);
    assert.deepEqual([joined.name, joined.color], [name('Mine'), '#f472b6']);
    await row(page, joined.name).getByRole('button', { name: /^Edit/ }).click();
    await edit.getByLabel('Name').fill(name('Mine again'));
    await api('/api/labels/' + shared.id, 'PATCH', { name: name('Theirs'), from: { name: joined.name, color: joined.color } });
    await edit.getByRole('button', { name: 'Save label' }).click();
    await expect(edit.getByRole('alert')).toContainText(`“${name('Theirs')}”`);
    await expect(edit.getByLabel('Name')).toHaveValue(name('Mine again'));
    await edit.getByRole('button', { name: 'Save label' }).click();
    await expect(edit).toHaveCount(0);
    assert.equal((await api('/api/labels/' + shared.id)).name, name('Mine again'));
  });

  await check('a label is created while choosing one on an issue, by keyboard', async page => {
    const known = await label('Known');
    const target = await newIssue('Choose labels here');
    await page.goto(origin + '/issue/' + target.identifier);
    await page.getByRole('button', { name: 'Add labels' }).click();
    await expect(picker(page)).toBeFocused();
    await page.keyboard.type(known.name.toLowerCase());
    await page.keyboard.press('Enter');
    await picker(page).fill(name('Brand new'));
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveValue('');
    await expect(picker(page)).toBeFocused();
    for (const text of [known.name, name('Brand new')]) await expect(page.getByRole('button', { name: `Remove label ${text}`, exact: true })).toBeVisible();
    await expect.poll(() => issueLabels(target.id)).toEqual([name('Brand new'), known.name].sort());
    // The same name in other capitals is the same label, and it is there already.
    await picker(page).fill(known.name.toUpperCase());
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(page.getByText('Already added.')).toBeVisible();
    await picker(page).fill('');
    // Backspace takes the last one away, Escape closes the list and then the field.
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await issueLabels(target.id)).length).toBe(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: 'Labels' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^Labels: / })).toBeFocused();
  });

  await check('labels ticked quickly are all saved, together with someone else’s', async page => {
    const [a, b, c] = [await label('Quick a'), await label('Quick b'), await label('Quick c')];
    const target = await newIssue('Tick quickly');
    await page.goto(origin + '/issue/' + target.identifier);
    await page.getByRole('button', { name: 'Add labels' }).click();
    await picker(page).fill('quick');
    await expect(page.getByRole('option', { name: a.name })).toBeVisible();
    const current = await api('/api/issues/' + target.id);
    await api('/api/issues/' + target.id, 'PATCH', { labelIds: [c.id], version: current.version });
    await page.evaluate(names => { for (const text of names) [...document.querySelectorAll('[role=option]')].find(item => item.textContent === text).click(); }, [a.name]);
    await page.getByRole('option', { name: b.name }).click();
    await expect.poll(() => issueLabels(target.id)).toEqual([a.name, b.name, c.name]);
    await expect(page.getByRole('dialog', { name: 'Someone else changed this' })).toHaveCount(0);
  });

  await check('the picker works in the drawer over a list, and Escape closes only the picker', async page => {
    const known = await label('In the drawer', '#f472b6');
    const target = await newIssue('Labelled beside its list');
    await page.goto(origin + '/list?q=' + encodeURIComponent(target.title));
    const line = page.getByRole('row', { name: new RegExp(target.title) });
    await line.getByRole('link').click();
    await page.getByRole('button', { name: 'Add labels' }).click();
    await picker(page).fill(known.name);
    await page.keyboard.press('Enter');
    await expect.poll(() => issueLabels(target.id)).toEqual([known.name]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: 'Labels' })).toHaveCount(0);
    await expect(picker(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Labels: ' + known.name })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(line).toContainText(known.name);
    assert.equal(await line.locator('[data-label-dot]').evaluate(dot => getComputedStyle(dot).backgroundColor), 'rgb(244, 114, 182)');
  });

  await check('a label is created in a new issue and in a template', async page => {
    await page.goto(origin + '/backlog');
    await page.getByRole('button', { name: 'New issue', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'New issue' });
    await form.getByLabel('Title', { exact: true }).fill(name('Made with a new label'));
    await form.getByRole('button', { name: 'Add labels' }).click();
    await picker(page).fill(name('From the form'));
    await page.getByRole('option', { name: /^Create/ }).click();
    await expect(picker(page)).toHaveValue('');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(form).toBeVisible();
    await expect(form).toContainText(name('From the form'));
    await form.getByRole('button', { name: 'Create issue' }).click();
    await expect(page.getByRole('row', { name: new RegExp(name('Made with a new label')) })).toContainText(name('From the form'));
    await page.goto(origin + '/settings/templates');
    await page.getByRole('button', { name: 'New template' }).click();
    const template = page.getByRole('dialog', { name: 'New template' });
    await template.getByLabel('Template name').fill(name('Labelled'));
    await template.getByRole('button', { name: 'Add labels' }).click();
    await templatePicker(page).fill(name('From a template'));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: name('From a template') })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await template.getByRole('button', { name: 'Save template' }).click();
    await expect(template).toHaveCount(0);
    const saved = (await api('/api/issue-templates')).templates.find(item => item.name === name('Labelled'));
    assert.equal(saved.labelIds.length, 1);
    await db.query('DELETE FROM issue_templates WHERE id=$1', [saved.id]);
  });

  await check('a Member can create a label, but not change or delete one', async page => {
    const theirs = await label('Not for Members');
    const from = { name: theirs.name, color: theirs.color };
    await page.goto(origin + '/settings/labels');
    await expect(row(page, theirs.name)).toBeVisible();
    await expect(row(page, theirs.name).getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('main')).toContainText('An Admin can change or delete them.');
    await page.getByRole('button', { name: 'New label' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill(name('By a Member'));
    await page.getByRole('dialog').getByRole('button', { name: 'Create label' }).click();
    await expect(row(page, name('By a Member'))).toBeVisible();
    await member.api('/api/labels/' + theirs.id, 'PATCH', { name: name('Taken over'), from }, 403);
    await member.api('/api/labels/' + theirs.id, 'DELETE', {}, 403);
    assert.equal((await api('/api/labels/' + theirs.id)).name, theirs.name);
  }, { as: member.context });

  await check('a workspace without labels leads to the first one', async page => {
    let rows = [];
    await page.route('**/api/labels', async route => {
      if (route.request().method() === 'POST') { rows = [{ id: '00000000-0000-4000-8000-000000000001', name: 'First', color: '#60a5fa', issueCount: 0, archivedIssueCount: 0, templateCount: 0, viewCount: 0 }]; return route.fulfill({ status: 201, json: rows[0] }); }
      return route.fulfill({ json: { labels: rows } });
    });
    await page.goto(origin + '/settings/labels');
    await expect(page.getByText('No labels yet')).toBeVisible();
    await page.getByRole('button', { name: 'New label' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('First');
    await page.keyboard.press('Enter');
    await expect(row(page, 'First')).toBeVisible();
  });

  await check('labels that could not load can be tried again', async page => {
    await page.route('**/api/labels', route => route.fulfill({ status: 503, json: { error: 'The server is busy.' } }));
    await page.goto(origin + '/settings/labels');
    await expect(page.getByRole('alert').filter({ hasText: 'The server is busy.' })).toBeVisible();
    await expect(page.getByText('No labels yet')).toHaveCount(0);
    await page.unroute('**/api/labels');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('table', { name: 'Labels' })).toBeVisible();
  });

  await check('a project name in use is refused in plain words too', async page => {
    const made = [];
    try {
      for (const text of ['Harbor', 'Lantern']) made.push(await api('/api/projects', 'POST', { name: name(text) }, 201));
      assert.equal((await api('/api/projects', 'POST', { name: name('Harbor') }, 409)).error, `A project called “${name('Harbor')}” already exists.`);
      await page.goto(origin + '/projects/' + made[1].id);
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await page.locator('#edit-project-name').fill(name('Harbor'));
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('alert').filter({ hasText: `A project called “${name('Harbor')}” already exists.` })).toBeVisible();
      await expect(page.locator('#edit-project-name')).toHaveValue(name('Harbor'));
    } finally { await db.query('DELETE FROM projects WHERE id=ANY($1::uuid[])', [made.map(item => item.id)]); }
  });

  await check('everything fits and can be tapped on a small phone', async page => {
    await label('A-very-long-label-name-without-any-space-that-has-to-wrap-somewhere');
    await page.goto(origin + '/settings/labels');
    await expect(page.getByRole('table', { name: 'Labels' })).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page is not wider than the screen');
    await page.getByRole('button', { name: 'New label' }).click();
    for (const choice of await page.getByRole('radio').all()) { const area = await choice.boundingBox(); assert.ok(area.width >= 40 && area.height >= 40, 'A color is a touch target'); }
  }, { viewport: { width: 320, height: 700 } });
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', [`%${run}`]);
  await db.query('DELETE FROM labels WHERE name LIKE $1', [`%${run}`]);
  await finish('Labels passed: manage, pick, create while picking, clashes, roles, empty and failed states.');
}
