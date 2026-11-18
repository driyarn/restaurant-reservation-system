import test from 'node:test';
import assert from 'node:assert/strict';
import { processRefundRoutes } from '../src/features/payments/process-routes.js';
const id='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const body={request_id:requestId,amount_centavos:100,idempotency_key:'refund-key',confirm:true};
async function invoke(router,path,method,{role='admin',body:input=body,db}={}){
 const layer=router.stack.find(l=>l.route?.path===path && l.route.methods[method]);
 const req={actor:{role},body:input,params:{id,operationId:requestId},db};
 let result;const res={json:value=>{result=value;return res;},status:()=>res};
 async function run(i){if(i>=layer.route.stack.length)return;return layer.route.stack[i].handle(req,res,error=>{if(error)throw error;return run(i+1);});}
 await run(0);return result;
}
for(const role of ['customer','staff'])test(`${role} cannot process or check provider refunds`,async()=>{
 const router=processRefundRoutes({clients:{admin:{}},xendit:{}});
 for(const path of ['/payments/:id/process-refund','/payments/:id/refund-operations/:operationId/check'])await assert.rejects(invoke(router,path,'post',{role}),e=>e.status===403);
});
for(const input of [{...body,confirm:false},{...body,confirm:'true'},{...body,provider_payment_id:'py-forged'}])test(`strict explicit confirmation: ${JSON.stringify(input)}`,async()=>{
 const router=processRefundRoutes({clients:{admin:{}},xendit:{}});
 await assert.rejects(invoke(router,'/payments/:id/process-refund','post',{body:input}),e=>e.status===400);
});
test('processing readiness is independent from checkout enabled flag',async()=>{
 let calls=0;const router=processRefundRoutes({config:{paymentsEnabled:false},clients:{admin:{}},xendit:{}});
 const db={rpc:async(name)=>{calls++;assert.equal(name,'prepare_xendit_refund');return {data:{id,reference_id:id,payment_id:id,request_id:requestId,amount_centavos:100,status:'succeeded'}};}};
 const result=await invoke(router,'/payments/:id/process-refund','post',{db});assert.equal(calls,1);assert.equal(result.data.status,'succeeded');
});
test('customer operation listing uses scoped RLS db and never mutations',async()=>{
 const filters=[];const q={select:()=>q,eq:(...args)=>{filters.push(args);return q;},order:()=>q,limit:()=>q,then:resolve=>resolve({data:[]})};
 const router=processRefundRoutes({clients:{admin:{rpc:()=>assert.fail('mutation')}}});
 const result=await invoke(router,'/payments/:id/refund-operations','get',{role:'customer',db:{from:table=>{assert.equal(table,'xendit_refund_operations');return q;}}});
 assert.deepEqual(result,{data:[]});assert.deepEqual(filters,[['payment_id',id]]);
});
