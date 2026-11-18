import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';
const id='11111111-1111-4111-8111-111111111111';
const pending={id,role:'customer',active:false,deletion_requested_at:new Date().toISOString(),delete_after:new Date(Date.now()+86400000).toISOString()};
function fixture(profile){const db={auth:{getUser:async()=>({data:{user:{id,email:'fixture@example.test'}}})},from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:profile})})};return createApp({config:loadConfig({}),clients:{forToken:()=>db}});}
test('only an authenticated pending customer before the deadline receives a restoration prompt signal',async()=>{
 const response=await request(fixture(pending)).get('/api/me').set('Authorization','Bearer verified');
 assert.equal(response.status,403);assert.equal(response.body.error.code,'ACCOUNT_RESTORE_AVAILABLE');assert.equal(response.body.data,undefined);assert.doesNotMatch(JSON.stringify(response.body),/fixture@example|11111111/);
 assert.equal((await request(fixture(pending)).get('/api/me')).status,401);
});
for(const profile of [null,{...pending,deletion_requested_at:null,delete_after:null},{...pending,delete_after:new Date(Date.now()-1).toISOString()},{...pending,deleted_at:new Date().toISOString()},{...pending,role:'staff'},{...pending,role:'admin'}])test('suspended, expired, deleted and operations profiles cannot receive restoration signal',async()=>{
 const response=await request(fixture(profile)).get('/api/me').set('Authorization','Bearer verified');assert.equal(response.status,403);assert.equal(response.body.error.code,'INACTIVE_ACCOUNT');
});

function hiddenProfileFixture(profile,{invalidToken=false,lookupError=false}={}){
 const calls=[];
 const db={auth:{getUser:async()=>invalidToken?{error:{message:'invalid'}}:{data:{user:{id,email:'fixture@example.test'}}}},from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:null})})};
 const admin={from:table=>({select:columns=>({eq:(column,value)=>{calls.push({table,columns,column,value});return {maybeSingle:async()=>({data:profile,error:lookupError?{message:'private database detail'}:null})};}})})};
 return {calls,app:createApp({config:loadConfig({}),clients:{forToken:()=>db,admin}})};
}
test('RLS-hidden pending customer is detected through a scoped server-only lookup without granting private access',async()=>{
 for(const path of ['/api/me','/api/bookings','/api/payments','/api/users']){
  const f=hiddenProfileFixture(pending);const response=await request(f.app).get(path+'?id=another-user').set('Authorization','Bearer verified');
  assert.equal(response.status,403);assert.equal(response.body.error.code,'ACCOUNT_RESTORE_AVAILABLE');assert.equal(response.body.data,undefined);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].column,'id');assert.equal(f.calls[0].value,id);assert.doesNotMatch(f.calls[0].columns,/\*|email|phone|display_name/);
 }
});
for(const profile of [null,{...pending,active:true},{...pending,deletion_requested_at:null},{...pending,delete_after:new Date(Date.now()-1).toISOString()},{...pending,deleted_at:new Date().toISOString()},{...pending,role:'staff'},{...pending,role:'admin'}])test('server-only fallback never authorizes hidden active, suspended, expired, deleted or operations profiles',async()=>{
 const f=hiddenProfileFixture(profile);const response=await request(f.app).get('/api/me').set('Authorization','Bearer verified');assert.equal(response.status,403);assert.equal(response.body.error.code,'INACTIVE_ACCOUNT');
});
test('invalid tokens never reach privileged profile lookup',async()=>{const f=hiddenProfileFixture(pending,{invalidToken:true});assert.equal((await request(f.app).get('/api/me').set('Authorization','Bearer invalid')).status,401);assert.equal(f.calls.length,0);});
test('lookup errors fail closed without exposing provider details',async()=>{const f=hiddenProfileFixture(pending,{lookupError:true});const response=await request(f.app).get('/api/me').set('Authorization','Bearer verified');assert.equal(response.status,503);assert.doesNotMatch(JSON.stringify(response.body),/private database detail/);});
