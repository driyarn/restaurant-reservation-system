import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {state,field,submit,utcDate} from '../public/js/core.js';
import {bookingForm,reservationsView,bindReservations,receipt} from '../public/js/views/reservations.js';

function setup(){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,FormData:dom.window.FormData});
 window.scrollTo=()=>{};const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={role:'customer',display_name:'Test Customer'};state.client=null;state.session=null;state.config={};
 state.packages=[{id:'pkg',title:'Dinner',published:true,min_guests:4,max_guests:12,unit_price_centavos:100}];
 state.resources=[{id:'small',label:'Table',active:true,capacity:6},{id:'large',label:'Room',active:true,capacity:20}];
 state.events=[{id:'event',title:'Dinner evening',published:true,package_id:'pkg',capacity:30,starts_at:'2099-12-01T10:00:00Z',ends_at:'2099-12-01T12:00:00Z'}];
 globalThis.fetch=async()=>Response.json({data:{events:[{event_id:'event',capacity:30,available_guests:3}],occupancy:[]}});
 return dom;
}
function change(element,value){element.value=value;element.dispatchEvent(new window.Event('change',{bubbles:true}));}

test('Staff cancellation is request-only and pending requests expose decisions only to administrators',async()=>{
 const dom=setup();try{
 const booking={id:'booking',kind:'table',status:'confirmed',starts_at:'2099-12-01T10:00:00Z',ends_at:'2099-12-01T12:00:00Z',guests:2,total_centavos:50000,paid_centavos:50000,outstanding_centavos:0,payments:[],tickets:[]};
 globalThis.fetch=async()=>Response.json({data:booking});state.user.role='staff';
 await receipt('booking');assert.match(document.querySelector('#cancel-booking').textContent,/Request cancellation/);
 booking.cancellation_request_id='request';booking.cancellation_requested_at='2026-11-11T10:00:00Z';booking.cancellation_reason='Guest called';
 booking.cancellation_requests=[{id:'request',status:'pending',request_reason:'Guest called',requested_at:booking.cancellation_requested_at}];
 await receipt('booking');assert.equal(document.querySelector('#cancel-booking'),null);assert.equal(document.querySelector('[data-approve-cancellation]'),null);assert.match(document.querySelector('dialog').textContent,/Pending cancellation approval/);
 for(const role of ['admin','super_admin']){state.user.role=role;await receipt('booking');assert.ok(document.querySelector('[data-approve-cancellation]'));assert.ok(document.querySelector('[data-decline-cancellation]'));}
 state.user.role='customer';await receipt('booking');assert.equal(document.querySelector('[data-approve-cancellation]'),null);
 }finally{dom.window.close();}
});

