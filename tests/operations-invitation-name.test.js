import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {bindUsers} from '../public/js/views/operations.js';
import {userRoutes} from '../src/features/users/routes.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t){
 const dom=new JSDOM('<button id="invite-user"></button><input id="user-search"><select id="user-role"></select><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.test/'});
 const keys=['document','window','FormData','fetch','Event'];
 const saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));const previous={...state};
 for(const key of keys.filter(key=>key!=='fetch'))globalThis[key]=dom.window[key];
 state.user={role:'super_admin'};state.users=[];
 const requests=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return {ok:true,status:201,json:async()=>({data:{}})};};
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 bindUsers();document.querySelector('#invite-user').click();
 const form=dialog.querySelector('form');form.elements.email.value='new@example.test';form.elements.role.value='staff';
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,previous);dom.window.close();});
 return {form,requests,async send(name){form.elements.display_name.value=name;form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();}};
}

const invalid=['Ana123','Ana!','Ana-Maria',"O'Neil",'Ana 😀','123','   ','\u0301Ana','Ana \u0301','A'.repeat(101)];
for(const name of invalid)test(`invitation rejects invalid name ${JSON.stringify(name)} before requesting an account`,async t=>{
 const f=fixture(t);await f.send(name);assert.equal(f.requests.length,0);
 const input=f.form.elements.display_name;assert.equal(input.getAttribute('aria-invalid'),'true');
 const error=document.getElementById(input.getAttribute('aria-describedby'));
 assert.ok(error);assert.equal(error.hidden,false);assert.match(error.textContent,/letters.*spaces/i);
 assert.equal(f.form.querySelector('[type="submit"]').disabled,false);
});

const accepted=[['Prince','Prince'],['  Ana   Maria  ','Ana Maria'],['Jose\u0301\tDela\u00a0Cruz','Jose\u0301 Dela Cruz'],['李小龍','李小龍'],['अमित कुमार','अमित कुमार'],['A'.repeat(100),'A'.repeat(100)]];
for(const [name,expected] of accepted)test(`invitation accepts and normalizes ${JSON.stringify(name)}`,async t=>{
 const f=fixture(t);await f.send(name);assert.equal(f.requests.length,1);
 assert.equal(JSON.parse(f.requests[0].body).display_name,expected);
});

test('pasted invalid invitation name blocks submission and correction clears its accessible field error',async t=>{
 const f=fixture(t);const input=f.form.elements.display_name;
 input.value='Ana123';input.dispatchEvent(new window.Event('input',{bubbles:true}));await f.send(input.value);
 assert.equal(f.requests.length,0);assert.equal(input.getAttribute('aria-invalid'),'true');
 input.value='Ana';input.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.equal(input.hasAttribute('aria-invalid'),false);
 assert.equal(document.getElementById(input.getAttribute('aria-describedby')).hidden,true);
 await f.send('Ana');assert.equal(f.requests.length,1);
});

// Invoke the registered POST handler without opening an HTTP listener or using real accounts.
function postHandler(calls){
 const clients={admin:{async rpc(name,args){calls.push({name,args});return {data:{completed:{id:'existing-invitation'}}};}}};
 const router=userRoutes({clients,config:{appUrl:'https://example.test/'}});
 return router.stack.find(layer=>layer.route?.path==='/users'&&layer.route.methods.post).route.stack.at(-1).handle;
}
for(const name of invalid)test(`POST users rejects invalid invitation name ${JSON.stringify(name)} before provisioning`,async()=>{
 const calls=[];const handler=postHandler(calls);
 await assert.rejects(()=>handler({body:{email:'new@example.test',display_name:name,role:'admin'},actor:{id:'actor'}},{}),error=>{
  assert.equal(error.status,400);assert.ok(error.fields.some(field=>field.field==='display_name'));return true;
 });assert.equal(calls.length,0);
});
for(const [name,expected] of accepted)test(`POST users normalizes valid invitation name ${JSON.stringify(name)}`,async()=>{
 const calls=[];const handler=postHandler(calls);const response={status(){return this;},json(){}};
 await handler({body:{email:'new@example.test',display_name:name,role:'staff'},actor:{id:'actor'}},response);
 assert.equal(calls[0].args.p_display_name,expected);
});
