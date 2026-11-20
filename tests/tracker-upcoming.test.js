import test from 'node:test';
import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {dashboardView} from '../public/js/views/account.js';
import {reservationsView} from '../public/js/views/reservations.js';

const event=(id,day,extra={})=>({id,title:id,published:true,archived:false,capacity:20,starts_at:`2099-11-${day}T10:00:00Z`,ends_at:`2099-11-${day}T12:00:00Z`,...extra});
async function render(t,view,events,available=events.map(e=>({event_id:e.id,capacity:20,reserved_guests:0,available_guests:20}))){
 const old={...state},originalFetch=globalThis.fetch;
 Object.assign(state,{user:{id:'customer',role:'customer'},events,packages:[],session:null,client:null});
 globalThis.fetch=async url=>{
  if(url==='/api/bookings')return Response.json({data:[]});
  assert.equal(url,'/api/availability');return Response.json({data:{events:available,occupancy:[]}});
 };
 t.after(()=>{Object.assign(state,old);globalThis.fetch=originalFetch;});
 const dom=new JSDOM(await view());t.after(()=>dom.window.close());
 return dom.window.document;
}
for(const [page,view] of [['dashboard',dashboardView],['Events and Reservations',reservationsView]]){
 for(const [count,want] of [[0,[]],[1,['first']],[2,['first','second']],[3,['first','second','third']],[4,page==='dashboard'?['first','second','third']:['first','second','third','fourth']]]){
  test(`${page} orders ${count} upcoming events and shows coming-soon only below three`,async t=>{
   const events=[event('fourth','24'),event('second','22'),event('third','23'),event('first','21')].filter(e=>['first','second','third','fourth'].indexOf(e.id)<count);
   const document=await render(t,view,events);
   const grid=document.querySelector('.section-heading + .cards-grid');assert.ok(grid);
   assert.deepEqual([...grid.querySelectorAll('[data-event]')].map(b=>b.dataset.event),want);
   const placeholder=grid.querySelector('.coming-soon-card');assert.equal(Boolean(placeholder),count>0&&count<3);
   if(placeholder){
    assert.match(placeholder.textContent,/More events coming soon/);
    const image=placeholder.querySelector('img');assert.ok(image);assert.equal(image.getAttribute('alt'),'');
    assert.ok((await stat(new URL('../public'+image.getAttribute('src'),import.meta.url))).size>0);
    assert.equal(placeholder.querySelector('a,button,[data-event],[data-package],[tabindex]'),null);
   }
   if(page!=='dashboard'&&count)assert.equal(document.querySelector('.hero-panel [data-event]').dataset.event,'first');
  });
 }
 test(`${page} excludes ended, started, unpublished, archived and sold-out events`,async t=>{
  const document=await render(t,view,[event('first','21'),event('second','22'),event('sold-out','23'),event('unpublished','24',{published:false}),event('archived','25',{archived:true}),event('ended','01',{starts_at:'2000-01-01T00:00:00Z',ends_at:'2000-01-02T00:00:00Z'}),event('started','26',{starts_at:'2000-01-01T00:00:00Z'})],[{event_id:'first',available_guests:1},{event_id:'second',available_guests:20},{event_id:'sold-out',available_guests:0},{event_id:'unpublished',available_guests:20},{event_id:'archived',available_guests:20},{event_id:'ended',available_guests:20},{event_id:'started',available_guests:20}]);
  const grid=document.querySelector('.section-heading + .cards-grid');
  assert.deepEqual([...grid.querySelectorAll('[data-event]')].map(b=>b.dataset.event),['first','second']);
  assert.ok(grid.querySelector('.coming-soon-card'));
 });
 test(`${page} does not offer events absent from the authoritative availability result`,async t=>{
  const document=await render(t,view,[event('first','21')],[]);
  assert.equal(document.querySelectorAll('[data-event]').length,0);
  assert.equal(document.querySelector('.coming-soon-card'),null);
  assert.match(document.body.textContent,/No upcoming events/);
 });
 test(`${page} propagates availability failure instead of offering unchecked events`,async t=>{
  await render(t,view,[event('first','21')]);
  globalThis.fetch=async url=>{if(url==='/api/bookings')return Response.json({data:[]});throw new Error('Availability unavailable');};
  await assert.rejects(view(),/Availability unavailable/);
 });
 test(`${page} recalculates after schedule, publication and seat availability changes`,async t=>{
  const events=[event('first','21'),event('second','22'),event('third','23')];
  const document=await render(t,view,events);assert.equal(document.querySelector('.coming-soon-card'),null);
  state.events[0].starts_at='2000-01-01T00:00:00Z';state.events[1].published=false;
  globalThis.fetch=async url=>Response.json({data:url==='/api/bookings'?[]:{events:[{event_id:'third',available_guests:0}],occupancy:[]}});
  const refreshed=new JSDOM(await view());t.after(()=>refreshed.window.close());
  assert.equal(refreshed.window.document.querySelectorAll('[data-event]').length,0);
  assert.equal(refreshed.window.document.querySelector('.coming-soon-card'),null);
  assert.match(refreshed.window.document.body.textContent,/No upcoming events/);
 });
}
