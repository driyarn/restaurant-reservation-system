import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {profileView,bindProfile} from '../public/js/views/account.js';
import {authRoutes} from '../src/features/auth/routes.js';

const invalid=['Ana123','Ana!','Ana-Maria',"O'Neil",'Ana 😀','123','Ana ١','Ana Ⅰ','Ana Ⓐ','   ','\u0301Ana','Ana \u0301','A'.repeat(101)];
const accepted=[['Prince','Prince'],['  Ana   Maria  ','Ana Maria'],['Jose\u0301\tDela\u00a0Cruz','Jose\u0301 Dela Cruz'],['李小龍','李小龍'],['अमित कुमार','अमित कुमार'],['A'.repeat(100),'A'.repeat(100)]];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t,role){
 const previous={...state};
 state.user={id:'profile-id',display_name:'Original Name',email:'profile@example.test',role};
 const dom=new JSDOM(`<div id="notifications"></div>${profileView()}`,{url:'https://example.test/'});
 const keys=['window','document','FormData','Event','fetch'];
 const saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 for(const key of keys.filter(key=>key!=='fetch'))globalThis[key]=dom.window[key];
 const requests=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return {ok:true,json:async()=>({data:{...state.user,...JSON.parse(options.body)}})};};
 bindProfile();const form=document.querySelector('#profile-form');
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,previous);dom.window.close();});
 return {form,requests,async send(name){form.elements.display_name.value=name;form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();}};
}
for(const role of ['customer','staff','admin','super_admin'])test(`${role} profile rejects invalid names before saving and clears corrected errors`,async t=>{
 const f=fixture(t,role);
 for(const name of invalid){
  await f.send(name);assert.equal(f.requests.length,0,JSON.stringify(name));
  const input=f.form.elements.display_name;assert.equal(input.getAttribute('aria-invalid'),'true');
  const error=document.getElementById(input.getAttribute('aria-describedby'));
  assert.ok(error);assert.equal(error.hidden,false);assert.match(error.textContent,/letters.*spaces/i);
 }
 const input=f.form.elements.display_name;input.value='Ana';input.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.equal(input.hasAttribute('aria-invalid'),false);assert.equal(input.validationMessage,'');
 assert.equal(document.getElementById(input.getAttribute('aria-describedby')).hidden,true);
 await f.send('Ana');assert.equal(f.requests.length,1);
});
test('profile saves normalized Unicode names',async t=>{
 const f=fixture(t,'customer');
 for(const [name,expected] of accepted){await f.send(name);assert.equal(JSON.parse(f.requests.at(-1).body).display_name,expected);}
 assert.equal(f.requests.length,accepted.length);
});
function handler(calls){
 const data={id:'profile-id',display_name:'Original Name'};
 const db={from(table){return {update(body){calls.push({table,body});return {eq(){return {select(){return {single:async()=>({data:{...data,...body}})}}}}}}}}};
 return {db,run:authRoutes().stack.find(layer=>layer.route?.path==='/me'&&layer.route.methods.patch).route.stack.at(-1).handle};
}
for(const name of invalid)test(`PATCH me rejects invalid full name ${JSON.stringify(name)}`,async()=>{
 const calls=[];const h=handler(calls);
 await assert.rejects(()=>h.run({body:{display_name:name},actor:{id:'profile-id'},db:h.db},{}),error=>{
  assert.equal(error.status,400);assert.ok(error.fields.some(field=>field.field==='display_name'));return true;
 });assert.equal(calls.length,0);
});
test('PATCH me normalizes Unicode names and still permits phone-only updates',async()=>{
 const calls=[];const h=handler(calls);const res={json(){}};
 for(const [name,expected] of accepted){await h.run({body:{display_name:name},actor:{id:'profile-id'},db:h.db},res);assert.equal(calls.at(-1).body.display_name,expected);}
 await h.run({body:{phone:'+639171234567'},actor:{id:'profile-id'},db:h.db},res);assert.deepEqual(calls.at(-1).body,{phone:'+639171234567'});
});
