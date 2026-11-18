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

test('General Logs includes the Super Admin filter, role label and activity count only for Super Admin',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.session=null;
 const requests=[];
 globalThis.fetch=async url=>{requests.push(url);return Response.json({data:{rows:[{id:'super-log',actor_id:'super-user',actor_name:'Super Operator',actor_role:'super_admin',module:'bookings',action:'confirm',created_at:'2026-01-01',result:'success'}],total:1,counts:{super_admin:1,admin:0,staff:0,bookings:1}}});};
 try{
  state.user={role:'super_admin'};
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
  assert.equal(document.querySelector('[name="role"] option[value="super_admin"]').textContent,'Super Admin');
  assert.match(document.querySelector('#audit-results').textContent,/Super Operator\s+Super Admin/);
  const roleSummary=document.querySelector('[data-audit-role="super_admin"]');
  assert.match(roleSummary.textContent,/Super Admin\s+1\s+100%/);
  const role=document.querySelector('[name="role"]');role.value='super_admin';role.onchange();await new Promise(setImmediate);
  assert.equal(new URL(requests.at(-1),'https://example.test').searchParams.get('role'),'super_admin');
  state.user={role:'admin'};
  document.querySelector('main').innerHTML=auditHeader()+await auditView();
  assert.equal(document.querySelector('[name="role"] option[value="super_admin"]'),null);
  assert.ok(document.querySelector('[name="role"] option[value="admin"]'),'Admin activity must be selectable');
  assert.equal(document.querySelector('[data-audit-role="super_admin"]'),null);
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});

test('audit summary combines activities into two cards with role shares, bookings link and refreshed filter totals',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.user={role:'super_admin'};state.session=null;
 let data={rows:[],total:8,counts:{super_admin:2,admin:1,staff:5,bookings:3}};
 globalThis.fetch=async()=>Response.json({data});
 try{
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
  const summary=document.querySelector('#audit-summary');
  assert.equal(summary.querySelectorAll('.audit-summary-card').length,2,'activities and bookings each occupy a single card');
  assert.equal(summary.querySelector('.audit-activity-total').textContent,'8');
  assert.deepEqual([...summary.querySelectorAll('[data-audit-role]')].map(item=>item.textContent.replace(/\s+/g,' ').trim()),['Super Admin 2 25%','Admin 1 12.5%','Staff 5 62.5%']);
  assert.deepEqual([...summary.querySelectorAll('.audit-summary-segment')].map(item=>item.style.width),['25%','12.5%','62.5%']);
  assert.equal(summary.querySelector('.audit-bookings-total').textContent,'3');
  assert.equal(summary.querySelector('a').getAttribute('href'),'#/reservations');
  assert.match(summary.querySelector('a').textContent,/View bookings/);
  data={rows:[],total:3,counts:{super_admin:0,admin:0,staff:3,bookings:1}};
  const role=document.querySelector('[name="role"]');role.value='staff';role.onchange();await new Promise(setImmediate);
  assert.equal(summary.querySelector('.audit-activity-total').textContent,'3');
  assert.equal(summary.querySelector('.audit-bookings-total').textContent,'1');
  assert.match(summary.querySelector('[data-audit-role="staff"]').textContent,/Staff\s+3\s+100%/);
  data={rows:[],total:0,counts:{super_admin:0,admin:0,staff:0,bookings:0}};
  role.value='';role.onchange();await new Promise(setImmediate);
  assert.doesNotMatch(summary.innerHTML,/NaN|Infinity/);
  assert.deepEqual([...summary.querySelectorAll('.audit-summary-segment')].map(item=>item.style.width),['0%','0%','0%']);
  assert.deepEqual([...summary.querySelectorAll('.audit-summary-percent')].map(item=>item.textContent),['0%','0%','0%']);
  state.user={role:'admin'};data={rows:[],total:5,counts:{admin:2,staff:3,bookings:2}};
  document.querySelector('main').innerHTML=auditHeader()+await auditView();
  assert.deepEqual([...document.querySelectorAll('[data-audit-role]')].map(item=>item.textContent.replace(/\s+/g,' ').trim()),['Admin 2 40%','Staff 3 60%']);
  assert.equal(document.querySelectorAll('.audit-summary-card').length,2);
  assert.equal(document.querySelector('.audit-activity-total').textContent,'5');
  data={rows:[],total:'<img src=x onerror=alert(1)>',counts:{staff:'<svg onload=alert(1)>',bookings:'Infinity'}};
  document.querySelector('main').innerHTML=auditHeader()+await auditView();
  assert.equal(document.querySelector('#audit-summary img, #audit-summary svg'),null);
  assert.doesNotMatch(document.querySelector('#audit-summary').innerHTML,/NaN|Infinity|onerror|onload/);
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});

