import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import request from 'supertest';
import {loadConfig} from '../src/config.js';
import {createApp} from '../src/app.js';
import entrypoint from '../app.js';

const production={NODE_ENV:'production',VERCEL:'1',APP_URL:'https://restaurant.example',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',SUPABASE_SECRET_KEY:'sb_secret_fixture'};
test('serverless entrypoint serves the existing API without opening its own listener',async()=>{
 const res=await request(entrypoint).get('/api/health');assert.equal(res.status,200);assert.equal(res.body.data.status,'ok');assert.equal(res.headers['x-powered-by'],undefined);
});
test('production fails closed for missing database credentials or an insecure app origin',()=>{
 for(const key of ['APP_URL','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY']){
  const env={...production};delete env[key];assert.throws(()=>loadConfig(env),new RegExp(key));
 }
 for(const url of ['http://restaurant.example','https://user:password@restaurant.example','https://restaurant.example/path','https://restaurant.example?token=bad'])assert.throws(()=>loadConfig({...production,APP_URL:url}),/APP_URL/);
 assert.equal(loadConfig(production).paymentsEnabled,false);
});
test('server credentials can never be accepted as a browser publishable key',()=>{
 const jwt='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.fixture';
 for(const key of ['sb_secret_do_not_publish',jwt])assert.throws(()=>loadConfig({SUPABASE_PUBLISHABLE_KEY:key}),/SUPABASE_PUBLISHABLE_KEY/);
});
test('all API responses including auth denials and rate limits are private and not cached',async()=>{
 const app=createApp({config:loadConfig({})});
 for(const path of ['/api/health','/api/config','/api/bookings','/api/not-found']){
  const res=await request(app).get(path);assert.equal(res.headers['cache-control'],'private, no-store');
 }
 for(let i=0;i<180;i++)await request(app).get('/api/health');
 const limited=await request(app).get('/api/health');assert.equal(limited.status,429);assert.equal(limited.headers['cache-control'],'private, no-store');
});
test('only Vercel deployment trusts the single platform proxy hop',async()=>{
 const local=createApp({config:loadConfig({})}),hosted=createApp({config:loadConfig(production),clients:null});
 local.get('/test-ip',(req,res)=>res.json({ip:req.ip}));hosted.get('/test-ip',(req,res)=>res.json({ip:req.ip}));
 assert.equal(local.get('trust proxy'),false);assert.equal(hosted.get('trust proxy'),1);
 const spoofed=await request(local).get('/test-ip').set('X-Forwarded-For','198.51.100.22');assert.notEqual(spoofed.body.ip,'198.51.100.22');
 const platform=await request(hosted).get('/test-ip').set('X-Forwarded-For','198.51.100.22, 203.0.113.44');assert.equal(platform.body.ip,'203.0.113.44');
 const res=await request(hosted).post('/api/bookings').set('Origin','https://evil.example').send({});assert.equal(res.status,403);
});
test('Vercel protects CDN assets and excludes local secrets from source uploads',async()=>{
 const vercel=JSON.parse(await readFile('vercel.json','utf8'));
 const headers=Object.fromEntries(vercel.headers.find(rule=>rule.source==='/(.*)').headers.map(h=>[h.key.toLowerCase(),h.value]));
 assert.match(headers['content-security-policy'],/script-src 'self'/);assert.match(headers['content-security-policy'],/frame-ancestors 'none'/);assert.match(headers['content-security-policy'],/upgrade-insecure-requests/);
 assert.equal(headers['x-content-type-options'],'nosniff');assert.equal(headers['x-frame-options'],'DENY');assert.match(headers['strict-transport-security'],/max-age=/);
 const ignore=await readFile('.vercelignore','utf8');for(const entry of ['.env','.env.*','.superpowers','tests','test-results'])assert.ok(ignore.split(/\r?\n/).includes(entry));
});