test('required select prompts cannot be reselected, optional empty choices remain usable',()=>{
 const dom=setup();try{document.querySelector('#app').innerHTML=field('resource','Resource',{options:[{value:'',label:'Select a resource'},{value:'r',label:'Room'}]})+field('optional','Optional',{required:false,options:[{value:'',label:'None'}]});
 assert.equal(document.querySelector('#f-resource option').disabled,true);assert.equal(document.querySelector('#f-resource').value,'');assert.equal(document.querySelector('#f-optional option').disabled,false);
 }finally{dom.window.close();}
});
test('reservation time choices are fixed quarter hours rather than a native time picker',async()=>{
 const dom=setup();try{await bookingForm({kind:'table',resource_id:'small'});
 const f=document.querySelector('form');const times=f.elements.starts_time;
 assert.ok(times,'fixed time select exists');assert.equal(times.tagName,'SELECT');
 const values=[...times.options].map(o=>o.value).filter(Boolean);
 assert.equal(values.length,45);assert.deepEqual(values.slice(0,5),['12:00','12:15','12:30','12:45','13:00']);assert.equal(values.at(-1),'23:00');
 const labels=[...times.options].filter(o=>o.value).map(o=>o.text);assert.equal(labels[0],'12:00 PM');assert.equal(labels[4],'1:00 PM');assert.equal(labels.at(-1),'11:00 PM');
 change(f.elements.starts_date,'2099-12-01');change(times,'13:15');assert.equal(f.elements.starts_at.value,'2099-12-01T13:15');
 await bookingForm({id:'old',kind:'table',resource_id:'small',guests:2,starts_at:'2099-12-01T01:15:00Z'});
 const old=document.querySelector('form');assert.equal(old.elements.starts_at.value,'2099-12-01T09:15');assert.equal(old.elements.starts_time.required,false);assert.equal(old.checkValidity(),true);
 }finally{dom.window.close();}
});
test('required and reservation-status prompts are hidden from dropdown choices',async()=>{
 const dom=setup();try{document.querySelector('#app').innerHTML=field('choice','Choice',{options:[{value:'',label:'Choose'},{value:'valid',label:'Valid'}]});
 assert.equal(document.querySelector('option').hidden,true);
 globalThis.fetch=async()=>Response.json({data:[]});document.querySelector('#app').innerHTML=await reservationsView();assert.equal(document.querySelector('#booking-status option').hidden,true);
 }finally{dom.window.close();}
});
test('new table and package reservations use a valid guest count without a guest field',async()=>{
 const dom=setup();try{
 const payloads=[];
 globalThis.fetch=async(url,options={})=>{
  if(options.method==='POST'){payloads.push(JSON.parse(options.body));return Response.json({data:{}});}
  if(url==='/api/customers')return Response.json({data:[{id:'customer',display_name:'Test Customer'}]});
  return Response.json({data:{events:[],occupancy:[]}});
 };
 const completeTime=f=>{change(f.elements.starts_date,'2099-12-01');change(f.elements.starts_time,'13:15');};
 for(const [kind,guests] of [['table',1],['package',4]]){
  await bookingForm({kind,package_id:'pkg',resource_id:'small'});
  const f=document.querySelector('form');
  assert.equal(f.elements.guests,undefined);
  completeTime(f);
  f.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(payloads.at(-1)?.guests,guests);
 }
 state.user.role='staff';
 await bookingForm({kind:'package',package_id:'pkg',resource_id:'small',customer_id:'customer',guests:9});
 const f=document.querySelector('form');
 assert.equal(f.elements.guests,undefined);
 completeTime(f);
 assert.equal(f.elements.resource_id.checkValidity(),false);
 change(f.elements.resource_id,'large');
 f.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(payloads.at(-1)?.guests,9);
 }finally{dom.window.close();}
});
test('existing table reservations retain guest bounds when edited',async()=>{
 const dom=setup();try{
 await bookingForm({id:'existing',kind:'table',resource_id:'small',guests:7,starts_at:'2099-12-01T10:00:00Z'});const f=document.querySelector('form');assert.equal(f.elements.guests.max,'6');assert.equal(f.elements.guests.validity.rangeOverflow,true);
 }finally{dom.window.close();}
});
test('cancelled reservation details show the recorded reason as text',async()=>{
 const dom=setup();try{
 const reason='Schedule changed <b>unexpectedly</b>';
 globalThis.fetch=async()=>Response.json({data:{id:'cancelled',kind:'table',status:'cancelled',guests:1,total_centavos:0,cancelled_reason:reason}});
 await receipt('cancelled');
 const dialog=document.querySelector('dialog');
 assert.ok(dialog.textContent.includes(reason));
 assert.equal(dialog.querySelector('b'),null);
 }finally{dom.window.close();}
});
test('event guests use remaining availability and edits include their existing places',async()=>{
 const dom=setup();try{await bookingForm({kind:'event',event_id:'event',guests:4});let f=document.querySelector('form');assert.equal(f.elements.guests.min,'1');assert.equal(f.elements.guests.max,'3');assert.equal(f.elements.guests.validity.rangeOverflow,true);
 await bookingForm({id:'existing',kind:'event',event_id:'event',guests:5,status:'pending'});f=document.querySelector('form');assert.equal(f.elements.guests.max,'8');
 }finally{dom.window.close();}
});
test('date inputs and JS submissions accept only quarter-hour times',async()=>{
 const dom=setup();try{await bookingForm({kind:'table',resource_id:'small'});const time=document.querySelector('[name="starts_at"]');assert.equal(time.step,'900');assert.equal(Number(time.min.slice(14,16))%15,0);
 document.querySelector('#app').innerHTML='<form>'+field('time','Time',{type:'datetime-local',value:'2099-01-01T09:07'})+'<div data-form-error hidden></div><button type="submit">Save</button></form>';let saved=false;const f=document.querySelector('#app form');f.reportValidity=()=>true;await submit(f,()=>{saved=true;});assert.equal(saved,false);assert.match(f.textContent,/15.minute/i);assert.throws(()=>utcDate('2099-01-01T09:07'),/15.minute/i);const corrected=f.elements.time;corrected.value='2099-01-01T09:15';corrected.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(corrected.checkValidity(),true);await submit(f,()=>{saved=true;});assert.equal(saved,true);
 }finally{dom.window.close();}
});
test('status prompt is disabled and clear filter restores every reservation',async()=>{
 const dom=setup();try{globalThis.fetch=async()=>Response.json({data:[{id:'a',kind:'table',status:'pending',guests:1},{id:'b',kind:'table',status:'confirmed',guests:1}]});document.querySelector('#app').innerHTML=await reservationsView();bindReservations();const filter=document.querySelector('#booking-status');change(filter,'pending');assert.equal(document.querySelectorAll('#bookings-list tbody tr').length,1);assert.equal(filter.options[0].text,'Filter by status');assert.equal(filter.options[0].disabled,true);document.querySelector('#clear-booking-status').click();assert.equal(filter.value,'');assert.equal(document.querySelectorAll('#bookings-list tbody tr').length,2);}finally{dom.window.close();}
});
test('ticket navigation asset draws a ticket instead of a bounding rectangle',async()=>{
 const svg=await readFile(new URL('../public/assets/cc8d6.svg',import.meta.url),'utf8');assert.match(svg,/viewBox="0 0 16 16"/);assert.match(svg,/<path/);assert.doesNotMatch(svg,/id="Bounding box"/);
});

