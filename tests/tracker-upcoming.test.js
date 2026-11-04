import test from 'node:test';
import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {dashboardView} from '../public/js/views/account.js';
import {reservationsView} from '../public/js/views/reservations.js';

for(const [page,view] of [['dashboard',dashboardView],['Events and Reservations',reservationsView]])for(const hasEvents of [false,true]){
 test(`customer ${page} keeps an image coming-soon card with ${hasEvents?'published':'no'} events`,async()=>{
  state.user={id:'customer',role:'customer'};
  state.events=hasEvents?[{id:'event-1',title:'Seasonal dinner',published:true,archived:false,starts_at:'2099-11-20T10:00:00Z',ends_at:'2099-11-20T12:00:00Z'}]:[];
  state.packages=[];
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{assert.equal(url,'/api/bookings');return Response.json({data:[]});};
  let dom;
  try{
   dom=new JSDOM(await view());
   const document=dom.window.document;
   const grid=document.querySelector('.section-heading + .cards-grid');
   assert.ok(grid,'Upcoming events must retain its card layout');
   const placeholder=[...grid.querySelectorAll('article')].find(card=>card.textContent.includes('More events coming soon'));
   assert.ok(placeholder,'Coming-soon image card remains visible');
   const image=placeholder.querySelector('img');
   assert.ok(image,'Coming-soon card includes the Figma photograph');
   assert.equal(image.getAttribute('src'),'/assets/a41d2.png');
   assert.equal(image.getAttribute('alt'),'');
   assert.ok((await stat(new URL('../public'+image.getAttribute('src'),import.meta.url))).size>0);
   assert.equal(placeholder.querySelector('a,button,[data-event],[data-package],[tabindex]'),null,'Placeholder cannot be booked or focused');
   assert.deepEqual([...grid.querySelectorAll('[data-event]')].map(button=>button.dataset.event),hasEvents?['event-1']:[]);
  }finally{dom?.window.close();globalThis.fetch=originalFetch;}
 });
}
