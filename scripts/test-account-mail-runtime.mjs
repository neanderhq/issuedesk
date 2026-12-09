import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Client} from 'pg';
import {chromium,expect} from '@playwright/test';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';

export async function testAccountMailRuntime(origin,{emulator,mail,restart,evidence}){
 const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const password='Fictional-Mail-Identity-20261209!';const email='mail-'+randomUUID()+'@example.invalid';
 const account=await emulator.auth.createUser({email,password,emailVerified:false});
 const publicConfig=await fetch(origin+'/api/auth/managed').then(r=>r.json());const app=initializeApp(publicConfig,randomUUID());const auth=getAuth(app);auth.tenantId=publicConfig.tenantId;connectAuthEmulator(auth,publicConfig.emulatorUrl,{disableWarnings:true});
 let browser;
 const requestIds=[];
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
  browser=await chromium.launch();const context=await browser.newContext({viewport:{width:375,height:812}});const page=await context.newPage();
  await page.goto(verifyUrl.href);await expect(page).toHaveURL(origin+'/verify-email');assert.equal((await emulator.auth.getUser(account.uid)).emailVerified,false,'GET and scanning do not redeem the code');
  await page.getByRole('button',{name:'Verify email address',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('status')).toContainText('Email verified');assert.equal((await emulator.auth.getUser(account.uid)).emailVerified,true);
  await page.goto(verifyUrl.href);await page.getByRole('button',{name:'Verify email address',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toContainText('expired or was already used');assert.equal((await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n,beforeWorkspaces,'Verification alone cannot create workspace authority');
  const reset=await send('reset',{email}),resetMessage=mail.submissions.at(-1),resetUrl=action(resetMessage);assert.equal(resetUrl.pathname,'/reset-password');
  await page.goto(resetUrl.href);await expect(page).toHaveURL(origin+'/reset-password');const newPassword='Fictional-Mail-Changed-20261209!';await page.getByLabel('New password',{exact:true}).fill(newPassword);await page.getByRole('button',{name:'Update password',exact:true}).click();await expect(page.getByRole('status')).toContainText('Password updated');await assert.rejects(()=>signInWithEmailAndPassword(auth,email,password));await signInWithEmailAndPassword(auth,email,newPassword);
  await page.goto(resetUrl.href);await page.getByLabel('New password',{exact:true}).fill(newPassword+'again');await page.getByRole('button',{name:'Update password',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toContainText('expired or was already used');
  const beforeForgot=mail.submissions.length;await page.goto(origin+'/login');await page.getByRole('link',{name:'Forgot password?',exact:true}).click();await page.getByLabel('Email',{exact:true}).fill(email);await page.getByRole('button',{name:'Request reset email',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('status')).toContainText('If this managed account exists');assert.equal(mail.submissions.length,beforeForgot+1);assert.deepEqual(mail.submissions.at(-1).Destination.ToAddresses,[email]);
  if(evidence){await mkdir(evidence,{recursive:true});for(const [kind,message] of [['verify',verification],['reset',resetMessage]]){
   await writeFile(join(evidence,kind+'.payload.json'),JSON.stringify(message,null,2));await writeFile(join(evidence,kind+'.html'),message.Content.Simple.Body.Html.Data);
   for(const width of [640,375]){await page.setViewportSize({width,height:900});await page.setContent(message.Content.Simple.Body.Html.Data);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const button=page.getByRole('link').first();const box=await button.boundingBox();assert.ok(box.height>=44);await button.focus();await page.screenshot({path:join(evidence,kind+'-'+width+'.png'),fullPage:true});}
  }await writeFile(join(evidence,'account-mail-results.json'),JSON.stringify({source:process.env.ISSUEDESK_TEST_SOURCE_SHA||null,provider:'controlled native account-code + SES fixture; official Firebase Auth emulator redemption',checks:['actual HTML/text sender payload','recipient/action origin','strict identity/origin/input','immutable replay/concurrent fencing','throttle retry across restart','lost code/SES response no replay','provider rejection','no-account privacy','GET does not redeem','verification/reset one-time explicit action','no workspace authority from verification','640/375 images-free sender renders']},null,2));}
  mail.assertHealthy();console.log('Account mail built-runtime passed: app-owned HTML/text, native code/SES protocol, immutable payloads, concurrent/replay/uncertain/restart boundaries, generic reset, explicit one-time browser actions, measured 640/375 renders. This is controlled provider evidence, not hosted delivery.');
 }finally{if(browser)await browser.close();await deleteApp(app);await db.query('DELETE FROM account_mail_attempts WHERE id=ANY($1::uuid[])',[requestIds]);await db.end();}
}
