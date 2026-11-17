import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView,bindAuth} from '../public/js/views/public.js';

function setup(t,{fail=false}={}) {
 const originals=Object.fromEntries(['window','document','location','fetch'].map(k=>[k,globalThis[k]])),previous={...state};
 const dom=new JSDOM('<div id="app"></div><div id="notifications"></div>',{url:'https://example.test/#/restore'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location});
 const requests=[],signOuts=[];
 Object.assign(state,{accountLifecycleNotice:null,user:null,session:null,client:{auth:{async signOut(options){signOuts.push(options);return {error:null};}}}});
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return Response.json(fail?{error:{message:'The recovery deadline has passed.'}}:{data:{restored:true}},{status:fail?409:200});};
 document.querySelector('#app').innerHTML=authView('/restore');bindAuth('/restore');
 t.after(()=>{Object.assign(globalThis,originals);Object.assign(state,previous);dom.window.close();});
 return {requests,signOuts,form:document.querySelector('#auth-form')};
}
test('sign in exposes dedicated account restoration and restoration warns about deadline',t=>{
 const f=setup(t);assert.match(authView('/signin'),/href="#\/restore"/);assert.match(document.querySelector('h1').textContent,/restore/i);assert.match(document.querySelector('#app').textContent,/30.day/i);assert.equal(f.form.elements.password.autocomplete,'current-password');
});
for(const fail of [false,true])test(`restoration uses public API without creating a browser Auth session (failure: ${fail})`,async t=>{
 const f=setup(t,{fail});f.form.elements.email.value='customer@example.test';f.form.elements.password.value='current password';
 await f.form.onsubmit({preventDefault(){}});
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,'/api/account/restore');assert.deepEqual(JSON.parse(f.requests[0].body),{email:'customer@example.test',password:'current password'});
 assert.equal(f.requests[0].headers.Authorization,undefined);assert.equal(state.session,null);assert.equal(state.user,null);assert.equal(f.form.querySelector('[type="submit"]').disabled,false);
 if(fail){assert.equal(location.hash,'#/restore');assert.equal(f.signOuts.length,0);assert.match(f.form.querySelector('[data-form-error]').textContent,/deadline/);}else{assert.equal(location.hash,'#/signin');assert.deepEqual(f.signOuts,[{scope:'local'}]);assert.equal(f.form.elements.password.value,'');assert.match(document.querySelector('#notifications').textContent,/sign in/i);}
});

test('restoration success remains visible on sign in after route notifications clear',async t=>{
 const f=setup(t);f.form.elements.email.value='customer@example.test';f.form.elements.password.value='current password';await f.form.onsubmit({preventDefault(){}});document.querySelector('#notifications').replaceChildren();assert.match(authView('/signin'),/account has been restored/i);
});
test('restoration ignores a stale browser token and never refreshes it',async t=>{
 const f=setup(t,{fail:true});state.session={access_token:'stale-token'};state.client.auth.refreshSession=()=>{throw new Error('Recovery must not refresh browser sessions');};
 f.form.elements.email.value='customer@example.test';f.form.elements.password.value='current password';await f.form.onsubmit({preventDefault(){}});assert.equal(f.requests[0].headers.Authorization,undefined);assert.equal(state.session.access_token,'stale-token');assert.equal(f.signOuts.length,0);
});

test('signed-out application renders restoration as a public route without loading private data',async t=>{
 const f=setup(t);const previousHistory=globalThis.history;globalThis.history=window.history;t.after(()=>{globalThis.history=previousHistory;});
 const dialog=document.createElement('dialog');dialog.id='dialog';dialog.close=()=>{};document.body.append(dialog);window.scrollTo=()=>{};
 const urls=[];globalThis.fetch=async url=>{urls.push(url);return Response.json({data:url==='/api/config'?{supabaseUrl:'',supabasePublishableKey:''}:url==='/api/content'?{text:{},images:{}}:[]});};
 await import('../public/js/app.js?account-recovery-public-test');
 for(let n=0;n<50&&!document.querySelector('.public-header');n++)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(location.hash,'#/restore');assert.match(document.querySelector('#main h1').textContent,/Restore/);assert.equal(typeof document.querySelector('#auth-form').onsubmit,'function');assert.ok(document.querySelector('.public-header'));assert.equal(document.querySelector('.app-shell'),null);assert.equal(urls.includes('/api/me'),false);assert.equal(urls.includes('/api/packages'),false);
});
