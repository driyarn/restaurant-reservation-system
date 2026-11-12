import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state,localDate} from '../public/js/core.js';
import {bookingForm,reservationsView,bindReservations} from '../public/js/views/reservations.js';
import {offerCard,bindOffers} from '../public/js/views/catalog.js';
import {catalogView,bindCatalog} from '../public/js/views/operations.js';
const pkg={id:'flat',title:'Season Tasting',pricing_model:'flat',full_price_centavos:1000000,included_guests:30,extra_guest_price_centavos:100000,unit_price_centavos:200000,min_guests:1,max_guests:30,published:true,duration_minutes:120};
function setup(){const dom=new JSDOM('<main></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData});const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};state.user={id:'c',role:'customer'};state.packages=[pkg];state.events=[];state.resources=[{id:'room',kind:'private_room',label:'Room',capacity:40,active:true}];state.bookingKind='';return dom;}
test('flat package cards show full price and included guests; events show independent admission',()=>{
 const dom=setup();try{document.querySelector('main').innerHTML=offerCard(pkg);assert.match(document.querySelector('main').textContent,/10,000/);assert.match(document.querySelector('main').textContent,/30.*included/);assert.doesNotMatch(document.querySelector('main').textContent,/per guest/);
 document.querySelector('main').innerHTML=offerCard({id:'e',title:'Event',packages:pkg,admission_price_centavos:12300},{event:true});assert.match(document.querySelector('main').textContent,/123\.00/);
 }finally{dom.window.close();}
});
test('customer private package has numeric extras, next Manila day minimum and server quote',async()=>{
 const dom=setup();try{const calls=[];globalThis.fetch=async(url,options={})=>{calls.push([url,options.body&&JSON.parse(options.body)]);return Response.json({data:url.endsWith('/quote')?{total_centavos:1200000,included_guests:30,extra_guest_count:2}:{events:[],occupancy:[]}});};
 await bookingForm({kind:'package',package_id:'flat',resource_id:'room'});const f=document.querySelector('dialog form');assert.ok(f.elements.extra_guest_count);assert.equal(f.elements.extra_guest_count.min,'0');const tomorrow=localDate(new Date(Date.now()+86400000).toISOString()).slice(0,10);assert.equal(f.elements.starts_date.min,tomorrow);
 f.elements.extra_guest_count.value='2';f.elements.starts_date.value=tomorrow;f.elements.starts_time.value='18:00';f.elements.starts_time.dispatchEvent(new window.Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,350));assert.ok(calls.some(([url,body])=>url.endsWith('/quote')&&body.guests===32));assert.match(document.querySelector('#booking-quote').textContent,/12,000/);
 }finally{dom.window.close();}
});
test('catalog package editor exposes full price and included guests without perguest/minimum fields',async()=>{
 const dom=setup();try{state.user.role='super_admin';globalThis.fetch=async url=>Response.json({data:url.includes('/packages')?[pkg]:[]});document.querySelector('main').innerHTML=await catalogView();bindCatalog();document.querySelector('[data-edit-catalog]').click();const form=document.querySelector('dialog form');assert.ok(form.elements.included_guests);assert.equal(form.elements.full_price.value,'10000.00');assert.equal(form.elements.min_guests,undefined);assert.equal(form.elements.price,undefined);
 }finally{dom.window.close();}
});
test('reservation kind is retained through refresh and automatic API paging',async()=>{
 const dom=setup();try{state.user.role='staff';state.bookingKind='package';const urls=[];globalThis.fetch=async url=>{urls.push(url);return Response.json({data:[],meta:{total:0}});};document.querySelector('main').innerHTML=await reservationsView();bindReservations();assert.equal(document.querySelector('#booking-kind').value,'package');assert.ok(urls.includes('/api/bookings?kind=package'));document.querySelector('#booking-kind').value='event';document.querySelector('#booking-kind').dispatchEvent(new window.Event('change'));assert.equal(state.bookingKind,'event');document.querySelector('main').innerHTML=await reservationsView();assert.equal(document.querySelector('#booking-kind').value,'event');assert.ok(urls.includes('/api/bookings?kind=event'));
 }finally{dom.window.close();}
});

test('kind filter persists across a browser refresh and every automatic page keeps its scope',async()=>{
 const dom=setup();try{state.user.role='staff';delete state.bookingKind;window.sessionStorage.setItem('bookingKind','package');const urls=[];globalThis.fetch=async url=>{urls.push(url);return Response.json({data:[{id:url.includes('offset=')?'second':'first',kind:'package',status:'pending'}],meta:{total:2,limit:1}});};document.querySelector('main').innerHTML=await reservationsView();assert.equal(document.querySelector('#booking-kind').value,'package');assert.ok(urls.every(url=>url.includes('kind=package')));assert.ok(urls.some(url=>url.includes('offset=1')));
 }finally{dom.window.close();}
});
test('flat extra guest field enforces selected room capacity and preserves saved terms on edits',async()=>{
 const dom=setup();try{globalThis.fetch=async()=>Response.json({data:{events:[],occupancy:[]}});await bookingForm({id:'old',kind:'package',package_id:'flat',resource_id:'room',guests:32,pricing_model:'flat',included_guests:30,full_price_centavos:1000000,extra_guest_price_centavos:100000,extra_guest_count:2,starts_at:'2099-12-01T10:00:00Z'});const f=document.querySelector('dialog form');assert.equal(f.elements.extra_guest_count.value,'2');assert.equal(f.elements.extra_guest_count.max,'10');f.elements.extra_guest_count.value='11';assert.equal(f.elements.extra_guest_count.validity.rangeOverflow,true);
 }finally{dom.window.close();}
});

test('flat package details describe included seats rather than obsolete guest bounds',()=>{const dom=setup();try{document.querySelector('main').innerHTML=offerCard(pkg);bindOffers();document.querySelector('[data-package]').click();assert.doesNotMatch(document.querySelector('dialog').textContent,/1–30 guests/);assert.match(document.querySelector('dialog').textContent,/30 included guests/);}finally{dom.window.close();}});
