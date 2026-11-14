import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {bookingForm,receipt} from '../public/js/views/reservations.js';
import {profileView,bindProfile} from '../public/js/views/account.js';
import {promotionsView,bindPromotions} from '../public/js/views/promotions.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(r=>setTimeout(r,0));
function setup(role='customer'){
 const dom=new JSDOM('<main id="main"></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.client=null;state.session=null;state.user={id:'customer',role};state.packages=[];state.events=[];state.resources=[{id:'table',label:'Table',kind:'table',capacity:4,active:true}];
 return dom;
}
const booking={id:'booking',kind:'table',package_title:'Table reservation',status:'pending',starts_at:'2099-12-01T10:00:00Z',guests:1,total_centavos:0,paid_centavos:0,payments:[],tickets:[]};
test('reservation details show a pending skeleton and do not reopen after dismissal',async()=>{
 const dom=setup(),response=deferred();globalThis.fetch=()=>response.promise;
 const task=receipt('booking');
 try{
  await tick();const dialog=document.querySelector('dialog');assert.equal(dialog.open,true);assert.ok(dialog.querySelector('[data-loading-skeleton]'));
  dialog.close();response.resolve(Response.json({data:booking}));await task;assert.equal(dialog.open,false);
 }finally{response.resolve(Response.json({data:booking}));await task;dom.window.close();}
});
test('customer-list loading shows a form skeleton and respects a dismissed reservation form',async()=>{
 const dom=setup('staff'),response=deferred();globalThis.fetch=()=>response.promise;const task=bookingForm();
 try{
  await tick();const dialog=document.querySelector('dialog');assert.equal(dialog.open,true);assert.ok(dialog.querySelector('[data-loading-skeleton]'));
  dialog.close();response.resolve(Response.json({data:[]}));await task;assert.equal(dialog.open,false);
 }finally{response.resolve(Response.json({data:[]}));await task;dom.window.close();}
});
test('availability button shows busy state and recovers after failure',async()=>{
 const dom=setup();globalThis.fetch=async()=>Response.json({data:{events:[],occupancy:[]}});await bookingForm({kind:'table',resource_id:'table'});
 const response=deferred();globalThis.fetch=()=>response.promise;const button=document.querySelector('#check-availability');const task=button.onclick();
 try{
  assert.equal(button.disabled,true);assert.equal(button.getAttribute('aria-busy'),'true');
  response.reject(new Error('Offline'));await task;
  assert.equal(button.disabled,false);assert.equal(button.hasAttribute('aria-busy'),false);assert.match(document.querySelector('#availability-result').textContent,/Offline/);
 }finally{response.resolve(Response.json({data:{events:[],occupancy:[]}}));await task;dom.window.close();}
});

test('password recovery button shows pending feedback, prevents duplicates and recovers after failure',async()=>{
 const dom=setup(),response=deferred();let calls=0;
 state.user={...state.user,display_name:'Tester',email:'fixture@example.test'};
 state.client={auth:{resetPasswordForEmail:()=>{calls++;return response.promise;}}};
 document.querySelector('main').innerHTML=profileView();bindProfile();const button=document.querySelector('#password-recovery');const task=button.onclick({currentTarget:button,target:button});
 try{
  assert.equal(button.getAttribute('aria-busy'),'true');assert.equal(button.disabled,true);
  button.click();assert.equal(calls,1);
  response.resolve({error:new Error('Offline')});await task;
  assert.equal(button.disabled,false);assert.equal(button.hasAttribute('aria-busy'),false);
 }finally{response.resolve({});await task;dom.window.close();}
});

test('promotion archive button shows pending feedback and recovers after failure',async()=>{
 const dom=setup('super_admin'),response=deferred();
 globalThis.fetch=async()=>Response.json({data:[{id:'promo',title:'Test',message:'Test',audience:'public',status:'draft'}]});
 document.querySelector('main').innerHTML='<input id="content-quick-search">'+await promotionsView('/settings/announcements');bindPromotions();
 globalThis.fetch=()=>response.promise;const button=document.querySelector('[data-archive-promotion]');const task=button.onclick();
 try{
  assert.equal(button.getAttribute('aria-busy'),'true');assert.equal(button.disabled,true);
  response.reject(new Error('Offline'));await task;
  assert.equal(button.disabled,false);assert.equal(button.hasAttribute('aria-busy'),false);
 }finally{response.resolve(Response.json({data:[]}));await task;dom.window.close();}
});
