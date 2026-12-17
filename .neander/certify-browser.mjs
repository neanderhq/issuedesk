import assert from 'node:assert/strict';

export async function verifyIssuePlanning(page, check, fixture) {
  const { primary, secondary, title, customStatus, orderedStatuses, savedViews, filterIssues, filters } = fixture;
  const columns = page.getByRole('region', { name: 'Issue status columns' });
  const card = page.getByText(title, { exact: true });
  const orderedColumns = async () => (await columns.locator('section[aria-label]').evaluateAll(sections =>
    sections.map(section => section.getAttribute('aria-label').replace(/: \d+ issues$/, ''))));
  const requireColumn = (status) => columns.getByRole('region', { name: new RegExp(`^${status}:`) });

  await page.goto(`/board?projectId=${primary.id}`);
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-board-order', (await orderedColumns()).join() === orderedStatuses.join());
  await page.getByLabel('Status', { exact: true }).click();
  await page.getByRole('option', { name: customStatus, exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('status') === customStatus);
  await page.reload();
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-status-filter-after-reload', await card.count() === 1 &&
    (await page.getByLabel('Status', { exact: true }).textContent()).trim() === customStatus);

  await page.goto(`/board?projectId=${secondary.id}`);
  await requireColumn('Done').getByText(title, { exact: true }).waitFor();
  check('second-project-keeps-its-board', (await orderedColumns()).join() === orderedStatuses.filter(status => status !== customStatus).join());

  for (const view of savedViews) {
    const layout = view.layout.toLowerCase();
    await page.goto(`/saved-views/${view.id}`);
    await page.getByText(filterIssues[0].title, { exact: true }).waitFor();
    await page.reload();
    await page.getByText(filterIssues[1].title, { exact: true }).waitFor();
    const matches = await Promise.all(filterIssues.map(issue => page.getByText(issue.title, { exact: true }).count()));
    const expectedDates = await page.getByLabel('Due from', { exact: true }).inputValue() === filters.dueFrom &&
      await page.getByLabel('Due through', { exact: true }).inputValue() === filters.dueTo;
    assert.ok(filterIssues.length > 2, 'The saved view requires both matching and excluded fixtures');
    check(`saved-${layout}-date-filter-after-reload`, expectedDates && matches.every((count, index) => count === (index < 2 ? 1 : 0)));
  }
}

export async function verifyProjectIssueFields(page, check, { project, field, issue, fieldIssue }) {
  const [retired, active] = field.options;
  const filter = page.getByLabel('Filter by project field', { exact: true });
  const firstIssue = page.getByText(issue.title, { exact: true });
  const secondIssue = page.getByText(fieldIssue.title, { exact: true });
  await page.goto(`/projects/${project.id}`);
  await filter.selectOption(active.id);
  await page.waitForURL(url => url.searchParams.get('fieldOptionId') === active.id);
  await page.reload();
  await firstIssue.waitFor();
  check('project-field-filter-after-reload', await filter.inputValue() === active.id && await secondIssue.count() === 0);

  await filter.selectOption(retired.id);
  await secondIssue.waitFor();
  check('retired-field-value-remains-filterable', await firstIssue.count() === 0);
  await secondIssue.click();
  const selection = page.getByLabel(field.name, { exact: true });
  await selection.waitFor();
  await page.reload();
  await selection.waitFor();
  check('retired-field-selection-persists-after-reload', await selection.inputValue() === retired.id &&
    await selection.locator('option:checked').isDisabled());
}
