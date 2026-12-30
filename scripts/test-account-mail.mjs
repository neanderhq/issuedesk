import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {renderAccountMail,renderInvitationMail} from '../server/account-mail-template.ts';
import {sealAccountMail,openAccountMail} from '../server/account-mail-crypto.ts';

const recipient='Renée <script>alert("unsafe")</script> & '+ 'long-address-'.repeat(15)+'@example.invalid';
const secret='Fictional-IssueDesk-Unit-Encryption-Secret-20261209';
for(const kind of ['verify','reset']){
 const path=kind==='verify'?'/verify-email':'/reset-password';
 const action=new URL(path,'https://issuedesk.example.invalid');action.searchParams.set('oobCode','Fictional-Code-20261209');
 const content=renderAccountMail(kind,recipient,action.href);
 assert.match(content.subject,/Neander Project & Issue Tracking/);assert.ok(content.text.includes(recipient));assert.ok(content.text.includes(action.href));
 assert.ok(content.html.includes('Renée &lt;script&gt;'));assert.ok(!content.html.includes('<script>'));
 assert.ok(!content.html.includes('<img'));assert.ok(!content.html.includes('<link'));assert.ok(!content.html.includes('@import'));
 assert.ok(content.html.includes('min-height:48px'));assert.ok(content.html.includes('lang="en"'));assert.ok(content.html.includes('overflow-wrap:anywhere'));
 const links=[...content.html.matchAll(/href="([^"]+)"/g)].map(m=>m[1].replaceAll('&amp;','&'));
 assert.deepEqual(links,[action.href,action.href]);assert.match(content.text,/ignore it/);assert.match(content.html,/Account security/);
 const id=randomUUID(),payload={to:recipient,...content};const sealed=sealAccountMail(payload,id,secret);
 assert.ok(!sealed.includes('Fictional-Code'));assert.deepEqual(openAccountMail(sealed,id,secret),payload);
 assert.notEqual(sealAccountMail(payload,id,secret),sealed,'Random IV for each encryption');
 assert.throws(()=>openAccountMail(sealed,randomUUID(),secret),'Cannot move ciphertext between attempts');
 assert.throws(()=>openAccountMail(sealed,id,secret+'changed'),'Wrong key rejected');
 const bytes=Buffer.from(sealed,'base64url');bytes[bytes.length-1]^=1;assert.throws(()=>openAccountMail(bytes.toString('base64url'),id,secret));
}
{
 const url='https://issuedesk.example.invalid/invite?token=fictional';
 const content=renderInvitationMail(recipient,{url,role:'Admin',expiresAt:new Date('2027-01-04T10:00:00Z'),workspaceName:'<b>Acme</b> & Co',invitedBy:'Maya\nChen'});
 assert.equal(content.subject,'Maya Chen invited you to <b>Acme</b> & Co on Neander Project & Issue Tracking');
 assert.ok(content.html.includes('&lt;b&gt;Acme&lt;/b&gt; &amp; Co'));assert.ok(!content.html.includes('<b>Acme'));assert.ok(!content.html.includes('<script>'));
 assert.ok(content.text.includes('until 2027-01-04 (UTC)'));assert.ok(content.text.includes(url));
 assert.deepEqual([...content.html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),[url,url]);assert.ok(!content.html.includes('<img'));
 const logo='https://issuedesk.example.invalid/api/logo/1?v=2&"x';
 const withLogo=renderInvitationMail(recipient,{url,role:'Admin',expiresAt:new Date('2027-01-04T10:00:00Z'),workspaceName:'<b>Acme</b> & Co',logo,invitedBy:'Maya'});
 assert.deepEqual([...withLogo.html.matchAll(/<img src="([^"]+)" alt=""/g)].map(m=>m[1]),['https://issuedesk.example.invalid/api/logo/1?v=2&amp;&quot;x']);
 assert.match(withLogo.html,/">&lt;b&gt;Acme&lt;\/b&gt; &amp; Co<\/p>/,'The name stands beside the logo');assert.equal(withLogo.text,content.text.replaceAll('Maya\nChen','Maya').replaceAll('Maya Chen','Maya'));
}
assert.throws(()=>sealAccountMail({},randomUUID(),'short'));
console.log('Account email unit checks passed: both HTML/text kinds, original recipient/context/action parity, escaped long Unicode content, no external content but the company logo, authenticated encryption and tamper/attempt/key boundaries.');
