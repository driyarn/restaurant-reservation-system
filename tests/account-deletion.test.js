import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';

const id='11111111-1111-4111-8111-111111111111';
function harness({role='customer',wrongPassword=false,mismatch=false,missingSession=false,preflightError,revokeError,restoreError,configured=true}={}) {
  const calls=[];
  const verifier={auth:{
    async signInWithPassword(credentials){calls.push(['verify',credentials]);return wrongPassword?{error:{message:'Invalid login credentials'}}:{data:{user:{id:mismatch?'other':id},session:missingSession?null:{access_token:'verification-only'}}};},
    async signOut(options){calls.push(['cleanup',options]);return {error:options.scope==='global'?revokeError:null};}
  }};
  const db={auth:{getUser:async()=>({data:{user:{id,email:'customer@example.test'}}})},from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id,role,active:true}})};}};
  const clients={forToken:()=>db,anonymous:{},forPasswordVerification(){calls.push(['new-client']);return verifier;},admin:configured?{
    async rpc(name,args){calls.push(['preflight',name,args]);return {data:name==='request_customer_deletion'?{deactivated:true,delete_after:'2026-12-17T00:00:00Z'}:{id,role:'customer',active:true},error:name==='restore_customer_account'?restoreError:preflightError};},
    auth:{admin:{async deleteUser(...args){calls.push(['delete',...args]);return {data:{user:{id}},error:null};}}}
  }:null};
  const app=createApp({config:loadConfig({}),clients});
  const remove=(body={password:'current password'})=>request(app).delete('/api/me').set('Authorization','Bearer fixture').send(body);
  return {app,remove,calls};
}

test('anonymous callers cannot delete an account',async()=>{
  const h=harness();assert.equal((await request(h.app).delete('/api/me').send({password:'anything'})).status,401);assert.deepEqual(h.calls,[]);
});
for(const role of ['staff','admin','super_admin'])test(`${role} cannot use customer account deletion`,async()=>{
  const h=harness({role});assert.equal((await h.remove()).status,403);assert.deepEqual(h.calls,[]);
});
for(const body of [{},{password:''},{password:'x',id:'other'},{password:123},{password:'x'.repeat(1025)}])test(`account deletion rejects invalid payload ${Object.keys(body).join(',')}`,async()=>{
  const h=harness();assert.equal((await h.remove(body)).status,400);assert.deepEqual(h.calls,[]);
});
test('wrong password does not call privileged account deletion',async()=>{
  const h=harness({wrongPassword:true});const r=await h.remove();assert.equal(r.status,400);assert.equal(r.body.error.code,'INVALID_PASSWORD');assert.equal(h.calls.some(c=>c[0]==='delete'||c[0]==='preflight'),false);
});
for(const options of [{mismatch:true},{missingSession:true}])test('password verification must prove this same identity and a session',async()=>{
  const h=harness(options);assert.equal((await h.remove()).status,400);assert.equal(h.calls.some(c=>c[0]==='delete'),false);
});
test('missing server credentials fail closed',async()=>{
  const h=harness({configured:false});assert.equal((await h.remove()).status,503);assert.deepEqual(h.calls,[]);
});
test('unresolved obligations reject deletion and clean up only the temporary verification session',async()=>{
  const h=harness({preflightError:{message:'CONFLICT: Resolve active reservations or refunds first.'}});const r=await h.remove();assert.equal(r.status,409);assert.match(r.body.error.message,/Resolve active reservations/);assert.equal(h.calls.some(c=>c[0]==='delete'),false);assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);
});
test('deactivation does not undo the lifecycle when provider session revocation fails',async()=>{
 const h=harness({revokeError:{message:'secret provider detail'}});const r=await h.remove();assert.equal(r.status,200);assert.equal(r.body.data.deactivated,true);assert.doesNotMatch(JSON.stringify(r.body),/secret provider/);assert.equal(h.calls.some(c=>c[0]==='delete'),false);
});

test('customer deletion schedules the authenticated identity and globally revokes sessions without hard deletion',async()=>{
 const h=harness();const r=await h.remove();assert.equal(r.status,200);assert.deepEqual(r.body,{data:{deactivated:true,delete_after:'2026-12-17T00:00:00Z'}});
 assert.deepEqual(h.calls,[['new-client'],['verify',{email:'customer@example.test',password:'current password'}],['preflight','request_customer_deletion',{p_user_id:id}],['cleanup',{scope:'global'}],['cleanup',{scope:'local'}]]);
 assert.match(r.headers['cache-control'],/no-store/);
});

for(const body of [{},{email:'bad',password:'password'},{email:'customer@example.test',password:''},{email:'customer@example.test',password:'password',id:'other'}])test('public restoration rejects malformed or spoofed payload',async()=>{
 const h=harness();const r=await request(h.app).post('/api/account/restore').send(body);assert.equal(r.status,400);assert.deepEqual(h.calls,[]);
});

test('public restoration verifies password in isolation and returns no SDK credentials or profile',async()=>{
 const h=harness();const r=await request(h.app).post('/api/account/restore').send({email:'customer@example.test',password:'current password'});
 assert.equal(r.status,200);assert.deepEqual(r.body,{data:{restored:true}});assert.deepEqual(h.calls,[['new-client'],['verify',{email:'customer@example.test',password:'current password'}],['preflight','restore_customer_account',{p_user_id:id}],['cleanup',{scope:'local'}]]);
 assert.match(r.headers['cache-control'],/no-store/);
});
for(const options of [{wrongPassword:true},{missingSession:true}])test('restoration never accepts unverified identities',async()=>{
 const h=harness(options);const r=await request(h.app).post('/api/account/restore').send({email:'customer@example.test',password:'wrong password'});assert.equal(r.status,400);assert.equal(h.calls.some(c=>c[0]==='preflight'),false);
});
for(const message of ['FORBIDDEN: Only pending customer deletion can be restored.','CONFLICT: The recovery deadline has passed.'])test('restoration respects database eligibility and cleans verification session',async()=>{
 const h=harness({restoreError:{message}});const r=await request(h.app).post('/api/account/restore').send({email:'customer@example.test',password:'current password'});assert.equal(r.status,message.startsWith('FORBIDDEN')?403:409);assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);
});
test('public restoration password attempts are rate limited',async()=>{
 const h=harness({wrongPassword:true});for(let n=0;n<5;n++)assert.equal((await request(h.app).post('/api/account/restore').send({email:'customer@example.test',password:'wrong'})).status,400);
 assert.equal((await request(h.app).post('/api/account/restore').send({email:'different@example.test',password:'wrong'})).status,429);assert.equal(h.calls.filter(c=>c[0]==='verify').length,5);
});

test('password attempts are rate limited independently for the authenticated customer',async()=>{
  const h=harness({wrongPassword:true});for(let n=0;n<5;n++)assert.equal((await h.remove()).status,400);
  const r=await h.remove();assert.equal(r.status,429);assert.equal(h.calls.filter(c=>c[0]==='verify').length,5);
});
