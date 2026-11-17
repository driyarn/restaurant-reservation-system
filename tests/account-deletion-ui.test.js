import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView} from '../public/js/views/public.js';
import {profileView,bindProfile} from '../public/js/views/account.js';

function fixture(t,{role='customer',status=200,message='Incorrect password.',signOutError=false}={}){
 const previous={...state};const originals=Object.fromEntries(['document','window','location','fetch'].map(key=>[key,globalThis[key]]));
 const dom=new JSDOM('<main></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/#/profile'});
 Object.assign(globalThis,{document:dom.window.document,window:dom.window,location:dom.window.location});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new dom.window.Event('close'));};
 const requests=[],signOuts=[];const user={id:'customer-id',role,display_name:'Test Customer',email:'customer@example.com'};const session={access_token:'customer-token'};
 Object.assign(state,{accountLifecycleNotice:null,user,session,promotions:[{id:'private-promotion'}],client:{auth:{async signOut(options){signOuts.push(options);if(signOutError)throw new Error('Deleted identity');return {error:null};}}}});
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return {ok:status===200,status,json:async()=>status===200?{data:{deactivated:true,delete_after:'2026-12-17T00:00:00Z'}}:{error:{message}}};};
 document.querySelector('main').innerHTML=profileView();bindProfile();
 t.after(()=>{Object.assign(state,previous);Object.assign(globalThis,originals);dom.window.close();});
 return {requests,signOuts,user,session,dialog,open(){const button=document.querySelector('#delete-account');assert.ok(button,'Customer profile exposes deletion');button.click();return dialog.querySelector('form');},async send(form,password='secret password'){form.elements.password.value=password;await form.onsubmit({preventDefault(){}});}};
}

test('customer deletion warning and password confirmation can be cancelled without a request',t=>{
 const f=fixture(t);const form=f.open();
 assert.match(f.dialog.textContent,/30.day/i);assert.match(f.dialog.textContent,/sign.in/i);assert.match(f.dialog.textContent,/personal profile/i);assert.match(f.dialog.textContent,/restore/i);
 assert.match(f.dialog.textContent,/anonymized.*reservation.*payment/i);assert.match(f.dialog.textContent,/bookings.*balances.*refunds/i);
 assert.equal(form.elements.password.type,'password');assert.equal(form.elements.password.required,true);assert.equal(form.elements.password.autocomplete,'current-password');
 form.querySelector('[data-password-toggle]').click();assert.equal(form.elements.password.type,'text');
 f.dialog.querySelector('[data-cancel-deletion]').click();assert.equal(f.dialog.open,false);assert.equal(form.elements.password.value,'');
 assert.equal(f.requests.length,0);assert.equal(state.user,f.user);assert.equal(state.session,f.session);
});

for(const role of ['staff','admin','super_admin'])test(`${role} profile cannot initiate self deletion`,t=>{
 fixture(t,{role});assert.equal(document.querySelector('#delete-account'),null);
});

test('empty current password does not submit deletion',async t=>{
 const f=fixture(t);await f.send(f.open(),'');assert.equal(f.requests.length,0);assert.equal(state.session,f.session);
});

for(const [status,message] of [[400,'Incorrect password.'],[409,'Resolve active bookings and pending refunds first.'],[503,'Account deletion is temporarily unavailable.']])test(`failed deletion (${status}) preserves session and permits retry`,async t=>{
 const f=fixture(t,{status,message});const form=f.open();await f.send(form);
 assert.equal(f.requests.length,1);assert.equal(state.user,f.user);assert.equal(state.session,f.session);assert.equal(f.signOuts.length,0);
 assert.equal(f.dialog.open,true);assert.equal(form.querySelector('[data-form-error]').textContent,message);assert.equal(form.querySelector('[type="submit"]').disabled,false);assert.equal(location.hash,'#/profile');
});

for(const signOutError of [false,true])test(`confirmed deletion clears session and returns to Sign in (signOut error: ${signOutError})`,async t=>{
 const f=fixture(t,{signOutError});window.localStorage.setItem('restaurant-preference','retain');const form=f.open();await f.send(form);
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,'/api/me');assert.equal(f.requests[0].method,'DELETE');assert.deepEqual(JSON.parse(f.requests[0].body),{password:'secret password'});
 assert.deepEqual(f.signOuts,[{scope:'local'}]);assert.equal(state.user,null);assert.equal(state.session,null);assert.deepEqual(state.promotions,[]);assert.equal(location.hash,'#/signin');assert.equal(f.dialog.open,false);assert.equal(form.elements.password.value,'');assert.equal(window.localStorage.getItem('restaurant-preference'),'retain');assert.match(document.querySelector('#notifications').textContent,/Dec 17, 2026/);document.querySelector('#notifications').replaceChildren();assert.match(authView('/signin'),/Dec 17, 2026/);
});

test('pending deletion disables duplicate submission',async t=>{
 const f=fixture(t);let finish;globalThis.fetch=async(url,options)=>{f.requests.push({url,...options});return await new Promise(resolve=>{finish=()=>resolve({ok:true,status:200,json:async()=>({data:{deactivated:true,delete_after:'2026-12-17T00:00:00Z'}})});});};
 const form=f.open();const pending=f.send(form);assert.equal(form.querySelector('[type="submit"]').disabled,true);await f.send(form);assert.equal(f.requests.length,1);finish();await pending;
});
