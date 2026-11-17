import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {accountingView} from '../public/js/views/accounting.js';

let version=0;
async function page(path,role){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:`https://example.com/#/${path}`});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,FormData:dom.window.FormData});
 window.scrollTo=()=>{};document.querySelector('dialog').close=()=>{};
 const user={id:'user',role,display_name:'Alex Tester',email:'alex@example.com'};
 state.user=null;state.session=null;state.client=null;
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'test'}},error:null}),onAuthStateChange:()=>{}}})};
 globalThis.fetch=async url=>Response.json({data:url==='/api/config'?{supabaseUrl:'https://test.supabase.co',supabasePublishableKey:'test'}:url==='/api/me'?user:[]});
 await import(`../public/js/app.js?headings=${++version}`);
 for(let i=0;i<100&&!document.querySelector('.topbar');i++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.ok(document.querySelector('.topbar'),document.body.textContent);
 return dom;
}

for(const role of ['admin','staff']){
 test(`${role} profile greets the user's first name`,async()=>{
  const dom=await page('profile',role);try{
   assert.equal(document.querySelector('.topbar h1').textContent,'Welcome, Alex!');
   assert.equal(document.querySelector('.profile-card h2 + p').textContent,`${role} account`);
   assert.equal(document.querySelector('.super-admin-sidebar'),null);
  }finally{dom.window.close();}
 });
 test(`${role} Transactions has one heading with the detailed description`,async()=>{
  const dom=await page('pos',role);try{
   assert.equal([...document.querySelectorAll('h1,h2')].filter(e=>e.textContent==='Transactions').length,1);
   assert.equal(document.querySelector('.topbar p').textContent,'Create an event package sale for a registered customer');
  }finally{dom.window.close();}
 });
 test(`${role} Reservations has one header and a working header booking action`,async()=>{
  const dom=await page('reservations',role);try{
   assert.equal([...document.querySelectorAll('h1,h2')].filter(e=>e.textContent==='Reservations').length,1);
   assert.equal(document.querySelector('.topbar p').textContent,'Manage guest arrivals, requests and bookings');
   const button=document.querySelector('.topbar #header-reservation');assert.ok(button,'New reservation belongs to the page header');
   assert.match(button.textContent,/new reservation/i);
   document.querySelector('dialog').showModal=()=>document.querySelector('dialog').open=true;
   button.click();for(let i=0;i<20&&!document.querySelector('dialog form');i++)await new Promise(resolve=>setImmediate(resolve));
   assert.ok(document.querySelector('dialog form'),'header action opens the booking form');
  }finally{dom.window.close();}
 });
}
test('Super Admin can open Catalog directly and sees its navigation and add action',async()=>{
 const dom=await page('catalog','super_admin');try{
  assert.equal(location.hash,'#/catalog');
  assert.ok(document.querySelector('.sidebar a[href="#/catalog"][aria-current="page"]'));
  assert.equal(document.querySelector('.topbar h1').textContent,'Catalog Management');
  assert.equal(document.querySelector('.topbar p').textContent,'Manage dining packages, scheduled events and bookable resources');
  assert.equal([...document.querySelectorAll('h1,h2')].filter(e=>/catalog/i.test(e.textContent)).length,1);
  assert.ok(document.querySelector('#add-catalog'));
 }finally{dom.window.close();}
});
test('Admin opening Catalog directly is redirected and retains Accounting and the user directory',async()=>{
 const dom=await page('catalog','admin');try{
  assert.equal(location.hash,'#/dashboard');
  assert.equal(document.querySelector('.sidebar a[href="#/catalog"]'),null);
  assert.equal(document.querySelector('#add-catalog'),null);
  assert.ok(document.querySelector('.sidebar a[href="#/accounting"]'));
  assert.ok(document.querySelector('.sidebar a[href="#/users"]'));
 }finally{dom.window.close();}
});
test('customer Events and Reservations uses its own browser title',async()=>{
 const dom=await page('reservations','customer');try{assert.equal(document.title,'Events and Reservations · Krusty Krab');}finally{dom.window.close();}
});
test('Super Admin dashboard describes the complete operational overview',async()=>{
 const dom=await page('dashboard','super_admin');try{
  assert.equal(document.querySelector('.topbar p').textContent,'A complete overview of reservations, users, and restaurant operations');
  assert.ok(document.querySelector('.sidebar.super-admin-sidebar'));
 }finally{dom.window.close();}
});
test('Super Admin profile displays its readable role below the name',async()=>{
 const dom=await page('profile','super_admin');try{
  assert.equal(document.querySelector('.profile-card h2 + p').textContent,'Super Admin');
 }finally{dom.window.close();}
});
test('accounting cash category has a readable label without changing the transaction',async()=>{
 const transaction={id:'tx-1',type:'receipt',description:'Package sale',category:'cash',amount_centavos:100,status:'confirmed'};
 const report={summary:{},transactions:[transaction]};
 state.events=[];state.packages=[];
 globalThis.fetch=async url=>Response.json({data:url.startsWith('/api/accounting')?report:[]});
 const dom=new JSDOM(await accountingView());try{
  const row=[...dom.window.document.querySelectorAll('tbody tr')].find(r=>r.textContent.includes('Package sale'));
  assert.equal(row.cells[3].textContent,'Cash');assert.equal(transaction.category,'cash');
 }finally{dom.window.close();}
});
