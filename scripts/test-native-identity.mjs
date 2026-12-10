import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Client} from 'pg';
import {request,chromium,expect} from '@playwright/test';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendPasswordResetEmail,confirmPasswordReset,signOut} from 'firebase/auth';
import {nativeLogin,nativeToken,verificationCode} from './testing/native-auth.mjs';
import {LEGACY_ID,LEGACY_EMAIL,LEGACY_WORKSPACE,seedLegacyRows,disposable} from './testing/legacy-fixture.mjs';
import {setTimeout as delay} from 'node:timers/promises';

export async function testNativeIdentity(origin,emulator,restart){
 disposable();const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const ctx=await request.newContext({extraHTTPHeaders:{origin,'x-forwarded-for':'203.0.113.153'}});
 const config=await fetch(origin+'/api/auth/managed').then(r=>r.json());
 const password='Fictional-Legacy-Identity-20261201!';
 let app;
 async function api(path,method='GET',data,status=200){const r=await ctx.fetch(origin+path,{method,...(data===undefined?{}:{data})});assert.equal(r.status(),status,await r.text());return r.json();}
 try{
  if(!(await db.query('SELECT id FROM "user" WHERE id=$1',[LEGACY_ID])).rowCount)await seedLegacyRows(db);
  const before=await db.query('SELECT id,title,creator_id FROM issues WHERE workspace_id=$1 ORDER BY id',[LEGACY_WORKSPACE]);assert.equal(before.rowCount,20);
  const memberBefore=(await db.query('SELECT id,role FROM memberships WHERE user_id=$1',[LEGACY_ID])).rows[0];
  await api('/api/auth/sign-in/email','POST',{email:LEGACY_EMAIL,password},410);
  await api('/api/issues','GET',undefined,401);
  await api('/api/auth/managed','POST',{idToken:'invalid-token'},401);
  const login=await nativeLogin(ctx,origin,{name:'Legacy Company Admin',email:LEGACY_EMAIL,password},true);assert.equal(login.user.id,LEGACY_ID);
  const me=await api('/api/me');assert.equal(me.role,'Admin');assert.equal(me.workspace.id,LEGACY_WORKSPACE);
  assert.deepEqual((await db.query('SELECT id,title,creator_id FROM issues WHERE workspace_id=$1 ORDER BY id',[LEGACY_WORKSPACE])).rows,before.rows);
  assert.deepEqual((await db.query('SELECT id,role FROM memberships WHERE user_id=$1',[LEGACY_ID])).rows[0],memberBefore);
  const binding=(await db.query('SELECT tenant_id,subject FROM managed_identities WHERE user_id=$1',[LEGACY_ID])).rows[0];assert.equal(binding.tenant_id,config.tenantId);assert.notEqual(binding.subject,LEGACY_ID);
  const cookie=(await ctx.storageState()).cookies.find(c=>c.name.startsWith('issuedesk.'));assert.ok(cookie.httpOnly);assert.equal(cookie.sameSite,'Lax');const hash=createHash('sha256').update(cookie.value).digest('hex');const lease=(await db.query('SELECT id,token FROM session WHERE user_id=$1',[LEGACY_ID])).rows[0];assert.equal(lease.id,hash);assert.equal(lease.token,hash);assert.notEqual(lease.token,cookie.value);
  assert.equal((await fetch(origin+'/api/issues',{headers:{cookie:cookie.name+'='+cookie.value+'x'}})).status,401);
  assert.equal((await fetch(origin+'/api/auth/managed',{method:'DELETE',headers:{origin:'https://foreign.invalid','content-type':'application/json',cookie:cookie.name+'='+cookie.value},body:'{}'})).status,403);
  assert.equal((await fetch(origin+'/api/auth/managed',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({idToken:'x'.repeat(70000)})})).status,413);
  // An unverified provider identity cannot create an application account or workspace.
  const unverified='unverified-'+randomUUID()+'@example.invalid';await emulator.auth.createUser({email:unverified,emailVerified:false,password});
  await api('/api/auth/managed','POST',{idToken:await nativeToken(origin,{email:unverified,password}),name:'Unverified',workspaceName:'No Company',issueKeyPrefix:'NO'},401);
  assert.equal((await db.query('SELECT id FROM "user" WHERE email=$1',[unverified])).rowCount,0);
  // A correctly signed token issued in another native tenant has no authority here.
  const tenant=await emulator.manager.createTenant({displayName:'Foreign test tenant',emailSignInConfig:{enabled:true,passwordRequired:true}});
  await emulator.manager.authForTenant(tenant.tenantId).createUser({email:LEGACY_EMAIL,emailVerified:true,password});
  app=initializeApp(config,randomUUID());const auth=getAuth(app);auth.tenantId=tenant.tenantId;connectAuthEmulator(auth,config.emulatorUrl,{disableWarnings:true});const foreign=await signInWithEmailAndPassword(auth,LEGACY_EMAIL,password);
  await api('/api/auth/managed','POST',{idToken:await foreign.user.getIdToken()},401);await signOut(auth);await deleteApp(app);app=undefined;
  // Provider deletion/recreation cannot take over an already-bound app profile by email.
  await emulator.auth.deleteUser(binding.subject);const replacement=await emulator.auth.createUser({email:LEGACY_EMAIL,emailVerified:true,password});
  await api('/api/auth/managed','POST',{idToken:await nativeToken(origin,{email:LEGACY_EMAIL,password})},403);
  await emulator.auth.deleteUser(replacement.uid);await emulator.auth.createUser({uid:binding.subject,email:LEGACY_EMAIL,emailVerified:true,password});
  await nativeLogin(ctx,origin,{email:LEGACY_EMAIL,password});
  // Official provider reset delivery changes credentials and revokes the old native lease.
  await delay(1100);app=initializeApp(config,randomUUID());const own=getAuth(app);own.tenantId=config.tenantId;connectAuthEmulator(own,config.emulatorUrl,{disableWarnings:true});const resetTarget=await api(`/api/settings/members/${memberBefore.id}/password-reset`,'POST',{});assert.equal(resetTarget.email,LEGACY_EMAIL);assert.equal(resetTarget.delivery,'not_requested');await sendPasswordResetEmail(own,resetTarget.email);const reset=await verificationCode(config,LEGACY_EMAIL,'PASSWORD_RESET');const changed='Fictional-Changed-Identity-20261201!';await confirmPasswordReset(own,reset.oobCode,changed);await assert.rejects(()=>confirmPasswordReset(own,reset.oobCode,password));await assert.rejects(()=>signInWithEmailAndPassword(own,LEGACY_EMAIL,password));await api('/api/issues','GET',undefined,401);await nativeLogin(ctx,origin,{email:LEGACY_EMAIL,password:changed});await deleteApp(app);app=undefined;
  const id=(await api('/api/issues')).issues[0].id;let issue=await api('/api/issues/'+id);issue=await api('/api/issues/'+id,'PATCH',{title:'Existing company preserved after native identity migration',version:issue.version});
  if(restart)await restart();assert.equal((await api('/api/issues/'+id)).title,issue.title);assert.equal((await api('/api/me')).user.id,LEGACY_ID);
  await emulator.auth.updateUser(binding.subject,{disabled:true});await api('/api/issues','GET',undefined,401);await emulator.auth.updateUser(binding.subject,{disabled:false});await nativeLogin(ctx,origin,{email:LEGACY_EMAIL,password:changed});await delay(1100);await emulator.auth.revokeRefreshTokens(binding.subject);await api('/api/issues','GET',undefined,401);
  console.log('Native identity/upgrade passed: provider verification/reset delivery, exact profile binding, tenant/recreated-user boundaries, hash-only cookie, origin/body limits, disabled/revoked access, populated data/roles and restart.');
 }finally{
  if(app)await deleteApp(app);await ctx.dispose();await db.query('DELETE FROM workspaces WHERE id=$1',[LEGACY_WORKSPACE]);await db.query('DELETE FROM "user" WHERE id=$1',[LEGACY_ID]);await db.end();
 }
}

