import test from 'node:test';
import assert from 'node:assert/strict';
import { processXenditRefund, checkXenditRefund, runPendingXenditRefunds } from '../src/features/payments/process-refund.js';
import { createXendit } from '../src/features/payments/xendit.js';

const operation = { id:'11111111-1111-4111-8111-111111111111', payment_id:'22222222-2222-4222-8222-222222222222', request_id:'33333333-3333-4333-8333-333333333333', reference_id:'11111111-1111-4111-8111-111111111111', amount_centavos:12550, status:'creating' };
const payment = {id:operation.payment_id,method:'xendit',status:'paid',provider_payment_id:'py-original'};
const refund = {refund_id:'rfd-original',payment_id:'py-original',reference_id:operation.reference_id,amount:125.5,currency:'PHP',status:'SUCCEEDED'};
function harness({submit=true,list=[],create=refund,retrieve=refund}={}) {
 const writes=[];let posts=0;let claimed=false;
 const db={rpc:async(name,args)=>{assert.equal(name,'prepare_xendit_refund');return {data:operation};},from:()=>query(payment)};
 const admin={rpc:async(name,args)=>{
  if(name==='claim_xendit_refund'){const first=submit&&!claimed;claimed=true;return {data:{...operation,submit:first}};}
  assert.equal(name,'update_xendit_refund');writes.push(args.p_result);return {data:{...operation,status:args.p_result.status.toLowerCase()}};
 },from:()=>query(payment)};
 const provider={listRefunds:async()=>list,createRefund:async()=>{posts++;if(create instanceof Error)throw create;return create;},retrieveRefund:async()=>retrieve};
 return {db,clients:{admin},provider,writes,get posts(){return posts;}};
}
function query(value){const q={select:()=>q,eq:()=>q,in:()=>q,or:()=>q,not:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:value}),then:(resolve)=>resolve({data:Array.isArray(value)?value:[value]})};return q;}
function process(h){return processXenditRefund({...h,actor:{role:'admin'},paymentId:operation.payment_id,requestId:operation.request_id,amountCentavos:12550,idempotencyKey:'refund-key'});}

