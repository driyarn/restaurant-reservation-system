import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {api,state} from '../public/js/core.js';
import {contentDefaults} from '../public/js/website-content.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function setup(html='<div id="app"><main id="main">Previous content</main></div><dialog id="dialog"></dialog><div id="notifications"></div>',path='/profile'){
 const dom=new JSDOM(html,{url:'https://example.com/#'+path});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,FormData:dom.window.FormData});
 window.scrollTo=()=>{};document.querySelector('dialog').close=()=>{document.querySelector('dialog').open=false;};document.querySelector('dialog').showModal=()=>{document.querySelector('dialog').open=true;};
 state.user=null;state.session=null;state.client=null;state.promotions=[];
 return dom;
}
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}assert.ok(check(),'Expected UI state appeared');}
let version=0;
async function startPage(fetcher,{session={access_token:'fixture',user:{id:'customer'}},role='customer'}={}){
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session}}),onAuthStateChange(){}}})};
 globalThis.fetch=async(url,options)=>{
  if(url==='/api/config')return Response.json({data:{supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'}});
  if(url==='/api/me')return Response.json({data:{id:'customer',display_name:'Loading Tester',role,email:'fixture@example.test'}});
  return fetcher(url,options);
 };
 await import(`../public/js/app.js?loading=${++version}`);
}
test('initial HTML has a skeleton before JavaScript or authentication finishes',async()=>{
 const dom=new JSDOM(await readFile('public/index.html','utf8'));try{assert.ok(dom.window.document.querySelector('[data-loading-skeleton]'));}finally{dom.window.close();}
});
test('initial and later route loading show skeletons; a superseded response cannot replace the new page',async()=>{
 const dom=setup(),initial=deferred(),tickets=deferred();let first=true,ticketStarted=false;
 try{
  await startPage(url=>{if(url==='/api/content'&&first){first=false;return initial.promise;}if(url==='/api/tickets'){ticketStarted=true;return tickets.promise;}return Response.json({data:url==='/api/content'?contentDefaults:[]});});
  await until(()=>!first);
  assert.ok(document.querySelector('#main [data-loading-skeleton]'),'Initial route displays skeleton while data waits');
  initial.resolve(Response.json({data:contentDefaults}));await until(()=>document.querySelector('#profile-form'));
  location.hash='/tickets';await until(()=>ticketStarted);
  assert.ok(document.querySelector('#main [data-loading-skeleton]'),'Navigation displays skeleton');
  location.hash='/profile';await until(()=>document.querySelector('#profile-form'));
  tickets.resolve(Response.json({data:[]}));await tick();await tick();
  assert.ok(document.querySelector('#profile-form'));assert.equal(document.querySelector('[data-loading-skeleton]'),null);
 }finally{initial.resolve(Response.json({data:contentDefaults}));tickets.resolve(Response.json({data:[]}));await tick();dom.window.close();}
});

test('public page navigation retains content without loaders and transitions only the latest destination',async()=>{
 const dom=setup(undefined,'/'),first=deferred(),about=deferred();let initial=true,aboutStarted=false;
 try{
  await startPage(url=>{
   if(url==='/api/content'&&initial){initial=false;return first.promise;}
   if(url==='/api/content'&&location.hash==='#/about'){aboutStarted=true;return about.promise;}
   return Response.json({data:url==='/api/content'?contentDefaults:[]});
  });
  await until(()=>!initial);
  assert.match(document.querySelector('#main').textContent,/Previous content/,'Keep previous public content during load');
  assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  first.resolve(Response.json({data:contentDefaults}));await until(()=>document.querySelector('.public-header'));
  assert.ok(document.querySelector('#main').classList.contains('page-enter'));
  const home=document.querySelector('#main');location.hash='/about';await until(()=>aboutStarted);
  assert.equal(document.querySelector('#main'),home);assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  location.hash='/contact';await until(()=>document.querySelector('.contact-page'));
  about.resolve(Response.json({data:contentDefaults}));await tick();await tick();
  assert.ok(document.querySelector('.contact-page'));assert.ok(document.querySelector('#main').classList.contains('page-enter'));
  assert.equal(document.querySelector('[data-page-transition-pending]'),null);
 }finally{first.resolve(Response.json({data:contentDefaults}));about.resolve(Response.json({data:contentDefaults}));await tick();dom.window.close();}
});

test('signed-in Home to Packages retains Home then transitions the account package page',async()=>{
 const dom=setup(undefined,'/'),packages=deferred();let started=false;
 try{
  await startPage(url=>{if(url==='/api/packages'){started=true;return packages.promise;}return Response.json({data:url==='/api/content'?contentDefaults:[]});});
  await until(()=>document.querySelector('.public-home'));const home=document.querySelector('#main');location.hash='/packages';await until(()=>started);
  assert.equal(document.querySelector('#main'),home);assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  packages.resolve(Response.json({data:[]}));await until(()=>document.querySelector('.app-shell'));
  assert.ok(document.querySelector('#main').classList.contains('page-enter'));assert.equal(document.querySelector('[data-loading-skeleton]'),null);
 }finally{packages.resolve(Response.json({data:[]}));await tick();dom.window.close();}
});

test('signed-in Home to My account retains Home and transitions to the dashboard',async()=>{
 const dom=setup(undefined,'/'),bookings=deferred();let started=false;
 try{
  await startPage(url=>{if(url==='/api/bookings'){started=true;return bookings.promise;}return Response.json({data:url==='/api/content'?contentDefaults:[]});});
  await until(()=>document.querySelector('.public-home'));const home=document.querySelector('#main');document.querySelector('.public-nav a[href="#/dashboard"]').click();await until(()=>started);
  assert.equal(document.querySelector('#main'),home);assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  bookings.resolve(Response.json({data:[]}));await until(()=>document.querySelector('.app-shell'));
  assert.ok(document.querySelector('#main').classList.contains('page-enter'));
 }finally{bookings.resolve(Response.json({data:[]}));await tick();dom.window.close();}
});

for(const role of ['staff','admin','super_admin'])test(`${role} Home to My account retains Home through dashboard counts loading`,async()=>{
 const dom=setup(undefined,'/'),bookings=deferred(),counts=deferred();let bookingsStarted=false,countsStarted=false;
 state.bookingKind=role==='admin'?'event':'';
 try{
  await startPage(url=>{
   if(url.startsWith('/api/bookings')){bookingsStarted=true;return bookings.promise;}
   if(url.startsWith('/api/dashboard')){countsStarted=true;return counts.promise;}
   return Response.json({data:url==='/api/content'?contentDefaults:[]});
  },{role});
  await until(()=>document.querySelector('.public-home'));const home=document.querySelector('#main');
  document.querySelector('.public-nav a[href="#/dashboard"]').click();await until(()=>bookingsStarted);
  assert.equal(document.querySelector('#main'),home);
  assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  bookings.resolve(Response.json({data:[]}));await until(()=>countsStarted);
  assert.equal(document.querySelector('#main'),home,'Keep Home until operational dashboard counts are ready');
  assert.equal(document.querySelector('.app-shell'),null);
  assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  counts.resolve(Response.json({data:{bookings:7,upcoming:4,tickets:3,pending_cancellations:1}}));
  await until(()=>document.querySelector('.app-shell'));
  assert.equal(document.querySelector('.topbar h1').textContent,'Dashboard');
  assert.equal(document.querySelector('.stat-card strong').textContent,'7');
  assert.ok(document.querySelector('#main').classList.contains('page-enter'));
  assert.equal(document.querySelector('[data-page-transition-pending]'),null);
 }finally{bookings.resolve(Response.json({data:[]}));counts.resolve(Response.json({data:{}}));await tick();dom.window.close();delete state.bookingKind;}
});

for(const result of ['success','cancelled'])for(const signedIn of [true,false])test(`payment return ${result} routes ${signedIn?'signed-in customer to dashboard':'signed-out visitor to sign in'} without recording payment`,async()=>{
 const dom=setup(undefined,'/'),writes=[];history.replaceState(null,'','/?payment='+result);
 try{
  await startPage((url,options)=>{if((options.method||'GET')!=='GET')writes.push(url);return Response.json({data:url==='/api/content'?contentDefaults:[]});},{session:signedIn?{access_token:'fixture',user:{id:'customer'}}:null});
  await until(()=>signedIn?document.querySelector('.app-shell'):document.querySelector('#auth-form'));
  assert.equal(location.hash,signedIn?'#/dashboard':'#/signin');assert.deepEqual(writes,[]);
 }finally{await tick();dom.window.close();}
});

test('payment-return routing cannot override password recovery or unrelated explicit routes',async()=>{
 for(const destination of ['/?payment=success&flow=recovery','/?payment=success#/profile','/?payment=unrecognized']){
  const dom=setup(undefined,'/');history.replaceState(null,'',destination);
  try{
   await startPage(url=>Response.json({data:url==='/api/content'?contentDefaults:[]}));
   await until(()=>destination.includes('flow=recovery')?document.querySelector('#main h1')?.textContent==='Reset your password':destination.includes('/profile')?document.querySelector('#profile-form'):document.querySelector('.public-home'));
   assert.notEqual(location.hash,'#/dashboard');
  }finally{await tick();dom.window.close();}
 }
});

test('sign-in pages and successful login transition without replacing the pending form with skeletons',async()=>{
 const dom=setup(undefined,'/signin'),content=deferred(),dashboard=deferred();let initial=true,bookingStarted=false;
 const savedEvent=globalThis.Event;globalThis.Event=window.Event;
 try{
  window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){},signInWithPassword:async()=>({data:{session:{access_token:'fixture',user:{id:'customer'}}}})}})};
  globalThis.fetch=async url=>{
   if(url==='/api/config')return Response.json({data:{supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'}});
   if(url==='/api/me')return Response.json({data:{id:'customer',role:'customer',display_name:'Tester',email:'fixture@example.test'}});
   if(String(url).startsWith('https://fixture.invalid'))return Response.json({external:{google:false}});
   if(url==='/api/content'&&initial){initial=false;return content.promise;}
   if(url==='/api/bookings'){bookingStarted=true;return dashboard.promise;}
   return Response.json({data:url==='/api/content'?contentDefaults:[]});
  };
  await import(`../public/js/app.js?auth-loading=${++version}`);await until(()=>!initial);
  assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  content.resolve(Response.json({data:contentDefaults}));await until(()=>document.querySelector('#auth-form'));
  assert.ok(document.querySelector('#main').classList.contains('page-enter'));
  for(const path of ['/signup','/forgot','/verify','/signin']){location.hash=path;await until(()=>document.querySelector('#main h1')?.textContent===({'/signup':'Sign up','/forgot':'Forgot password?','/verify':'Check your email','/signin':'Sign in'})[path]);assert.ok(document.querySelector('#main').classList.contains('page-enter'));}
  const form=document.querySelector('#auth-form');form.elements.email.value='fixture@example.test';form.elements.password.value='fixture-only-password';form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>bookingStarted);assert.ok(document.querySelector('#auth-form'),'Keep sign-in form while dashboard data loads');assert.equal(document.querySelector('[data-loading-skeleton],[data-section-loading]'),null);
  dashboard.resolve(Response.json({data:[]}));await until(()=>document.querySelector('.app-shell'));
  assert.equal(location.hash,'#/dashboard');assert.ok(document.querySelector('#main').classList.contains('page-enter'));
 }finally{content.resolve(Response.json({data:contentDefaults}));dashboard.resolve(Response.json({data:[]}));await tick();dom.window.close();globalThis.Event=savedEvent;}
});

