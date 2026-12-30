// Built runtime verification on a caller-owned disposable database. No deployment action.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';import {once} from 'node:events';import {promisify} from 'node:util';
import {mkdtemp,writeFile,open,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {randomUUID} from 'node:crypto';import {setTimeout as delay} from 'node:timers/promises';
import {Client} from 'pg';import {request,chromium,expect} from '@playwright/test';
import {connect,createServer} from 'node:net';
import {seed,DEMO_EMAIL,DEMO_OWNER_ID,WORKSPACE_ID} from '../.neander/seed.mjs';
import {startAuthEmulator,nativeLogin,nativeToken,verificationCode} from './testing/native-auth.mjs';
import {testHistoricalMigration} from './test-historical-migration.mjs';
import {testProjectPlanning} from './test-project-planning.mjs';
import {testNativeIdentity,testBootstrapRace} from './test-native-identity.mjs';import {testFirstUse} from './test-first-use.mjs';import {testWaitingInvitation} from './test-waiting-invitation.mjs';
import {startAccountMailFixture} from './testing/account-mail-fixture.mjs';
import {act} from './testing/choose.mjs';import {testInvitationMail} from './test-invitation-mail.mjs';import {testNoticeMail} from './test-notice-mail.mjs';
import {testAccountMailRuntime,testPreviewAccountMailRuntime} from './test-account-mail-runtime.mjs';
import {startGitHubFixture} from './testing/github-provider-fixture.mjs';import {testGitHubWorkflows} from './testing/github-workflows.mjs';import {testGitHubBrowser} from './testing/github-browser.mjs';import {testFeaturePersistence} from './testing/feature-persistence.mjs';import {testFeatureWorkflows} from './test-feature-workflows.mjs';
const exec=promisify(execFile);const databaseUrl=process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
assert.ok(databaseUrl);assert.equal(process.env.DATABASE_URL,databaseUrl);
const origin=new URL(process.env.ISSUEDESK_APP_URL || process.env.NEANDER_TEMPLATE_TEST_ORIGIN);assert.equal(origin.protocol,'http:');assert.ok(['127.0.0.1','localhost'].includes(origin.hostname));
const native=process.env.ISSUEDESK_TEST_RUNTIME==='native';const image=process.env.NEANDER_TEMPLATE_IMAGE;assert.ok(native||image,'Supply the built Docker image (or explicit local native verification mode)');
const previewMailOnly=process.env.ISSUEDESK_TEST_PREVIEW_MAIL_ONLY==='1';
const password=process.env.DEMO_OWNER_PASSWORD||'Fictional-IssueDesk-Verification-20261201!';const name='issuedesk-check-'+randomUUID().slice(0,10);const directory=await mkdtemp(join(tmpdir(),'issuedesk-runtime-'));const bundle=join(directory,'neander_environment');const evidence=process.env.ISSUEDESK_FEATURE_EVIDENCE||join(directory,'evidence');
if(!previewMailOnly)await testHistoricalMigration();
const emulator=await startAuthEmulator();Object.assign(process.env,emulator.environment,{ISSUEDESK_APP_URL:origin.origin,DEMO_OWNER_PASSWORD:password});
const mail=await startAccountMailFixture(emulator);
// The release check gives every generated secret a random value. The checks call the jobs route with the one the app runs with.
process.env.ISSUEDESK_MAIL_SECRET=mail.environment.ISSUEDESK_MAIL_SECRET;
const github=await startGitHubFixture();const db=new Client({connectionString:databaseUrl});await db.connect();let child;let configured=false;let identityConfigured=true;
const runtimeDb=new URL(databaseUrl);if(!native&&process.platform==='darwin'&&['127.0.0.1','localhost'].includes(runtimeDb.hostname))runtimeDb.hostname='host.docker.internal';
async function start(withGitHub=false,withIdentity=true,withPreviewMail=false,withMail=true){
 configured=withGitHub;identityConfigured=withIdentity;const env={DATABASE_URL:runtimeDb.href,NEANDER_TEMPLATE_TEST_DATABASE_URL:runtimeDb.href,ISSUEDESK_APP_URL:origin.origin,...(withIdentity?emulator.environment:{}),...(withMail?mail.environment:{}),ISSUEDESK_TEST_SEED:'fictional'};
 if(!native&&process.platform==='darwin'){env.NEANDER_AUTH_ACCOUNT_LINK_URL=`http://host.docker.internal:${mail.port}/cloud/auth/account-link`;env.ISSUEDESK_TEST_SES_URL=env.AWS_ENDPOINT_URL_SCHEDULER=`http://host.docker.internal:${mail.port}`;}
 if(withIdentity&&!native&&process.platform==='darwin')env.FIREBASE_AUTH_EMULATOR_HOST='host.docker.internal:'+new URL(emulator.origin).port;
 if(withGitHub)Object.assign(env,github.env,{ISSUEDESK_TEST_GITHUB_ORIGIN:!native&&process.platform==='darwin'?`http://host.docker.internal:${github.port}`:github.origin,NODE_OPTIONS:'--import='+(!native?'/tmp/issuedesk-github-fetch-transport.mjs':resolve('scripts/testing/github-fetch-transport.mjs'))});
 const previewMount=[];
 if(withPreviewMail){
  const helper=join(directory,'preview-account-link.cjs');
  const mountPath='/run/secrets/preview-account-link.cjs';
  await writeFile(helper, `exports.requestPreviewAccountLink = async (purpose, email) => {
    const response = await fetch(${JSON.stringify(env.NEANDER_AUTH_ACCOUNT_LINK_URL)}, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose, email }),
    });
    if (!response.ok) throw new Error('Preview account-link fixture rejected the request');
    const result = await response.json();
    return result.status === 'no_action' ? null : result.code;
  };`, {mode:0o644});
  delete env.NEANDER_AUTH_ACCOUNT_LINK_URL;
  env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER=native?helper:mountPath;
  if(!native)previewMount.push('--mount',`type=bind,src=${helper},dst=${mountPath},readonly`);
 }
 if(native){const log=await open(join(directory,withPreviewMail?'preview-mail.log':withGitHub?'configured.log':'unconfigured.log'),'a');const inherited={...process.env,...env,PORT:origin.port,HOSTNAME:'127.0.0.1',NODE_ENV:'production'};for(const key of Object.keys(github.env))if(!withGitHub)delete inherited[key];if(!withIdentity)for(const key of Object.keys(emulator.environment))delete inherited[key];if(!withGitHub){delete inherited.NODE_OPTIONS;delete inherited.ISSUEDESK_TEST_GITHUB_ORIGIN;}if(withPreviewMail){delete inherited.NEANDER_AUTH_ACCOUNT_LINK_URL;delete inherited.NEANDER_AUTH_CREDENTIAL_MODE;}child=spawn(process.execPath,['.next/standalone/server.js'],{env:inherited,stdio:['ignore',log.fd,log.fd]});await log.close();}
 else{await writeFile(bundle,Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',{mode:0o644});const network=process.platform==='linux'?['--network','host','--env','PORT='+origin.port]:['--publish',`127.0.0.1:${origin.port}:8080`];await exec('docker',['run','--detach','--name',name,'--mount',`type=bind,src=${bundle},dst=/run/secrets/neander_environment,readonly`,...previewMount,...(withGitHub?['--mount',`type=bind,src=${resolve('scripts/testing/github-fetch-transport.mjs')},dst=/tmp/issuedesk-github-fetch-transport.mjs,readonly`]:[]),...network,image],{timeout:60000});}
 for(let i=0;i<120;i++){if(child&&child.exitCode!==null)throw new Error('Built runtime exited; inspect '+directory);try{if((await fetch(origin.origin+'/api/health')).ok)return;}catch{}await delay(300);}throw new Error('Built runtime did not become healthy');
}
async function stop(){if(native&&child){const done=once(child,'exit');child.kill('SIGTERM');await done;child=undefined;}else if(!native)await exec('docker',['rm','--force',name],{timeout:30000}).catch(()=>{});}
async function restart(){const wasConfigured=configured;const hadIdentity=identityConfigured;await stop();await start(wasConfigured,hadIdentity);}
async function testColdBootstrap(){
 const target=new URL(databaseUrl);
 if(!['127.0.0.1','localhost'].includes(target.hostname)){
  await restart();
  return testBootstrapRace(origin.origin);
 }
 const sockets=new Set();
 const proxy=createServer(client=>{
  sockets.add(client);
  client.once('close',()=>sockets.delete(client));
  client.on('error',()=>client.destroy());
  const ready=setTimeout(()=>{
   const upstream=connect(Number(target.port||5432),target.hostname);
   upstream.on('error',()=>client.destroy());
   client.once('close',()=>upstream.destroy());
   client.pipe(upstream).pipe(client);
  },350);
  client.once('close',()=>clearTimeout(ready));
 });
 await once(proxy.listen(0,'127.0.0.1'),'listening');
 const previous=runtimeDb.port;
 await stop();
 runtimeDb.port=String(proxy.address().port);
 try {await start();await testBootstrapRace(origin.origin);}
 finally {
  await stop();
  runtimeDb.port=previous;
  for(const socket of sockets)socket.destroy();
  await new Promise(resolve=>proxy.close(resolve));
 }
 await start();
}
async function command(args,extra={},timeout=180000){const result=await exec(process.execPath,args,{env:{...process.env,...extra},timeout,maxBuffer:4*1024*1024});console.log(result.stdout.trim());return result;}
async function verifyProduction(){
 await start(false,false);
 const productionCsp=(await fetch(origin.origin+'/login')).headers.get('content-security-policy');
 assert.match(productionCsp,/script-src 'self' 'unsafe-inline';/);assert.ok(!productionCsp.includes("'unsafe-eval'"),'Built company runtime must not enable development eval');
 assert.match(productionCsp,/frame-ancestors 'none'/);
 assert.equal((await fetch(origin.origin+'/api/auth/managed')).status,503);assert.equal((await fetch(origin.origin+'/api/issues')).status,401);await stop();
 await start();const smoke=await exec('python3',['scripts/smoke.py',origin.origin]);console.log(smoke.stdout.trim());
 await exec('pnpm',['exec','playwright','install',...(process.platform==='linux'?['--with-deps']:[]),'chromium'],{timeout:180000,maxBuffer:4*1024*1024});
 await testAccountMailRuntime(origin.origin,{emulator,mail,restart,evidence:join(evidence,'email')});
 await testNativeIdentity(origin.origin,emulator,restart);
 await testColdBootstrap();
 // Production seed does not preclaim the normal company entry point.
 delete process.env.ISSUEDESK_TEST_SEED;assert.deepEqual(await seed({databaseUrl}),{created:false});assert.equal((await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n,0);
 await testWaitingInvitation(origin.origin);
 const first=await testFirstUse(origin.origin,{restart,emulator,mail,evidence:join(evidence,'first-use')});
 await command(['scripts/smoke-api.mjs',origin.origin],{SMOKE_API_ADMIN_EMAIL:first.credentials.email,SMOKE_API_ADMIN_PASSWORD:first.credentials.password,ISSUEDESK_BURNDOWN_BROWSER:'1'});
 await command(['--experimental-strip-types','scripts/check-issue-filters.mjs'],{ISSUE_FILTERS_ORIGIN:origin.origin,TRACKER_TEST_EMAIL:first.credentials.email,TRACKER_TEST_PASSWORD:first.credentials.password});
 await command(['scripts/test-certification-browser.mjs',origin.origin],{CERTIFICATION_EMAIL:first.credentials.email,CERTIFICATION_PASSWORD:first.credentials.password});
 await db.query('DELETE FROM workspaces WHERE id=$1',[first.workspaceId]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[[first.adminId,first.memberId]]);
 process.env.ISSUEDESK_TEST_SEED='fictional';await emulator.auth.createUser({uid:DEMO_OWNER_ID,email:DEMO_EMAIL,emailVerified:true,password});assert.deepEqual(await seed({databaseUrl}),{created:true});
 const ctx=await request.newContext({extraHTTPHeaders:{origin:origin.origin,'x-forwarded-for':'203.0.113.155'}});await nativeLogin(ctx,origin.origin,{email:DEMO_EMAIL,password});
 const issues=await ctx.get(origin.origin+'/api/issues').then(r=>r.json());assert.equal(issues.issues.length,20);assert.equal((await ctx.get(origin.origin+'/api/integrations/github').then(r=>r.json())).status,'unconfigured');assert.equal((await ctx.post(origin.origin+'/api/integrations/github',{data:{version:0,shareWithWorkspace:true}})).status(),409);
 await testProjectPlanning(origin.origin,{restart,evidence:join(evidence,'planning')});
 await command(['scripts/test-workspace-cursors.mjs']);
 await command(['scripts/test-issue-experience.mjs',origin.origin],{NEANDER_ISSUE_EXPERIENCE_EVIDENCE:join(evidence,'core')});
 await command(['scripts/test-shared-editing.mjs',origin.origin]);
 await command(['scripts/test-everyday-work.mjs',origin.origin],{},300000);
 await command(['scripts/test-lists-and-windows.mjs',origin.origin],{},300000);
 await command(['scripts/test-text-formatting.mjs',origin.origin],{},300000);
 await command(['scripts/test-issue-drawer.mjs',origin.origin],{},300000);
 await command(['scripts/test-record-pages.mjs',origin.origin],{},300000);
 await command(['scripts/test-page-changes.mjs',origin.origin],{},180000);
 await command(['scripts/test-labels.mjs',origin.origin],{},180000);
 await command(['scripts/test-company-logo.mjs',origin.origin],{},180000);
 await command(['scripts/test-own-account.mjs',origin.origin],{},180000);
 await command(['scripts/test-deleted-issues.mjs',origin.origin],{},180000);
 await command(['scripts/test-search.mjs',origin.origin],{},180000);
 await command(['scripts/test-inbox.mjs',origin.origin],{},180000);
 await command(['scripts/test-session-end.mjs',origin.origin]);
 await command(['scripts/test-feature-experience.mjs',origin.origin],{ISSUEDESK_FEATURE_EVIDENCE:join(evidence,'features')});
 await testInvitationMail(origin.origin,{mail,db,password,restart:async withMail=>{await stop();await start(false,true,false,withMail);}});
 await testNoticeMail(origin.origin,{mail,db,restart:async withMail=>{await stop();await start(false,true,false,withMail);}});
 await ctx.dispose();await stop();await start(true);
 await testFeatureWorkflows(origin.origin,{afterTemplates:c=>testGitHubWorkflows(c,github,origin.origin)});await testGitHubBrowser(origin.origin,github,join(evidence,'github'));
 await testFeaturePersistence(origin.origin,github,restart);
 const browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:960}});const page=await context.newPage();await page.goto(origin.origin+'/');await expect(page).toHaveURL(origin.origin+'/login');await page.getByLabel('Email address',{exact:true}).fill(DEMO_EMAIL);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(origin.origin+'/my-issues');await page.goto(origin.origin+'/board');await expect(page.getByText('Approve launch positioning and messaging',{exact:true})).toBeVisible();assert.ok(await page.locator('[data-slot=button]').count());
 await page.goto(origin.origin+'/account');await page.getByRole('button',{name:'Change password',exact:true}).click();await page.getByLabel('Current password',{exact:true}).fill('Incorrect-fictional-password');await page.getByLabel('New password',{exact:true}).fill('Fictional-Changed-Company-Password-20261201!');await page.getByRole('dialog').getByRole('button',{name:'Change password',exact:true}).click();await expect(page.getByRole('dialog').getByRole('alert').filter({hasText:'The current password is wrong'})).toBeVisible();assert.equal((await context.request.get(origin.origin+'/api/issues')).status(),200);
 await page.getByLabel('Current password',{exact:true}).fill(password);await page.getByRole('dialog').getByRole('button',{name:'Change password',exact:true}).click();await expect(page).toHaveURL(/\/login(?:\?|$)/);assert.equal((await context.request.get(origin.origin+'/api/issues')).status(),401);await assert.rejects(()=>nativeToken(origin.origin,{email:DEMO_EMAIL,password}));await nativeLogin(context.request,origin.origin,{email:DEMO_EMAIL,password:'Fictional-Changed-Company-Password-20261201!'});
 await page.goto(origin.origin+'/settings/members');const beforeResetMail=mail.submissions.length;await act(page,'Maya Chen','Request reset email');await expect(page.getByRole('status').filter({hasText:'Password reset email requested'})).toBeVisible();assert.equal(mail.submissions.length,beforeResetMail+1);assert.deepEqual(mail.submissions.at(-1).Destination.ToAddresses,[DEMO_EMAIL]);assert.match(mail.submissions.at(-1).Content.Simple.Subject.Data,/Reset your Neander Project & Issue Tracking password/);await verificationCode(await fetch(origin.origin+'/api/auth/managed').then(r=>r.json()),DEMO_EMAIL,'PASSWORD_RESET');await browser.close();console.log('Native account UI passed: invalid-current-password recovery, provider password change, all-session revocation, fresh sign-in and Admin-assisted reset through the actual app HTML/text sender to controlled native providers.');
 console.log('Built runtime qualification passed: native identity/upgrade, empty company/two actors, core API/filters/keyboard, seeded features, controlled GitHub and real restart persistence. Actual managed preview, real email and live GitHub are separate.');
}
try{
 await start(false,true,true);
 await testPreviewAccountMailRuntime(origin.origin,{db,emulator,mail});
 if(!previewMailOnly){await stop();await verifyProduction();}
}catch(error){if(!native){const result=await exec('docker',['logs','--tail','40',name]).catch(()=>({stdout:'',stderr:''}));console.error(result.stdout,result.stderr);}else console.error('Runtime logs retained at',directory);throw error;}
finally{await stop();await db.end();await github.close();await mail.close();await emulator.close();if(process.env.CI)await rm(directory,{recursive:true,force:true});}
