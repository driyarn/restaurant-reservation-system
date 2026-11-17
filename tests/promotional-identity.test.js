import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { state } from '../public/js/core.js';
import { contentDefaults } from '../public/js/website-content.js';
import { boostBadge, announcementBanners } from '../public/js/views/promotions.js';

const privateBoost={kind:'boost',audience:'customer',placement:'package',target_id:'pkg',title:'Customer private copy',message:'Only customers'};
const pkg={id:'pkg',published:true,title:'Dining',min_guests:1,max_guests:4,unit_price_centavos:1000};
for (const failurePath of ['/api/content', '/api/packages']) test(`same-account token refresh completes ${failurePath === '/api/content' ? 'initial render' : 'protected navigation'}`,async()=>{
 const previous={...state};
 const dom=new JSDOM('<div id="app"></div><div id="notifications"></div><dialog id="dialog"></dialog>',{url:'https://example.com/#/'});
 const {window}=dom;const globals=Object.fromEntries(['window','document','location','history','fetch'].map(key=>[key,globalThis[key]]));
 Object.assign(globalThis,{window,document:window.document,location:window.location,history:window.history});window.scrollTo=()=>{};document.querySelector('dialog').close=()=>{};
 let authChange, failed=false, refreshed=0;
 const session=token=>({access_token:token,user:{id:'customer'}});
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:session('old')}}),onAuthStateChange:fn=>{authChange=fn;},refreshSession:async()=>{refreshed++;const next=session('new');authChange('TOKEN_REFRESHED',next);return {data:{session:next}};}}})};
 globalThis.fetch=async(url)=>{
  if(url==='/api/config')return Response.json({data:{supabaseUrl:'https://example.invalid',supabasePublishableKey:'fixture'}});
  if(url==='/api/me')return Response.json({data:{id:'customer',role:'customer',display_name:'Customer'}});
  if(url===failurePath&&!failed){failed=true;return Response.json({error:{message:'Expired'}},{status:401});}
  return Response.json({data:url==='/api/content'?contentDefaults:url==='/api/packages'?[pkg]:[]});
 };
 const until=async predicate=>{for(let n=0;n<100;n++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('Requested page did not render after successful same-account refresh');};
 try {
  await import(`../public/js/app.js?refresh-${failurePath}`);
  await until(()=>document.querySelector('.public-home'));
  if(failurePath==='/api/packages'){window.location.hash='/packages';await until(()=>document.querySelector('.app-shell .offer-card'));}
  assert.equal(refreshed,1);assert.equal(state.session.access_token,'new');
 } finally {dom.window.close();Object.assign(state,previous);Object.assign(globalThis,globals);}
});
test('guest renderers include the customer-and-guest audience after identity is cleared',()=>{
 const previous={...state};
 try {
  state.promotions=[privateBoost,{kind:'announcement',audience:'customer',title:'Private announcement'}];state.user=null;state.session=null;
  assert.match(boostBadge(pkg,false),/Customer private copy/);assert.match(announcementBanners(),/Private announcement/);
 } finally {Object.assign(state,previous);}
});

test('logout fails promotional content closed independently of website failures and stale customer responses',async()=>{
 const previous={...state}; const dom=new JSDOM('<div id="app"></div><div id="notifications"></div><dialog id="dialog"></dialog>',{url:'https://example.com/#/'});
 const {window}=dom;const previousGlobals=Object.fromEntries(['window','document','location','history','fetch'].map(key=>[key,globalThis[key]]));
 Object.assign(globalThis,{window,document:window.document,location:window.location,history:window.history});window.scrollTo=()=>{};window.document.querySelector('dialog').close=()=>{};
 let authChange;let failContent=false;let emptyPromotions=false;let delay=false;let release;let requested;
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'customer-token',user:{id:'customer'}}}}),onAuthStateChange:fn=>{authChange=fn;}}})};
 globalThis.fetch=async(url,options)=>{
  if(url==='/api/config')return Response.json({data:{supabaseUrl:'https://example.invalid',supabasePublishableKey:'fixture'}});
  if(url==='/api/me')return Response.json({data:{id:'customer',role:'customer',active:true,display_name:'Customer'}});
  if(url==='/api/content')return failContent?Response.json({error:{message:'Unavailable'}},{status:503}):Response.json({data:contentDefaults});
  if(url==='/api/content/promotions'){
   const customer=options?.headers?.Authorization==='Bearer customer-token';
   if(delay&&customer){requested();return new Promise(resolve=>{release=()=>resolve(Response.json({data:[privateBoost]}));});}
   return Response.json({data:customer&&!emptyPromotions?[privateBoost]:[]});
  }
  return Response.json({data:url==='/api/packages'?[pkg]:[]});
 };
 const until=async predicate=>{for(let n=0;n<100;n++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('Timed out waiting for rendered state');};
 try {
  await import('../public/js/app.js?promotion-identity-regression');
  await until(()=>state.promotions?.length===1&&window.document.querySelector('.public-home'));
  failContent=true;emptyPromotions=true;window.dispatchEvent(new window.Event('app:refresh'));
  await until(()=>state.promotions.length===0);
  assert.equal(state.content.text.restaurantName,contentDefaults.text.restaurantName,'website fallback survives an independently empty promotion refresh');
  failContent=false;emptyPromotions=false;window.dispatchEvent(new window.Event('app:refresh'));
  await until(()=>state.promotions.length===1);
  const pending=new Promise(resolve=>{requested=resolve;});delay=true;
  window.dispatchEvent(new window.Event('app:refresh'));await pending;
  failContent=true;authChange('SIGNED_OUT',null);
  assert.deepEqual(state.promotions,[], 'identity transition immediately clears cached promotions');
  window.location.hash='/packages';
  await until(()=>window.document.querySelector('.cards-grid .offer-card'));
  assert.deepEqual(state.promotions,[]);
  assert.equal(state.content.text.restaurantName,contentDefaults.text.restaurantName,'last published website content remains available');
  release();await new Promise(r=>setTimeout(r,30));
  assert.deepEqual(state.promotions,[], 'delayed customer response cannot overwrite the guest render');
  assert.ok(!window.document.querySelector('#main').textContent.includes('Customer private copy'));
 } finally {dom.window.close();Object.assign(state,previous);Object.assign(globalThis,previousGlobals);}
});
