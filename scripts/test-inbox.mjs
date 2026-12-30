// The Inbox: a small panel beside the menu, with its own address.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, person, check, finish } = await openChecks();
const newIssue = title => api('/api/issues', 'POST', { title: `${title} ${run}` }, 201);
const inboxOf = page => page.getByRole('dialog', { name: /^Inbox/ });
const entryOf = page => page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Inbox/ });
const issueDrawer = page => page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: 'Issue title' }) });
// Where a drawer rests, after it has slid in.
const box = async part => {
  await part.evaluate(node => Promise.all(node.getAnimations().map(move => move.finished.catch(() => {}))));
  return Object.fromEntries(Object.entries(await part.boundingBox()).map(([key, value]) => [key, Math.round(value)]));
};

try {
  const sam = await person('Sam Reed ' + run);
  // The page stays as it is and can be used.
  await check('the Inbox opens beside the menu, and an issue opens on top of it', async page => {
    const target = await newIssue('News from the harbour');
    for (const status of ['In Review', 'Done']) await sam.api('/api/issues/' + target.id, 'PATCH', { version: (await api('/api/issues/' + target.id)).version, status });
    const inbox = inboxOf(page), entry = entryOf(page);
    const news = text => inbox.getByRole('listitem').filter({ hasText: 'to ' + text }).filter({ hasText: target.identifier });
    const at = () => new URL(page.url()).pathname + new URL(page.url()).search;
    await page.goto(origin + '/projects');
    await entry.click();
    await expect(inbox).toBeVisible();
    assert.equal(at(), '/projects?inbox=open');
    await expect(page.locator('[data-app-sidebar] [aria-current=page]')).toHaveText('Projects');
    const area = await box(inbox);
    assert.deepEqual([area.x, area.y, area.width, area.height], [264, 12, 380, page.viewportSize().height - 24], 'Beside the menu');
    assert.equal(await page.locator('[data-slot=dialog-overlay], [data-side-overlay]').count(), 0, 'Nothing is dimmed');
    await expect(entry).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveTitle('Inbox · Neander Project & Issue Tracking');
    // An issue lies on top, and closing it leads back to the list.
    await news('In Review').getByRole('link').click();
    await expect(issueDrawer(page)).toBeVisible();
    assert.equal(at(), `/projects?inbox=open&issue=${target.identifier}`);
    await page.keyboard.press('Escape');
    await expect(issueDrawer(page)).toHaveCount(0);
    await expect(inbox).toBeVisible();
    await expect(news('In Review').getByRole('link')).toBeFocused();
    await expect(news('In Review').getByRole('button', { name: 'Mark as unread' })).toHaveCount(1);
    await news('Done').getByRole('button', { name: 'Mark as read' }).click();
    await expect(news('Done').getByRole('button', { name: 'Mark as unread' })).toHaveCount(1);
    await news('Done').getByRole('button', { name: 'Mark as unread' }).click();
    await inbox.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(inbox.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
    await expect(inbox.getByRole('button', { name: 'Mark as read' })).toHaveCount(0);
    // Every way out leads to the page and to the entry it was opened with.
    await page.keyboard.press('Escape');
    await expect(inbox).toHaveCount(0);
    assert.equal(at(), '/projects');
    await expect(entry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(inbox).toBeVisible();
    await page.goBack();
    await expect(inbox).toHaveCount(0);
    await page.goForward();
    await expect(inbox).toBeVisible();
    await page.mouse.click(1434, 500);
    await expect(inbox).toHaveCount(0);
    assert.equal(at(), '/projects');
    await expect(entry).toHaveAttribute('aria-expanded', 'false');
    // Its entry closes it again, and folding the menu takes it along.
    await entry.click();
    await expect(inbox).toBeVisible();
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect.poll(async () => Math.round((await inbox.boundingBox()).x)).toBe(84);
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect.poll(async () => Math.round((await inbox.boundingBox()).x)).toBe(264);
    await entry.click();
    await expect(inbox).toHaveCount(0);
    assert.equal(at(), '/projects');
    // A press beside it closes it and still does its own work, however quick it is.
    await entry.click();
    await expect(inbox).toBeVisible();
    await page.getByRole('button', { name: 'New project' }).click();
    await expect(inbox).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Create project' })).toBeVisible();
    await page.keyboard.press('Escape');
    await entry.click();
    await expect(inbox).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Cycles' }).click();
    await page.waitForURL('**/cycles');
    await expect(inbox).toHaveCount(0);
    await page.waitForTimeout(400);
    assert.equal(at(), '/cycles');
    // The address from emails, and a new tab.
    await page.goto(origin + '/inbox');
    await expect(inbox).toBeVisible();
    assert.equal(at(), '/my-issues?inbox=open');
    await inbox.getByRole('button', { name: 'Close' }).click();
    await expect(inbox).toHaveCount(0);
    assert.equal(at(), '/my-issues');
    // From an issue's own page the next issue is a page as well.
    await page.goto(`${origin}/issue/${target.identifier}`);
    await entry.click();
    await inbox.getByRole('link', { name: 'Email settings' }).click();
    await page.waitForURL('**/account');
    await expect(inbox).toHaveCount(0);
  });

  await check('on a phone the Inbox fills the screen', async page => {
    await page.goto(origin + '/board');
    await page.getByRole('button', { name: 'Open menu' }).click();
    await entryOf(page).click();
    const inbox = inboxOf(page);
    await expect(inbox).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    const area = await box(inbox);
    assert.deepEqual([area.x, area.y, area.width, area.height], [0, 0, 390, 780]);
    await inbox.getByRole('button', { name: 'Close' }).click();
    await expect(inbox).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  }, { viewport: { width: 390, height: 780 } });
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', [`%${run}`]);
  await finish('Inbox passed: over the page, an issue on top, read and unread, every way out, email links and a phone.');
}
