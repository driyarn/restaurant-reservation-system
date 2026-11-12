import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { paymentRoutes } from '../src/features/payments/routes.js';
import { loadConfig } from '../src/config.js';
import { errorHandler } from '../src/lib/errors.js';
const bookingId='11111111-1111-4111-8111-111111111111', paymentId='22222222-2222-4222-8222-222222222222';
const session={payment_session_id:'ps-661f87c614802d6c402cd82d',reference_id:paymentId,session_type:'PAY',mode:'PAYMENT_LINK',capture_method:'AUTOMATIC',status:'COMPLETED',currency:'PHP',country:'PH',amount:500,payment_id:'py-1402feb0-bb79-47ae-9d1e-e69394d3949c',payment_request_id:'pr-test'};
const paid={payment_id:session.payment_id,payment_request_id:'pr-test',status:'SUCCEEDED',currency:'PHP',country:'PH',request_amount:500,capture_method:'AUTOMATIC',captures:[{capture_amount:500}]};
function harness(options={}) {
 const calls=[];let claimed=false;
 const attempt={id:paymentId,booking_id:bookingId,method:'xendit',status:'creating',amount_centavos:50000,expires_at:new Date(Date.now()+1800000).toISOString(),created_at:new Date().toISOString(),...options.attempt};
 const db={rpc:async(name,args)=>{calls.push({name,args});if(name==='claim_provider_checkout'){if(claimed)return {error:{message:'CONFLICT: needs reconciliation'}};claimed=true;}return {data:args?.p_action==='create_checkout_attempt'||name==='claim_provider_checkout'?attempt:{...attempt,...args.p_payload}};},from:table=>{const q={select(){return q;},eq(){return q;},in(){return q;},maybeSingle:async()=>({data:table==='payments'?{...attempt,provider_checkout_id:session.payment_session_id,...options.stored}:{id:bookingId,package_title:'Table reservation'}}),then:r=>Promise.resolve({data:options.pending||[]}).then(r)};return q;}};
 const xendit={createCheckout:async input=>{calls.push({name:'createXendit',input});if(options.timeout)throw Error('secret');return {id:session.payment_session_id,url:'https://dev.xen.to/example',expiresAt:attempt.expires_at};},retrieveCheckout:async()=>({...session,...options.session}),retrievePayment:async()=>({...paid,...options.paid}),retrieveRefund:async()=>({refund_id:'rfd-1402feb0-8b79-85ae-9d1e-e69394d3949c',payment_id:paid.payment_id,status:'SUCCEEDED',currency:'PHP',amount:500,...options.refund})};
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.actor={id:bookingId,role:options.role||'customer'};req.db=db;next();});app.use(paymentRoutes({config:{paymentsEnabled:true,xenditWebhookToken:'callback-secret'},clients:{admin:db},xendit,paymongo:{createCheckout:()=>assert.fail('No new PayMongo checkout')}}));app.use(errorHandler);return {app,calls};
}
test('Xendit configured checkout requires server secrets and HTTPS; legacy credentials do not enable it',()=>{
 const env={APP_URL:'https://example.test',SUPABASE_SECRET_KEY:'server',XENDIT_SECRET_KEY:'xnd_development_fixture',XENDIT_WEBHOOK_TOKEN:'token'};
 assert.equal(loadConfig(env).paymentsEnabled,true);
 assert.equal(loadConfig({...env,APP_URL:'http://localhost:3000'}).paymentsEnabled,false);
 assert.equal(loadConfig({PAYMONGO_SECRET_KEY:'sk_test_fixture',PAYMONGO_WEBHOOK_SECRET:'token',SUPABASE_SECRET_KEY:'server'}).paymentsEnabled,false);
});
test('new checkout claims once and uses Xendit server amount; uncertain creation cannot POST again',async()=>{
 const {app,calls}=harness({timeout:true});
 assert.equal((await request(app).post(`/bookings/${bookingId}/checkout`).send({idempotency_key:'xendit-key'})).status,503);
 assert.equal((await request(app).post(`/bookings/${bookingId}/checkout`).send({idempotency_key:'xendit-key'})).status,409);
 assert.equal(calls.filter(c=>c.name==='createXendit').length,1);
 assert.equal(calls.find(c=>c.name==='createXendit').input.amountCentavos,50000);
});
test('Xendit callback verifies token, session and captured payment before trusted settlement',async()=>{
 const {app,calls}=harness();const body={event:'payment_session.completed',data:session};
 assert.equal((await request(app).post('/webhooks/xendit').send(body)).status,400);
 for(let i=0;i<2;i++)assert.equal((await request(app).post('/webhooks/xendit').set('x-callback-token','callback-secret').send(body)).status,200);
 const receipts=calls.filter(c=>c.name==='apply_provider_payment');assert.equal(receipts.length,2);
 assert.equal(receipts[0].args.p_payload.amount_centavos,50000);assert.deepEqual(receipts[0],receipts[1]);
});
test('mismatched or merely authorized Xendit payment never settles',async()=>{
 for(const options of [{session:{reference_id:bookingId}},{session:{amount:1}},{session:{capture_method:'MANUAL'}},{paid:{status:'AUTHORIZED'}},{paid:{payment_request_id:'pr-wrong'}},{paid:{currency:'USD'}},{paid:{captures:[{capture_amount:499}]}},{stored:{provider_checkout_id:'ps-other'}}]){
  const {app,calls}=harness(options);assert.equal((await request(app).post('/webhooks/xendit').set('x-callback-token','callback-secret').send({event:'payment_session.completed',data:session})).status,400);assert.equal(calls.some(c=>c.name==='apply_provider_payment'),false);
 }
});
test('Xendit refund retrieval must prove completed money return for this receipt',async()=>{
 for(const role of ['staff','admin','super_admin']){
  const {app,calls}=harness({role,stored:{status:'paid',provider_payment_id:paid.payment_id}});
  const res=await request(app).post(`/payments/${paymentId}/refunds`).send({amount_centavos:50000,provider_refund_id:'rfd-1402feb0-8b79-85ae-9d1e-e69394d3949c',reason:'Already returned',idempotency_key:'refund-key'});
  assert.equal(res.status,role==='staff'?403:201);assert.equal(calls.some(c=>c.name==='finalize_provider_refund'),role!=='staff');
 }
});
for(const [label,refund] of Object.entries({refund_id:{refund_id:'rfd-wrong'},payment_id:{payment_id:'py-wrong'},amount:{amount:499},currency:{currency:'USD'},status:{status:'PENDING'}})) test(`Xendit refund rejects mismatched ${label} without finalizing`,async()=>{
 const {app,calls}=harness({role:'admin',stored:{status:'paid',provider_payment_id:paid.payment_id},refund});
 const res=await request(app).post(`/payments/${paymentId}/refunds`).send({amount_centavos:50000,provider_refund_id:'rfd-1402feb0-8b79-85ae-9d1e-e69394d3949c',reason:'Already returned',idempotency_key:'refund-negative'});
 assert.equal(res.status,422);assert.equal(calls.some(c=>c.name==='finalize_provider_refund'),false);
});

