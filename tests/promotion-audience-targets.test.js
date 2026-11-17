import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {promotionsView,boostBadge,visibleAnnouncements} from '../public/js/views/promotions.js';
import {home} from '../public/js/views/public.js';

for(const path of ['/settings/announcements','/settings/boosts'])test(`${path} offers and labels the Staff and Admin audience`,async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async url=>Response.json({data:url==='/api'+path?[{id:'saved',audience:'staff_admin',title:'Internal update',message:'For the team',status:'draft',placement:'package'}]:[]});
 try{const dom=new JSDOM(await promotionsView(path));try{assert.equal(dom.window.document.querySelector('#promo-audience option[value="staff_admin"]')?.textContent,'Staff and Admin');assert.match(dom.window.document.querySelector('.promotion-row p').textContent,/^Staff and Admin/);}finally{dom.window.close();}}finally{globalThis.fetch=oldFetch;}
});

test('internal announcements and package/event boosts are visible only to signed-in staff and admin',()=>{
 const previous={...state};try{
  state.promotions=[{kind:'announcement',audience:'staff_admin',title:'Internal announcement'},{kind:'boost',audience:'staff_admin',placement:'package',target_id:'package-id',title:'Internal package'},{kind:'boost',audience:'staff_admin',placement:'event',target_id:'event-id',title:'Internal event'}];
  for(const [role,session,visible] of [[null,false,false],['customer',true,false],['staff',true,true],['admin',true,true],['super_admin',true,false],['staff',false,false],['admin',false,false],[null,true,false]]){
   state.user=role?{role}:null;state.session=session?{access_token:'fixture'}:null;
   assert.equal(visibleAnnouncements().length,visible?1:0,`${role}, session=${session}`);
   assert.equal(boostBadge({id:'package-id',published:true},false).includes('Internal package'),visible);
   assert.equal(boostBadge({id:'event-id',published:true},true).includes('Internal event'),visible);
  }
 }finally{Object.assign(state,previous);}
});

for(const path of ['/settings/announcements','/settings/boosts'])test(`${path} clearly labels the customer-and-guest audience`,async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async url=>Response.json({data:url==='/api'+path?[{id:'saved',audience:'customer',title:'Saved item',message:'Saved copy',status:'draft',placement:'package'}]:[]});
 try{const dom=new JSDOM(await promotionsView(path));try{assert.equal(dom.window.document.querySelector('#promo-audience option[value="customer"]').textContent,'Customers and guests');assert.match(dom.window.document.querySelector('.promotion-row p').textContent,/^Customers and guests/);}finally{dom.window.close();}}finally{globalThis.fetch=oldFetch;}
});

test('boost target has a disabled hidden default and capitalized Package/Event labels',async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async url=>Response.json({data:url==='/api/packages'?[{id:'package-id',title:'Dinner package',published:true}]:url==='/api/events'?[{id:'event-id',title:'Special event',published:true}]:[]});
 try{
  const dom=new JSDOM(await promotionsView('/settings/boosts'));try{
   const select=dom.window.document.querySelector('#promo-target'),placeholder=select.options[0];
   assert.equal(select.value,'');assert.equal(placeholder.textContent,'Choose published content');assert.equal(placeholder.disabled,true);assert.equal(placeholder.hidden,true);
   assert.deepEqual([...select.options].filter(option=>!option.hidden&&!option.disabled).map(option=>option.textContent),['Package · Dinner package','Event · Special event']);
   select.value='package-id';assert.equal(select.value,'package-id');assert.equal(select.checkValidity(),true);
  }finally{dom.window.close();}
 }finally{globalThis.fetch=oldFetch;}
});

test('guest audience applies to package and event boost cards but not operational roles',()=>{
 const previous={...state};try{
  state.promotions=[{kind:'boost',audience:'customer',placement:'package',target_id:'package-id',title:'Guest package offer'},{kind:'boost',audience:'customer',placement:'event',target_id:'event-id',title:'Guest event offer'}];
  for(const role of [null,'customer','staff','admin','super_admin']){
   state.user=role?{role}:null;state.session=role?{access_token:'fixture'}:null;
   const customerOrGuest=!role||role==='customer';
   assert.equal(boostBadge({id:'package-id',published:true},false).includes('Guest package offer'),customerOrGuest);
   assert.equal(boostBadge({id:'event-id',published:true},true).includes('Guest event offer'),customerOrGuest);
  }
 }finally{Object.assign(state,previous);}
});

test('Home places announcements within the hero picture instead of before it',()=>{
 const previous={...state};try{
  state.user=null;state.session=null;state.promotions=[{kind:'announcement',audience:'public',title:'Restaurant announcement',message:'Latest news'}];
  const dom=new JSDOM(home());try{const announcement=dom.window.document.querySelector('.announcement-banner');assert.ok(announcement.closest('.home-hero'),'Announcement belongs to the hero background');assert.equal(dom.window.document.querySelector('.public-home > .announcement-banner'),null);}finally{dom.window.close();}
 }finally{Object.assign(state,previous);}
});
