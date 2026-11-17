import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView,bindAuth} from '../public/js/views/public.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t){
 const dom=new JSDOM('<div id="app"></div>',{url:'https://restaurant.example/#/signin'});
 const keys=['window','document','location','fetch','FormData','Event'];
 const saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]])),previous={...state};
 for(const key of keys.filter(key=>key!=='fetch'))globalThis[key]=dom.window[key];
 const requests=[],passwords=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,options});return Response.json({data:{id:'customer',role:'customer'}});};
 Object.assign(state,{user:null,session:null,accountLifecycleNotice:null,config:{supabaseUrl:'https://example.supabase.co',supabasePublishableKey:'public-test-key'},client:{auth:{signInWithPassword:async args=>{passwords.push(args);return {data:{session:{access_token:'session-token'}},error:null};}}}});
 document.querySelector('#app').innerHTML=authView('/signin');
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,previous);dom.window.close();});
 return {requests,passwords};
}

test('sign in offers email and password without Google controls or an orphaned divider',t=>{
 setup(t);
 assert.equal(document.querySelector('[data-google-signin],[data-google-status],#google-status,.divider'),null);
 assert.doesNotMatch(document.querySelector('main').textContent,/google/i);
 assert.equal(document.querySelector('[name="email"]').type,'email');
 assert.equal(document.querySelector('[name="password"]').autocomplete,'current-password');
 for(const route of ['/signup','/forgot'])assert.ok(document.querySelector(`a[href="#${route}"]`),`${route} remains available`);
 assert.equal(document.querySelector('a[href="#/restore"]'),null);
});

test('binding sign in makes no provider discovery request',async t=>{
 const ui=setup(t);bindAuth('/signin');await tick();
 assert.deepEqual(ui.requests,[]);
});

test('email and password sign in still creates a session and opens the customer dashboard',async t=>{
 const ui=setup(t);bindAuth('/signin');
 const form=document.querySelector('#auth-form');
 form.elements.email.value='customer@example.test';form.elements.password.value='Password123!';form.elements.agreement.checked=true;
 form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.deepEqual(ui.passwords,[{email:'customer@example.test',password:'Password123!'}]);
 assert.deepEqual(ui.requests.map(request=>request.url),['/api/me']);
 assert.equal(ui.requests[0].options.headers.Authorization,'Bearer session-token');
 assert.equal(state.user.id,'customer');assert.equal(location.hash,'#/dashboard');
 assert.equal(form.querySelector('[type="submit"]').disabled,false);
});
