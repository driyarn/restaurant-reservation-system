import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {contentDefaults} from '../public/js/website-content.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const key='sb-fixture-auth-token';
const account={id:'customer',role:'customer',display_name:'Previous Account',email:'previous@example.test'};
const oldSession={access_token:'previous-token',user:{id:'customer'}};
let version=0;
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,5));}assert.ok(check(),'Expected application state appeared');}
async function setup(t,{initialSession=null,me,url='https://example.test/#/signin'}={}){
 const dom=new JSDOM('<div id="app"></div><dialog id="dialog"></dialog><div id="notifications"></div>',{url});
 const globals=['window','document','location','history','FormData','Event','fetch'];
 const saved=Object.fromEntries(globals.map(name=>[name,globalThis[name]])),previous={...state};
 for(const name of globals.filter(name=>name!=='fetch'))globalThis[name]=dom.window[name];
 window.scrollTo=()=>{};
 const dialog=document.querySelector('dialog');
 dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 Object.assign(state,{client:null,session:null,user:null,authStorage:null,authenticating:false,accountLifecycleNotice:null,promotions:[],content:contentDefaults});
 let listener,storage;
 const signouts=[];
 window.localStorage.setItem(key,initialSession?JSON.stringify(initialSession):'');
 window.supabase={createClient:(_url,_key,options)=>{
  storage=options.auth.storage;
  return {auth:{
   getSession:async()=>({data:{session:initialSession}}),
   onAuthStateChange(callback){listener=callback;},
   async signInWithPassword(){
    const session={access_token:'inactive-token',user:{id:'inactive'}};
    storage.setItem(key,JSON.stringify(session));listener('SIGNED_IN',session);
    return {data:{session},error:null};
   },
   async signOut(options){signouts.push(options);storage.removeItem(key);listener?.('SIGNED_OUT',null);return {error:null};}
  }};
 }};
 globalThis.fetch=async(url,options)=>{
  if(url==='/api/config')return Response.json({data:{supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'}});
  if(url==='/api/me')return me(options);
  return Response.json({data:url==='/api/content'?contentDefaults:[]});
 };
 t.after(async()=>{await tick();await tick();dom.window.close();Object.assign(globalThis,saved);Object.assign(state,previous);});
 await import(`../public/js/app.js?signin-recovery=${++version}`);
 await until(()=>document.querySelector('#auth-form')&&listener);
 return {dom,dialog,signouts,emit:(event,session)=>listener(event,session)};
}

test('a logged-in customer can open My account from password recovery',async t=>{
 const fixture=await setup(t,{initialSession:oldSession,me:()=>Response.json({data:account}),url:'https://example.test/?flow=recovery#/reset'});
 assert.equal(document.querySelector('#main h1').textContent,'Reset your password');
 const accountLink=document.querySelector('.public-nav a:last-child');
 assert.equal(accountLink.getAttribute('href'),'#/dashboard');
 assert.equal(accountLink.textContent,'My account');
 accountLink.click();
 await until(()=>document.querySelector('.app-shell'));
 assert.equal(location.hash,'#/dashboard');
 document.querySelector('.sidebar a[href="#/profile"]').click();
 await until(()=>document.querySelector('#profile-form'));
 assert.equal(location.hash,'#/profile');
});

test('a signed-out visitor can open Sign in from password recovery',async t=>{
 await setup(t,{url:'https://example.test/?flow=recovery#/reset'});
 const signIn=document.querySelector('.public-nav a:last-child');
 assert.equal(signIn.getAttribute('href'),'#/signin');
 assert.equal(signIn.textContent,'Sign in');
 signIn.click();
 await until(()=>document.querySelector('#main h1')?.textContent==='Sign in');
 assert.equal(location.hash,'#/signin');
});

test('public header destinations remain usable from password recovery',async t=>{
 await setup(t,{url:'https://example.test/?flow=recovery#/reset'});
 document.querySelector('.public-nav a[href="#/contact"]').click();
 await until(()=>document.querySelector('.contact-page'));
 assert.equal(location.hash,'#/contact');
});

for(const code of ['ACCOUNT_RESTORE_AVAILABLE','INACTIVE_ACCOUNT'])test(`cached ${code} sessions are removed during application startup`,async t=>{
 const {dom,signouts,dialog}=await setup(t,{initialSession:oldSession,me:()=>Response.json({error:{code,message:'Account inactive'}},{status:403})});
 assert.equal(state.session,null,'Startup must discard the inactive session');
 assert.equal(state.user,null);
 assert.equal(dom.window.localStorage.getItem(key),null,'Inactive remembered tokens must be removed');
 assert.equal(dom.window.sessionStorage.getItem(key),null);
 assert.ok(signouts.some(options=>options.scope==='local'));
 assert.equal(dialog.open,false,'Cached sessions do not bypass password verification to offer restoration');
});

test('a pending SIGNED_IN profile response cannot overwrite a later manual inactive sign-in and signout',async t=>{
 const previousProfile=deferred();let previousStarted=false;
 t.after(()=>previousProfile.resolve(Response.json({data:account})));
 const fixture=await setup(t,{me:options=>{
  if(options.headers.Authorization==='Bearer previous-token'){previousStarted=true;return previousProfile.promise;}
  return Response.json({error:{code:'ACCOUNT_RESTORE_AVAILABLE',message:'Account inactive'}},{status:403});
 }});
 fixture.emit('SIGNED_IN',oldSession);await until(()=>previousStarted);
 const form=document.querySelector('#auth-form');
 form.elements.email.value='inactive@example.test';form.elements.password.value='Password123!';if(form.elements.agreement)form.elements.agreement.checked=true;
 form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>fixture.dialog.open&&!state.authenticating);
 assert.equal(state.session,null);assert.equal(state.user,null);
 previousProfile.resolve(Response.json({data:account}));await tick();await tick();await tick();
 assert.equal(state.user,null,'The old profile response must not resurrect a signed-out user');
 assert.equal(state.session,null);assert.equal(location.hash,'#/signin');
 assert.equal(document.querySelector('.app-shell'),null);
});
