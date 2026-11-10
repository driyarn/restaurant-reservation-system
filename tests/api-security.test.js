import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function appFor(role='customer',active=true) {
  const db={auth:{getUser:async()=>({data:{user:{id:'11111111-1111-4111-8111-111111111111',email:'test@example.com'}}})},from(){return {select(){return this;},eq(){return this;},then(resolve){return Promise.resolve({data:[]}).then(resolve);},maybeSingle:async()=>({data:{id:'11111111-1111-4111-8111-111111111111',role,active,display_name:'Test',status:'paid',method:'cash'}})};},rpc:async()=>({data:{id:'created'}})};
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
for (const role of ['admin','super_admin']) test(`${role} directory includes Auth emails for the requested profile page`,async()=>{
  const profile={id:'22222222-2222-4222-8222-222222222222',role:'staff',active:true,display_name:'Test Staff'};
  const db={
    auth:{getUser:async()=>({data:{user:{id:'11111111-1111-4111-8111-111111111111'}}})},
    from(){return {
      select(){return this;},eq(){return this;},order(){return this;},
      maybeSingle:async()=>({data:{role,active:true}}),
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
test('staff catalog mutation requires Super Admin',async()=>{
  const r=await request(appFor('staff')).post('/api/packages').set('Authorization','Bearer test').send({title:'Anything'});
  assert.equal(r.status,403);
});
const id='22222222-2222-4222-8222-222222222222';
test('an existing Admin session cannot manage Catalog or accounts',async()=>{
  const admin=request(appFor('admin'));
  for (const [method,path,body] of [
    ['post','/api/packages',{title:'Rejected before validation'}],
    ['patch',`/api/resources/${id}`,{label:'Changed'}],
    ['delete',`/api/events/${id}`,{}],
    ['post',`/api/events/${id}/unarchive`,{reason:'Restore for review'}],
    ['patch',`/api/users/${id}`,{role:'staff',reason:'Change role'}],
  ]) assert.equal((await admin[method](path).set('Authorization','Bearer test').send(body)).status,403,`${method} ${path}`);
});
test('Super Admin inherits operational and accounting routes',async()=>{
  const superAdmin=request(appFor('super_admin'));
  for (const [method,path,body,status] of [
    ['get','/api/accounting',{},200],
    ['post',`/api/bookings/${id}/confirm`,{},200],
    ['post','/api/tickets/check-in',{code:id,event_id:id},200],
    ['post',`/api/bookings/${id}/payments/cash`,{amount_centavos:100,idempotency_key:'test-payment'},201],
    ['post',`/api/payments/${id}/refunds`,{amount_centavos:100,idempotency_key:'test-refund',reason:'Cash return'},201],
  ]) assert.equal((await superAdmin[method](path).set('Authorization','Bearer test').send(body)).status,status,`${method} ${path}`);
});
test('Super Admin can submit Staff and Admin updates through REST only',async()=>{
  const superAdmin=request(appFor('super_admin'));
  for (const [role,status] of [['staff',200],['admin',200],['customer',400],['super_admin',400]]) {
    const result=await superAdmin.patch(`/api/users/${id}`).set('Authorization','Bearer test').send({role,reason:'Role review'});
    assert.equal(result.status,status,role);
  }
});
test('missing PayMongo credentials do not create pretend checkout',async()=>{
  const r=await request(appFor()).post('/api/bookings/22222222-2222-4222-8222-222222222222/checkout').set('Authorization','Bearer test').send({idempotency_key:'test-checkout'});
  assert.equal(r.status,503);
});
