import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const value = { title:'A new menu', message:'Seasonal dining awaits.', audience:'public', status:'draft', starts_at:null, ends_at:null, placement:'announcement', target_id:null };
function setup(){
 const calls=[]; const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='read_promotional_content'?[]:{id:'81000000-0000-4000-8000-000000000001',...args.p_content}};},from:()=>({select(){return this;},eq(){return this;},order:async()=>({data:[]})})};
 const clients={admin,forToken:role=>({auth:{getUser:async()=>({data:{user:{id:'81000000-0000-4000-8000-000000000002'}}})},from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'81000000-0000-4000-8000-000000000002',role,active:role!=='inactive'}})})})};
 return {http:request(createApp({config:loadConfig({}),clients})),calls};
}
test('promotional reads derive customer audience from validated identity, never query parameters',async()=>{
 const {http,calls}=setup();
 await http.get('/api/content/promotions?customer=true').expect(200);
 assert.equal(calls.at(-1).args.p_customer,false);
 await http.get('/api/content/promotions').set('Authorization','Bearer customer').expect(200);
 assert.equal(calls.at(-1).args.p_customer,true);
 await http.get('/api/content/promotions').set('Authorization','Bearer admin').expect(200);
 assert.equal(calls.at(-1).args.p_customer,false);
 await http.get('/api/content/promotions').set('Authorization','Bearer inactive').expect(403);
});
test('only Super Admin can manage promotions with strict schedules, audience, placement and copy-only payloads',async()=>{
 const {http,calls}=setup(); const route='/api/settings/announcements';
 await http.post(route).send(value).expect(401);
 for(const role of ['customer','staff','admin']) await http.post(route).set('Authorization','Bearer '+role).send(value).expect(403);
 const put=body=>http.post(route).set('Authorization','Bearer super_admin').send(body);
 await put(value).expect(201); assert.equal(calls.at(-1).name,'change_promotional_content');
 for(const patch of [{audience:'staff'},{placement:'checkout'},{starts_at:'2026-11-11T00:00'},{starts_at:'2026-11-12T00:00:00+08:00',ends_at:'2026-11-11T00:00:00+08:00'},{discount:20},{target_id:'81000000-0000-4000-8000-000000000003'}]) await put({...value,...patch}).expect(400);
 await http.post('/api/settings/boosts').set('Authorization','Bearer super_admin').send({...value,placement:'package',target_id:'81000000-0000-4000-8000-000000000003'}).expect(201);
 await http.post('/api/settings/boosts').set('Authorization','Bearer super_admin').send({...value,placement:'package'}).expect(400);
 await http.delete(route+'/81000000-0000-4000-8000-000000000001').set('Authorization','Bearer super_admin').expect(200);
 assert.equal(calls.at(-1).args.p_action,'archive');
});
test('unconfigured promotional reads remain runnable',async()=>{
 const http=request(createApp({config:loadConfig({}),clients:null}));
 await http.get('/api/content/promotions').expect(200).expect(res=>assert.deepEqual(res.body.data,[]));
});

test('promotion settings expose editable copy, Manila schedules and distinct preview without fabricated performance',async()=>{
 const {state}=await import('../public/js/core.js');
 const {settingsView,settingsTitle}=await import('../public/js/views/settings.js');
 state.session={access_token:'fixture'};
 const previous=globalThis.fetch;
 globalThis.fetch=async url=>({ok:true,json:async()=>({data:[]})});
 try {
  assert.equal(settingsTitle('/settings/announcements'),'Announcements');
  const html=await settingsView('/settings/announcements');
  for(const name of ['title','message','audience','status','starts_at','ends_at']) assert.ok(html.includes('name="'+name+'"'));
  assert.match(html,/Asia\/Manila/); assert.match(html,/Preview/);
  const boosts=await settingsView('/settings/boosts');
  assert.match(boosts,/target_id/); assert.doesNotMatch(boosts,/21,410|12,480|15% discount/);
 } finally {globalThis.fetch=previous;state.session=null;}
});
test('announcement and card renderers escape promotional copy and leave package price intact',async()=>{
 const {state}=await import('../public/js/core.js');
 const {home}=await import('../public/js/views/public.js');
 const {offerCard}=await import('../public/js/views/catalog.js');
 state.promotions=[{id:'one',kind:'announcement',title:'<img>',message:'<script>'},{kind:'boost',placement:'package',target_id:'pkg',title:'Featured',message:'Explore now'}];
 assert.match(home(),/&lt;script&gt;/);
 const card=offerCard({id:'pkg',published:true,title:'Dining',min_guests:1,max_guests:5,unit_price_centavos:123400});
 assert.match(card,/Featured/);assert.match(card,/1,234/);
 state.promotions=[];
});