test('Website Content activity can be selected, paged and exported from General Logs',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.user={role:'super_admin'};state.session=null;
 const requests=[];
 globalThis.fetch=async url=>{
  requests.push(url);
  if(url.startsWith('/api/audit/export'))return new Response('csv');
  return Response.json({data:{rows:[{id:'website-publish',actor_id:'super-user',actor_name:'Content editor',actor_role:'super_admin',module:'website_content',action:'publish',created_at:'2026-01-01',result:'success'}],total:26,counts:{super_admin:26,admin:0,staff:0,bookings:0}}});
 };
 try{
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
  const module=document.querySelector('[name="module"]');
  module.value='website_content';module.onchange();await new Promise(setImmediate);
  assert.equal(new URL(requests.at(-1),'https://example.test').searchParams.get('module'),'website_content');
  assert.match(document.querySelector('#audit-results').textContent,/Website Content/);
  document.querySelector('[data-audit-page="25"]').click();await new Promise(setImmediate);
  assert.equal(requests.at(-1),'/api/audit?module=website_content&limit=25&offset=25');
  dom.window.HTMLAnchorElement.prototype.click=()=>{};
  await document.querySelector('#audit-export').onclick();
  assert.equal(requests.at(-1),'/api/audit/export?module=website_content');
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});

test('Promotional Content activity can be selected, paged and exported without changing role options',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.session=null;
 const requests=[];
 globalThis.fetch=async url=>{
  requests.push(url);
  if(url.startsWith('/api/audit/export'))return new Response('csv');
  return Response.json({data:{rows:[{id:'promo-create',actor_id:'super-user',actor_name:'Promotion editor',actor_role:'super_admin',module:'promotional_content',action:'create',entity_id:'promotion-id',created_at:'2026-01-01',result:'success'}],total:26,counts:{super_admin:26,admin:0,staff:0,bookings:0}}});
 };
 try{
  for(const role of ['super_admin','admin']){
   state.user={role};
   document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
   const module=document.querySelector('[name="module"]');
   module.value='promotional_content';module.onchange();await new Promise(setImmediate);
   assert.equal(new URL(requests.at(-1),'https://example.test').searchParams.get('module'),'promotional_content','selected module must reach the audit reader');
   assert.equal(module.selectedOptions[0].textContent,'Promotional Content');
   assert.match(document.querySelector('#audit-results').textContent,/Promotional Content/);
   document.querySelector('[data-audit-page="25"]').click();await new Promise(setImmediate);
   assert.equal(requests.at(-1),'/api/audit?module=promotional_content&limit=25&offset=25');
   dom.window.HTMLAnchorElement.prototype.click=()=>{};
   await document.querySelector('#audit-export').onclick();
   assert.equal(requests.at(-1),'/api/audit/export?module=promotional_content');
   assert.deepEqual([...document.querySelector('[name="role"]').options].map(option=>option.value),role==='super_admin'?['','super_admin','admin','staff']:['','admin','staff']);
  }
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});


test('Admin audit role filter pages and exports Admin records while omitting the Super Admin option',async()=>{
 const previous={...state},globals=Object.fromEntries(['window','document','FormData','fetch'].map(k=>[k,globalThis[k]]));
 const dom=new JSDOM('<main></main><div id="notifications"></div>');
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});state.user={role:'admin'};state.session=null;
 const requests=[];
 globalThis.fetch=async url=>{
  requests.push(url);
  if(url.startsWith('/api/audit/export'))return new Response('csv');
  return Response.json({data:{rows:[{id:'admin-log',actor_id:'admin-user',actor_name:'Admin Operator',actor_role:'admin',module:'bookings',action:'confirm',created_at:'2026-01-01',result:'success'}],total:26,counts:{admin:26,staff:0,bookings:26}}});
 };
 try{
  document.querySelector('main').innerHTML=auditHeader()+await auditView();bindAudit();
  const role=document.querySelector('[name="role"]');
  assert.deepEqual([...role.options].map(option=>option.value),['','admin','staff']);
  role.value='admin';role.onchange();await new Promise(setImmediate);
  assert.equal(new URL(requests.at(-1),'https://example.test').searchParams.get('role'),'admin');
  assert.match(document.querySelector('#audit-results').textContent,/Admin Operator\s+Admin/);
  assert.match(document.querySelector('[data-audit-role="admin"]').textContent,/Admin\s+26\s+100%/);
  assert.equal(document.querySelector('[data-audit-role="super_admin"]'),null);
  document.querySelector('[data-audit-page="25"]').click();await new Promise(setImmediate);
  assert.equal(requests.at(-1),'/api/audit?role=admin&limit=25&offset=25');
  dom.window.HTMLAnchorElement.prototype.click=()=>{};
  await document.querySelector('#audit-export').onclick();
  assert.equal(requests.at(-1),'/api/audit/export?role=admin');
 }finally{dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});
