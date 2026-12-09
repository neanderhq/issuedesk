// Controlled native-service protocol fixture; never a production provider fallback.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';

export async function startAccountMailFixture(emulator){
 const submissions=[],codeRequests=[],sesOutcomes=[],codeOutcomes=[];
 const server=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
   res.setHeader('content-type','application/json');
   if(req.method==='POST'&&req.url==='/cloud/auth/account-link'){
    assert.deepEqual(Object.keys(body).sort(),['email','purpose']);assert.ok(['verify','reset'].includes(body.purpose));
    codeRequests.push(body);
    let link;try{await emulator.auth.getUserByEmail(body.email);link=await(body.purpose==='verify'?emulator.auth.generateEmailVerificationLink(body.email):emulator.auth.generatePasswordResetLink(body.email));}
    catch(error){if(error.code!=='auth/user-not-found')throw error;res.end(JSON.stringify({status:'no_action'}));return;}
    if(codeOutcomes.shift()==='lost'){req.socket.destroy();return;}
    res.end(JSON.stringify({status:'issued',code:new URL(link).searchParams.get('oobCode')}));return;
   }
   if(req.method==='POST'&&req.url==='/v2/email/outbound-emails'){
    assert.match(req.headers.authorization,/FICTIONAL_ISSUEDESK/);assert.equal(body.Destination.ToAddresses.length,1);
    assert.ok(body.Content.Simple.Body.Html.Data);assert.ok(body.Content.Simple.Body.Text.Data);
    submissions.push(body);const outcome=sesOutcomes.shift();
    if(outcome==='lost'){req.socket.destroy();return;}
    if(outcome==='throttle'){res.statusCode=429;res.setHeader('x-amzn-errortype','TooManyRequestsException');res.end(JSON.stringify({message:'Fictional controlled throttle'}));return;}
    if(outcome==='denied'){res.statusCode=403;res.setHeader('x-amzn-errortype','AccessDeniedException');res.end(JSON.stringify({message:'Fictional controlled rejection'}));return;}
    res.end(JSON.stringify({MessageId:'fictional-'+randomUUID()}));return;
   }
   res.statusCode=404;res.end('{}');
  }catch(error){res.statusCode=500;res.end(JSON.stringify({message:'Controlled fixture failed'}));server.emit('fixtureError',error);}
 });
 let failure;server.on('fixtureError',error=>{failure=error;});server.listen(0,'0.0.0.0');await once(server,'listening');const port=server.address().port,origin='http://127.0.0.1:'+port;
 return {port,origin,submissions,codeRequests,sesOutcomes,codeOutcomes,
  environment:{NEANDER_AUTH_ACCOUNT_LINK_URL:origin+'/cloud/auth/account-link',AWS_REGION:'us-east-1',AWS_SES_CONFIGURATION_SET:'fictional-issuedesk-mail',NEANDER_EMAIL_FROM:'IssueDesk <fictional@issuedesk.example.invalid>',ISSUEDESK_MAIL_SECRET:'fictional-issuedesk-runtime-mail-secret-20261209',ISSUEDESK_TEST_SES_URL:origin},
  assertHealthy(){if(failure)throw failure;},
  async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 };
}
