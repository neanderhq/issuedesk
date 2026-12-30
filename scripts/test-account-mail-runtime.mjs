import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Client} from 'pg';
import {chromium,expect} from '@playwright/test';
import {AxeBuilder} from '@axe-core/playwright';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {nativeToken, verificationCode} from './testing/native-auth.mjs';

export async function testPreviewAccountMailRuntime(origin, { db, emulator, mail }) {
  const email = `preview-mail-${randomUUID()}@example.invalid`;
  const password = 'Fictional-Preview-Mail-20261219!';
  await emulator.auth.createUser({ email, password, emailVerified: false });
  const idToken = await nativeToken(origin, { email, password });
  const config = await fetch(`${origin}/api/auth/managed`).then(response => response.json());
  const requestIds = [];
  const codesBefore = mail.codeRequests.length;
  const sentBefore = mail.submissions.length;

  try {
    for (const [purpose, fields, path, codeType, subject] of [
      ['verify', { idToken }, '/verify-email', 'VERIFY_EMAIL', /Verify/],
      ['reset', { email }, '/reset-password', 'PASSWORD_RESET', /Reset/],
    ]) {
      const requestId = randomUUID();
      requestIds.push(requestId);
      const response = await fetch(`${origin}/api/auth/account-mail`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ purpose, requestId, ...fields }),
      });
      assert.equal(response.status, 200, `Mounted Preview helper must support ${purpose} through account-mail`);
      assert.deepEqual(await response.json(), { status: 'accepted' });
      assert.equal(mail.submissions.length, sentBefore + requestIds.length);
      const message = mail.submissions.at(-1);
      assert.deepEqual(message.Destination, { ToAddresses: [email] });
      assert.match(message.Content.Simple.Subject.Data, subject);
      const code = await verificationCode(config, email, codeType);
      const link = new URL(path, origin);
      link.searchParams.set('oobCode', code.oobCode);
      assert.ok(message.Content.Simple.Body.Text.Data.includes(link.href));
      assert.ok(message.Content.Simple.Body.Html.Data.includes(link.href));
    }
    assert.deepEqual(mail.codeRequests.slice(codesBefore), [{ purpose: 'verify', email }, { purpose: 'reset', email }]);
    mail.assertHealthy();
    console.log('Built Preview account-mail passed: mounted helper issued verify and reset codes and fixture SES received both messages.');
  } finally {
    await db.query('DELETE FROM account_mail_attempts WHERE id=ANY($1::uuid[])', [requestIds]);
  }
}

