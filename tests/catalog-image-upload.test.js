import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {JSDOM} from 'jsdom';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config.js';
import {state} from '../public/js/core.js';
import {catalogView,bindCatalog} from '../public/js/views/operations.js';
import {packagesView} from '../public/js/views/catalog.js';

test('featured Chef and Season packages show their uploaded images in both featured panels and cards',()=>{
 const dom=new JSDOM('<main></main>',{url:'https://example.com/'});
 const previous={location:globalThis.location,packages:state.packages,content:state.content};
 try{
 globalThis.location=dom.window.location;state.content=null;
 state.packages=[{id:'chef',title:"Chef's Table",image_url:'/api/package-images/81000000-0000-4000-8000-000000000001',published:true},{id:'season',title:'Season Tasting',image_url:'/api/package-images/81000000-0000-4000-8000-000000000002',published:true}];
 dom.window.document.querySelector('main').innerHTML=packagesView();
 for(const selector of ['.featured-grid img','.cards-grid img'])assert.deepEqual([...dom.window.document.querySelectorAll(selector)].map(img=>img.getAttribute('src')),['https://example.com/api/package-images/81000000-0000-4000-8000-000000000001','https://example.com/api/package-images/81000000-0000-4000-8000-000000000002']);
 }finally{globalThis.location=previous.location;state.packages=previous.packages;state.content=previous.content;dom.window.close();}
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==','base64');
function setup(){
 const rows=[],objects=new Map();let fail=false,active=true;
 const db=role=>({auth:{getUser:async()=>({data:{user:{id:role}}})},from(table){let filters=[],body;
  return {select(){return this;},eq(k,v){filters.push([k,v]);return this;},limit(){return this;},insert(v){body=v;return this;},async single(){rows.push(body);return {data:body};},async maybeSingle(){return {data:table==='profiles'?{id:role,role,active}:rows.find(row=>filters.every(([k,v])=>row[k]===v))||null};}};
 }});
 const admin=db('super_admin');admin.storage={from(bucket){assert.equal(bucket,'website-content');return {async upload(path,bytes,options){if(fail)return {error:{}};objects.set(path,new Blob([bytes],{type:options.contentType}));return {data:{}};},async download(path){return {data:objects.get(path)};}};}};
 const clients={admin,anonymous:db(null),forToken:db};
 return {http:request(createApp({config:loadConfig({}),clients})),rows,objects,fail:()=>{fail=true;},disable:()=>{active=false;}};
}
const auth=req=>req.set('Authorization','Bearer super_admin');
test('package uploads require an active Super Admin and validate bytes, MIME and size before storage',async()=>{
 const {http,objects,disable}=setup();const upload=()=>http.post('/api/packages/images').set('Content-Type','image/png');
 await upload().send(png).expect(401);
 for(const role of ['customer','staff','admin'])await upload().set('Authorization','Bearer '+role).send(png).expect(403);
 await auth(upload()).send(Buffer.from('not an image')).expect(415);
 await auth(http.post('/api/packages/images').set('Content-Type','image/jpeg')).send(png).expect(415);
 await auth(upload()).send(Buffer.alloc(4*1024*1024+1)).expect(413);
 assert.equal(objects.size,0);
 disable();await auth(upload()).send(png).expect(403);
});
test('generated package image path persists and becomes public only while a package is published and active',async()=>{
 const {http,objects,rows}=setup();
 const result=await auth(http.post('/api/packages/images')).set('Content-Type','image/png').send(png).expect(201);
 const url=result.body.data.image_url;assert.match(url,/^\/api\/package-images\/[0-9a-f-]{36}$/);
 assert.equal(objects.size,1);await http.get(url).expect(404);
 await auth(http.post('/api/packages')).send({title:'Dinner',full_price_centavos:10000,included_guests:2,duration_minutes:120,image_url:url,published:false}).expect(201);
 rows[0].archived=false;
 await http.get(url).expect(404);
 await auth(http.get(url)).expect(200).expect('Content-Type','image/png').expect(res=>assert.deepEqual(res.body,png));
 await http.get(url).set('Authorization','invalid').expect(401);
 rows[0].published=true;await http.get(url).expect(200);
 rows[0].archived=true;await http.get(url).expect(404);
 await auth(http.post('/api/packages')).send({title:'Bad',full_price_centavos:1,included_guests:1,duration_minutes:30,image_url:'/api/settings/content/media/private'}).expect(400);
});
test('storage failure returns an upload error without a generated path',async()=>{
 const {http,fail}=setup();fail();
 const result=await auth(http.post('/api/packages/images')).set('Content-Type','image/png').send(png).expect(503);
 assert.equal(result.body.data,undefined);
});

test('package editor uploads device image before saving generated path and preserves existing image without replacement',async()=>{
 for(const failure of [false,true,'unchanged']){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 const previous=Object.fromEntries(['window','document','location','FormData','Event','fetch'].map(k=>[k,globalThis[k]]));
 try{
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,FormData:dom.window.FormData,Event:dom.window.Event});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={role:'super_admin'};state.packages=[];state.events=[];state.resources=[];
 const writes=[];const existing={id:'old',title:'Dinner',image_url:'/assets/existing.png',pricing_model:'flat',full_price_centavos:10000,included_guests:2,duration_minutes:120};
 globalThis.fetch=async(url,options={})=>{if(options.method==='POST'||options.method==='PATCH'){
 writes.push([url,options]);if(url==='/api/packages/images')return failure===true?Response.json({error:{message:'Storage unavailable'}},{status:503}):Response.json({data:{image_url:'/api/package-images/81000000-0000-4000-8000-000000000001'}});
 return Response.json({data:{}});}return Response.json({data:url.includes('/packages')&&failure==='unchanged'?[existing]:[]});};
 document.querySelector('#app').innerHTML=await catalogView();bindCatalog();document.querySelector(failure==='unchanged'?'[data-edit-catalog]':'#add-catalog').click();
 const form=dialog.querySelector('form'),file=form.elements.image;
 assert.equal(file?.type,'file');assert.equal(form.elements.image_url,undefined);
 form.elements.title.value='Dinner';form.elements.full_price.value='100';form.elements.included_guests.value='2';
 if(failure!=='unchanged')Object.defineProperty(file,'files',{value:[new dom.window.File([png],'dinner.png',{type:'image/png'})]});
 form.requestSubmit();for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));
 if(failure===true){assert.equal(writes.length,1);assert.match(form.textContent,/Storage unavailable/);assert.equal(dialog.open,true);}
 else {const last=writes.at(-1);assert.equal(last[0],failure==='unchanged'?'/api/packages/old':'/api/packages');assert.equal(JSON.parse(last[1].body).image_url,failure==='unchanged'?'/assets/existing.png':'/api/package-images/81000000-0000-4000-8000-000000000001');if(failure!=='unchanged'){assert.equal(writes[0][0],'/api/packages/images');assert.equal(writes[0][1].headers['Content-Type'],'image/png');}}
 }finally{dom.window.close();Object.assign(globalThis,previous);}
 }
});
