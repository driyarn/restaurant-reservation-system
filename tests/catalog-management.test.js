import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {JSDOM} from 'jsdom';
import {catalogRoutes} from '../src/features/catalog/routes.js';
import {state} from '../public/js/core.js';
import {catalogView,bindCatalog,posView,usersView,bindUsers} from '../public/js/views/operations.js';

const offerings=[{id:'active',title:'Current',published:true,active:true,archived:false},{id:'archived',title:'Historical',published:false,active:false,archived:true}];
function app(role){
 const db={from(){let rows=[...offerings,{id:'draft',published:false,active:false,archived:false}];return {select(){return this;},eq(k,v){rows=rows.filter(r=>r[k]===v);return this;},order(){return this;},range(){return this;},then(resolve){return Promise.resolve({data:rows,count:rows.length}).then(resolve);}};}};
 const app=express();app.use((req,res,next)=>{req.actor=role?{role}:null;req.db=db;next();});app.use(catalogRoutes({anonymous:db}));return app;
}
test('archived catalog inclusion is opt in and available only to Super Admin',async()=>{
 for(const table of ['packages','events','resources']){
  assert.deepEqual((await request(app('super_admin')).get('/'+table+'?include_archived=true')).body.data.map(r=>r.id),['active','archived','draft']);
  assert.deepEqual((await request(app('admin')).get('/'+table+'?include_archived=true')).body.data.map(r=>r.id),['active','draft']);
  for(const role of [null,'customer','staff'])assert.deepEqual((await request(app(role)).get('/'+table+'?include_archived=true')).body.data.map(r=>r.id),['active']);
 }
});
test('Admin and Super Admin can select unpublished offerings from ordinary Accounting feeds',async()=>{
 for(const role of ['admin','super_admin']){
  for(const table of ['packages','events','resources']){
   const response=await request(app(role)).get('/'+table);
   assert.deepEqual(response.body.data.map(row=>row.id),['active','draft'],`${role} ${table}`);
  }
 }
});
function setup(){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={role:'super_admin'};state.packages=[offerings[0]];state.events=[];state.resources=[];
 return dom;
}
test('catalog can filter archived rows and edit them without exposing them to shared selectors',async()=>{
 const dom=setup();try{
 const urls=[];globalThis.fetch=async url=>{urls.push(url);return Response.json({data:url.includes('/packages')?offerings:[]});};
 document.querySelector('#app').innerHTML=await catalogView();bindCatalog();
 assert.equal(document.querySelector('h2'),null);assert.equal(document.querySelector('#add-catalog').textContent,'+ Add package');
 const scope=document.querySelector('#catalog-status');assert.ok(scope,'archive status filter exists');
 scope.value='archived';scope.dispatchEvent(new window.Event('change'));assert.match(document.querySelector('#catalog-list').textContent,/Historical/);assert.doesNotMatch(document.querySelector('#catalog-list').textContent,/Current/);
 assert.equal(document.querySelector('[data-archive-catalog]'),null);document.querySelector('[data-edit-catalog]').click();assert.equal(document.querySelector('[name="title"]').value,'Historical');
 assert.equal(state.packages.length,1);assert.equal(urls.filter(u=>u.includes('include_archived=true')).length,3);
 scope.value='all';scope.dispatchEvent(new window.Event('change'));assert.equal(document.querySelectorAll('#catalog-list tbody tr').length,2);
 }finally{dom.window.close();}
});
test('POS uses the shell heading and resource and user labels use initial capitals',async()=>{
 const dom=setup();try{
 globalThis.fetch=async url=>Response.json({data:url.includes('/resources')?[{id:'r1',label:'One',kind:'table',active:true},{id:'r2',label:'Two',kind:'private_room',active:true}]:url.includes('/users')?[{id:'u',display_name:'User',role:'customer',active:true}]:[]});
 document.querySelector('#app').innerHTML=await posView();assert.equal(document.querySelector('h2'),null);
 document.querySelector('#app').innerHTML=await catalogView();bindCatalog();document.querySelector('[data-catalog-tab="resources"]').click();
 assert.deepEqual([...document.querySelectorAll('#catalog-list tbody tr')].map(r=>r.cells[1].textContent),['Table','Private room']);
 document.querySelector('#app').innerHTML=await usersView();assert.equal(document.querySelector('tbody tr').cells[2].textContent,'Customer');
 }finally{dom.window.close();}
});
test('archived event edits submit metadata while preserving historical schedule and relationships',async()=>{
 const dom=setup();try{
 let payload;
 globalThis.fetch=async(url,options={})=>{if(options.method==='PATCH'){payload=JSON.parse(options.body);return Response.json({data:{id:'old'}});}return Response.json({data:url.includes('/events')?[{id:'old',title:'Past',venue:'Old venue',archived:true,published:false,capacity:10,package_id:'archived',resource_id:'room',starts_at:'2020-01-01T01:07:23Z',ends_at:'2020-01-01T03:07:23Z'}]:url.includes('/packages')?offerings:[{id:'room',label:'Old room',kind:'private_room',archived:true,active:false}]});};
 document.querySelector('#app').innerHTML=await catalogView();bindCatalog();document.querySelector('[data-catalog-tab="events"]').click();const scope=document.querySelector('#catalog-status');scope.value='archived';scope.dispatchEvent(new window.Event('change'));document.querySelector('[data-edit-catalog]').click();
 const form=document.querySelector('dialog form');assert.equal(form.elements.starts_at.disabled,true);assert.equal(form.elements.package_id.disabled,true);assert.equal(form.elements.published.disabled,true);assert.equal(form.elements.package_id.value,'archived');assert.equal(form.elements.resource_id.value,'room');
 assert.equal(form.elements.admission_price.disabled,true,'historical admission cannot be edited');
 assert.match(form.textContent,/historical.*admission/i);
 form.elements.title.value='Corrected';form.requestSubmit();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(payload,{title:'Corrected',venue:'Old venue',capacity:10});
 }finally{dom.window.close();}
});
test('ordinary event admission remains editable',async()=>{
 const dom=setup();try{
  globalThis.fetch=async url=>Response.json({data:url.includes('/events')?[{id:'current',title:'Current',archived:false,admission_price_centavos:25000,capacity:10}]:[]});
  document.querySelector('#app').innerHTML=await catalogView();bindCatalog();document.querySelector('[data-catalog-tab="events"]').click();document.querySelector('[data-edit-catalog]').click();
  const admission=document.querySelector('dialog form').elements.admission_price;
  assert.equal(admission.disabled,false);assert.equal(admission.value,'250.00');
 }finally{dom.window.close();}
});
test('only Super Admin sees mutation controls, and only for Staff and Admin accounts',async()=>{
 const dom=setup();
 try {
  const users=[
   {id:'customer',display_name:'Customer',role:'customer',active:true},
   {id:'staff',display_name:'Staff',role:'staff',active:true},
   {id:'admin',display_name:'Admin',role:'admin',active:true},
   {id:'super',display_name:'Super Admin',role:'super_admin',active:true}
  ];
  const updates=[];
  globalThis.fetch=async(url,options={})=>{
   if(options.method==='PATCH')updates.push([url,JSON.parse(options.body)]);
   return Response.json({data:users});
  };
  document.querySelector('#app').innerHTML=await usersView();
  bindUsers();
  assert.deepEqual([...document.querySelectorAll('[data-edit-user]')].map(button=>button.dataset.editUser),['staff','admin']);
  document.querySelector('[data-edit-user="staff"]').click();
  const form=document.querySelector('dialog form');
  assert.deepEqual([...form.elements.role.options].map(option=>option.value),['staff','admin']);
  form.elements.active.value='false';
  form.elements.reason.value='Temporarily disable account';
  form.requestSubmit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(updates,[['/api/users/staff',{role:'staff',active:false,reason:'Temporarily disable account'}]]);

  state.user.role='admin';
  document.querySelector('#app').innerHTML=await usersView();
  bindUsers();
  assert.equal(document.querySelectorAll('[data-edit-user]').length,0);
  assert.equal(document.querySelector('#invite-user'),null);
  assert.equal(document.querySelectorAll('tbody tr').length,4);
 } finally {dom.window.close();}
});

test('Super Admin can submit a Staff or Admin invitation from User Management', async () => {
 const dom=setup();
 const originalEvent=globalThis.Event;
 try {
  globalThis.Event=dom.window.Event;
  const requests=[];
  globalThis.fetch=async(url,options={})=>{
   if(options.method==='POST')requests.push([url,JSON.parse(options.body)]);
   return Response.json({data:[]});
  };
  document.querySelector('#app').innerHTML=await usersView();
  bindUsers();
  document.querySelector('#invite-user').click();
  const form=document.querySelector('dialog form');
  assert.equal(form.elements.email.type,'email');
  assert.deepEqual([...form.elements.role.options].map(option=>option.value),['','staff','admin']);
  form.elements.display_name.value='New Staff';
  form.elements.email.value='new@example.test';
  form.elements.role.value='staff';
  form.requestSubmit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,[['/api/users',{display_name:'New Staff',email:'new@example.test',role:'staff'}]]);
  assert.match(document.querySelector('#notifications').textContent,/Invitation sent/);
 } finally {
  globalThis.Event=originalEvent;
  dom.window.close();
 }
});
