import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {receipt} from '../public/js/views/reservations.js';

for(const role of ['staff','admin','super_admin','customer'])test(`${role} receipt only offers completion after a fully paid confirmed reservation starts`,async()=>{
 const dom=new JSDOM('<dialog id="dialog"></dialog><div id="notifications"></div>',{url:'https://example.com/'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
 state.user={role,display_name:'Guest'};state.config={paymentsEnabled:false};state.session=null;state.client=null;
 const realFetch=globalThis.fetch;
 const base={id:'completion',kind:'table',status:'confirmed',guests:2,total_centavos:50000,paid_centavos:50000,outstanding_centavos:0};
 try{
  for(const scenario of [
   {name:'future',starts_at:new Date(Date.now()+3600000).toISOString(),offered:false},
   {name:'started',starts_at:new Date(Date.now()-3600000).toISOString(),offered:role!=='customer'},
   {name:'unpaid',starts_at:new Date(Date.now()-3600000).toISOString(),paid_centavos:0,outstanding_centavos:50000,offered:false},
   {name:'pending',starts_at:new Date(Date.now()-3600000).toISOString(),status:'pending',offered:false},
   {name:'completed',starts_at:new Date(Date.now()-3600000).toISOString(),status:'completed',offered:false}
  ]){
   globalThis.fetch=async()=>Response.json({data:{booking:{...base,...scenario}}});
   await receipt(base.id);
   assert.equal(Boolean(dialog.querySelector('[data-lifecycle="complete"]')),scenario.offered,scenario.name);
   assert.ok(dialog.querySelector('#print-receipt'),'receipt remains usable');
   if(scenario.name==='future'&&role!=='customer'){
    const actions=dialog.querySelector('.receipt-actions');
    assert.deepEqual([...actions.children].map(button=>button.id),['cancel-booking','print-receipt']);
   }
  }
 }finally{globalThis.fetch=realFetch;dom.window.close();}
});
