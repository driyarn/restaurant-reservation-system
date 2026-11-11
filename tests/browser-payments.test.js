import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { state } from '../public/js/core.js';
import { receipt } from '../public/js/views/reservations.js';

for (const method of ['paymongo','xendit'])for (const status of ['pending','creating'])test(`reopening booking resumes the same ${status} ${method} attempt`,async()=>{
  const dom=new JSDOM('<dialog id="dialog"></dialog><div id="notifications"></div>');
  globalThis.document=dom.window.document;globalThis.window=dom.window;
  globalThis.location={assign:()=>{}};
  const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  state.user={display_name:'QA Customer',role:'customer'};state.config={paymentsEnabled:method!=='paymongo',legacyPaymentsEnabled:true};
  const keys=[];
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(path,options)=>{
    if(options.method==='POST'){keys.push(JSON.parse(options.body).idempotency_key);return Response.json({data:{checkout_url:'https://checkout.paymongo.com/test'}});}
    return Response.json({data:{id:'booking',kind:'event',status:'pending',starts_at:'2099-12-01T10:00:00Z',total_centavos:10000,paid_centavos:0,payments:[{id:'payment',method,status,idempotency_key:'persisted-original-attempt',amount_centavos:10000}],tickets:[]}});
  };
  try{
    for(let i=0;i<2;i++){
      await receipt('booking');document.querySelector('#pay-online').click();await new Promise(resolve=>setImmediate(resolve));dialog.close();
    }
    assert.deepEqual(keys,['persisted-original-attempt','persisted-original-attempt']);
  }finally{globalThis.fetch=realFetch;dom.window.close();}
});

test('unpaid table details show the fee and Manila hold expiry without a manual confirmation bypass',async()=>{
 const dom=new JSDOM('<dialog id="dialog"></dialog><div id="notifications"></div>');globalThis.document=dom.window.document;globalThis.window=dom.window;
 document.querySelector('dialog').showModal=function(){this.open=true;};state.user={display_name:'Staff',role:'staff'};state.config={paymentsEnabled:false};const realFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({data:{id:'table',kind:'table',table_fee_required:true,status:'pending',starts_at:'2099-12-01T10:00:00Z',hold_expires_at:'2099-11-01T10:30:00Z',guests:2,total_centavos:50000,paid_centavos:0}});
 try{await receipt('table');assert.match(document.querySelector('dialog').textContent,/500/);assert.match(document.querySelector('dialog').textContent,/table hold expires/i);assert.equal(document.querySelector('[data-lifecycle="confirm"]'),null);assert.ok(document.querySelector('#pay-online').disabled);}finally{globalThis.fetch=realFetch;dom.window.close();}
});
