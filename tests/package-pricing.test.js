import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {bookingRoutes} from '../src/features/bookings/routes.js';
import {catalogRoutes} from '../src/features/catalog/routes.js';
import {errorHandler} from '../src/lib/errors.js';
const id='70000000-0000-4000-8000-000000000001';
function fixture(){
 const calls=[];const rows=[{id:'one',kind:'table',total_centavos:0},{id:'two',kind:'package',total_centavos:1000000}];
 const db={from(table){let data=rows;return {select(){return this;},eq(k,v){calls.push(['eq',k,v]);data=data.filter(r=>r[k]===v);return this;},order(){return this;},range(){return this;},insert(v){calls.push(['insert',table,v]);return this;},update(v){calls.push(['update',table,v]);return this;},single:async()=>({data:{id}}),then(fn){return Promise.resolve({data,count:data.length}).then(fn);}};},async rpc(name,args){calls.push([name,args]);return {data:{total_centavos:1200000}};}};
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.db=db;req.actor={id,role:'super_admin'};next();});app.use(bookingRoutes());app.use(catalogRoutes());app.use(errorHandler);
 return {app,calls};
}
test('dashboard kind and booking kind filter reach scoped reads, including paging',async()=>{
 const {app,calls}=fixture();
 const rows=await request(app).get('/bookings?kind=package&limit=1&offset=0').expect(200);
 assert.equal(rows.body.data.length,1);assert.equal(rows.body.meta.total,1);assert.equal(rows.body.data[0].kind,'package');
 await request(app).get('/dashboard?kind=event').expect(200);
 assert.ok(calls.some(([name,args])=>name==='app_read'&&args.p_action==='summary'&&args.p_payload.kind==='event'));
 await request(app).get('/bookings?kind=invalid').expect(400);await request(app).get('/dashboard?kind=invalid').expect(400);
});
test('customer and Transactions clients use the authenticated authoritative quote endpoint',async()=>{
 const {app,calls}=fixture();const body={kind:'package',package_id:id,resource_id:id,guests:32,starts_at:'2030-01-02T10:00:00Z'};
 const result=await request(app).post('/bookings/quote').send(body).expect(200);
 assert.equal(result.body.data.total_centavos,1200000);assert.deepEqual(calls.at(-1),['booking_quote',{p_payload:body}]);
 await request(app).post('/bookings/quote').send({...body,guests:1.5}).expect(400);
});
test('new catalog packages store flat terms without obsolete perguest inputs',async()=>{
 const {app,calls}=fixture();
 await request(app).post('/packages').send({title:'New flat package',full_price_centavos:1000000,included_guests:30,duration_minutes:120,published:false}).expect(201);
 const saved=calls.find(c=>c[0]==='insert')[2];assert.equal(saved.pricing_model,'flat');assert.equal(saved.full_price_centavos,1000000);assert.equal(saved.included_guests,30);assert.equal(saved.unit_price_centavos,0);
 await request(app).patch('/packages/'+id).send({title:'Rename only'}).expect(200);
 const patch=calls.find(c=>c[0]==='update')[2];assert.deepEqual(patch,{title:'Rename only'});
});
