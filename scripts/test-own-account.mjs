// Your account: the own name and picture, who sees them, what is refused, and the line that says where emails come from.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, context, person, check, finish } = await openChecks();
const path = '/api/account/picture';
const account = page => page.goto(origin + '/account');
const row = (page, name) => page.getByRole('group', { name, exact: true });
const mine = page => page.getByRole('button', { name: /^User menu for/ });
const loaded = image => expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth)).toBeGreaterThan(0);
const draw = async (page, width, height, type) => Buffer.from(await page.evaluate(([width, height, type]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), ink = canvas.getContext('2d');
  ink.fillStyle = '#b45309'; ink.beginPath(); ink.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, 7); ink.fill();
  return canvas.toDataURL(type).split(',')[1];
}, [width, height, type]), 'base64');
const choose = async (page, button, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), row(page, 'Picture').getByRole('button', { name: button, exact: true }).click()]);
  await chooser.setFiles(file);
};
const fromMenu = async (page, entry) => { await row(page, 'Picture').getByRole('button', { name: 'Change picture', exact: true }).click(); await page.getByRole('menuitem', { name: entry, exact: true }).click(); };
const replace = async (page, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), fromMenu(page, 'Choose another')]);
  await chooser.setFiles(file);
};
const send = (as, url, method, options) => as.request.fetch(origin + url, { method, headers: { origin }, ...options });
const me = async as => (await as.request.get(origin + '/api/me')).json();

