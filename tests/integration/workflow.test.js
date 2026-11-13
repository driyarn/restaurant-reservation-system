import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { JSDOM } from 'jsdom';
import { state,catalog } from '../../public/js/core.js';
import { dashboardView,bindDashboard,ticketsView,bindTickets,profileView,bindProfile } from '../../public/js/views/account.js';
import { reservationsView,bindReservations,bookingForm } from '../../public/js/views/reservations.js';
import { posView,bindPOS,catalogView,bindCatalog,usersView,bindUsers } from '../../public/js/views/operations.js';
import { accountingView,bindAccounting } from '../../public/js/views/accounting.js';

// Provision disposable, email-confirmed identities in a dedicated development
// project before running. Never use customer accounts or print auth tokens.
let fixtures;
try { fixtures=JSON.parse(await fs.readFile('.superpowers/qa-fixtures.json','utf8')); } catch {}
test('real Supabase HTTP workflow, roles, concurrency and accounting', {skip:fixtures?false:'Requires disposable QA identities in ignored .superpowers/qa-fixtures.json; see README.'}, async t=>{
  const config=loadConfig();
  const app=createApp({config});
  const tokens={};
  const records={};
  t.after(async()=>fs.writeFile('.superpowers/qa-records.json',JSON.stringify(records)));
  for(const f of fixtures) {
    const client=createClient(config.supabaseUrl,config.supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await client.auth.signInWithPassword({email:f.email,password:f.password});
    assert.equal(error,null,`QA ${f.email} can authenticate`);
    const identity=await request(app).get('/api/me').set('Authorization',`Bearer ${data.session.access_token}`);
    assert.equal(identity.status,200,'QA identity has an active profile');
    tokens[identity.body.data.role]=data.session.access_token;
  }
  async function api(role,method,path,body) {
    let r=request(app)[method](`/api${path}`).set('Authorization',`Bearer ${tokens[role]}`);
    if(body!==undefined)r=r.send(body);
    return r;
  }
  await t.test('authenticated roles enforce catalog and financial access',async()=>{
    for(const role of ['customer','staff','admin','super_admin']) {
      const r=await api(role,'get','/me');assert.equal(r.status,200);assert.equal(r.body.data.role,role);
    }
    assert.equal((await api('staff','get','/accounting')).status,403);
    assert.equal((await api('customer','patch',`/users/${fixtures[0].id}`,{role:'admin',reason:'QA escalation'})).status,403);
    assert.equal((await api('customer','patch','/me',{role:'admin'})).status,400);
  });
  await t.test('catalog creates persists and edits actual database rows',async()=>{
    let r=await api('super_admin','post','/packages',{title:'QA Integration Package',description:'Disposable integration fixture',inclusions:['Hosted event'],unit_price_centavos:10001,min_guests:1,max_guests:2,duration_minutes:120,published:true});
    assert.equal(r.status,201,JSON.stringify(r.body));records.package=r.body.data.id;
    r=await api('super_admin','patch',`/packages/${records.package}`,{title:'QA Integration Package Updated'});assert.equal(r.status,200,JSON.stringify(r.body));
    r=await api('super_admin','post','/resources',{label:'QA Integration Room',kind:'private_room',location:'Test',capacity:2,active:true});assert.equal(r.status,201,JSON.stringify(r.body));records.resource=r.body.data.id;
    const start=new Date(Math.ceil((Date.now()+40*86400000)/900000)*900000),end=new Date(start.getTime()+2*3600000);
    r=await api('super_admin','post','/events',{package_id:records.package,resource_id:records.resource,title:'QA Integration Event',venue:'QA Room',starts_at:start.toISOString(),ends_at:end.toISOString(),capacity:1,published:true});
    assert.equal(r.status,201,JSON.stringify(r.body));records.event=r.body.data.id;records.starts_at=start.toISOString();
    const fresh=createApp({config});
    r=await request(fresh).get('/api/packages');assert.equal(r.status,200);assert.ok(r.body.data.some(p=>p.id===records.package&&p.title==='QA Integration Package Updated'));
  });
  await t.test('concurrent last-seat registrations produce one successful booking',async()=>{
    const results=await Promise.all([1,2].map(()=>api('customer','post','/bookings',{kind:'event',event_id:records.event,guests:1,idempotency_key:randomUUID()})));
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409],JSON.stringify(results.map(r=>r.body)));
    records.booking=results.find(r=>r.status===201).body.data.id;
    const r=await api('customer','get',`/bookings/${records.booking}`);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.data.total_centavos,10001);
  });
  await t.test('exclusive event space blocks an overlapping table reservation',async()=>{
    const r=await api('customer','post','/bookings',{kind:'table',resource_id:records.resource,starts_at:records.starts_at,guests:1,idempotency_key:randomUUID()});
    assert.equal(r.status,409,JSON.stringify(r.body));
  });
  await t.test('cash is staff-only, replay-safe and issues one event ticket',async()=>{
    const body={amount_centavos:10001,idempotency_key:randomUUID()};
    assert.equal((await api('customer','post',`/bookings/${records.booking}/payments/cash`,body)).status,403);
    let r=await api('staff','post',`/bookings/${records.booking}/payments/cash`,body);assert.equal(r.status,201,JSON.stringify(r.body));records.payment=r.body.data.id;
    r=await api('staff','post',`/bookings/${records.booking}/payments/cash`,body);assert.equal(r.status,201);assert.equal(r.body.data.id,records.payment);
    r=await api('customer','get',`/bookings/${records.booking}`);assert.equal(r.body.data.paid_centavos,10001);assert.equal(r.body.data.tickets.length,1);records.ticket=r.body.data.tickets[0];
    r=await api('customer','get',`/tickets/${records.ticket.id}/qr`);assert.equal(r.status,200);assert.equal(r.type,'image/png');
  });
  await t.test('two staff scans admit a ticket only once',async()=>{
    const results=await Promise.all([1,2].map(()=>api('staff','post','/tickets/check-in',{code:records.ticket.code,event_id:records.event})));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409],JSON.stringify(results.map(r=>r.body)));
  });
  await t.test('expense CRUD and accounting use actual confirmed receipts',async()=>{
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());records.today=today;
    let r=await api('admin','post','/expenses',{event_id:records.event,category:'Venue',description:'QA room setup',amount_centavos:1000,incurred_on:today});assert.equal(r.status,201,JSON.stringify(r.body));records.expense=r.body.data.id;
    r=await api('admin','get',`/accounting?from=${today}&to=${today}&eventId=${records.event}`);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.data.summary.receipts_centavos,10001);assert.equal(r.body.data.summary.net_centavos,9001);
  });
  await t.test('paid cancellations persist assistance requests and manual refund review',async()=>{
    let r=await api('customer','post',`/bookings/${records.booking}/cancel-request`,{reason:'QA cancellation request'});assert.equal(r.status,200,JSON.stringify(r.body));assert.ok(r.body.data.cancellation_requested_at);
    const requestId=r.body.data.cancellation_request_id;
    r=await api('staff','post',`/bookings/${records.booking}/cancel`,{reason:'QA staff cancellation'});assert.equal(r.status,403,JSON.stringify(r.body));
    r=await api('admin','post',`/bookings/${records.booking}/cancellation/${requestId}/approve`,{reason:'QA administrator approval'});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.data.refund_requires_review,true);
    const body={amount_centavos:4000,reason:'QA reviewed cash refund',idempotency_key:randomUUID()};
    r=await api('staff','post',`/payments/${records.payment}/refunds`,body);assert.equal(r.status,422,JSON.stringify(r.body));
    r=await api('admin','post',`/payments/${records.payment}/refunds`,body);assert.equal(r.status,201,JSON.stringify(r.body));records.refund=r.body.data.id;
    r=await api('admin','post',`/payments/${records.payment}/refunds`,body);assert.equal(r.status,201);assert.equal(r.body.data.id,records.refund);
    r=await api('admin','get',`/accounting?from=${records.today}&to=${records.today}&eventId=${records.event}`);assert.equal(r.body.data.summary.refunds_centavos,4000);assert.equal(r.body.data.summary.net_centavos,5001);
    r=await api('admin','get',`/accounting/export?from=${records.today}&to=${records.today}&eventId=${records.event}`);assert.equal(r.status,200);assert.match(r.text,/QA reviewed cash refund/);
  });
  await t.test('archive and void remove fixtures from active catalogs without erasing financial history',async()=>{
    assert.equal((await api('admin','patch',`/expenses/${records.expense}`,{description:'QA edited expense'})).status,200);
    assert.equal((await api('admin','delete',`/expenses/${records.expense}`)).status,200);
    for(const [table,key] of [['events','event'],['resources','resource'],['packages','package']]) {
      const r=await api('super_admin','delete',`/${table}/${records[key]}`);assert.equal(r.status,200,JSON.stringify(r.body));
    }
    const r=await api('customer','get',`/bookings/${records.booking}`);assert.equal(r.status,200);assert.equal(r.body.data.payments.length,1);
  });
  await t.test('all role views render and bind against actual API response shapes',async()=>{
    const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
    const origin=`http://127.0.0.1:${server.address().port}`;
    const dom=new JSDOM('<main id="main"></main><dialog id="dialog"></dialog><div id="notifications"></div>',{url:origin});
    globalThis.document=dom.window.document;globalThis.location=dom.window.location;
    dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
    const originalFetch=globalThis.fetch;
    globalThis.fetch=(url,options)=>originalFetch(typeof url==='string'&&url.startsWith('/api')?origin+url:url,options);
    try{
      for(const role of ['customer','staff','admin','super_admin']){
        state.session={access_token:tokens[role]};state.user=(await api(role,'get','/me')).body.data;state.config={paymentsEnabled:false};
        await catalog();
        const views=[[dashboardView,bindDashboard],[reservationsView,bindReservations],[ticketsView,bindTickets],[profileView,bindProfile]];
        if(role!=='customer')views.push([posView,bindPOS]);
        if(role==='super_admin')views.push([catalogView,bindCatalog]);
        if(['admin','super_admin'].includes(role))views.push([usersView,bindUsers],[accountingView,bindAccounting]);
        for(const [view,bind] of views){
          document.querySelector('#main').innerHTML=await view();bind();
          assert.ok(document.querySelector('#main').textContent.trim().length>10,`${role} ${view.name} renders usable content`);
          assert.equal(document.querySelector('#main').textContent.includes('[object Object]'),false);
        }
        await bookingForm({kind:'event',event_id:'72000000-0000-4000-8000-000000000001'});
        assert.ok(document.querySelector('#booking-form'));
        assert.ok(document.querySelector('#booking-quote').textContent.includes('package total'));
        document.querySelector('#dialog').close();
      }
    }finally{globalThis.fetch=originalFetch;dom.window.close();await new Promise(resolve=>server.close(resolve));}
  });
});