export async function testAccountMailRuntime(origin,{emulator,mail,restart,evidence}){
 const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const password='Fictional-Mail-Identity-20261209!';const email='mail-'+randomUUID()+'@example.invalid';
 const account=await emulator.auth.createUser({email,password,emailVerified:false});
 const publicConfig=await fetch(origin+'/api/auth/managed').then(r=>r.json());const app=initializeApp(publicConfig,randomUUID());const auth=getAuth(app);auth.tenantId=publicConfig.tenantId;connectAuthEmulator(auth,publicConfig.emulatorUrl,{disableWarnings:true});
 let browser;
 const requestIds=[];
 const uiChecks=[];
 async function auditView(page,name){
  const previous=page.viewportSize(),dark=await page.evaluate(()=>document.documentElement.classList.contains('dark'));
  for(const theme of ['light','dark'])for(const [width,height] of [[1440,900],[820,900],[375,812],[1280,600],[375,600]]){
   await page.setViewportSize({width,height});await page.evaluate(d=>document.documentElement.classList.toggle('dark',d),theme==='dark');await page.evaluate(()=>document.fonts.ready);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const layout=await page.evaluate(()=>{
    const header=document.querySelector('[data-slot="card-header"]'),content=document.querySelector('[data-slot="card-content"]');
    const edge=el=>el.getBoundingClientRect().left+parseFloat(getComputedStyle(el).paddingLeft);
    return {width:innerWidth,scroll:document.documentElement.scrollWidth,aligned:header&&content?Math.abs(edge(header)-edge(content)):null,
     controls:[...document.querySelectorAll('main button,main input,main a')].filter(el=>el.getBoundingClientRect().width>0).map(el=>({name:el.getAttribute('aria-label')||el.textContent||el.id,height:el.getBoundingClientRect().height}))};
   });
   assert.ok(layout.scroll<=width+1,JSON.stringify({name,theme,layout}));if(layout.aligned!==null)assert.ok(layout.aligned<=1,'Card heading and content share an edge');
   if(width===375)for(const control of layout.controls)assert.ok(control.height>=44,JSON.stringify({name,theme,control}));
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();
   const item={name,theme,width,height,layout,violations:axe.violations,incomplete:axe.incomplete};uiChecks.push(item);
   if(evidence){await mkdir(evidence,{recursive:true});await writeFile(join(evidence,'native-email-ui-audit.json'),JSON.stringify(uiChecks,null,2));await page.screenshot({path:join(evidence,`${name}-${theme}-${width}x${height}.png`),fullPage:true});}
   assert.deepEqual(axe.violations,[],`${name}/${theme}/${width} WCAG2A/AA`);
  }
  await page.setViewportSize(previous);await page.evaluate(d=>document.documentElement.classList.toggle('dark',d),dark);
 }
 async function send(purpose,fields,expected=200,id=randomUUID()){
  requestIds.push(id);const response=await fetch(origin+'/api/auth/account-mail',{method:'POST',headers:{origin,'content-type':'application/json','x-forwarded-for':'203.0.113.219'},body:JSON.stringify({purpose,requestId:id,...fields})});
  assert.ok((Array.isArray(expected)?expected:[expected]).includes(response.status),await response.clone().text());return {id,body:await response.json()};
 }
 async function state(id){return(await db.query('SELECT * FROM account_mail_attempts WHERE id=$1',[id])).rows[0];}
 function action(message){const text=message.Content.Simple.Body.Text.Data;const value=text.match(/https?:\/\/[^\s]+/)[0];const url=new URL(value);assert.equal(url.origin,origin);assert.ok(url.searchParams.get('oobCode'));assert.ok(message.Content.Simple.Body.Html.Data.includes(value));return url;}
 try{
  const signed=await signInWithEmailAndPassword(auth,email,password);let idToken=await signed.user.getIdToken(true);
  const beforeWorkspaces=(await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n;
  const wrongOrigin=await fetch(origin+'/api/auth/account-mail',{method:'POST',headers:{origin:'https://foreign.example.invalid','content-type':'application/json'},body:JSON.stringify({purpose:'reset',requestId:randomUUID(),email})});assert.equal(wrongOrigin.status,403);
  await send('verify',{idToken:'not-a-token'},401);await send('reset',{email:'invalid'},400);await send('verify',{idToken,email:'foreign@example.invalid'},400);
  await emulator.auth.updateUser(account.uid,{disabled:true});await send('verify',{idToken},401);await emulator.auth.updateUser(account.uid,{disabled:false});idToken=await(await signInWithEmailAndPassword(auth,email,password)).user.getIdToken(true);
  const foreignTenant=await emulator.manager.createTenant({displayName:'Fictional foreign mail boundary',emailSignInConfig:{enabled:true,passwordRequired:true}});
  const foreignEmail='foreign-'+randomUUID()+'@example.invalid';await emulator.manager.authForTenant(foreignTenant.tenantId).createUser({email:foreignEmail,password,emailVerified:false});
  const foreignApp=initializeApp(publicConfig,randomUUID()),foreignAuth=getAuth(foreignApp);foreignAuth.tenantId=foreignTenant.tenantId;connectAuthEmulator(foreignAuth,publicConfig.emulatorUrl,{disableWarnings:true});
  try{const foreign=await signInWithEmailAndPassword(foreignAuth,foreignEmail,password);await send('verify',{idToken:await foreign.user.getIdToken(true)},401);}finally{await deleteApp(foreignApp);}
  const sentBefore=mail.submissions.length,codesBefore=mail.codeRequests.length;
  const first=await send('verify',{idToken});const verification=mail.submissions.at(-1);assert.deepEqual(verification.Destination,{ToAddresses:[email]});assert.match(verification.Content.Simple.Subject.Data,/Verify/);
  const verifyUrl=action(verification);assert.equal(verifyUrl.pathname,'/verify-email');assert.equal((await state(first.id)).state,'accepted');assert.equal((await state(first.id)).payload,null);
  assert.deepEqual((await send('verify',{idToken},200,first.id)).body,first.body);assert.equal(mail.submissions.length,sentBefore+1);assert.equal(mail.codeRequests.length,codesBefore+1);
  await send('reset',{email},409,first.id);assert.equal(mail.submissions.length,sentBefore+1);
  // Concurrent claims produce one provider code and one SES call.
  const concurrentId=randomUUID(),n=mail.submissions.length,c=mail.codeRequests.length;
  const pair=await Promise.all([send('reset',{email},[200,503],concurrentId),send('reset',{email},[200,503],concurrentId)]);
  assert.ok(pair.some(x=>x.body.status==='accepted'));assert.equal(mail.submissions.length,n+1);assert.equal(mail.codeRequests.length,c+1);
  // Retry only a definitive throttle, after restart, with the byte-identical stored payload.
  const retryEmail='retry-'+randomUUID()+'@example.invalid';await emulator.auth.createUser({email:retryEmail,password,emailVerified:true});mail.sesOutcomes.push('throttle');
  const retry=await send('reset',{email:retryEmail},503),fixed=mail.submissions.at(-1);assert.equal((await state(retry.id)).state,'retry');assert.ok((await state(retry.id)).payload);assert.ok(!(await state(retry.id)).payload.includes(retryEmail));
  await restart();await db.query("UPDATE account_mail_attempts SET retry_at=NOW()-INTERVAL '1 second' WHERE id=$1",[retry.id]);await send('reset',{email:retryEmail},200,retry.id);assert.deepEqual(mail.submissions.at(-1),fixed);assert.equal((await state(retry.id)).payload,null);
  // A lost SES acknowledgement stays uncertain after restart and is never automatically replayed.
  mail.sesOutcomes.push('lost');const lost=await send('reset',{email:retryEmail},503),count=mail.submissions.length;
  assert.equal((await state(lost.id)).state,'unknown');assert.equal((await state(lost.id)).payload,null);await restart();await send('reset',{email:retryEmail},503,lost.id);assert.equal(mail.submissions.length,count);
  const missing=await send('reset',{email:'missing-'+randomUUID()+'@example.invalid'});assert.deepEqual(missing.body,first.body);assert.equal(mail.submissions.length,count);
  // Code issuance is also a non-retryable uncertain write when its response is lost.
  const codeEmail='code-'+randomUUID()+'@example.invalid';await emulator.auth.createUser({email:codeEmail,password,emailVerified:true});mail.codeOutcomes.push('lost');const lostCode=await send('reset',{email:codeEmail},503),codes=mail.codeRequests.length;await send('reset',{email:codeEmail},503,lostCode.id);assert.equal(mail.codeRequests.length,codes);assert.equal(mail.submissions.length,count);
  // A provider rejection is visible and a replay cannot turn it into a duplicate send.
  mail.sesOutcomes.push('denied');const denied=await send('reset',{email:codeEmail},503),deniedCount=mail.submissions.length;assert.equal((await state(denied.id)).state,'failed');await send('reset',{email:codeEmail},503,denied.id);assert.equal(mail.submissions.length,deniedCount);
  // Existing interrupted/expired rows are reconciled without attempting a send.
  const staleEmail='stale-'+randomUUID()+'@example.invalid';
  const boundHash=createHash('sha256').update([publicConfig.tenantId,'reset',staleEmail,origin].join('\0')).digest('hex');
  for(const phase of ['preparing','sending','retry']){
   const id=randomUUID();await db.query("INSERT INTO account_mail_attempts(id,request_hash,state,payload,expires_at,updated_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes',NOW()-INTERVAL '3 minutes')",[id,boundHash,phase,'Fictional expired ciphertext']);
   if(phase==='retry')await db.query("UPDATE account_mail_attempts SET expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[id]);
   await restart();await send('reset',{email:staleEmail},503,id);assert.equal((await state(id)).state,phase==='retry'?'failed':'unknown');assert.equal((await state(id)).payload,null);
  }
  assert.equal(mail.submissions.length,deniedCount);
  browser=await chromium.launch();const context=await browser.newContext({viewport:{width:375,height:812},reducedMotion:'reduce'});const page=await context.newPage();
  await page.goto(verifyUrl.href);await expect(page).toHaveURL(origin+'/verify-email');assert.equal((await emulator.auth.getUser(account.uid)).emailVerified,false,'GET and scanning do not redeem the code');
  await auditView(page,'verification-ready');
  await page.getByRole('button',{name:'Verify email address',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('status')).toContainText('Email verified');assert.equal((await emulator.auth.getUser(account.uid)).emailVerified,true);
  await expect(page.getByRole('status')).toBeFocused();await auditView(page,'verification-success');
  await page.goto(verifyUrl.href);await page.getByRole('button',{name:'Verify email address',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toContainText('expired or was already used');assert.equal((await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n,beforeWorkspaces,'Verification alone cannot create workspace authority');
  await expect(page.locator('main').getByRole('alert')).toBeFocused();await auditView(page,'verification-used-link');
  const reset=await send('reset',{email}),resetMessage=mail.submissions.at(-1),resetUrl=action(resetMessage);assert.equal(resetUrl.pathname,'/reset-password');
  await page.goto(resetUrl.href);await expect(page).toHaveURL(origin+'/reset-password');await auditView(page,'reset-ready');const newPassword='Fictional-Mail-Changed-20261209!';await page.getByLabel('New password',{exact:true}).fill(newPassword);await page.getByRole('button',{name:'Update password',exact:true}).click();await expect(page.getByRole('status')).toContainText('Password updated');await assert.rejects(()=>signInWithEmailAndPassword(auth,email,password));await signInWithEmailAndPassword(auth,email,newPassword);await auditView(page,'reset-success');
  await page.goto(resetUrl.href);await page.getByLabel('New password',{exact:true}).fill(newPassword+'again');await page.getByRole('button',{name:'Update password',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toContainText('expired or was already used');
  await auditView(page,'reset-used-link');
  const beforeForgot=mail.submissions.length;await page.goto(origin+'/login');await page.getByRole('link',{name:'Forgot password?',exact:true}).click();await expect(page).toHaveURL(origin+'/forgot-password');await expect(page.getByRole('heading',{name:'Forgot password',exact:true})).toBeVisible();await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByRole('button',{name:'Request reset email',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('status')).toContainText('If an account exists for this email');assert.equal(mail.submissions.length,beforeForgot+1);assert.deepEqual(mail.submissions.at(-1).Destination.ToAddresses,[email]);
  if(evidence){await mkdir(evidence,{recursive:true});for(const [kind,message] of [['verify',verification],['reset',resetMessage]]){
   await writeFile(join(evidence,kind+'.payload.json'),JSON.stringify(message,null,2));await writeFile(join(evidence,kind+'.html'),message.Content.Simple.Body.Html.Data);
   for(const width of [640,375]){await page.setViewportSize({width,height:900});await page.setContent(message.Content.Simple.Body.Html.Data);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const button=page.getByRole('link').first();const box=await button.boundingBox();assert.ok(box.height>=44);await button.focus();const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();await writeFile(join(evidence,kind+'-'+width+'-axe.json'),JSON.stringify({violations:axe.violations,incomplete:axe.incomplete},null,2));assert.deepEqual(axe.violations,[]);await page.screenshot({path:join(evidence,kind+'-'+width+'.png'),fullPage:true});}
  }await writeFile(join(evidence,'account-mail-results.json'),JSON.stringify({source:process.env.ISSUEDESK_TEST_SOURCE_SHA||null,provider:'controlled native account-code + SES fixture; official Firebase Auth emulator redemption',checks:['actual HTML/text sender payload','recipient/action origin','strict identity/origin/input','immutable replay/concurrent fencing','throttle retry across restart','lost code/SES response no replay','provider rejection','no-account privacy','GET does not redeem','verification/reset one-time explicit action','no workspace authority from verification','640/375 images-free sender renders']},null,2));}
  mail.assertHealthy();console.log('Account mail built-runtime passed: app-owned HTML/text, native code/SES protocol, immutable payloads, concurrent/replay/uncertain/restart boundaries, generic reset, explicit one-time browser actions, measured 640/375 renders. This is controlled provider evidence, not hosted delivery.');
 }finally{if(browser)await browser.close();await deleteApp(app);await db.query('DELETE FROM account_mail_attempts WHERE id=ANY($1::uuid[])',[requestIds]);await db.end();}
}
