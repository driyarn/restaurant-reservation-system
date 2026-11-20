import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {announcementBanners} from '../public/js/views/promotions.js';
import {contentDefaults} from '../public/js/website-content.js';

const announcements=[{kind:'announcement',audience:'public',title:'Latest <news>',message:'Published & available'}, {kind:'announcement',audience:'customer',title:'Members only',message:'Private update'}, {kind:'boost',audience:'public',title:'Package boost',message:'Not an announcement'}];
test('customer-and-guest Home announcements include guests while excluding operational roles',()=>{
 const previous={...state};try{
  state.promotions=announcements;state.user={role:'customer'};state.session={access_token:'fixture'};
  assert.match(announcementBanners(true),/Members only/);
  state.user=null;state.session=null;assert.match(announcementBanners(true),/Members only/);
  state.user={role:'staff'};state.session={access_token:'fixture'};assert.doesNotMatch(announcementBanners(true),/Members only/);
 }finally{Object.assign(state,previous);}
});
test('notification dropdown lists only audience-appropriate announcements and escapes copy',async()=>{
 const {announcementNotifications}=await import('../public/js/announcement-notifications.js');
 const previous={...state};try{
  state.promotions=announcements;state.user={role:'customer'};state.session={access_token:'fixture'};
  const html=announcementNotifications();assert.match(html,/Members only/);assert.match(html,/Latest &lt;news&gt;/);assert.doesNotMatch(html,/Package boost/);
  state.user={role:'super_admin'};assert.doesNotMatch(announcementNotifications(),/Members only/);
  state.user=null;state.session=null;assert.equal(announcementNotifications(),'');
 }finally{Object.assign(state,previous);}
});
test('bell has an empty state and supports Escape and outside click; rebinding removes stale listeners',async()=>{
 const {announcementNotifications,bindAnnouncementNotifications}=await import('../public/js/announcement-notifications.js');
 const previous={...state},oldDocument=globalThis.document;
 const dom=new JSDOM('<div id="root"></div><button id="outside">Outside</button>');globalThis.document=dom.window.document;
 try{
  state.promotions=[];state.user={role:'customer'};state.session={access_token:'fixture'};
  document.querySelector('#root').innerHTML=announcementNotifications();bindAnnouncementNotifications();
  const details=document.querySelector('details'),summary=details.querySelector('summary');assert.match(details.textContent,/No announcements/);
  details.open=true;document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(details.open,false);assert.equal(document.activeElement,summary);
  details.open=true;document.querySelector('#outside').click();assert.equal(details.open,false);
  details.open=true;document.querySelector('#root').replaceChildren();bindAnnouncementNotifications();
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(details.open,true,'Removed dropdown is no longer handled');
 }finally{document.querySelector('#root').replaceChildren();bindAnnouncementNotifications();globalThis.document=oldDocument;Object.assign(state,previous);dom.window.close();}
});

test('scrolling closes an open notification dropdown',async()=>{
 const {announcementNotifications,bindAnnouncementNotifications}=await import('../public/js/announcement-notifications.js');
 const previous={...state},oldDocument=globalThis.document;
 const dom=new JSDOM('<div id="root"></div>');globalThis.document=dom.window.document;
 try{
  state.promotions=[];state.user={role:'customer'};state.session={access_token:'fixture'};
  document.querySelector('#root').innerHTML=announcementNotifications();bindAnnouncementNotifications();
  const details=document.querySelector('details');details.open=true;
  dom.window.dispatchEvent(new dom.window.Event('scroll'));
  assert.equal(details.open,false);
 }finally{document.querySelector('#root').replaceChildren();bindAnnouncementNotifications();globalThis.document=oldDocument;Object.assign(state,previous);dom.window.close();}
});

test('notification controls still bind when a protected view fails to load',async()=>{
 const previous={...state},keys=['window','document','location','history','fetch'],globals=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/#/dashboard'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history});window.scrollTo=()=>{};
 document.querySelector('dialog').close=()=>{};
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'fixture',user:{id:'customer'}}}}),onAuthStateChange(){}}})};
 globalThis.fetch=async url=>Response.json(url==='/api/bookings'?{error:{message:'Fixture service unavailable'}}:{data:url==='/api/config'?{supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'}:url==='/api/me'?{id:'customer',display_name:'Test Customer',role:'customer'}:url==='/api/content'?contentDefaults:[]},{status:url==='/api/bookings'?503:200});
 try{
  await import('../public/js/app.js?announcement-error-shell');
  for(let n=0;n<100&&!document.querySelector('.error-state');n++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(document.querySelector('.error-state'));
  const details=document.querySelector('.announcement-notifications');assert.ok(details);details.open=true;
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(details.open,false);
 }finally{const {bindAnnouncementNotifications}=await import('../public/js/announcement-notifications.js');document.querySelector('#app').replaceChildren();bindAnnouncementNotifications();Object.assign(state,previous);Object.assign(globalThis,globals);dom.window.close();}
});