test('signed-out sign-in transition clears the previous private page while loading',async()=>{
 const dom=setup(),content=deferred();let started=false;
 try{
  await startPage(url=>{if(url==='/api/content'&&location.hash==='#/signin'){started=true;return content.promise;}return Response.json({data:url==='/api/content'?contentDefaults:[]});});
  await until(()=>document.querySelector('#profile-form'));
  state.user=null;state.session=null;location.hash='/signin';await until(()=>started);
  assert.equal(document.querySelector('.app-shell,#profile-form'),null,'Private page must disappear after sign out');
  assert.equal(document.querySelector('[data-loading-skeleton]'),null);
  content.resolve(Response.json({data:contentDefaults}));await until(()=>document.querySelector('#auth-form'));assert.ok(document.querySelector('#main').classList.contains('page-enter'));
 }finally{content.resolve(Response.json({data:contentDefaults}));await tick();dom.window.close();}
});
test('section and button pending indicators survive overlapping requests and restore after errors',async()=>{
 const dom=setup('<main id="main"><section>Existing results</section><button id="action">Refresh</button></main><dialog id="dialog"></dialog>');
 const first=deferred(),second=deferred();let calls=0;
 try{
  globalThis.fetch=()=>++calls===1?first.promise:second.promise;
  const button=document.querySelector('button');const a=api('/bookings',{button}),b=api('/events');a.catch(()=>{});b.catch(()=>{});
  assert.equal(document.querySelector('#main').getAttribute('aria-busy'),'true');
  assert.ok(document.querySelector('[data-section-loading]'));assert.equal(button.disabled,true);assert.equal(button.getAttribute('aria-busy'),'true');
  first.resolve(Response.json({data:[]}));await a;
  assert.equal(button.disabled,false);assert.equal(button.hasAttribute('aria-busy'),false);
  assert.ok(document.querySelector('[data-section-loading]'),'Other request still pending');
  second.reject(new Error('offline'));await assert.rejects(b,/offline/);
  assert.equal(document.querySelector('[data-section-loading]'),null);assert.equal(document.querySelector('#main').hasAttribute('aria-busy'),false);
 }finally{first.resolve(Response.json({data:[]}));second.resolve(Response.json({data:[]}));await tick();dom.window.close();}
});
function touch(target,type,y=0){const event=new window.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'touches',{value:type==='touchend'||type==='touchcancel'?[]:[{clientX:20,clientY:y}]});Object.defineProperty(event,'changedTouches',{value:[{clientX:20,clientY:y}]});target.dispatchEvent(event);return event;}
test('mobile pull-to-refresh has a threshold, visible pending state and duplicate protection',async()=>{
 const {bindPullToRefresh}=await import('../public/js/loading.js');const dom=setup();Object.defineProperty(window,'innerWidth',{value:390});
 const pending=deferred();let calls=0;const dispose=bindPullToRefresh(()=>{calls++;return pending.promise;});
 try{
  const main=document.querySelector('main');touch(main,'touchstart',10);touch(main,'touchmove',35);touch(main,'touchend',35);assert.equal(calls,0);
  touch(main,'touchstart',10);touch(main,'touchmove',120);touch(main,'touchend',120);assert.equal(calls,1);
  assert.equal(document.querySelector('[data-pull-refresh]').getAttribute('aria-busy'),'true');
  touch(main,'touchstart',10);touch(main,'touchmove',120);touch(main,'touchend',120);assert.equal(calls,1);
  pending.resolve();await tick();assert.equal(document.querySelector('[data-pull-refresh]'),null);
 }finally{pending.resolve();dispose();dom.window.close();}
});
test('pull refresh ignores editable controls, open dialogs, scrollable content and cancelled gestures',async()=>{
 const {bindPullToRefresh}=await import('../public/js/loading.js');const dom=setup();Object.defineProperty(window,'innerWidth',{value:390});let calls=0;const dispose=bindPullToRefresh(async()=>{calls++;});
 try{
  const main=document.querySelector('main');main.innerHTML='<input><div id="nested" style="overflow-y:auto;height:20px">Nested</div>';
  const drag=target=>{touch(target,'touchstart',0);touch(target,'touchmove',120);touch(target,'touchend',120);};
  drag(document.querySelector('input'));document.querySelector('dialog').open=true;drag(main);document.querySelector('dialog').open=false;
  document.querySelector('#nested').scrollTop=10;drag(document.querySelector('#nested'));
  touch(main,'touchstart',0);touch(main,'touchmove',120);touch(main,'touchcancel',120);
  assert.equal(calls,0);assert.equal(document.querySelector('[data-pull-refresh]'),null);
 }finally{dispose();dom.window.close();}
});
test('new section content retains loading feedback until overlapping requests finish',async()=>{
 const dom=setup(),first=deferred(),second=deferred();let calls=0;globalThis.fetch=()=>++calls===1?first.promise:second.promise;
 const a=api('/bookings');
 try{
  document.querySelector('#main').textContent='Updated preview';const b=api('/events');
  assert.ok(document.querySelector('[data-section-loading]'));
  first.resolve(Response.json({data:[]}));await a;assert.ok(document.querySelector('[data-section-loading]'));
  second.resolve(Response.json({data:[]}));await b;assert.equal(document.querySelector('[data-section-loading]'),null);
 }finally{first.resolve(Response.json({data:[]}));second.resolve(Response.json({data:[]}));await tick();dom.window.close();}
});
test('failed mobile refresh releases busy state and can be retried',async()=>{
 const {bindPullToRefresh}=await import('../public/js/loading.js');const dom=setup();Object.defineProperty(window,'innerWidth',{value:390});let calls=0;
 const dispose=bindPullToRefresh(async()=>{if(++calls===1)throw new Error('offline');});
 try{
  const main=document.querySelector('main'),drag=()=>{touch(main,'touchstart',0);touch(main,'touchmove',120);touch(main,'touchend',120);};
  drag();await tick();assert.match(document.querySelector('[data-pull-refresh]').textContent,/Could not refresh/);assert.equal(document.querySelector('[data-pull-refresh]').hasAttribute('aria-busy'),false);
  drag();await tick();assert.equal(calls,2);assert.equal(document.querySelector('[data-pull-refresh]'),null);
 }finally{dispose();dom.window.close();}
});
test('pull refresh ignores desktop gestures but supports touch devices in landscape',async()=>{
 const {bindPullToRefresh}=await import('../public/js/loading.js');const dom=setup();Object.defineProperty(window,'innerWidth',{value:1000});let calls=0;
 const dispose=bindPullToRefresh(async()=>{calls++;});
 try{
  const main=document.querySelector('main'),drag=()=>{touch(main,'touchstart',0);touch(main,'touchmove',120);touch(main,'touchend',120);};
  drag();await tick();assert.equal(calls,0);
  window.matchMedia=()=>({matches:true});drag();await tick();assert.equal(calls,1);
 }finally{dispose();dom.window.close();}
});
test('disposing a pending refresh prevents a late failure from recreating its indicator',async()=>{
 const {bindPullToRefresh}=await import('../public/js/loading.js');const dom=setup();Object.defineProperty(window,'innerWidth',{value:390});const pending=deferred();
 const dispose=bindPullToRefresh(()=>pending.promise);
 try{
  const main=document.querySelector('main');touch(main,'touchstart',0);touch(main,'touchmove',120);touch(main,'touchend',120);dispose();
  pending.reject(new Error('offline'));await tick();assert.equal(document.querySelector('[data-pull-refresh]'),null);
 }finally{dispose();dom.window.close();}
});
