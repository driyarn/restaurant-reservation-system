import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView,bindAuth} from '../public/js/views/public.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t,{code='ACCOUNT_RESTORE_AVAILABLE',wrongPassword=false,restoreFails=false}={}){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.test/#/signin'});
 const keys=['window','document','location','fetch','FormData','Event'];const saved=Object.fromEntries(keys.map(k=>[k,globalThis[k]])),old={...state};
 for(const key of keys.filter(k=>k!=='fetch'))globalThis[key]=dom.window[key];
 const calls=[],requests=[];Object.assign(state,{user:null,session:null,authenticating:false,accountLifecycleNotice:null,authStorage:{setRememberMe:value=>calls.push(['remember',value])},client:{auth:{signInWithPassword:async input=>{calls.push(['signin',input]);return wrongPassword?{error:new Error('Invalid credentials')}:{data:{session:{access_token:'verified'}}};},signOut:async options=>{calls.push(['signout',options]);return {error:null};}}}});
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return url==='/api/me'?Response.json({error:{code,message:'Account inactive'}},{status:403}):Response.json(restoreFails?{error:{message:'The recovery deadline has passed.'}}:{data:{restored:true}},{status:restoreFails?409:200});};
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 document.querySelector('#app').innerHTML=authView('/signin');bindAuth('/signin');
 const form=document.querySelector('#auth-form');form.elements.email.value='customer@example.test';form.elements.password.value='Password123!';if(form.elements.agreement)form.elements.agreement.checked=true;
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,old);dom.window.close();});
 return {form,dialog,calls,requests,async login(){form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();await tick();}};
}
test('sign in removes the separate restore option and adds unchecked remember and required agreement in the requested positions',t=>{
 const f=setup(t);assert.equal(document.querySelector('a[href="#/restore"]'),null);const remember=f.form.elements.remember,agreement=f.form.elements.agreement;assert.ok(remember);assert.equal(remember.type,'checkbox');assert.equal(remember.checked,false);assert.equal(remember.required,false);assert.ok(agreement);assert.equal(agreement.required,true);agreement.checked=false;
 const inputs=[...f.form.querySelectorAll('input,button[type="submit"]')];assert.ok(inputs.indexOf(remember)>inputs.indexOf(f.form.elements.password));assert.ok(inputs.indexOf(agreement)>inputs.indexOf(remember));assert.ok(inputs.indexOf(agreement)<inputs.indexOf(f.form.querySelector('[type="submit"]')));assert.ok(f.form.querySelector('a[href="#/terms"]'));assert.ok(f.form.querySelector('a[href="#/privacy"]'));
});
test('agreement is required before password authentication',async t=>{const f=setup(t);assert.ok(f.form.elements.agreement);f.form.elements.agreement.checked=false;await f.login();assert.equal(f.calls.length,0);});
test('eligible login signs out the inactive session and asks before changing the account',async t=>{
 const f=setup(t);await f.login();assert.equal(f.dialog.open,true);assert.equal(f.dialog.querySelector('input[type=password]').labels.length,1);assert.match(f.dialog.textContent,/cancel.*deactivation|restore/i);assert.match(f.dialog.textContent,/30.day/i);assert.equal(f.requests.length,1);assert.equal(state.user,null);assert.equal(state.session,null);assert.equal(f.form.elements.password.value,'');assert.ok(f.calls.some(c=>c[0]==='signout'&&c[1].scope==='local'));assert.equal(f.dialog.querySelector('[name="restore_password"]').value,'');
 f.dialog.querySelector('[data-keep-deactivated]').click();assert.equal(f.dialog.open,false);assert.equal(f.requests.length,1);
});
for(const options of [{wrongPassword:true},{code:'INACTIVE_ACCOUNT'}])test('wrong passwords and ineligible accounts never offer restoration',async t=>{const f=setup(t,options);await f.login();assert.equal(f.dialog.open,false);assert.equal(f.requests.some(r=>r.url==='/api/account/restore'),false);assert.equal(state.authenticating,false);});
for(const restoreFails of [false,true])test(`confirmed restoration re-verifies identity without browser credentials (failure ${restoreFails})`,async t=>{
 const f=setup(t,{restoreFails});await f.login();assert.equal(f.dialog.open,true);const confirm=f.dialog.querySelector('form');confirm.elements.restore_password.value='verified again';confirm.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();await tick();
 const restore=f.requests.find(r=>r.url==='/api/account/restore');assert.ok(restore);assert.equal(restore.headers.Authorization,undefined);assert.deepEqual(JSON.parse(restore.body),{email:'customer@example.test',password:'verified again'});assert.equal(state.session,null);assert.equal(state.user,null);
 if(restoreFails){assert.equal(f.dialog.open,true);assert.match(confirm.textContent,/deadline/);}else{assert.equal(f.dialog.open,false);assert.match(authView('/signin'),/restored.*sign in/i);assert.equal(confirm.elements.restore_password.value,'');}
});
for(const remember of [false,true])test(`remember choice is applied before authentication (${remember})`,async t=>{const f=setup(t,{wrongPassword:true});assert.ok(f.form.elements.remember);f.form.elements.remember.checked=remember;await f.login();assert.deepEqual(f.calls[0],['remember',remember]);});
