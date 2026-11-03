import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {state,localDate} from '../public/js/core.js';
import {reservationsView,bindReservations} from '../public/js/views/reservations.js';

const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
for(const role of ['admin','staff'])test(`${role} calendar has a matching legend and round reservation markers`,async()=>{
 const dom=new JSDOM('<style>'+css+'</style><main></main>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location});
 // JSDOM does not resolve custom properties in color declarations.
 const green=window.getComputedStyle(document.documentElement).getPropertyValue('--green').trim();
 assert.ok(green);document.querySelector('style').textContent=css.replaceAll('var(--green)',green);
 state.user={role};state.session=null;state.client=null;state.events=[];state.resources=[];
 const current=localDate(new Date().toISOString()).slice(0,7);
 const bookings=[{id:'reserved',status:'confirmed',starts_at:current+'-08T04:00:00Z'},{id:'cancelled',status:'cancelled',starts_at:current+'-09T04:00:00Z'}];
 globalThis.fetch=async()=>Response.json({data:bookings});
 try{
  document.querySelector('main').innerHTML=await reservationsView();bindReservations();
  const calendar=document.querySelector('#reservation-calendar');
  const legend=calendar.querySelector('[aria-label="Reservation calendar legend"]');assert.ok(legend);
  assert.match(legend.textContent,/Reserved/);assert.match(legend.textContent,/Available/);
  const marked=calendar.querySelector('.calendar .reserved');assert.equal(marked.textContent,'8');
  assert.equal(calendar.querySelectorAll('.calendar .reserved').length,1,'cancelled bookings do not mark a date');
  assert.match(marked.getAttribute('aria-label'),/reserved/i);
  const style=window.getComputedStyle(marked);assert.equal(style.width,style.height);assert.notEqual(style.width,'');assert.equal(style.borderRadius,'50%');
  const filled=legend.querySelector('.calendar-key.reserved'),outline=legend.querySelector('.calendar-key.available');assert.ok(filled);assert.ok(outline);
  assert.notEqual(style.backgroundColor,'rgba(0, 0, 0, 0)');
  assert.equal(window.getComputedStyle(filled).backgroundColor,style.backgroundColor);
  assert.equal(window.getComputedStyle(outline).borderStyle,'solid');
 }finally{dom.window.close();}
});
