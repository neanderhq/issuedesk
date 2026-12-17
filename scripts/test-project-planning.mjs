// Existing planning/view contracts must continue to work with native profile identity.
import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {mkdir} from 'node:fs/promises';import {join} from 'node:path';
import {request,chromium,expect} from '@playwright/test';import {Client} from 'pg';
import {DEMO_EMAIL} from '../.neander/seed.mjs';import {nativeLogin,nativeToken} from './testing/native-auth.mjs';
export async function testProjectPlanning(origin,{restart,evidence}={}){
 assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);assert.equal(process.env.DATABASE_URL,process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();const ctx=await request.newContext({extraHTTPHeaders:{origin,'x-forwarded-for':'203.0.113.156'}});const foreign=await request.newContext({extraHTTPHeaders:{origin,'x-forwarded-for':'203.0.113.157'}});const projects=[],issues=[],views=[];let foreignWorkspace,foreignId,browser;
 async function api(path,method='GET',data,status=200,c=ctx){const r=await c.fetch(origin+path,{method,...(data===undefined?{}:{data})});assert.equal(r.status(),status,await r.text());return r.json();}
 try{
  await nativeLogin(ctx,origin,{email:DEMO_EMAIL,password:process.env.DEMO_OWNER_PASSWORD});const me=await api('/api/me');
  let project=await api('/api/projects','POST',{name:'Fictional launch planning '+randomUUID().slice(0,8),leadUserId:me.user.id,startDate:'2026-12-01',targetDate:'2026-12-20'},201);projects.push(project.id);
  let milestone=await api('/api/milestones','POST',{projectId:project.id,name:'First useful release',targetDate:'2026-12-10'},201);
  project=await api('/api/projects/'+project.id,'PATCH',{version:project.version,name:project.name+' reviewed'});milestone=await api('/api/milestones/'+milestone.id,'PATCH',{version:milestone.version,name:'Validated release',targetDate:'2026-12-11'});
  await api('/api/milestones/'+milestone.id,'PATCH',{version:1,name:'Stale edit'},409);await api('/api/milestones/'+milestone.id,'PATCH',{version:milestone.version,targetDate:'2101-01-01'},400);
  const pastDueDate = '2000-01-01';
  const done=await api('/api/issues','POST',{title:'Fictional planning completed',description:'Native company planning search fixture',projectId:project.id,milestoneId:milestone.id,status:'Done',priority:'High',estimate:3,assigneeId:me.user.id,dueDate:pastDueDate},201);issues.push(done.id);const todo=await api('/api/issues','POST',{title:'Fictional planning remaining',projectId:project.id,milestoneId:milestone.id,status:'Backlog',estimate:2},201);issues.push(todo.id);
  const other=await api('/api/projects','POST',{name:'Separate fictional project'},201);projects.push(other.id);await api('/api/issues/'+todo.id,'PATCH',{version:todo.version,projectId:other.id,milestoneId:milestone.id},400);
  let loaded=await api('/api/projects/'+project.id);assert.deepEqual(loaded.progress,{totalIssues:2,doneIssues:1,totalPoints:5,donePoints:3});assert.deepEqual(loaded.milestones[0].progress,loaded.progress);assert.equal(loaded.leadUserId,me.user.id);
  assert.deepEqual((await api('/api/issues?projectId='+project.id+'&scope=backlog')).issues.map(i=>i.id),[todo.id]);assert.ok((await api('/api/issues?scope=mine')).issues.some(i=>i.id===done.id));
  let view=await api('/api/saved-views','POST',{name:'Fictional launch ready',filters:{projectId:project.id,status:'Done'},layout:'Board',shared:false},201);views.push(view.id);await api('/api/saved-views/'+view.id,'PATCH',{version:view.version,filters:{q:'x'.repeat(201)}},400);view=await api('/api/saved-views/'+view.id,'PATCH',{version:view.version,name:'Fictional launch remaining',filters:{projectId:project.id,status:'Backlog'},layout:'List',shared:true});await api('/api/saved-views/'+view.id,'PATCH',{version:1,name:'Stale name'},409);
  const comment=await api('/api/issues/'+todo.id+'/comments','POST',{body:'Fictional team planning note persists.',mentionedUserIds:[]},201);
  foreignWorkspace=randomUUID();foreignId=randomUUID();const foreignEmail='planning-foreign-'+randomUUID()+'@example.invalid';const password='Fictional-Planning-Foreign-20261201!';await nativeToken(origin,{email:foreignEmail,password},true);await db.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)',[foreignId,'Foreign Planning Member',foreignEmail]);await db.query('INSERT INTO workspaces (id,name) VALUES ($1,$2)',[foreignWorkspace,'Foreign fictional team']);await db.query("INSERT INTO memberships (workspace_id,user_id,role,active) VALUES ($1,$2,'Member',true)",[foreignWorkspace,foreignId]);await nativeLogin(foreign,origin,{email:foreignEmail,password});
  for(const path of ['/api/projects/'+project.id,'/api/milestones/'+milestone.id,'/api/saved-views/'+view.id,'/api/issues/'+todo.id+'/comments'])await api(path,'GET',undefined,404,foreign);
  await api('/api/milestones/'+milestone.id,'PATCH',{version:milestone.version,name:'Foreign edit'},404,foreign);
  if(restart)await restart();loaded=await api('/api/projects/'+project.id);assert.equal(loaded.name,project.name);assert.equal(loaded.milestones[0].name,'Validated release');assert.equal(loaded.milestones[0].targetDate,'2026-12-11');assert.equal((await api('/api/saved-views/'+view.id)).layout,'List');assert.equal((await api('/api/issues/'+todo.id+'/comments')).comments.find(c=>c.id===comment.id).body,comment.body);
  const filters=(await api('/api/saved-views/'+view.id)).filters;assert.deepEqual((await api('/api/issues?'+new URLSearchParams(filters))).issues.map(i=>i.id),[todo.id]);
  browser=await chromium.launch();const context=await browser.newContext({storageState:await ctx.storageState(),viewport:{width:1440,height:960}});const page=await context.newPage();await page.goto(origin+'/projects/'+project.id);await expect(page.locator('#edit-project-name')).toHaveValue(project.name);await expect(page.getByLabel('Milestone 1',{exact:true})).toHaveValue('Validated release');if(evidence){await mkdir(evidence,{recursive:true});await page.screenshot({path:join(evidence,'project-milestone-desktop.png'),fullPage:true});}
  await page.goto(origin+'/list');const search=page.getByLabel('Search issues',{exact:true});await search.fill('Native company planning search fixture');await expect(page.getByText(done.title,{exact:true})).toBeVisible();await expect(page.getByText(todo.title,{exact:true})).toHaveCount(0);await expect(page).toHaveURL(/q=/);await page.reload();await expect(page.getByText(done.title,{exact:true})).toBeVisible();await expect(page.getByText(todo.title,{exact:true})).toHaveCount(0);await page.getByLabel('Search issues',{exact:true}).focus();
  await page.keyboard.press('ControlOrMeta+k');const quick=page.getByRole('dialog',{name:'Quick actions',exact:true});await expect(quick).toBeVisible();await expect(quick.getByLabel('Search quick actions and records')).toBeFocused();await page.keyboard.press('Escape');await expect(quick).toHaveCount(0);await expect(page.getByLabel('Search issues',{exact:true})).toBeFocused();await expect(page.getByRole('heading',{name:'List',exact:true})).toHaveCount(1);
  await page.goto(origin+'/saved-views/'+view.id);await expect(page.getByText(todo.title,{exact:true})).toBeVisible();await page.setViewportSize({width:375,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(evidence)await page.screenshot({path:join(evidence,'saved-view-phone.png'),fullPage:true});
  const foreignProject = randomUUID();
  await db.query('INSERT INTO projects (id,workspace_id,name) VALUES ($1,$2,$3)', [foreignProject, foreignWorkspace, 'Foreign fictional project']);
  const issuePath = '/api/issues/' + todo.id;
  const current = await api(issuePath);
  await api(issuePath, 'PATCH', { version: current.version, secondaryProjectId: foreignProject }, 400);
  await api('/api/issues?projectId=' + foreignProject, 'GET', undefined, 400);
  await api('/api/issues?projectId=' + other.id, 'GET', undefined, 400, foreign);

  const issuePage = '/issue/' + encodeURIComponent(todo.identifier);
  const openIssue = () => page.getByRole('link', { name: new RegExp(todo.identifier + '.*' + todo.title) });
  const selectOption = async (label, option) => {
    await page.getByLabel(label, { exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(page.getByLabel(label, { exact: true })).toBeEnabled();
  };
  const dueFrom = '2040-04-01';
  const dueTo = '2040-04-30';
  const prefix = 'Fictional due range ' + randomUUID().slice(0, 8);
  const rangeIssues = [];
  for (const [label, fields] of [
    ['first day', { dueDate: dueFrom }],
    ['last day', { dueDate: dueTo }],
    ['before', { dueDate: '2040-03-31' }],
    ['after', { dueDate: '2040-05-01' }],
    ['undated', { dueDate: null }],
    ['wrong status', { status: 'Todo', dueDate: dueFrom }],
    ['wrong priority', { priority: 'Low', dueDate: dueTo }],
  ]) {
    const row = await api('/api/issues', 'POST', {
      title: prefix + ' ' + label, status: 'In Progress', priority: 'High', ...fields,
    }, 201);
    issues.push(row.id);
    rangeIssues.push(row);
  }
  const [firstDay, lastDay, before, after] = rangeIssues;
  const matching = [firstDay, lastDay];
  const range = { q: prefix, status: 'In Progress', priority: 'High', dueFrom, dueTo };
  for (const [filters, expected] of [
    [range, matching],
    [{ ...range, dueTo: '' }, [...matching, after]],
    [{ ...range, dueFrom: '' }, [before, ...matching]],
  ]) {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const result = await api('/api/issues?' + query);
    assert.deepEqual(result.issues.map(({ id }) => id).sort(), expected.map(({ id }) => id).sort());
  }
  await api('/api/issues?dueFrom=2040-02-30', 'GET', undefined, 400);
  await api('/api/issues?dueFrom=2040-05-01&dueTo=2040-04-30', 'GET', undefined, 400);
  await api('/api/saved-views', 'POST', {
    name: prefix, layout: 'List', shared: false, filters: { dueFrom: dueTo, dueTo: dueFrom },
  }, 400);

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin + '/list');
  await page.getByLabel('Search issues', { exact: true }).fill(prefix);
  await selectOption('Status', range.status);
  await selectOption('Priority', range.priority);
  await page.getByLabel('Due from', { exact: true }).fill(dueFrom);
  await page.getByLabel('Due through', { exact: true }).fill(dueTo);
  await page.reload();
  await expect(page.getByLabel('Due from', { exact: true })).toHaveValue(dueFrom);
  await expect(page.getByLabel('Due through', { exact: true })).toHaveValue(dueTo);
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  const viewDialog = page.getByRole('dialog');
  await viewDialog.getByLabel('Name', { exact: true }).fill(prefix);
  const createView = page.waitForResponse(response => new URL(response.url()).pathname === '/api/saved-views' && response.request().method() === 'POST');
  await viewDialog.getByRole('button', { name: 'Save view', exact: true }).click();
  const createdView = await createView;
  assert.equal(createdView.status(), 201);
  await expect(page).toHaveURL(new RegExp(origin + '/saved-views/[a-f0-9-]{36}$'));
  const dueViewUrl = page.url();
  const savedPath = '/api' + new URL(dueViewUrl).pathname;
  const dueView = await api(savedPath);
  views.push(dueView.id);
  assert.deepEqual(dueView.filters, range);
  assert.equal(dueView.layout, 'List');
  for (const layout of ['List', 'Board']) {
    await page.goto(dueViewUrl);
    if (layout === 'Board') await expect(page.getByRole('region', { name: 'Issue status columns' })).toBeVisible();
    else await expect(page.getByRole('heading', { name: 'Issues by status', exact: true })).toBeVisible();
    for (const row of matching) await expect(page.getByText(row.title, { exact: true })).toBeVisible();
    for (const row of rangeIssues.slice(2)) await expect(page.getByText(row.title, { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Due from', { exact: true })).toHaveValue(dueFrom);
    await expect(page.getByLabel('Due through', { exact: true })).toHaveValue(dueTo);
    if (layout === 'List') {
      await page.getByRole('button', { name: 'Manage view', exact: true }).click();
      await selectOption('Layout', 'Board');
      const updateView = page.waitForResponse(response => new URL(response.url()).pathname === '/api/saved-views/' + dueView.id && response.request().method() === 'PATCH');
      await viewDialog.getByRole('button', { name: 'Update view', exact: true }).click();
      assert.equal((await updateView).status(), 200);
    }
  }
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.reload();
  await expect(page.getByLabel('Due from', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Due through', { exact: true })).toHaveValue('');
  await expect(page.getByText(before.title, { exact: true })).toBeVisible();
  console.log('Saved due-date range passed in List and Board after reload, with inclusive bounds, exclusions and URL clearing.');

  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(origin + '/projects/' + project.id);
  await expect(openIssue()).toHaveAttribute('href', issuePage);
  await openIssue().click();
  await selectOption('Secondary project', other.name);
  await expect.poll(async () => (await api(issuePath)).secondaryProjectId).toBe(other.id);
  const secondaryPlan = await api('/api/projects/' + other.id);
  assert.deepEqual(secondaryPlan.progress, { totalIssues: 1, doneIssues: 0, totalPoints: 2, donePoints: 0 });
  assert.deepEqual(secondaryPlan.milestones, []);

  const customStatus = 'Ready for review';
  const defaultStatuses = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'];
  const secondaryStatuses = [...defaultStatuses, 'Ready for planning'];
  const statusPath = (id) => '/api/projects/' + id + '/board-statuses';
  await api(statusPath(other.id), 'PATCH', { version: secondaryPlan.version, statuses: secondaryStatuses });
  await api(statusPath(project.id), 'PATCH', { version: project.version, statuses: [...defaultStatuses, customStatus] }, 403, foreign);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin + '/projects/' + project.id);
  await page.getByRole('link', { name: 'Open project board' }).click();
  const columns = page.getByRole('region', { name: 'Issue status columns' });
  const columnHeadings = columns.getByRole('heading', { level: 2 });
  await expect(columnHeadings).toHaveText(defaultStatuses);
  await page.getByText('Configure board statuses', { exact: true }).click();
  await page.getByLabel('Status name').fill(customStatus);
  await page.getByRole('button', { name: 'Add status' }).click();
  await expect(columnHeadings).toHaveText([...defaultStatuses, customStatus]);
  await page.getByRole('button', { name: 'Move Ready for review earlier' }).click();
  const reordered = ['Backlog', 'Todo', 'In Progress', 'In Review', customStatus, 'Done'];
  await expect(columnHeadings).toHaveText(reordered);
  await page.getByRole('button', { name: 'More actions for ' + done.identifier, exact: true }).click();
  await page.getByLabel('Move ' + done.identifier + ' to status').click();
  await page.getByRole('option', { name: customStatus, exact: true }).click();
  await page.getByRole('button', { name: 'Bottom', exact: true }).click();
  const readyColumn = columns.getByRole('region', { name: /^Ready for review:/ });
  await expect(readyColumn.getByRole('link', { name: done.title })).toBeVisible();
  await expect.poll(async () => {
    const search = new URLSearchParams({ projectId: project.id, projectBoard: 'true', status: customStatus, dueFrom: pastDueDate, dueTo: pastDueDate });
    return (await api('/api/issues?' + search)).issues.map((issue) => issue.id);
  }).toEqual([done.id]);
  await selectOption('Status', customStatus);
  await expect(page).toHaveURL(/status=Ready\+for\+review/);
  await page.reload();
  await expect(columnHeadings).toHaveText(reordered);
  await expect(readyColumn.getByRole('link', { name: done.title })).toBeVisible();
  const completedDueDate = readyColumn.locator(`time[datetime="${pastDueDate}"]`);
  await expect(completedDueDate).toBeVisible();
  await expect(completedDueDate).toHaveClass(/\btext-muted-foreground\b/);
  await expect(columns.getByRole('link', { name: todo.title })).toHaveCount(0);
  const currentForMove = await api(issuePath);
  await api(issuePath + '/position', 'PATCH', { projectId: other.id, status: customStatus, placement: 'bottom', version: currentForMove.version }, 400);
  await page.goto(origin + '/board?projectId=' + other.id);
  await expect(columnHeadings).toHaveText(secondaryStatuses);
  await expect(columns.getByRole('region', { name: /^Backlog:/ }).getByRole('link', { name: todo.title })).toBeVisible();

  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(origin + '/projects/' + other.id);
  await expect(openIssue()).toHaveAttribute('href', issuePage);
  await openIssue().click();
  await selectOption('Status', 'In Progress');
  const sharedNote = 'Fictional update from the secondary plan.';
  await page.getByLabel('Write a comment').fill(sharedNote);
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByText(sharedNote, { exact: true })).toBeVisible();
  for (const plan of [project, other]) {
    await page.goto(origin + '/projects/' + plan.id);
    await page.reload();
    await expect(openIssue()).toHaveAttribute('href', issuePage);
    await expect(openIssue()).toContainText('In Progress');
    await openIssue().click();
    await expect(page.getByText(sharedNote, { exact: true })).toBeVisible();
    await expect(page.getByText('updated status', { exact: false })).toBeVisible();
  }
  await selectOption('Secondary project', 'No secondary project');
  await expect.poll(async () => (await api(issuePath)).secondaryProjectId).toBeNull();
  await page.goto(origin + '/projects/' + other.id);
  await expect(page.getByText('No issues in this project.')).toBeVisible();
  await page.goto(origin + '/projects/' + project.id);
  await expect(openIssue()).toHaveAttribute('href', issuePage);
  const retained = await api(issuePath);
  assert.equal(retained.projectId, project.id);
  assert.equal(retained.milestoneId, milestone.id);

  await api(issuePath, 'PATCH', { version: retained.version, secondaryProjectId: project.id.toUpperCase() }, 400);
  const linkedForPatch = await api(issuePath, 'PATCH', { version: retained.version, secondaryProjectId: other.id });
  const uppercaseTarget = other.id.toUpperCase();
  await api(issuePath, 'PATCH', { version: linkedForPatch.version, projectId: uppercaseTarget }, 400);
  const patched = await api(issuePath, 'PATCH', {
    version: linkedForPatch.version, projectId: uppercaseTarget, milestoneId: null,
  });
  assert.equal(patched.id, todo.id);
  assert.equal(patched.projectId, other.id);
  assert.equal(patched.secondaryProjectId, null);
  assert.equal(patched.milestoneId, null);

  const bulkIssuePath = '/api/issues/' + done.id;
  const beforeBulk = await api(bulkIssuePath);
  const linkedForBulk = await api(bulkIssuePath, 'PATCH', { version: beforeBulk.version, secondaryProjectId: other.id });
  const bulkProject = (projectId) => api('/api/issues/bulk', 'POST', {
    issues: [{ id: done.id, version: linkedForBulk.version }],
    action: { type: 'project', value: projectId },
  });
  const unchanged = await bulkProject(project.id.toUpperCase());
  assert.equal(unchanged.updatedCount, 0);
  assert.equal(unchanged.issues[0].milestoneId, milestone.id);
  const promoted = await bulkProject(uppercaseTarget);
  assert.equal(promoted.updatedCount, 1);
  const bulkUpdated = await api(bulkIssuePath);
  assert.equal(bulkUpdated.projectId, other.id);
  assert.equal(bulkUpdated.secondaryProjectId, null);
  assert.equal(bulkUpdated.milestoneId, null);

  await api(bulkIssuePath, 'PATCH', { version: bulkUpdated.version, projectId: project.id, milestoneId: milestone.id });

  const sharedDelivery = await api(bulkIssuePath);
  await api(bulkIssuePath, 'PATCH', { version: sharedDelivery.version, secondaryProjectId: other.id });
  const followThrough = await api('/api/issues', 'POST', {
    title: 'Fictional delivery follow-through', status: 'Todo', projectId: other.id, assigneeId: me.user.id,
  }, 201);
  issues.push(followThrough.id);

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin + '/list');
  const saveDashboard = async (name, configure) => {
    await page.getByRole('button', { name: 'Save view', exact: true }).click();
    await viewDialog.getByLabel('Name', { exact: true }).fill(name);
    if (configure) await configure();
    const created = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/saved-views' && response.request().method() === 'POST');
    await viewDialog.getByRole('button', { name: 'Save view', exact: true }).click();
    const response = await created;
    assert.equal(response.status(), 201);
    const dashboard = await response.json();
    views.push(dashboard.id);
    await expect(page).toHaveURL(origin + '/saved-views/' + dashboard.id);
    return dashboard;
  };
  const leadership = await saveDashboard('Fictional leadership', async () => {
    await selectOption('Layout', 'Status rollup');
    await viewDialog.getByRole('checkbox', { name: project.name, exact: true }).check();
    await viewDialog.getByRole('checkbox', { name: other.name, exact: true }).check();
    await expect(viewDialog.getByRole('checkbox', { name: 'Foreign fictional project', exact: true })).toHaveCount(0);
    await viewDialog.getByLabel('Privacy', { exact: true }).click();
    await page.getByRole('option', { name: 'Shared with workspace', exact: true }).click();
  });
  const leadershipPath = '/api/saved-views/' + leadership.id;
  const scopedProjects = page.getByRole('list', { name: 'Projects in this rollup' });
  await expect(scopedProjects.getByText(project.name, { exact: true })).toBeVisible();
  await expect(scopedProjects.getByText(other.name, { exact: true })).toBeVisible();
  const total = page.locator('dl > div').filter({ has: page.getByText('Total issues', { exact: true }) }).locator('dd');
  await expect(total).toHaveText('3');
  const baseline = await api(leadershipPath);
  assert.deepEqual(baseline.filters.rollupProjectIds.toSorted(), [project.id, other.id].sort());
  assert.deepEqual(baseline.rollup.byStatus.filter(({ count }) => count), [
    { status: 'Todo', count: 1 }, { status: 'In Progress', count: 1 }, { status: 'Done', count: 1 },
  ]);
  await api(leadershipPath, 'GET', undefined, 404, foreign);
  await api(leadershipPath, 'PATCH', { version: leadership.version, filters: { rollupProjectIds: [project.id, foreignProject] } }, 400);

  await page.goto(origin + '/my-issues');
  const delivery = await saveDashboard('Fictional assigned delivery');
  const deliveryPath = '/api/saved-views/' + delivery.id;
  assert.deepEqual(delivery.filters, { assigneeId: me.user.id });
  await expect(page.getByText(done.title, { exact: true })).toBeVisible();
  await expect(page.getByText(followThrough.title, { exact: true })).toBeVisible();
  await expect(page.getByText(todo.title, { exact: true })).toHaveCount(0);
  await selectOption('Project', project.name);
  await page.getByRole('button', { name: 'Manage view', exact: true }).click();
  const updatedDelivery = page.waitForResponse(response =>
    new URL(response.url()).pathname === deliveryPath && response.request().method() === 'PATCH');
  await viewDialog.getByRole('button', { name: 'Update view', exact: true }).click();
  assert.equal((await updatedDelivery).status(), 200);
  await page.goto(origin + '/saved-views/' + delivery.id);
  await page.reload();
  assert.deepEqual((await api(deliveryPath)).filters, { assigneeId: me.user.id, projectId: project.id });
  await expect(page.getByText(done.title, { exact: true })).toBeVisible();
  await expect(page.getByText(followThrough.title, { exact: true })).toHaveCount(0);
  await page.goto(origin + '/saved-views/' + leadership.id);
  await page.reload();
  await expect(total).toHaveText('3');
  assert.deepEqual(await api(leadershipPath), baseline);
  console.log('Saved leadership and delivery scopes remained independent after browser reload, with deduplicated totals and workspace visibility.');

  await api('/api/milestones/'+milestone.id,'DELETE',{version:milestone.version});assert.equal((await api('/api/issues/'+done.id)).milestoneId,null);await api('/api/saved-views/'+view.id,'DELETE',{version:view.version});await api('/api/saved-views/'+view.id,'GET',undefined,404);
  console.log('Planning/view regression passed: native profile lead/assignee, project/milestone edit/progress/reload, invalid/stale/cross-project/tenant checks, saved-view filters/update/delete, comments/restart, issue search and keyboard overlay.');
 }finally{if(browser)await browser.close();for(const id of views)await db.query('DELETE FROM saved_views WHERE id=$1',[id]);for(const id of issues)await db.query('DELETE FROM issues WHERE id=$1',[id]);for(const id of projects)await db.query('DELETE FROM projects WHERE id=$1',[id]);if(foreignWorkspace)await db.query('DELETE FROM workspaces WHERE id=$1',[foreignWorkspace]);if(foreignId)await db.query('DELETE FROM "user" WHERE id=$1',[foreignId]);await db.end();await ctx.dispose();await foreign.dispose();}
}
