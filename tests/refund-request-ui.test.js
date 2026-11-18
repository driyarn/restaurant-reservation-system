import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {receipt,reservationsView,bindReservations} from '../public/js/views/reservations.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const base={id:'booking',customer_id:'customer',kind:'table',status:'cancelled',starts_at:'2099-01-01T10:00:00Z',guests:2,total_centavos:10000,paid_centavos:8000,refund_percent:50,payments:[{id:'payment',status:'paid',method:'cash',amount_centavos:10000,refunds:[{amount_centavos:2000}]}],refund_requests:[]};
function setup(role='customer'){
 const dom=new JSDOM('<main></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.test'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData,Event:dom.window.Event});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={id:'customer',role};state.client=null;state.session=null;state.events=[];state.resources=[];state.packages=[];
 return dom;
}
async function show(booking=base,role='customer'){
 const dom=setup(role);globalThis.fetch=async()=>Response.json({data:booking});await receipt(booking.id);return dom;
}
test('paid customers directly cancel before start while Staff request approval',async()=>{
 for(const [role,label] of [['customer','Cancel reservation'],['staff','Request cancellation']]){
  const dom=await show({...base,status:'confirmed'},role);
  try{assert.equal(document.querySelector('#cancel-booking')?.textContent,label);}finally{dom.window.close();}
 }
});
test('an existing assistance request does not block direct customer cancellation; started bookings cannot cancel',async()=>{
 const dom=await show({...base,status:'pending',cancellation_request_id:'old-request'});
 try{assert.ok(document.querySelector('#cancel-booking'));}finally{dom.window.close();}
 const past=await show({...base,status:'confirmed',starts_at:'2020-01-01T00:00:00Z'});
 try{assert.equal(document.querySelector('#cancel-booking'),null);}finally{past.window.close();}
});
test('refund action sits next to Print and computes remaining policy from gross allocated paid',async()=>{
 const dom=await show();try{
  assert.equal(document.querySelector('#print-receipt').nextElementSibling?.textContent,'Request refund');
  document.querySelector('[data-request-refund]').click();
  assert.match(document.querySelector('dialog').textContent,/3,000?\.00|30\.00/);
  assert.equal(document.querySelector('[name="amount"]'),null);
  assert.ok(document.querySelector('[name="reason"]'));
 }finally{dom.window.close();}
});
test('zero remaining policy disables request and undefined policy permits administrator review',async()=>{
 for(const [booking,disabled] of [[{...base,refund_percent:0},true],[{...base,refund_percent:null,refund_requires_review:true},false]]){
  const dom=await show(booking);try{assert.equal(document.querySelector('[data-request-refund]')?.disabled,disabled);assert.match(document.querySelector('dialog').textContent,disabled?/policy.*exhausted/i:/administrator review/i);}finally{dom.window.close();}
 }
});
test('open refund requests prevent duplicate actions and show decision history safely',async()=>{
 const dom=await show({...base,refund_requests:[{id:'request',status:'approved',request_reason:'<script>bad()</script>',decision_reason:'Return at cashier',approved_amount_centavos:3000,requested_at:'2026-11-18T00:00:00Z'}]});
 try{assert.equal(document.querySelector('[data-request-refund]')?.disabled,true);assert.match(document.querySelector('dialog').textContent,/approved.*awaiting.*return/i);assert.match(document.querySelector('dialog').textContent,/Return at cashier/);assert.equal(document.querySelector('script'),null);}finally{dom.window.close();}
});
test('refund request sends only reason, blocks repeat submissions and keeps API rejection visible',async()=>{
 const dom=await show();try{
  document.querySelector('[data-request-refund]').click();const form=document.querySelector('form');form.elements.reason.value='Please return my deposit';
  let release;const pending=new Promise(resolve=>{release=resolve;});const calls=[];globalThis.fetch=(path,options)=>{calls.push({path,body:JSON.parse(options.body)});return pending;};
  form.dispatchEvent(new window.Event('submit',{cancelable:true}));form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
  assert.equal(calls.length,1);assert.deepEqual(calls[0],{path:'/api/bookings/booking/refund-request',body:{reason:'Please return my deposit'}});
  release(Response.json({error:{message:'A refund request is already open'}},{status:409}));await tick();await tick();assert.match(form.textContent,/already open/);assert.equal(form.querySelector('[type="submit"]').disabled,false);
 }finally{dom.window.close();}
});
test('only administrators review pending requests and approval sets amount without marking money returned',async()=>{
 const booking={...base,refund_requests:[{id:'request',status:'pending',request_reason:'Deposit return'}]};
 for(const role of ['customer','staff','admin','super_admin']){
  const dom=await show(booking,role);try{
   const button=document.querySelector('[data-approve-refund-request]');assert.equal(Boolean(button),['admin','super_admin'].includes(role));
   if(button){button.click();const form=document.querySelector('form');assert.equal(form.elements.amount.max,'30.00');assert.match(document.querySelector('dialog').textContent,/does not.*return money/i);form.elements.reason.value='Policy verified';form.elements.amount.value='25.00';let sent;globalThis.fetch=async(path,options)=>{if(options.method==='POST')sent={path,body:JSON.parse(options.body)};return Response.json({data:booking});};form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();assert.deepEqual(sent,{path:'/api/bookings/booking/refund-requests/request/approve',body:{amount_centavos:2500,reason:'Policy verified'}});assert.ok(document.querySelector('#print-receipt'));}
  }finally{dom.window.close();}
 }
});
test('late reconciliation money remains requestable outside an exhausted ordinary policy',async()=>{
 const dom=await show({...base,refund_percent:0,payments:[...base.payments,{status:'paid',reconciliation_required:true,amount_centavos:5000,refunds:[{amount_centavos:1000}]}]});
 try{assert.equal(document.querySelector('[data-request-refund]').disabled,false);document.querySelector('[data-request-refund]').click();assert.match(document.querySelector('dialog').textContent,/40\.00/);}finally{dom.window.close();}
});
test('fully refunded and active reservations have no refund request action',async()=>{
 for(const booking of [{...base,status:'confirmed'},{...base,payments:[{status:'paid',amount_centavos:10000,refunds:[{amount_centavos:10000}]}]}]){
  const dom=await show(booking);try{assert.equal(document.querySelector('[data-request-refund]'),null);}finally{dom.window.close();}
 }
});
test('declining requires a reason and refreshes the receipt while retaining fulfilled and declined history',async()=>{
 const booking={...base,refund_requests:[{id:'request',status:'pending',request_reason:'Deposit return'},{id:'old',status:'fulfilled',request_reason:'Prior return',approved_amount_centavos:1000,fulfilled_at:'2026-11-18T00:00:00Z'}]};
 const dom=await show(booking,'admin');try{
  assert.match(document.querySelector('dialog').textContent,/Fulfilled.*confirmed money returned/i);document.querySelector('[data-decline-refund-request]').click();const form=document.querySelector('form');assert.equal(form.elements.reason.required,true);assert.equal(form.elements.amount,undefined);form.elements.reason.value='Policy already exhausted';let sent;
  globalThis.fetch=async(path,options)=>{if(options.method==='POST')sent={path,body:JSON.parse(options.body)};return Response.json({data:{...booking,refund_requests:[{...booking.refund_requests[0],status:'declined',decision_reason:'Policy already exhausted'}]}});};
  form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();assert.deepEqual(sent,{path:'/api/bookings/booking/refund-requests/request/decline',body:{reason:'Policy already exhausted'}});assert.match(document.querySelector('dialog').textContent,/Declined/);assert.match(document.querySelector('dialog').textContent,/Policy already exhausted/);assert.equal(document.querySelector('[data-approve-refund-request]'),null);
 }finally{dom.window.close();}
});
test('assistance filter includes pending and approved refunds and excludes fulfilled history',async()=>{
 const dom=setup('staff');try{
  const rows=['pending','approved','fulfilled'].map(status=>({...base,id:status,refund_requests:[{status}]}));globalThis.fetch=async()=>Response.json({data:rows});document.querySelector('main').innerHTML=await reservationsView();bindReservations();const filter=document.querySelector('#assistance-only');filter.checked=true;filter.dispatchEvent(new window.Event('change'));
  assert.deepEqual([...document.querySelectorAll('#bookings-list [data-booking]')].map(b=>b.dataset.booking),['pending','approved']);
 }finally{dom.window.close();}
});
test('a refund submission finishing after dismissal does not reopen the dialog',async()=>{
 const dom=await show();let release;
 try{
  document.querySelector('[data-request-refund]').click();const form=document.querySelector('form');form.elements.reason.value='Please return deposit';const pending=new Promise(resolve=>{release=resolve;});let reads=0;
  globalThis.fetch=async(path,options)=>{if(options.method==='POST')return pending;reads++;return Response.json({data:base});};
  form.dispatchEvent(new window.Event('submit',{cancelable:true}));document.querySelector('dialog').close();release(Response.json({data:{status:'pending'}}));await tick();await tick();assert.equal(document.querySelector('dialog').open,false);assert.equal(reads,0);
 }finally{release?.(Response.json({data:{}}));dom.window.close();}
});
