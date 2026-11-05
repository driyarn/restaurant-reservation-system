import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function appFor(role='customer',active=true) {
  const db={auth:{getUser:async()=>({data:{user:{id:'11111111-1111-4111-8111-111111111111',email:'test@example.com'}}})},from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'11111111-1111-4111-8111-111111111111',role,active,display_name:'Test'}})};},rpc:async()=>({data:{id:'created'}})};
  return createApp({config:loadConfig({}),clients:{forToken:()=>db,anonymous:db}});
}
test('staff cannot open accounting even by calling REST directly',async()=>{
  const r=await request(appFor('staff')).get('/api/accounting').set('Authorization','Bearer test');
  assert.equal(r.status,403);
});
test('customer cannot change roles by calling user endpoint',async()=>{
  const r=await request(appFor()).patch('/api/users/22222222-2222-4222-8222-222222222222').set('Authorization','Bearer test').send({role:'admin',reason:'test'});
  assert.equal(r.status,403);
});
test('staff cannot read the admin user directory',async()=>{
  const r=await request(appFor('staff')).get('/api/users').set('Authorization','Bearer test');
  assert.equal(r.status,403);
});
test('admin directory includes Auth emails for the requested profile page',async()=>{
  const profile={id:'22222222-2222-4222-8222-222222222222',role:'staff',active:true,display_name:'Test Staff'};
  const db={
    auth:{getUser:async()=>({data:{user:{id:'11111111-1111-4111-8111-111111111111'}}})},
    from(){return {
      select(){return this;},eq(){return this;},order(){return this;},
      maybeSingle:async()=>({data:{role:'admin',active:true}}),
      range:async(start,end)=>{
        assert.deepEqual([start,end],[1,1]);
        return {data:[profile],count:2};
      }
    };},
    async rpc(name,args){
      assert.equal(name,'admin_user_emails');
      assert.deepEqual(args,{p_ids:[profile.id]});
      return {data:[{id:profile.id,email:'staff@example.com'}]};
    }
  };
  const app=createApp({config:loadConfig({}),clients:{forToken:()=>db,anonymous:db}});
  const r=await request(app).get('/api/users?limit=1&offset=1').set('Authorization','Bearer test');
  assert.equal(r.status,200);
  assert.deepEqual(r.body,{data:[{...profile,email:'staff@example.com'}],meta:{total:2,limit:1,offset:1}});
});
test('inactive identity is rejected independently of JWT claims',async()=>{
  const r=await request(appFor('customer',false)).get('/api/me').set('Authorization','Bearer test');
  assert.equal(r.status,403);
});
test('profile input cannot smuggle role or active fields',async()=>{
  const r=await request(appFor()).patch('/api/me').set('Authorization','Bearer test').send({display_name:'Safe',role:'admin'});
  assert.equal(r.status,400);
});
test('booking price owner and status are not accepted from browser',async()=>{
  const r=await request(appFor()).post('/api/bookings').set('Authorization','Bearer test').send({kind:'event',event_id:'22222222-2222-4222-8222-222222222222',guests:1,idempotency_key:'test-booking-id',total_centavos:1,status:'confirmed'});
  assert.equal(r.status,400);
});
test('customer cannot record cash',async()=>{
  const r=await request(appFor()).post('/api/bookings/22222222-2222-4222-8222-222222222222/payments/cash').set('Authorization','Bearer test').send({amount_centavos:100,idempotency_key:'test-payment'});
  assert.equal(r.status,403);
});
test('staff catalog mutation requires admin',async()=>{
  const r=await request(appFor('staff')).post('/api/packages').set('Authorization','Bearer test').send({title:'Anything'});
  assert.equal(r.status,403);
});
test('missing PayMongo credentials do not create pretend checkout',async()=>{
  const r=await request(appFor()).post('/api/bookings/22222222-2222-4222-8222-222222222222/checkout').set('Authorization','Bearer test').send({idempotency_key:'test-checkout'});
  assert.equal(r.status,503);
});
