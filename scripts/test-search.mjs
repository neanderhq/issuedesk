// The search from anywhere: what it finds, in which order, by keyboard, while waiting, when it fails, and with many issues.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, check, finish } = await openChecks();
const name = text => `${text} ${run}`;
const newIssue = (title, fields = {}) => api('/api/issues', 'POST', { title: name(title), ...fields }, 201);
const comment = (issue, body) => api(`/api/issues/${issue.id}/comments`, 'POST', { body, mentionedUserIds: [] }, 201);
const box = page => page.getByRole('dialog', { name: 'Search' });
const field = page => box(page).getByRole('combobox');
const results = page => box(page).getByRole('option');
const search = async (page, text) => { await page.keyboard.press('ControlOrMeta+k'); await field(page).fill(text); };
const group = (page, label) => box(page).getByRole('group', { name: label });

try {
  await check('it finds an issue by number, title, text and comment, and says where', async page => {
    const target = await newIssue('Lighthouse repairs', { description: `The **lamp** needs a new fuse-${run} before winter.` });
    await comment(target, `Ask the harbour office about the crane-${run} first.`);
    await page.goto(origin + '/my-issues');
    for (const text of [target.identifier.toLowerCase(), `#${target.issueNumber}`, String(target.issueNumber), name('lighthouse'), `${run} REPAIRS`]) {
      await search(page, text);
      await expect(results(page).first(), text).toContainText(target.title);
      await page.keyboard.press('Escape');
    }
    await search(page, `fuse-${run}`);
    await expect(results(page).first()).toContainText(`Description: The lamp needs a new fuse-${run} before winter.`);
    await field(page).fill(`crane-${run}`);
    await expect(results(page).first()).toContainText(`Comment: Ask the harbour office about the crane-${run} first.`);
    // Words may stand in different places.
    await field(page).fill(`lighthouse crane-${run}`);
    await expect(results(page)).toHaveCount(1);
    await results(page).first().click();
    await page.waitForURL('**/my-issues?issue=' + target.identifier);
    await expect(box(page)).toHaveCount(0);
  });

  await check('a comment that is gone and a deleted issue are not found', async page => {
    const target = await newIssue('Quiet one');
    const gone = await comment(target, `secret-${run}`);
    await api('/api/comments/' + gone.id, 'DELETE', { version: gone.version });
    const deleted = await newIssue('Thrown away');
    await api(`/api/issues/${deleted.id}/deletion`, 'POST', { version: deleted.version });
    await page.goto(origin + '/my-issues');
    for (const text of [`secret-${run}`, name('Thrown away')]) {
      await search(page, text);
      await expect(box(page).getByText(`No results for “${text}”`)).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  await check('projects and pages are found by name, archived ones last and marked', async page => {
    const active = await api('/api/projects', 'POST', { name: name('Zebra crossing') }, 201);
    const old = await api('/api/projects', 'POST', { name: name('Ancient zebra') }, 201);
    await api('/api/projects/' + old.id, 'DELETE', { version: old.version });
    const issue = await newIssue('Zebra in the archive');
    await newIssue('Paint the zebra');
    await api('/api/issues/' + issue.id, 'DELETE', { version: issue.version });
    await page.goto(origin + '/my-issues');
    await search(page, `zebra ${run}`);
    await expect(group(page, 'Projects').getByRole('option')).toHaveText([new RegExp('Zebra crossing'), new RegExp('Ancient zebra.*Archived')]);
    await expect(group(page, 'Issues').getByRole('option')).toHaveText([new RegExp('Paint the zebra'), new RegExp('Zebra in the archive.*Archived')]);
    await group(page, 'Projects').getByRole('option').first().click();
    await page.waitForURL('**/projects/' + active.id);
    await search(page, 'deleted');
    await expect(group(page, 'Go to').getByRole('option', { name: 'Deleted issues' })).toBeVisible();
    await field(page).fill('labels');
    await group(page, 'Go to').getByRole('option', { name: 'Labels', exact: true }).click();
    await page.waitForURL('**/settings/labels');
  });

  await check('arrow keys go through all groups, Enter opens, also before the answer is there', async page => {
    const first = await newIssue('Keyboard walk one'), second = await newIssue('Keyboard walk two');
    const project = await api('/api/projects', 'POST', { name: name('Keyboard walk') }, 201);
    await page.goto(origin + '/board');
    await search(page, `keyboard walk ${run}`);
    await expect(results(page)).toHaveCount(3);
    const chosen = () => box(page).locator('[aria-selected=true]');
    await expect(chosen()).toContainText(second.title);
    assert.equal(await field(page).getAttribute('aria-activedescendant'), await chosen().getAttribute('id'));
    await page.keyboard.press('ArrowDown');
    await expect(chosen()).toContainText(first.title);
    await page.keyboard.press('ArrowDown');
    await expect(chosen()).toContainText(project.name);
    await page.keyboard.press('ArrowDown');
    await expect(chosen()).toContainText(second.title);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/projects/' + project.id);
    // Nothing typed yet: the first page is chosen. The box stays where it is while the results change.
    await page.keyboard.press('ControlOrMeta+k');
    await expect(chosen()).toHaveText('Inbox');
    await page.waitForTimeout(300);
    const top = async () => (await box(page).boundingBox()).y;
    const before = await top();
    await field(page).fill('nothing at all like this');
    await expect(box(page).getByText('No results for')).toBeVisible();
    assert.equal(await top(), before);
    await field(page).fill('');
    await expect(chosen()).toHaveText('Inbox');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/projects/' + project.id + '?inbox=open');
    await page.route('**/api/search*', async route => { await new Promise(resolve => setTimeout(resolve, 700)); await route.continue(); });
    await search(page, first.identifier);
    await page.keyboard.press('Enter');
    await expect(box(page).getByText('Searching…')).toBeVisible();
    await page.waitForURL('**/projects/' + project.id + '?inbox=open&issue=' + first.identifier);
  });

  await check('a failed search says so and can be tried again', async page => {
    const target = await newIssue('Found the second time');
    await page.goto(origin + '/my-issues');
    await page.route('**/api/search*', route => route.fulfill({ status: 503, json: { error: 'The server is busy.' } }));
    await search(page, name('Found the second'));
    await expect(box(page).getByText('The server is busy.')).toBeVisible();
    await expect(box(page).getByText('No results for')).toHaveCount(0);
    await page.unroute('**/api/search*');
    await box(page).getByRole('button', { name: 'Try again' }).click();
    await expect(results(page).first()).toContainText(target.title);
  });

  await check('the search box of a list looks in the same places', async page => {
    const target = await newIssue('Listed by comment');
    await comment(target, `needle-${run}`);
    await page.goto(origin + '/list');
    for (const text of [target.identifier, `needle-${run}`, `comment listed ${run}`]) {
      await page.getByLabel('Search issues', { exact: true }).fill(text);
      await expect(page.locator('.issue-table .record-link').filter({ hasText: target.title })).toBeVisible();
      await expect(page.getByText('1 selected')).toHaveCount(0);
    }
    await page.getByLabel('Search issues', { exact: true }).fill(`100%_${run}`);
    await expect(page.locator('.issue-table .record-link').filter({ hasText: target.title })).toHaveCount(0);
  });

  await check('with 2,000 issues the answer comes at once', async page => {
    const [{ workspace_id: workspace }] = (await db.query("SELECT workspace_id FROM issues LIMIT 1")).rows;
    await db.query('BEGIN');
    await db.query(`INSERT INTO issues (workspace_id, issue_number, title, description, position)
      SELECT $1, 500000 + n, 'Bulk ' || n || ' ' || $2, repeat('Fictional words about the harbour and the weather. ', 30) || 'mark' || n, n FROM generate_series(1, 2000) n`, [workspace, run]);
    await db.query(`INSERT INTO comments (workspace_id, issue_id, body) SELECT $1, id, repeat('A fictional remark. ', 10) || 'note' || issue_number || '-' || k FROM issues, generate_series(1, 3) k WHERE title LIKE $2`, [workspace, `Bulk % ${run}`]);
    await db.query('COMMIT');
    try {
      await api('/api/search?q=first'); // The first search after a start also builds its queries.
      const times = [];
      for (const text of [`bulk 1999 ${run}`, 'mark1999', 'note501999-2', 'harbour weather', 'nothing at all like this']) {
        const started = performance.now();
        const answer = await api('/api/search?q=' + encodeURIComponent(text));
        times.push(Math.round(performance.now() - started));
        assert.ok(answer.issues.length <= 20);
        if (/1999/.test(text)) assert.ok(answer.issues[0].title.startsWith('Bulk 1999 '), text);
      }
      console.log(`     2,000 issues, 6,000 comments: ${times.join(', ')} ms`);
      assert.ok(Math.max(...times) < 1500, 'Every answer comes within 1.5 seconds on a busy test machine');
      await page.goto(origin + '/my-issues');
      await search(page, 'harbour weather');
      await expect(results(page)).toHaveCount(20);
      await expect(box(page).getByText('Type more to narrow them down.')).toBeVisible();
      for (let step = 0; step < 19; step++) await page.keyboard.press('ArrowDown');
      await expect(results(page).nth(19)).toBeInViewport();
    } finally { await db.query('DELETE FROM issues WHERE title LIKE $1', [`Bulk % ${run}`]); }
  });

  await check('on a small phone the results fit and can be tapped', async page => {
    await newIssue('A-very-long-title-without-any-space-that-does-not-fit-on-one-line-of-a-phone', { description: `tiny-${run}` });
    await page.goto(origin + '/my-issues');
    await search(page, `tiny-${run}`);
    const area = await results(page).first().boundingBox();
    assert.ok(area.height >= 40 && area.x >= 0 && area.x + area.width <= 320, 'The result stays inside the screen');
  }, { viewport: { width: 320, height: 700 } });
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', [`%${run}`]);
  await db.query('DELETE FROM projects WHERE name LIKE $1', [`%${run}`]);
  await finish('Search passed: number, title, text, comments, projects, pages, keyboard, waiting, failure and 2,000 issues.');
}
