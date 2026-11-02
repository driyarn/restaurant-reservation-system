import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView,bindAuth} from '../public/js/views/public.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t,{settings={external:{google:true}},fetchError=false,oauthError=null,config=true}={}){
 const dom=new JSDOM('<div id="app"></div>',{url:'https://restaurant.example/#/signin'});
 const saved=Object.fromEntries(['window','document','location','fetch'].map(key=>[key,globalThis[key]]));
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location});
 const requests=[],oauth=[];
 globalThis.fetch=async(...args)=>{requests.push(args);if(fetchError)throw new Error('private upstream credentials');return {ok:true,json:async()=>settings};};
 state.config=config?{supabaseUrl:'https://example.supabase.co',supabasePublishableKey:'public-test-key'}:{};
 state.client={auth:{signInWithOAuth:async args=>{oauth.push(args);return {error:oauthError};}}};
 document.querySelector('#app').innerHTML=authView('/signin');
 t.after(()=>{Object.assign(globalThis,saved);state.client=null;state.config={};dom.window.close();});
 return {requests,oauth,button:()=>document.querySelector('[data-google-signin]')};
}

test('enabled Google provider offers a real OAuth redirect with the public settings endpoint',async t=>{
 const ui=setup(t);bindAuth('/signin');await tick();
 assert.ok(ui.button(),'Google sign-in button must exist');assert.equal(ui.button().disabled,false);
 assert.equal(ui.requests[0][0],'https://example.supabase.co/auth/v1/settings');
 assert.equal(ui.requests[0][1].headers.apikey,'public-test-key');
 ui.button().click();await tick();
 assert.deepEqual(ui.oauth,[{provider:'google',options:{redirectTo:'https://restaurant.example/'}}]);
 assert.equal(state.user,null);
});
for(const [name,options] of [['disabled provider',{settings:{external:{google:false}}}],['missing configuration',{config:false}],['settings request failure',{fetchError:true}],['malformed settings',{settings:{}}]]){
 test(`${name} keeps Google sign-in unavailable`,async t=>{
  const ui=setup(t,options);bindAuth('/signin');await tick();
  assert.ok(ui.button(),'Google sign-in button must exist');assert.equal(ui.button().disabled,true);
  ui.button().click();await tick();assert.equal(ui.oauth.length,0);
  assert.match(document.querySelector('[data-google-status]').textContent,/unavailable|not configured/i);
  assert.doesNotMatch(document.body.textContent,/private upstream credentials/);
  if(!options.config&&options.config!==undefined)assert.equal(ui.requests.length,0);
 });
}
test('OAuth failures show a safe error and allow retry',async t=>{
 const ui=setup(t,{oauthError:new Error('private upstream credentials')});bindAuth('/signin');await tick();
 assert.ok(ui.button(),'Google sign-in button must exist');ui.button().click();await tick();
 assert.equal(ui.button().disabled,false);assert.match(document.querySelector('[data-google-status]').textContent,/try again/i);
 assert.doesNotMatch(document.body.textContent,/private upstream credentials/);
});
test('late provider settings never enable a detached sign-in form',async t=>{
 const ui=setup(t);let finish;globalThis.fetch=()=>new Promise(resolve=>{finish=resolve;});bindAuth('/signin');
 const oldButton=ui.button();assert.ok(oldButton,'Google sign-in button must exist');
 document.querySelector('#app').innerHTML=authView('/signup');location.hash='/signup';
 finish({ok:true,json:async()=>({external:{google:true}})});await tick();
 assert.equal(oldButton.disabled,true);assert.equal(ui.oauth.length,0);
});
test('late OAuth failures never reenable a detached button',async t=>{
 const ui=setup(t);let finish;state.client.auth.signInWithOAuth=()=>new Promise(resolve=>{finish=resolve;});
 bindAuth('/signin');await tick();const oldButton=ui.button();assert.ok(oldButton,'Google sign-in button must exist');oldButton.click();
 document.querySelector('#app').innerHTML=authView('/signup');location.hash='/signup';
 finish({error:new Error('upstream')});await tick();assert.equal(oldButton.disabled,true);
});
