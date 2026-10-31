import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { state } from '../public/js/core.js';
import { receipt } from '../public/js/views/reservations.js';

for (const status of ['pending','creating'])test(`reopening booking resumes the same ${status} online attempt`,async()=>{
  const dom=new JSDOM('<dialog id="dialog"></dialog><div id="notifications"></div>');
  globalThis.document=dom.window.document;globalThis.window=dom.window;
  globalThis.location={assign:()=>{}};
  const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  state.user={display_name:'QA Customer',role:'customer'};state.config={paymentsEnabled:true};
  const keys=[];
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(path,options)=>{
    if(options.method==='POST'){keys.push(JSON.parse(options.body).idempotency_key);return Response.json({data:{checkout_url:'https://checkout.paymongo.com/test'}});}
    return Response.json({data:{id:'booking',kind:'event',status:'pending',starts_at:'2099-12-01T10:00:00Z',total_centavos:10000,paid_centavos:0,payments:[{id:'payment',method:'paymongo',status,idempotency_key:'persisted-original-attempt',amount_centavos:10000}],tickets:[]}});
  };
  try{
    for(let i=0;i<2;i++){
      await receipt('booking');document.querySelector('#pay-online').click();await new Promise(resolve=>setImmediate(resolve));dialog.close();
    }
    assert.deepEqual(keys,['persisted-original-attempt','persisted-original-attempt']);
  }finally{globalThis.fetch=realFetch;dom.window.close();}
});