test('legacy reservation time is preserved on notes-only edit but changed times use quarter hours',async()=>{
 const dom=setup();try{
 let patch;
 globalThis.fetch=async(url,options={})=>{if(options.method==='PATCH'){patch=JSON.parse(options.body);return Response.json({data:{id:'existing'}});}return Response.json({data:{events:[],occupancy:[]}});};
 await bookingForm({id:'existing',kind:'table',resource_id:'small',guests:2,starts_at:'2099-12-01T01:07:23Z'});
 let f=document.querySelector('form');let time=f.elements.starts_at;
 assert.equal(time.checkValidity(),true);
 f.elements.notes.value='Changed notes';f.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
 assert.ok(patch,'notes-only edit must submit');assert.equal(Object.hasOwn(patch,'starts_at'),false);
 await bookingForm({id:'existing',kind:'table',resource_id:'small',guests:2,starts_at:'2099-12-01T01:07:23Z'});
 f=document.querySelector('form');time=f.elements.starts_at;patch=undefined;
 change(time,'2099-12-01T09:08');f.requestSubmit();await new Promise(resolve=>setImmediate(resolve));assert.equal(patch,undefined);
 change(time,'2099-12-01T09:15');f.requestSubmit();await new Promise(resolve=>setImmediate(resolve));assert.equal(patch.starts_at,'2099-12-01T01:15:00.000Z');
 }finally{dom.window.close();}
});
test('accounting navigation uses a chart glyph rather than a filled bounding box',async()=>{
 const svg=await readFile(new URL('../public/assets/9aaae.svg',import.meta.url),'utf8');
 assert.match(svg,/<path/);assert.doesNotMatch(svg,/id="Bounding box"/);
});

test('failed auth callbacks are consumed once and notices clear on navigation',async()=>{
 const dom=setup();try{
 history.replaceState(null,'','/?error=access_denied&error_description=Expired#/signin');state.user=null;
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null},error:new Error('Expired callback')}),onAuthStateChange:()=>{}}})};
 globalThis.fetch=async()=>Response.json({data:{supabaseUrl:'https://project.supabase.co',supabasePublishableKey:'test'}});
 const timer=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>{const handle=timer(fn,ms,...args);handle.unref?.();return handle;};
 try{await import('../public/js/app.js?tracker-auth');await new Promise(resolve=>setImmediate(resolve));}finally{globalThis.setTimeout=timer;}
 assert.equal(location.search,'');assert.equal(location.hash,'#/signin');assert.match(document.querySelector('#notifications').textContent,/Expired callback/);
 location.hash='/forgot';window.dispatchEvent(new window.HashChangeEvent('hashchange'));await new Promise(resolve=>setImmediate(resolve));assert.equal(document.querySelector('#notifications').textContent,'');
 }finally{dom.window.close();}
});
