import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {ticketsView} from '../public/js/views/account.js';

for(const role of ['customer','admin'])test(`${role} tickets show occupied seats only for active tickets`,async()=>{
 const dom=new JSDOM('<main id="main"></main>');
 const previous={document:globalThis.document,fetch:globalThis.fetch,user:state.user,session:state.session};
 globalThis.document=dom.window.document;
 state.user={role};state.session=null;
 globalThis.fetch=async()=>Response.json({data:[
  {id:'void-ticket',code:'historical',status:'void',guest_number:14,events:{title:'Chef Table'}},
  {id:'valid-ticket',code:'current',status:'valid',guest_number:1,events:{title:'Chef Table'}}
 ]});
 try{
  dom.window.document.querySelector('main').innerHTML=await ticketsView();
  const text=dom.window.document.querySelector('main').textContent;
  assert.doesNotMatch(text,/Guest 14|\b14\b/);
  assert.match(text,role==='customer'?/No occupied seat/:/—/);
  assert.match(text,role==='customer'?/Guest 1/:/1/);
 }finally{
  globalThis.document=previous.document;globalThis.fetch=previous.fetch;
  state.user=previous.user;state.session=previous.session;dom.window.close();
 }
});
