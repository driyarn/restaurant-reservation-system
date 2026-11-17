import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createAuthStorage} from '../public/js/auth-storage.js';
const key='sb-restaurant-auth-token';
function setup(t){
 const dom=new JSDOM('',{url:'https://restaurant.example/'});
 t.after(()=>dom.window.close());
 const local=dom.window.localStorage,session=dom.window.sessionStorage;
 assert.equal(typeof createAuthStorage,'function','the auth storage adapter must be available');
 return {local,session,storage:createAuthStorage({local,session})};
}

test('unchecked sign-in writes a session token that disappears when the browser session ends',t=>{
 const {local,session,storage}=setup(t);
 storage.setItem(key,'session-token');
 assert.equal(session.getItem(key),'session-token');
 assert.equal(local.getItem(key),null);
 assert.equal(storage.getItem(key),'session-token');
 session.clear();
 assert.equal(createAuthStorage({local,session}).getItem(key),null);
});

test('checked sign-in survives a fresh adapter and refresh stays remembered',t=>{
 const {local,session,storage}=setup(t);
 storage.setRememberMe(true);storage.setItem(key,'remembered-token');
 assert.equal(local.getItem(key),'remembered-token');assert.equal(session.getItem(key),null);
 const reload=createAuthStorage({local,session});
 assert.equal(reload.getItem(key),'remembered-token');
 reload.setItem(key,'refreshed-token');
 assert.equal(local.getItem(key),'refreshed-token');assert.equal(session.getItem(key),null);
});

test('existing session tokens take priority over remembered tokens',t=>{
 const {local,session}=setup(t);
 local.setItem(key,'old');session.setItem(key,'current');
 const storage=createAuthStorage({local,session});
 assert.equal(storage.getItem(key),'current');
 storage.setItem(key,'refreshed');
 assert.equal(session.getItem(key),'refreshed');assert.equal(local.getItem(key),null);
});

test('changing the checkbox preserves the previous token until successful SDK writes',t=>{
 const {local,session,storage}=setup(t);
 local.setItem(key,'previous-login');
 assert.equal(storage.getItem(key),'previous-login');
 storage.setRememberMe(false);
 assert.equal(storage.getItem(key),'previous-login');
 assert.equal(local.getItem(key),'previous-login');assert.equal(session.getItem(key),null);
 storage.setItem(key,'new-login');
 assert.equal(local.getItem(key),null);assert.equal(session.getItem(key),'new-login');
});

test('an explicit checked choice survives SDK reads of a previous session token',t=>{
 const {local,session,storage}=setup(t);
 session.setItem(key,'previous-login');storage.setRememberMe(true);
 assert.equal(storage.getItem(key),'previous-login');
 assert.equal(local.getItem(key),null);assert.equal(session.getItem(key),'previous-login');
 storage.setItem(key,'new-login');
 assert.equal(local.getItem(key),'new-login');assert.equal(session.getItem(key),null);
});

test('SDK signout clears both locations for each supplied session or recovery key only',t=>{
 const {local,session,storage}=setup(t);
 for(const store of [local,session]){
  store.setItem(key,'token');store.setItem(key+'-code-verifier','verifier');store.setItem('restaurant-cart','keep');
 }
 storage.removeItem(key);storage.removeItem(key+'-code-verifier');
 for(const store of [local,session]){
  assert.equal(store.getItem(key),null);assert.equal(store.getItem(key+'-code-verifier'),null);
  assert.equal(store.getItem('restaurant-cart'),'keep');
 }
 assert.equal(storage.getItem(key),null);
});

test('blocked browser storage falls back to memory and clears that fallback on signout',()=>{
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
 const storage=createAuthStorage({local:blocked,session:blocked});
 storage.setItem(key,'session-token');assert.equal(storage.getItem(key),'session-token');
 storage.setRememberMe(true);storage.setItem(key,'remembered-token');
 assert.equal(storage.getItem(key),'remembered-token');
 storage.removeItem(key);assert.equal(storage.getItem(key),null);
});

test('quota failure keeps the new token in memory and removes the stale remembered token',t=>{
 const {local}=setup(t);local.setItem(key,'old');
 const full={getItem(){return null;},setItem(){throw Error('quota');},removeItem(){}};
 const storage=createAuthStorage({local,session:full});storage.setRememberMe(false);
 storage.setItem(key,'new');assert.equal(storage.getItem(key),'new');assert.equal(local.getItem(key),null);
});

test('failed browser removal cannot resurrect stale tokens in the current adapter',t=>{
 const {session}=setup(t);
 const denied={getItem(){return 'stale';},setItem(){throw Error('denied');},removeItem(){throw Error('denied');}};
 const storage=createAuthStorage({local:denied,session});storage.setRememberMe(false);
 storage.setItem(key,'fresh');assert.equal(storage.getItem(key),'fresh');
 storage.removeItem(key);assert.equal(storage.getItem(key),null);
});

test('unavailable storage objects still provide synchronous memory storage',()=>{
 const storage=createAuthStorage({});
 assert.equal(storage.getItem(key),null);storage.setItem(key,'token');
 assert.equal(storage.getItem(key),'token');storage.removeItem(key);assert.equal(storage.getItem(key),null);
});
