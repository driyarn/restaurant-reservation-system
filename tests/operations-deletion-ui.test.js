import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {usersView,bindUsers} from '../public/js/views/operations.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(t,overrides={}) {
 const dom=new JSDOM('<main></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.test/'});
 const keys=['document','window','FormData','fetch','Event'];const saved=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));const old={...state};
 for(const key of keys.filter(k=>k!=='fetch'))globalThis[key]=dom.window[key];
 state.user={id:'actor',role:'super_admin'};
 const row={id:'staff',role:'staff',display_name:'Staff Name',email:'staff@example.test',active:false,inactive_since:new Date(Date.now()-8*86400000).toISOString(),...overrides};
 const requests=[];globalThis.fetch=async(url,options={})=>{if(options.method==='DELETE')requests.push({url,...options});return {ok:true,status:200,json:async()=>({data:options.method==='DELETE'?{anonymized:true}:[row]})};};
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 document.querySelector('main').innerHTML=await usersView();bindUsers();
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,old);dom.window.close();});
 return {requests,open(){document.querySelector('[data-edit-user]')?.click();return dialog;}};
}
for(const overrides of [{role:'customer'},{role:'super_admin'},{id:'actor'},{deleted_at:'2026-11-01'}])test('unsupported, self and anonymized accounts have no management actions',async t=>{await fixture(t,overrides);assert.equal(document.querySelector('[data-edit-user]'),null);if(overrides.deleted_at)assert.match(document.querySelector('main').textContent,/Anonymized/);});
for(const overrides of [{active:true},{inactive_since:new Date(Date.now()-2*86400000).toISOString()},{inactive_since:null}])test('active, recently inactive and unknown inactivity accounts cannot be anonymized',async t=>{const f=await fixture(t,overrides);const dialog=f.open();const button=dialog.querySelector('[data-delete-user]');assert.ok(button);assert.equal(button.disabled,true);assert.match(dialog.textContent,/seven|7|remaining|inactive/i);});
test('eligible irreversible confirmation requires audit reason, password and explicit consent before DELETE',async t=>{const f=await fixture(t);let dialog=f.open();dialog.querySelector('[data-delete-user]').click();const form=dialog.querySelector('form');assert.match(dialog.textContent,/irreversible|cannot be undone/i);assert.match(dialog.textContent,/Former Staff Member/);form.elements.reason.value='Employment ended';form.elements.password.value='current password';form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();assert.equal(f.requests.length,0);form.elements.confirm.checked=true;form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();assert.equal(f.requests.length,1);assert.deepEqual(JSON.parse(f.requests[0].body),{reason:'Employment ended',password:'current password'});assert.equal(f.requests[0].url,'/api/users/staff');assert.equal(dialog.open,false);});
