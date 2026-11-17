import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';

test('retired provider environment settings are ignored and absent from browser configuration',async()=>{
 const config=loadConfig({PAYMONGO_SECRET_KEY:'unused-retired-value',PAYMONGO_WEBHOOK_SECRET:'unused-secret',SUPABASE_SECRET_KEY:'server'});
 assert.equal(config.paymentsEnabled,false);
 for(const key of ['paymongoSecretKey','paymongoWebhookSecret','legacyPaymentsEnabled'])assert.equal(Object.hasOwn(config,key),false);
 const response=await request(createApp({config,clients:null})).get('/api/config');
 assert.equal(response.status,200);assert.equal(Object.hasOwn(response.body.data,'legacyPaymentsEnabled'),false);
 assert.doesNotMatch(JSON.stringify(response.body),/unused-retired-value|unused-secret/);
});

test('retired webhook has no route and cannot dispatch database or provider operations',async()=>{
 const app=createApp({config:loadConfig({}),clients:{admin:{rpc:()=>assert.fail('Retired callback must not mutate the database')}}});
 const response=await request(app).post('/api/webhooks/paymongo').send({data:{type:'checkout_session.payment.paid'}});
 assert.equal(response.status,404);assert.equal(response.body.error.code,'NOT_FOUND');
});