const { user } = await me(context);
const sam = await person('Sam Account');
const { user: { id: samId } } = await me(sam.context);
try {
  await check('a person adds, replaces and removes their picture, and the others see it', async page => {
    await account(page);
    await expect(row(page, 'Picture').getByRole('button')).toHaveCount(1);
    await expect(row(page, 'Picture').locator('[data-avatar]')).toHaveText('SA');
    // See-through and wide: it is cut to a square and gets a white ground.
    await choose(page, 'Add picture', { name: 'me.png', mimeType: 'image/png', buffer: await draw(page, 900, 600, 'image/png') });
    await expect(row(page, 'Picture').getByRole('status')).toHaveText('Picture saved.');
    await expect(row(page, 'Picture').getByRole('button', { name: 'Change picture' })).toBeFocused();
    const first = (await me(sam.context)).pictures[samId];
    for (const image of [mine(page).locator('img'), row(page, 'Picture').locator('[data-picture] img')]) { await expect(image).toHaveAttribute('src', first); await loaded(image); }
    const { width, height, corner } = await row(page, 'Picture').locator('[data-picture] img').evaluate(async image => {
      const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight }), ink = canvas.getContext('2d');
      ink.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height, corner: ink.getImageData(2, 2, 1, 1).data[0] };
    });
    assert.equal(width, height);
    assert.ok(corner > 245, 'White behind a see-through picture');
    const kept = await context.request.get(origin + first);
    assert.equal(kept.headers()['content-type'], 'image/jpeg');
    assert.equal(kept.headers()['x-content-type-options'], 'nosniff');
    assert.match(kept.headers()['cache-control'], /^private/);

    await replace(page, { name: 'new.jpg', mimeType: 'image/jpeg', buffer: await draw(page, 300, 300, 'image/jpeg') });
    await expect(mine(page).locator('img')).not.toHaveAttribute('src', first);
    const colleague = await context.newPage();
    await colleague.goto(origin + '/settings/members');
    await loaded(colleague.getByRole('row', { name: new RegExp(run) }).locator('[data-avatar] img'));
    await colleague.close();

    await fromMenu(page, 'Remove picture');
    await expect(row(page, 'Picture').getByRole('button', { name: 'Add picture' })).toBeFocused();
    await expect(mine(page).locator('img')).toHaveCount(0);
    assert.equal((await context.request.get(origin + first)).status(), 404);
  }, { as: sam.context });

  await check('the picture is pressed by keyboard and by touch, and says what it does', async desk => {
    const phone = await desk.context().browser().newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, storageState: await desk.context().storageState() });
    const page = await phone.newPage();
    await account(page);
    const button = row(page, 'Picture').getByRole('button', { name: 'Add picture', exact: true });
    const badge = button.locator('[data-picture-badge]');
    await expect(badge).toBeVisible();
    const { width, height } = await button.evaluate(element => { const { width, height } = getComputedStyle(element, '::after'); return { width: parseFloat(width), height: parseFloat(height) }; });
    assert.ok(width >= 44 && height >= 44, `A finger gets ${width} × ${height}`);
    for (const press of [() => button.press('Enter'), () => button.press('Space'), () => button.tap()]) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press()]);
      assert.equal(chooser.isMultiple(), false);
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.tap()]);
    await chooser.setFiles({ name: 'me.png', mimeType: 'image/png', buffer: await draw(page, 400, 400, 'image/png') });
    await expect(row(page, 'Picture').getByRole('status')).toHaveText('Picture saved.');
    await row(page, 'Picture').getByRole('button', { name: 'Change picture' }).press('Enter');
    await expect(page.getByRole('menuitem')).toHaveText(['Choose another', 'Remove picture']);
    await page.keyboard.press('Escape');
    await expect(row(page, 'Picture').getByRole('button', { name: 'Change picture' })).toBeFocused();
    await fromMenu(page, 'Remove picture');
    await expect(button).toBeFocused();
    await phone.close();
  }, { as: sam.context });

  await check('a person changes their own name, and only a real one is saved', async page => {
    await account(page);
    await row(page, 'Name').getByRole('button', { name: 'Edit name' }).click();
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toBeFocused();
    await field.fill('   ');
    await field.press('Enter');
    await expect(row(page, 'Name').getByRole('alert')).toHaveText('Enter a name.');
    await field.fill('Samira Account');
    await field.press('Enter');
    await expect(mine(page)).toContainText('Samira Account');
    await expect(row(page, 'Name').getByRole('button', { name: 'Edit name' })).toBeFocused();
    await page.reload();
    await expect(row(page, 'Name')).toContainText('Samira Account');
    await row(page, 'Name').getByRole('button', { name: 'Edit name' }).click();
    await field.fill('Not this');
    await field.press('Escape');
    await expect(row(page, 'Name')).toContainText('Samira Account');
    for (const name of ['', ' ', 'x'.repeat(101), 'Two\nlines']) assert.equal((await send(sam.context, '/api/account', 'PATCH', { data: { name } })).status(), 400);
    assert.equal((await send(sam.context, '/api/account', 'PATCH', { data: { name: 'Sam', role: 'Admin' } })).status(), 400);
    assert.equal((await me(sam.context)).role, 'Member');
  }, { as: sam.context });

  await check('refused pictures, strangers and other sites change nothing', async page => {
    await account(page);
    const as = (buffer, name = 'picture.jpg') => ({ multipart: { file: { name, mimeType: 'image/jpeg', buffer } } });
    const good = as(await draw(page, 200, 200, 'image/jpeg'));
    for (const [options, status] of [[as(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), 400], [as(await draw(page, 200, 200, 'image/png')), 400], [as(await draw(page, 700, 100, 'image/jpeg')), 400], [as(Buffer.alloc(140 * 1024)), 413], [{ multipart: { other: 'text' } }, 400]])
      assert.equal((await send(context, path, 'PUT', options)).status(), status);
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => send(context, path, 'PUT', good)))).map(answer => answer.status()), [200, 200, 200]);
    const address = (await me(context)).pictures[user.id];
    const guest = await page.context().browser().newContext();
    try {
      assert.equal((await guest.request.get(origin + address)).status(), 401);
      assert.equal((await send(guest, path, 'PUT', good)).status(), 401);
      assert.equal((await send(guest, '/api/account', 'PATCH', { data: { name: 'Nobody' } })).status(), 401);
    } finally { await guest.close(); }
    assert.equal((await context.request.fetch(origin + path, { method: 'DELETE', headers: { origin: 'https://elsewhere.example' }, data: {} })).status(), 403);
    assert.equal((await me(context)).pictures[user.id], address);
    for (const id of ['x', samId]) assert.equal((await context.request.get(`${origin}/api/pictures/${id}`)).status(), 404);
    assert.equal((await send(context, path, 'DELETE', { data: {} })).status(), 200);
    assert.equal((await me(context)).pictures[user.id], undefined);
  });

  await check('an Admin sees whether email works, a Member does not need to', async page => {
    const { emailFrom } = await api('/api/settings/workspace');
    await page.goto(origin + '/settings/workspace');
    await expect(row(page, 'Sending')).toContainText(emailFrom ? 'On' : 'Not set up');
    if (emailFrom) await expect(row(page, 'Sent from')).toContainText(emailFrom);
    else await expect(row(page, 'Sent from')).toHaveCount(0);
    assert.equal('emailFrom' in await (await sam.context.request.get(origin + '/api/settings/workspace')).json(), false);
  });

  await check('your account fits a phone', async page => {
    await account(page);
    await expect(row(page, 'Name').getByRole('button', { name: 'Edit name' })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const { width, height } = await row(page, 'Name').getByRole('button', { name: 'Edit name' }).boundingBox();
    assert.ok(width >= 44 && height >= 44);
  }, { viewport: { width: 375, height: 700 } });
} finally {
  await db.query('DELETE FROM user_pictures WHERE user_id=ANY($1::text[])', [[user.id, samId]]);
  await finish('Own account passed: name, picture, roles, refused files, sender address and phone.');
}
