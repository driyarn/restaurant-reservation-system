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
