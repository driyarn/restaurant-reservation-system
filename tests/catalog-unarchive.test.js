import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {JSDOM} from 'jsdom';
import {catalogRoutes} from '../src/features/catalog/routes.js';
import {errorHandler} from '../src/lib/errors.js';
import {state} from '../public/js/core.js';
import {catalogView,bindCatalog} from '../public/js/views/operations.js';

const id='22000000-0000-4000-8000-000000000001';
function apiApp(role,calls){
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.actor=role?{role}:null;req.db={rpc:async(name,args)=>{calls.push({name,args});return {data:{id,archived:false,published:false}};}};next();});
 app.use(catalogRoutes());app.use(errorHandler);return app;
}
test('only Super Admin may unarchive catalog records with a validated reason',async()=>{
 for(const kind of ['packages','events','resources']){
  const calls=[];
  const result=await request(apiApp('super_admin',calls)).post(`/${kind}/${id}/unarchive`).send({reason:'Restore for review'});
  assert.equal(result.status,200);assert.deepEqual(calls,[{name:'app_command',args:{p_action:'unarchive_record',p_payload:{table:kind,id,reason:'Restore for review'}}}]);
  for(const role of [null,'customer','staff','admin'])assert.equal((await request(apiApp(role,[])).post(`/${kind}/${id}/unarchive`).send({reason:'Restore for review'})).status,403);
  assert.equal((await request(apiApp('super_admin',[])).post(`/${kind}/${id}/unarchive`).send({reason:' '})).status,400);
  assert.equal((await request(apiApp('super_admin',[])).post(`/${kind}/invalid/unarchive`).send({reason:'Restore for review'})).status,400);
 }
});

test('archived catalog rows offer confirmed unarchive and explain the draft state',async()=>{
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 const globals={window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData,Event:dom.window.Event};Object.assign(globalThis,globals);
 document.querySelector('dialog').showModal=()=>document.querySelector('dialog').open=true;document.querySelector('dialog').close=()=>document.querySelector('dialog').open=false;
 state.user={role:'super_admin'};state.session=null;let saved;
 globalThis.fetch=async(url,options={})=>{if(options.method==='POST'){saved={url,body:JSON.parse(options.body)};return Response.json({data:{id,archived:false}});}return Response.json({data:[{id,title:'Old package',archived:true,published:false}]});};
 const timer=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>{const handle=timer(fn,ms,...args);handle.unref?.();return handle;};
 try{
  document.querySelector('#app').innerHTML=await catalogView();bindCatalog();
  const scope=document.querySelector('#catalog-status');scope.value='archived';scope.dispatchEvent(new Event('change'));
  const button=document.querySelector('[data-unarchive-catalog]');assert.ok(button);button.click();
  assert.equal(saved,undefined);assert.match(document.querySelector('dialog').textContent,/draft|inactive/i);
  const form=document.querySelector('dialog form');form.elements.reason.value='Restore for review';form.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(saved,{url:`/api/packages/${id}/unarchive`,body:{reason:'Restore for review'}});
 }finally{globalThis.setTimeout=timer;dom.window.close();}
});
