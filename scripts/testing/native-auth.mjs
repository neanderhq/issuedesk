// Official Firebase Auth emulator fixtures. No application-side fake identity path.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtemp,open,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {initializeApp as adminApp,deleteApp as deleteAdminApp} from 'firebase-admin/app';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut,sendEmailVerification,applyActionCode,reload,inMemoryPersistence,setPersistence} from 'firebase/auth';
const require=createRequire(import.meta.url);
async function port(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
export async function startAuthEmulator(){
 const directory=await mkdtemp(join(tmpdir(),'issuedesk-auth-'));const ports=await Promise.all([port(),port(),port()]);const projectId='demo-issuedesk-'+randomUUID().slice(0,8);const config=join(directory,'firebase.json');
 await writeFile(config,JSON.stringify({emulators:{auth:{host:'127.0.0.1',port:ports[0]},hub:{host:'127.0.0.1',port:ports[1]},logging:{host:'127.0.0.1',port:ports[2]},ui:{enabled:false},singleProjectMode:true}}));
 const log=await open(join(directory,'emulator.log'),'w',0o600);const child=spawn(process.execPath,[require.resolve('firebase-tools/lib/bin/firebase.js'),'emulators:start','--only','auth','--project',projectId,'--config',config],{cwd:directory,env:{...process.env,CI:'true',FIREBASE_CLI_DISABLE_UPDATE_CHECK:'true'},stdio:['ignore',log.fd,log.fd]});const origin='http://127.0.0.1:'+ports[0];
 let app;const prior=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 const close=async()=>{if(app)await deleteAdminApp(app);if(prior===undefined)delete process.env.FIREBASE_AUTH_EMULATOR_HOST;else process.env.FIREBASE_AUTH_EMULATOR_HOST=prior;if(child.exitCode===null){child.kill('SIGINT');await once(child,'exit');}await log.close();await rm(directory,{recursive:true,force:true});};
 try{
  let ready=false;for(let n=0;n<120;n++){if(child.exitCode!==null)throw new Error('Official Auth emulator exited: '+(await readFile(join(directory,'emulator.log'),'utf8')).slice(-1200));try{if((await fetch(origin+'/emulator/v1/projects/'+projectId+'/config')).ok){ready=true;break;}}catch{}await delay(250);}assert.ok(ready,'Official Auth emulator must be available; no mock fallback');
  process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:'+ports[0];app=adminApp({projectId},projectId);const manager=adminAuth(app).tenantManager();const tenant=await manager.createTenant({displayName:'IssueDesk disposable verification',emailSignInConfig:{enabled:true,passwordRequired:true}});
  return {projectId,tenantId:tenant.tenantId,origin,auth:manager.authForTenant(tenant.tenantId),manager,environment:{NEANDER_AUTH_PROJECT_ID:projectId,NEANDER_AUTH_TENANT_ID:tenant.tenantId,NEANDER_AUTH_API_KEY:'issuedesk-emulator-api-key',NEANDER_AUTH_DOMAIN:projectId+'.firebaseapp.com',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:'+ports[0],ISSUEDESK_TEST_AUTH_EMULATOR_URL:origin},close};
 }catch(e){await close();throw e;}
}
export async function verificationCode(config,email,type='VERIFY_EMAIL'){
 const response=await fetch(config.emulatorUrl+'/emulator/v1/projects/'+config.projectId+'/tenants/'+config.tenantId+'/oobCodes');assert.equal(response.status,200);const codes=(await response.json()).oobCodes||[];const code=codes.filter(c=>c.email===email&&c.requestType===type&&(!c.tenantId||c.tenantId===config.tenantId)).at(-1);assert.ok(code,'Expected native '+type+' action delivered to official emulator for fictional identity');return code;
}
export async function nativeToken(origin,input,create=false){
 assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));assert.equal(process.env.DATABASE_URL,process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
 const response=await fetch(origin+'/api/auth/managed');assert.equal(response.status,200);const config=await response.json();assert.equal(new URL(config.emulatorUrl).hostname,'127.0.0.1');const app=initializeApp(config,randomUUID());
 try{const auth=getAuth(app);auth.tenantId=config.tenantId;await setPersistence(auth,inMemoryPersistence);connectAuthEmulator(auth,config.emulatorUrl,{disableWarnings:true});const signed=await(create?createUserWithEmailAndPassword:signInWithEmailAndPassword)(auth,input.email,input.password);if(create&&!signed.user.emailVerified){await sendEmailVerification(signed.user);const code=await verificationCode(config,input.email);await applyActionCode(auth,code.oobCode);await reload(signed.user);}const token=await signed.user.getIdToken(true);await signOut(auth);return token;}finally{await deleteApp(app);}
}
export async function nativeLogin(context,origin,input,create=false){
 const idToken=await nativeToken(origin,input,create);const {email,password,...fields}=input;const response=await context.post(origin+'/api/auth/managed',{headers:{origin},data:{...fields,idToken}});assert.equal(response.status(),200,await response.text());return response.json();
}
export async function nativeFetch(origin,input,create=false){const idToken=await nativeToken(origin,input,create);const {email,password,...fields}=input;return fetch(origin+'/api/auth/managed',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({...fields,idToken}),redirect:'manual'});}
