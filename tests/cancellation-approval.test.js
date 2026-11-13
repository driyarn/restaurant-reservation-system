import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {bookingRoutes} from '../src/features/bookings/routes.js';
import {errorHandler} from '../src/lib/errors.js';

const id='81000000-0000-4000-8000-000000000001';
const requestId='81000000-0000-4000-8000-000000000002';
function appFor(role,calls){
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.actor={id,role};req.db={rpc:async(name,args)=>{calls.push({name,args});return {data:{id},error:null};}};next();});app.use(bookingRoutes());app.use(errorHandler);return app;
}
test('Staff HTTP cancellation is request-only',async()=>{
 const calls=[];const app=appFor('staff',calls);
 assert.equal((await request(app).post(`/bookings/${id}/cancel`).send({reason:'Customer called'})).status,403);
 assert.equal(calls.length,0);
 assert.equal((await request(app).post(`/bookings/${id}/cancel-request`).send({reason:'Customer called'})).status,200);
 assert.equal(calls.at(-1).args.p_action,'request_cancellation');
});
test('Cancellation decisions require administrator role and validated request and reason',async()=>{
 for(const role of ['customer','staff','admin','super_admin'])for(const decision of ['approve','decline']){
  const calls=[];const app=appFor(role,calls);const permitted=['admin','super_admin'].includes(role);
  const response=await request(app).post(`/bookings/${id}/cancellation/${requestId}/${decision}`).send({reason:'Reviewed with guest'});
  assert.equal(response.status,permitted?200:403,`${role} ${decision}`);
  if(permitted){assert.equal(calls[0].args.p_action,`${decision}_cancellation`);assert.deepEqual(calls[0].args.p_payload,{id,request_id:requestId,reason:'Reviewed with guest'});
   assert.equal((await request(app).post(`/bookings/${id}/cancellation/not-uuid/${decision}`).send({reason:'Valid reason'})).status,400);
   assert.equal((await request(app).post(`/bookings/${id}/cancellation/${requestId}/${decision}`).send({reason:''})).status,400);
  }else assert.equal(calls.length,0);
 }
});
