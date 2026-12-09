// Native post-migration smoke on an explicitly disposable, already running fixture.
import assert from 'node:assert/strict';
import {request} from '@playwright/test';
import {nativeLogin} from '../scripts/testing/native-auth.mjs';
import {DEMO_EMAIL} from './seed.mjs';
const origin=process.argv[2];assert.ok(origin);assert.equal(process.env.DATABASE_URL,process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);assert.ok(process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL);
const context=await request.newContext();try{
 assert.equal((await context.get(origin+'/api/me')).status(),401);
 await nativeLogin(context,origin,{email:DEMO_EMAIL,password:process.env.DEMO_OWNER_PASSWORD});assert.equal((await context.get(origin+'/api/me')).status(),200);
 assert.equal((await context.delete(origin+'/api/auth/managed',{headers:{origin:'https://foreign.invalid','content-type':'application/json'},data:{}})).status(),403);
 assert.equal((await context.delete(origin+'/api/auth/managed',{headers:{origin,'content-type':'application/json'},data:{}})).status(),200);
 assert.equal((await context.get(origin+'/api/me')).status(),401);
 console.log('Native authentication: anonymous, verified identity/session, origin rejection and sign-out passed.');
}finally{await context.dispose();}
