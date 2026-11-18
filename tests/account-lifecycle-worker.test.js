import test from 'node:test';
import assert from 'node:assert/strict';
import {runAccountLifecycle,schedulerAuthorized} from '../src/features/lifecycle/worker.js';
import {lifecycleMessage,smtpOptions} from '../src/features/lifecycle/email.js';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';

test('HTTP scheduler rejects public or wrong credentials and exposes no server secrets',async()=>{
 const calls=[];
 const config=loadConfig({CRON_SECRET:'fixture-scheduler-secret',SMTP_HOST:'smtp.fixture.test',SMTP_USER:'private-login',SMTP_PASSWORD:'private-password',SMTP_FROM:'sender@example.test'});
 const app=createApp({config,clients:{admin:{rpc:async name=>{calls.push(name);return {data:[]};}}}});
 for(const authorization of [null,'Bearer wrong']){
  let pending=request(app).get('/api/cron/account-lifecycle');if(authorization)pending=pending.set('Authorization',authorization);
  const response=await pending;assert.equal(response.status,401);
 }
 assert.equal(calls.length,0);
 const publicConfig=await request(app).get('/api/config');
 assert.doesNotMatch(JSON.stringify(publicConfig.body),/fixture-scheduler-secret|private-login|private-password|smtp/i);
 const allowed=await request(app).get('/api/cron/account-lifecycle').set('Authorization','Bearer fixture-scheduler-secret');
 assert.equal(allowed.status,200);assert.equal(allowed.body.data.emailConfigured,true);
 assert.deepEqual(calls,['claim_account_deletions','claim_lifecycle_emails']);
 assert.match(allowed.headers['cache-control'],/no-store/);
});

test('scheduler authorization requires a configured secret and exact Bearer value',()=>{
 for(const [header,secret,expected] of [[undefined,'',false],['Bearer abc','abc',true],['Bearer abcX','abc',false],['abc','abc',false],['Bearer abc','',false]])assert.equal(schedulerAuthorized(header,secret),expected);
});
function fixture({deleteError=false,mailError=false,finishError=false}={}){
 const calls=[];const clients={admin:{auth:{admin:{deleteUser:async(id,soft)=>{calls.push(['delete',id,soft]);return {error:deleteError?{message:'Secret provider error'}:null};}}},rpc:async(name,args)=>{
  calls.push([name,args]);
  if(name==='claim_account_deletions')return {data:[{id:'customer',role:'customer',claim_id:'job-claim'}]};
  if(name==='claim_lifecycle_emails')return {data:[{id:'email',claim_id:'mail-claim',recipient:'fixture@example.test',kind:'deactivated',created_at:'2026-11-17T00:00:00Z',delete_after:'2026-12-17T00:00:00Z'}]};
  return {data:null,error:finishError?{message:'Database private detail'}:null};
 }}};return {clients,calls,sendMail:async mail=>{calls.push(['mail',mail]);if(mailError)throw new Error('SMTP private detail');return {accepted:[mail.to]};}};
}
test('worker hard-deletes only claimed IDs and acknowledges delivery after SMTP accepts it',async()=>{
 const f=fixture();const result=await runAccountLifecycle({...f,appUrl:'https://restaurant.example'});
 assert.deepEqual(result,{deleted:1,deletionFailed:0,emailsSent:1,emailFailed:0});
 assert.ok(f.calls.some(c=>c[0]==='delete'&&c[1]==='customer'&&c[2]===false));
 assert.ok(f.calls.some(c=>c[0]==='finish_account_deletion'&&c[1].p_claim_id==='job-claim'&&c[1].p_success===true));
 assert.ok(f.calls.some(c=>c[0]==='finish_lifecycle_email'&&c[1].p_claim_id==='mail-claim'&&c[1].p_success===true));
});
test('provider failures release claims for retry without exposing credentials or claiming success',async()=>{
 const f=fixture({deleteError:true,mailError:true});const result=await runAccountLifecycle({...f,appUrl:'https://restaurant.example'});
 assert.deepEqual(result,{deleted:0,deletionFailed:1,emailsSent:0,emailFailed:1});
 assert.ok(f.calls.some(c=>c[0]==='finish_account_deletion'&&c[1].p_success===false));assert.ok(f.calls.some(c=>c[0]==='finish_lifecycle_email'&&c[1].p_success===false));assert.doesNotMatch(JSON.stringify(result),/private|fixture@example/);
});
test('SMTP unavailable does not claim email jobs but still processes eligible deletions',async()=>{
 const f=fixture();await runAccountLifecycle({clients:f.clients,appUrl:'https://restaurant.example'});assert.equal(f.calls.some(c=>c[0]==='claim_lifecycle_emails'),false);
});
test('failed durable acknowledgements never report successful cleanup',async()=>{
 const f=fixture({finishError:true});await assert.rejects(runAccountLifecycle({...f,appUrl:'https://restaurant.example'}),/database/i);
});
test('notification templates explain grace/recovery and final deletion without including credentials',()=>{
 const first=lifecycleMessage({kind:'deactivated',delete_after:'2026-12-17T00:00:00Z'},'https://restaurant.example');assert.match(first.text,/30.day|recovery|restore/i);assert.match(first.text,/#\/signin/);assert.doesNotMatch(first.text,/#\/restore/);
 const last=lifecycleMessage({kind:'deleted'},'https://restaurant.example');assert.match(last.text,/permanently/i);assert.doesNotMatch(last.text,/#\/restore/);assert.throws(()=>lifecycleMessage({kind:'unknown'},'https://restaurant.example'));
});
test('SMTP uses TLS, bounded timeouts, no insecure certificate bypass, and no file or URL attachments',()=>{
 const options=smtpOptions({host:'smtp.fixture.test',port:587,user:'login',password:'secret'});assert.equal(options.requireTLS,true);assert.equal(options.secure,false);assert.equal(options.disableFileAccess,true);assert.equal(options.disableUrlAccess,true);
 assert.equal(smtpOptions({host:'smtp.fixture.test',port:465,user:'login',password:'secret'}).secure,true);assert.ok(options.socketTimeout<=15000);assert.notEqual(options.tls?.rejectUnauthorized,false);
});