test('Xendit adapter uses PHP major units, Basic auth, explicit automatic PAY and official retrieval versions',async()=>{
 const {createXendit}=await import('../src/features/payments/xendit.js');const calls=[];
 const api=createXendit({secretKey:'xnd_development_fixture',baseUrl:'https://example.test',fetchImpl:async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/sessions')?{...session,status:'ACTIVE',payment_link_url:'https://dev.xen.to/test'}:url.includes('/refunds/')?{refund_id:'rfd-test'}:url.includes('/payments/')?paid:session);}});
 await api.createCheckout({booking:{id:bookingId},amountCentavos:50000,referenceId:paymentId,expiresAt:new Date(Date.now()+1800000).toISOString()});
 const body=JSON.parse(calls[0].opts.body);assert.equal(body.amount,500);assert.equal(body.reference_id,paymentId);assert.equal(body.capture_method,'AUTOMATIC');assert.equal(body.session_type,'PAY');assert.equal(calls[0].opts.headers['Idempotency-Key'],undefined);
 await api.retrieveCheckout(session.payment_session_id);await api.retrievePayment(paid.payment_id);await api.retrieveRefund('rfd-test');
 assert.equal(calls[2].url,`https://api.xendit.co/v3/payments/${paid.payment_id}`);assert.equal(calls[3].opts.headers['api-version'],'2024-11-11');
});