export async function testBootstrapRace(origin){
 disposable();const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();assert.equal((await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n,0);
 const clients=await Promise.all([0,1,2].map(()=>request.newContext({extraHTTPHeaders:{origin,'x-forwarded-for':'203.0.113.154'}})));
 const identities=[0,1,2].map(i=>({name:'Fictional login '+i,email:'bootstrap-'+randomUUID()+'@example.invalid',password:'Fictional-Bootstrap-Race-20261201!'}));
 try{
  const tokens=await Promise.all(identities.map(i=>nativeToken(origin,i,true)));
  const claim=i=>clients[i].post(origin+'/api/auth/managed',{data:{idToken:tokens[i],name:identities[i].name,workspaceName:'Bootstrap Company '+i,issueKeyPrefix:'BC'}});
  const counts=async()=>(await db.query(`SELECT
    (SELECT count(*)::int FROM workspaces) workspaces,
    (SELECT count(*)::int FROM memberships) memberships,
    (SELECT count(*)::int FROM "user") profiles,
    (SELECT count(*)::int FROM managed_identities) identities,
    (SELECT count(*)::int FROM session) sessions,
    (SELECT count(*)::int FROM issues) issues`)).rows[0];
  const waitForWrite=async table=>{
    for(let attempt=0;attempt<80;attempt++){
      const {rows:[result]}=await db.query(`SELECT EXISTS (
        SELECT 1 FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database())
          AND relation=$1::regclass AND mode='RowExclusiveLock' AND NOT granted
      ) AS waiting`,[table]);
      if(result.waiting)return;
      await delay(20);
    }
    assert.fail('The fixture write did not wait for '+table);
  };
  const waitForRevocation=async()=>{
    for(let attempt=0;attempt<80;attempt++) {
      const {rows:[result]}=await db.query(`SELECT EXISTS (
        SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=0 AND objid=914728331 AND NOT granted
      ) AS waiting`);
      if(result.waiting)return;
      await delay(20);
    }
    assert.fail('The pending revocation did not join the database lock queue');
  };
  await db.query('SELECT pg_advisory_lock(914728331)');
  try {
    const busy=await claim(0);
    assert.equal(busy.status(),503,await busy.text());
    assert.equal(busy.headers()['set-cookie'],undefined);
    assert.deepEqual(await counts(),{workspaces:0,memberships:0,profiles:0,identities:0,sessions:0,issues:0});
  } finally { await db.query('SELECT pg_advisory_unlock(914728331)'); }
  await db.query('BEGIN');
  let firstClaim;
  try {
    await db.query('LOCK TABLE workspaces IN SHARE MODE');
    firstClaim=claim(0);
    await waitForWrite('workspaces');
    const overlapping=await claim(1);
    assert.equal(overlapping.status(),503,await overlapping.text());
    assert.equal(overlapping.headers()['set-cookie'],undefined);
    assert.deepEqual(await counts(),{workspaces:0,memberships:0,profiles:0,identities:0,sessions:0,issues:0});
  } finally { await db.query('ROLLBACK'); }
  const winner=await firstClaim;
  assert.equal(winner.status(),200,await winner.text());
  assert.ok(winner.headers()['set-cookie']);
  const later=await claim(1);
  assert.equal(later.status(),409,await later.text());
  assert.equal(later.headers()['set-cookie'],undefined);
  assert.deepEqual(await counts(),{workspaces:1,memberships:1,profiles:1,identities:1,sessions:1,issues:0});

  const invitation=await clients[0].post(origin+'/api/settings/invitations',{data:{email:identities[1].email,role:'Member'}});
  assert.equal(invitation.status(),201,await invitation.text());
  const invitationToken=new URL((await invitation.json()).inviteUrl).searchParams.get('token');
  const joined=await clients[1].post(origin+'/api/auth/managed',{data:{idToken:tokens[1],name:identities[1].name,invitationToken}});
  assert.equal(joined.status(),200,await joined.text());
  const joinedId=(await joined.json()).user.id;
  const {rows:[member]}=await db.query('SELECT id FROM memberships WHERE user_id=$1',[joinedId]);
  const sessions=async()=>(await db.query('SELECT count(*)::int AS total FROM session WHERE user_id=$1',[joinedId])).rows[0].total;
  assert.equal(await sessions(),1);

  const pendingInvite=await clients[0].post(origin+'/api/settings/invitations',{data:{email:identities[2].email,role:'Member'}});
  assert.equal(pendingInvite.status(),201,await pendingInvite.text());
  const pendingUrl=new URL((await pendingInvite.json()).inviteUrl);
  const {rows:[pendingInvitation]}=await db.query('SELECT id FROM invitations WHERE email=$1',[identities[2].email]);
  await db.query('BEGIN');
  let unrelatedSignIn, revocation;
  try {
    await db.query('LOCK TABLE session IN SHARE MODE');
    unrelatedSignIn=clients[1].post(origin+'/api/auth/managed',{data:{idToken:tokens[1]}});
    await waitForWrite('session');
    revocation=clients[0].delete(origin+'/api/settings/invitations/'+pendingInvitation.id,{data:{}});
    await waitForRevocation();
    const competing=await clients[2].post(origin+'/api/auth/managed',{data:{idToken:tokens[2],name:identities[2].name,invitationToken:pendingUrl.searchParams.get('token')}});
    assert.equal(competing.status(),503,await competing.text());
    assert.equal(competing.headers()['set-cookie'],undefined);
  } finally { await db.query('ROLLBACK'); }
  const [unrelated,revoked]=await Promise.all([unrelatedSignIn,revocation]);
  assert.equal(unrelated.status(),200,await unrelated.text());
  assert.equal(revoked.status(),200,await revoked.text());
  const denied=await clients[2].post(origin+'/api/auth/managed',{data:{idToken:tokens[2],name:identities[2].name,invitationToken:pendingUrl.searchParams.get('token')}});
  assert.equal(denied.status(),400,await denied.text());
  assert.equal(denied.headers()['set-cookie'],undefined);

  const memberUrl=origin+'/api/settings/members/'+member.id;
  const promoted=await clients[0].patch(memberUrl,{data:{role:'Admin'}});
  assert.equal(promoted.status(),200,await promoted.text());
  assert.equal((await clients[1].get(origin+'/api/settings/members')).status(),200);
  await db.query('BEGIN');
  let beforeDemotion, demotion;
  try {
    await db.query('LOCK TABLE session IN SHARE MODE');
    beforeDemotion=clients[1].post(origin+'/api/auth/managed',{data:{idToken:tokens[1]}});
    await waitForWrite('session');
    demotion=clients[0].patch(memberUrl,{data:{role:'Member'}});
    await waitForRevocation();
  } finally { await db.query('ROLLBACK'); }
  const [signedInBeforeDemotion,demoted]=await Promise.all([beforeDemotion,demotion]);
  assert.equal(signedInBeforeDemotion.status(),200,await signedInBeforeDemotion.text());
  assert.equal(demoted.status(),200,await demoted.text());
  assert.equal((await clients[1].get(origin+'/api/settings/members')).status(),403);

  await db.query('BEGIN');
  let signIn, removal;
  try {
    await db.query('LOCK TABLE session IN SHARE MODE');
    signIn=clients[1].post(origin+'/api/auth/managed',{data:{idToken:tokens[1]}});
    await waitForWrite('session');
    const {rows:[workspaceLock]}=await db.query('SELECT pg_try_advisory_lock(914728331) AS acquired');
    if(workspaceLock.acquired) await db.query('SELECT pg_advisory_unlock(914728331)');
    assert.equal(workspaceLock.acquired,false,'sign-in must hold the workspace lock until its session write commits');
    removal=clients[0].delete(origin+'/api/settings/members/'+member.id,{data:{}});
    const pending=Symbol('pending');
    assert.equal(await Promise.race([removal,delay(250,pending)]),pending);
  } finally { await db.query('ROLLBACK'); }
  const [signedIn,removed]=await Promise.all([signIn,removal]);
  assert.equal(signedIn.status(),200,await signedIn.text());
  assert.equal(removed.status(),200,await removed.text());
  assert.equal(await sessions(),0);
  assert.equal((await clients[1].get(origin+'/api/issues')).status(),401);
  console.log('Verified overlapping first-admin claims, invitation revocation, admin demotion and member removal during managed sign-in.');
 }finally{await Promise.all(clients.map(c=>c.dispose()));const profiles=(await db.query('SELECT id FROM "user" WHERE email=ANY($1::text[])',[identities.map(i=>i.email)])).rows;for(const p of profiles){await db.query('DELETE FROM workspaces WHERE id IN (SELECT workspace_id FROM memberships WHERE user_id=$1)',[p.id]);await db.query('DELETE FROM "user" WHERE id=$1',[p.id]);}await db.end();}
}
