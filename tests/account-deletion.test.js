import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';

const id='11111111-1111-4111-8111-111111111111';
function harness({role='customer',wrongPassword=false,mismatch=false,missingSession=false,preflightError,deleteError,configured=true}={}) {
  const calls=[];
  const verifier={auth:{
    async signInWithPassword(credentials){calls.push(['verify',credentials]);return wrongPassword?{error:{message:'Invalid login credentials'}}:{data:{user:{id:mismatch?'other':id},session:missingSession?null:{access_token:'verification-only'}}};},
    async signOut(options){calls.push(['cleanup',options]);return {error:null};}
  }};
  const db={auth:{getUser:async()=>({data:{user:{id,email:'customer@example.test'}}})},from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id,role,active:true}})};}};
  const clients={forToken:()=>db,anonymous:{},forPasswordVerification(){calls.push(['new-client']);return verifier;},admin:configured?{
    async rpc(name,args){calls.push(['preflight',name,args]);return {data:true,error:preflightError};},
    auth:{admin:{async deleteUser(...args){calls.push(['delete',...args]);return {data:{user:{id}},error:deleteError};}}}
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
test('Auth deletion failure is recoverable and does not expose provider details',async()=>{
  const h=harness({deleteError:{message:'secret provider detail'}});const r=await h.remove();assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(r.body),/secret provider/);assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);
});
test('customer deletion hard-deletes only the authenticated identity after password and preflight checks',async()=>{
  const h=harness();const r=await h.remove();assert.equal(r.status,200);assert.deepEqual(r.body,{data:{deleted:true}});
  assert.deepEqual(h.calls,[['new-client'],['verify',{email:'customer@example.test',password:'current password'}],['preflight','check_customer_deletion',{p_user_id:id}],['delete',id,false],['cleanup',{scope:'local'}]]);
  assert.match(r.headers['cache-control'],/no-store/);
});
test('password attempts are rate limited independently for the authenticated customer',async()=>{
  const h=harness({wrongPassword:true});for(let n=0;n<5;n++)assert.equal((await h.remove()).status,400);
  const r=await h.remove();assert.equal(r.status,429);assert.equal(h.calls.filter(c=>c[0]==='verify').length,5);
});
