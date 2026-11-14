import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {auditView,auditHeader,bindAudit} from '../public/js/views/audit.js';

test('failed audit pagination and filter changes restore safe controls and displayed filter state',async()=>{
 const previous={...state};const dom=new JSDOM('<main></main><div id="notifications"></div>');
 const globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.user={role:'super_admin'};state.session=null;
 let fail=false;const requests=[];
 globalThis.fetch=async url=>{requests.push(url);return fail?Response.json({error:{message:'Temporary failure'}},{status:503}):Response.json({data:{rows:Array.from({length:25},(_,i)=>({id:String(i),action:'create_booking',module:'bookings',actor_role:'staff',created_at:'2026-01-01'})),total:50,counts:{admin:0,staff:50,bookings:50}}});};
 try {
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
  const form=document.querySelector('form'),download=document.querySelector('#audit-export');
  fail=true;document.querySelector('[data-audit-page="25"]').click();await new Promise(setImmediate);
  assert.equal(download.disabled,false,'failed pagination must permit retry/export');
  fail=false;document.querySelector('[data-audit-page="25"]').click();await new Promise(setImmediate);
  assert.match(document.querySelector('.audit-pagination').textContent,/26–50/);
  fail=true;form.elements.module.value='payments';form.elements.module.onchange();await new Promise(setImmediate);
  assert.equal(form.elements.module.value,'','failed filter restores the displayed results filters');
  assert.equal(download.disabled,false);
  dom.window.HTMLAnchorElement.prototype.click=()=>{};
  fail=false;await download.onclick();
  assert.equal(requests.at(-1),'/api/audit/export?','export uses the last successful filters');
  fail=false;document.querySelector('[data-audit-page="0"]').click();await new Promise(setImmediate);
  assert.equal(new URL(requests.at(-1),'https://example.test').searchParams.get('module'),null);
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});

test('audit export and filter overlap keep Download enabled only after both finish',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main id="main"></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.user={role:'super_admin'};state.session=null;
 const data={rows:[],total:0,counts:{admin:0,staff:0}};
 globalThis.fetch=async()=>Response.json({data});
 try{
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();dom.window.HTMLAnchorElement.prototype.click=()=>{};
  for(const exportFirst of [false,true]){
   let finishExport,finishFilter;globalThis.fetch=url=>new Promise(resolve=>{if(url.startsWith('/api/audit/export'))finishExport=()=>resolve(new Response('csv'));else finishFilter=()=>resolve(Response.json({data}));});
   const download=document.querySelector('#audit-export'),form=document.querySelector('form');const task=download.onclick();
   form.elements.role.value='staff';form.elements.role.onchange();
   if(exportFirst){finishExport();await task;assert.equal(download.disabled,true,'filter still pending');finishFilter();await new Promise(setImmediate);}
   else{finishFilter();await new Promise(setImmediate);assert.equal(download.disabled,true,'export still pending');finishExport();await task;}
   assert.equal(download.disabled,false,'both completed: Download must recover');assert.equal(download.hasAttribute('aria-busy'),false);
  }
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});
