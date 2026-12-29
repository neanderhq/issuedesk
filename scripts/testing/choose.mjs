/** Picks an option in one of the app's own menus: `scope` is a page, a dialog or a row. */
export async function choose(scope, label, option) {
  const page = scope.page?.() ?? scope;
  const field = typeof label === 'string' ? scope.getByRole('combobox', { name: label, exact: true }) : label;
  // A press takes a moment, as a person's does: the menu ignores the release that opened it.
  await field.click({ delay: 40 });
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** The filter called `label`, which takes several values. Its name also says what it shows, such as "Status: 2 statuses". */
export const filterBy = (scope, label) => scope.getByRole('button', { name: new RegExp(`^${label}: `) });

/** Ticks or unticks values of a filter, and closes its list. */
export async function tick(scope, label, ...options) {
  const page = scope.page?.() ?? scope;
  await filterBy(scope, label).click({ delay: 40 });
  for (const option of options) await page.getByRole('menuitemcheckbox', { name: option, exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });
}

/** Opens a record's "More actions" menu and presses an entry. */
export async function act(page, name, entry) {
  await page.getByRole('button', { name: `More actions for ${name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: entry, exact: true }).click();
}