test('creates once and retrieves verified success before settlement',async()=>{
 const h=harness();await process(h);assert.equal(h.posts,1);assert.deepEqual(h.writes,[{status:'SUCCEEDED',refund_id:refund.refund_id,payment_id:refund.payment_id,amount_centavos:12550,currency:'PHP',reference_id:operation.reference_id}]);
});
test('uncertain creation never retries POST on duplicate process',async()=>{
 const h=harness({create:new Error('secret')});await process(h);await process(h);assert.equal(h.posts,1);assert.ok(h.writes.every(x=>x.status==='review'));
});
test('recovers existing matching refund without another POST',async()=>{
 const h=harness({list:[refund]});await process(h);assert.equal(h.posts,0);assert.equal(h.writes[0].status,'SUCCEEDED');
});
test('check never creates even with a creating operation',async()=>{
 const h=harness();h.provider.listRefunds=()=>assert.fail('an unclaimed operation has no provider attempt to check');
 const result=await checkXenditRefund({...h,operation});assert.equal(h.posts,0);assert.deepEqual(h.writes,[]);assert.equal(result,operation);
});
test('check interleaved after prepare preserves the original creation claim',async()=>{
 const h=harness();await checkXenditRefund({...h,operation:{...operation,creation_claimed_at:null}});
 assert.deepEqual(h.writes,[]);await process(h);assert.equal(h.posts,1);assert.equal(h.writes[0].status,'SUCCEEDED');
});
for(const change of [{amount:1},{currency:'USD'},{payment_id:'py-other'},{reference_id:'different'}])test(`mismatched retrieved refund is review: ${JSON.stringify(change)}`,async()=>{
 const h=harness({retrieve:{...refund,...change}});await process(h);assert.equal(h.writes[0].status,'review');
});
test('pending stays processing and verified FAILED alone releases attempt',async()=>{
 for(const status of ['PENDING','FAILED']){const r={...refund,status};const h=harness({list:[r],retrieve:r});await process(h);assert.equal(h.posts,0);assert.equal(h.writes[0].status,status==='PENDING'?'pending':'FAILED');}
});
test('ambiguous references and incomplete lists never create',async()=>{
 const h=harness({list:[refund,refund]});await process(h);assert.equal(h.posts,0);assert.equal(h.writes[0].status,'review');
 const p=harness();p.provider.listRefunds=async()=>({data:[],has_more:true});await process(p);assert.equal(p.posts,0);
});
test('service rejects non-admin before authenticated prepare',async()=>{
 const h=harness();await assert.rejects(processXenditRefund({...h,actor:{role:'staff'}}),e=>e.status===403);assert.equal(h.posts,0);
});
test('prepared operation amount must equal the explicitly confirmed amount before claim',async()=>{
 const h=harness();h.clients.admin.rpc=()=>assert.fail('mismatched confirmed amount must never be claimed');
 await assert.rejects(processXenditRefund({...h,actor:{role:'admin'},paymentId:operation.payment_id,requestId:operation.request_id,amountCentavos:100,idempotencyKey:'refund-key'}),e=>e.code==='REFUND_STATE');
 assert.equal(h.posts,0);assert.deepEqual(h.writes,[]);
});
test('bounded sweep checks existing operations without posting',async()=>{
 const h=harness();h.clients.admin.from=table=>query(table==='payments'?payment:[{...operation,status:'pending'}]);
 const result=await runPendingXenditRefunds({...h,limit:1});assert.equal(h.posts,0);assert.equal(result.checked,1);
});
test('provider list failure never posts and returns only safe operation status',async()=>{
 const h=harness();h.provider.listRefunds=async()=>{throw new Error('private-provider-details');};
 const result=await process(h);assert.equal(h.posts,0);assert.equal(result.status,'review');assert.doesNotMatch(JSON.stringify(result),/private-provider/);
});
test('unverified failed refund does not release reservation',async()=>{
 const h=harness({retrieve:{...refund,status:'FAILED',currency:'USD'}});await process(h);assert.deepEqual(h.writes,[{status:'review'}]);
});
test('create response must match operation before its ID is trusted',async()=>{
 const h=harness({create:{...refund,payment_id:'py-foreign'}});h.provider.retrieveRefund=()=>assert.fail('must not retrieve mismatched response');
 await process(h);assert.deepEqual(h.writes,[{status:'review'}]);
});
test('unknown provider statuses remain review rather than failed',async()=>{
 const h=harness({retrieve:{...refund,status:'CANCELLED'}});await process(h);assert.equal(h.writes[0].status,'review');
});
test('terminal operation check does not contact provider',async()=>{
 const h=harness();h.provider.listRefunds=()=>assert.fail('terminal operation must not contact provider');
 const done={...operation,status:'succeeded'};assert.equal(await checkXenditRefund({...h,operation:done}),done);
});
test('empty list may recover a saved verified refund without POST',async()=>{
 const h=harness();h.provider.listRefunds=async()=>[];
 await checkXenditRefund({...h,operation:{...operation,creation_claimed_at:'2026-11-18T00:00:00Z',provider_refund_id:refund.refund_id}});assert.equal(h.posts,0);assert.equal(h.writes[0].status,'SUCCEEDED');
});
test('adapter refund create/list uses V3 version, PHP major units and stable reference',async()=>{
 const calls=[];const api=createXendit({secretKey:'fake',fetchImpl:async(url,opts)=>{calls.push({url,opts});return Response.json(opts.method==='POST'?refund:[]);}});
 await api.createRefund({paymentId:'py-original',amountCentavos:12550,referenceId:operation.reference_id});await api.listRefunds('py-original');
 assert.equal(calls[0].url,'https://api.xendit.co/v3/refunds');assert.equal(calls[0].opts.headers['api-version'],'2024-11-11');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{payment_id:'py-original',amount:125.5,reason:'REQUESTED_BY_CUSTOMER',reference_id:operation.reference_id});
 assert.equal(calls[1].url,'https://api.xendit.co/v3/refunds?payment_id=py-original');assert.equal(calls[1].opts.method,'GET');
});
