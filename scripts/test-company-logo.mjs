// The company's logo: upload, replace and remove it, who may, and every place that shows it.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, context, person, check, finish } = await openChecks();
const path = '/api/settings/workspace/logo';
const settings = page => page.goto(origin + '/settings/workspace');
const row = page => page.getByRole('group', { name: 'Logo', exact: true });
const mark = page => page.locator('[data-side-home] [data-ui="home-mark"]');
const loaded = image => expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth)).toBeGreaterThan(0);
/** A picture drawn in the page, as a file. */
const picture = async (page, width, height, type = 'image/png') => Buffer.from(await page.evaluate(([width, height, type]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), ink = canvas.getContext('2d');
  ink.fillStyle = '#14213d'; ink.beginPath(); ink.arc(width / 2, height / 2, Math.min(width, height) / 2.2, 0, 7); ink.fill();
  return canvas.toDataURL(type).split(',')[1];
}, [width, height, type]), 'base64');
const choose = async (page, button, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), row(page).getByRole('button', { name: button, exact: true }).click()]);
  await chooser.setFiles(file);
};
const fromMenu = async (page, entry) => { await row(page).getByRole('button', { name: 'Change logo', exact: true }).click(); await page.getByRole('menuitem', { name: entry, exact: true }).click(); };
const replace = async (page, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), fromMenu(page, 'Choose another')]);
  await chooser.setFiles(file);
};
const send = (as, method, options) => as.request.fetch(origin + path, { method, headers: { origin }, ...options });
const logo = async () => (await api('/api/me')).workspace.logo;

try {
  const { workspace } = await api('/api/settings/workspace');
  const letter = workspace.name.trim()[0].toUpperCase();
  const member = await person('Sam Logo');
  assert.equal((await send(context, 'DELETE', { data: {} })).status(), 200);

  await check('an Admin uploads, replaces and removes the logo, and the menu follows', async page => {
    await settings(page);
    await expect(mark(page)).toHaveAttribute('data-letter', letter);
    await expect(row(page).getByRole('button')).toHaveCount(1);
    await choose(page, 'Add logo', { name: 'Büro Logo.png', mimeType: 'image/png', buffer: await picture(page, 1200, 1200) });
    await expect(row(page).getByRole('button', { name: 'Change logo' })).toBeFocused();
    await expect(row(page).getByRole('status')).toHaveText('Logo saved.');
    const first = await logo();
    for (const image of [mark(page).locator('img'), row(page).locator('[data-picture] img')]) { await expect(image).toHaveAttribute('src', first); await loaded(image); }

    // A wide JPEG with something behind its end: what is kept is a fresh, small PNG that shows all of it.
    const wide = Buffer.concat([await picture(page, 2000, 500, 'image/jpeg'), Buffer.from('<script>left over</script>')]);
    await replace(page, { name: 'wrong ending.png', mimeType: 'image/png', buffer: wide });
    await expect(mark(page).locator('img')).not.toHaveAttribute('src', first);
    const second = await logo(), kept = await context.request.get(origin + second), bytes = await kept.body();
    assert.equal(second.split('?')[0], first.split('?')[0], 'Emails that were already sent show the new one');
    assert.equal(kept.headers()['content-type'], 'image/png');
    assert.equal(kept.headers()['x-content-type-options'], 'nosniff');
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [512, 128]);
    assert.ok(!bytes.includes('left over'));

    // No picture: the reason is said, and the current logo stays.
    await replace(page, { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
    await expect(row(page).getByRole('alert')).toContainText('couldn’t be opened as a picture');
    assert.equal(await logo(), second);
    await page.reload();
    await loaded(mark(page).locator('img'));

    await fromMenu(page, 'Remove logo');
    await expect(row(page).getByRole('button', { name: 'Add logo' })).toBeFocused();
    await expect(mark(page)).toHaveAttribute('data-letter', letter);
    assert.equal(await logo(), null);
    assert.equal((await context.request.get(origin + second)).status(), 404);
  });

  await check('a failed save keeps the current logo and says so', async page => {
    await settings(page);
    await page.route('**' + path, route => route.fulfill({ status: 503, json: { error: 'The workspace is busy. Try again.' } }));
    await choose(page, 'Add logo', { name: 'logo.png', mimeType: 'image/png', buffer: await picture(page, 200, 200) });
    await expect(row(page).getByRole('alert')).toHaveText('The workspace is busy. Try again.');
    await expect(mark(page)).toHaveAttribute('data-letter', letter);
    await page.unroute('**' + path);
  });

  await check('only an Admin can change it, and only to a small picture', async page => {
    await settings(page);
    const good = { multipart: { file: { name: 'logo.png', mimeType: 'image/png', buffer: await picture(page, 300, 200) } } };
    const as = buffer => ({ multipart: { file: { name: 'logo.png', mimeType: 'image/png', buffer } } });
    for (const [options, status] of [[as(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), 400], [as(await picture(page, 700, 100)), 400], [as(Buffer.alloc(140 * 1024)), 413], [{ multipart: { other: 'text' } }, 400]]) assert.equal((await send(context, 'PUT', options)).status(), status);
    assert.equal((await send(member.context, 'PUT', good)).status(), 403);
    assert.equal(await logo(), null);
    assert.equal((await send(context, 'PUT', good)).status(), 200);
    assert.equal((await send(member.context, 'DELETE', { data: {} })).status(), 403);
    assert.equal((await context.request.fetch(origin + path, { method: 'DELETE', headers: { origin: 'https://elsewhere.example' }, data: {} })).status(), 403);
    assert.ok(await logo());
    for (const id of ['x', workspace.id]) assert.equal((await context.request.get(`${origin}/api/logo/${id}`)).status(), 404);
    // Sending it twice at the same moment leaves one.
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => send(context, 'PUT', good)))).map(answer => answer.status()), [200, 200, 200]);
    assert.equal((await db.query('SELECT count(*)::int n FROM workspace_logos')).rows[0].n, 1);
  });

  await check('a Member sees it in the menu, without a way to change it', async page => {
    await settings(page);
    await loaded(mark(page).locator('img'));
    await expect(page.getByText('Workspace name', { exact: true })).toBeVisible();
    await expect(row(page)).toHaveCount(0);
  }, { as: member.context });

  await check('an invited person sees whose workspace it is before they sign in', async page => {
    const { inviteUrl } = await api('/api/settings/invitations', 'POST', { email: `logo.${run}@example.test`, role: 'Member' }, 201);
    const { pathname, search } = new URL(inviteUrl), company = page.locator('[data-company]');
    const guest = await page.context().browser().newContext();
    try {
      const signedOut = await guest.newPage();
      await signedOut.goto(origin + pathname + search);
      await expect(signedOut.locator('[data-company]')).toContainText(workspace.name);
      await loaded(signedOut.locator('[data-company] img'));
    } finally { await guest.close(); }
    assert.equal((await send(context, 'DELETE', { data: {} })).status(), 200);
    await page.goto(origin + pathname + search);
    await expect(company.locator('[data-picture]')).toHaveText(letter);
  });

  await check('the setting fits a phone', async page => {
    await settings(page);
    await expect(row(page).getByRole('button', { name: 'Add logo' })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }, { viewport: { width: 375, height: 700 } });
} finally {
  await send(context, 'DELETE', { data: {} });
  await finish('Company logo passed: upload, replace, remove, refused files, roles, menu, invitation and phone.');
}
