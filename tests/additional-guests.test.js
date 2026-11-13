import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {bookingForm} from '../public/js/views/reservations.js';

const pkg={id:'flat',title:'Season Tasting',published:true,pricing_model:'flat',full_price_centavos:1000000,included_guests:30,extra_guest_price_centavos:100000,min_guests:1,max_guests:30,duration_minutes:120};
function setup(role='customer') {
 const dom=new JSDOM('<dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={id:'customer',role};state.packages=[pkg];state.events=[];
 state.resources=[{id:'room',kind:'private_room',capacity:32,label:'Room',active:true},{id:'smaller',kind:'private_room',capacity:31,label:'Smaller room',active:true}];
 const quotes=[];
 globalThis.fetch=async(url,options={})=>{if(url.endsWith('/quote')){const body=JSON.parse(options.body);quotes.push(body);return Response.json({data:{total_centavos:1000000+(body.guests-30)*100000}});}return Response.json({data:url==='/api/customers'?[{id:'customer',display_name:'Customer'}]:{events:[],occupancy:[]}});};
 return {dom,quotes};
}
for(const role of ['customer','staff','admin','super_admin'])test(`${role} uses bounded buttons rather than typing additional package guests`,async()=>{
 const {dom}=setup(role);try{
  await bookingForm({kind:'package',package_id:'flat',resource_id:'room'});
  const input=document.querySelector('[name=extra_guest_count]');
  assert.equal(input.readOnly,true,'Additional guests cannot be typed or pasted');
  const up=document.querySelector('[data-extra-step="1"]'),down=document.querySelector('[data-extra-step="-1"]');
  assert.ok(up&&down,'Explicit up/down controls are available on desktop and mobile');
  assert.equal(down.disabled,true);up.click();up.click();up.click();
  assert.equal(input.value,'2');assert.equal(up.disabled,true);
  down.click();assert.equal(input.value,'1');
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  assert.equal(input.value,'0');assert.equal(down.disabled,true);
 }finally{dom.window.close();}
});
test('additional guest controls reapply room bounds and update the authoritative quote',async()=>{
 const {dom,quotes}=setup();try{
  await bookingForm({kind:'package',package_id:'flat',resource_id:'room'});
  const f=document.querySelector('form'),input=f.elements.extra_guest_count;
  document.querySelector('[data-extra-step="1"]').click();document.querySelector('[data-extra-step="1"]').click();
  f.elements.resource_id.value='smaller';f.elements.resource_id.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(input.max,'1');assert.equal(input.value,'1');
  assert.equal(document.querySelector('[data-extra-step="1"]').disabled,true);
  f.elements.starts_date.value='2099-12-01';f.elements.starts_time.value='18:00';f.elements.starts_time.dispatchEvent(new window.Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,220));
  assert.equal(quotes.at(-1).guests,31);
 }finally{dom.window.close();}
});
test('editing additional guests keeps the saved package inclusion and booking quote identity',async()=>{
 const {dom,quotes}=setup();try{
  state.packages=[{...pkg,included_guests:40,full_price_centavos:9999999}];
  await bookingForm({...pkg,id:'saved',kind:'package',package_id:'flat',resource_id:'room',guests:32,extra_guest_count:2,starts_at:'2099-12-01T10:00:00Z'});
  const input=document.querySelector('[name=extra_guest_count]');
  assert.equal(input.value,'2');assert.equal(input.max,'2');
  document.querySelector('[data-extra-step="-1"]').click();
  await new Promise(r=>setTimeout(r,220));
  assert.equal(quotes.at(-1).id,'saved');assert.equal(quotes.at(-1).guests,31);
 }finally{dom.window.close();}
});
