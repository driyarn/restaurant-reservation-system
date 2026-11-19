import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import * as pricing from '../public/js/package-pricing.js';
import {accountingRoutes} from '../src/features/accounting/routes.js';
import {errorHandler} from '../src/lib/errors.js';

test('reservation-kind module restores storage and refreshes after a change', async () => {
  const filter = await import('../public/js/booking-kind-filter.js').catch(() => null);
  assert.equal(typeof filter?.bookingKindQuery, 'function', 'focused filter capability exists');
  const dom = new JSDOM('<main></main>', {url:'https://restaurant.example'});
  const previous = {window:globalThis.window, document:globalThis.document, kind:state.bookingKind};
  Object.assign(globalThis, {window:dom.window, document:dom.window.document});
  try {
    delete state.bookingKind;
    window.sessionStorage.setItem('bookingKind', 'event');
    assert.equal(filter.bookingKindQuery(), '?kind=event');
    document.querySelector('main').innerHTML = filter.kindFilter();
    assert.equal(document.querySelector('#booking-kind').value, 'event');
    let refreshed = 0;
    window.addEventListener('app:refresh', () => refreshed++);
    filter.bindKindFilter();
    const control = document.querySelector('#booking-kind');
    control.value = 'package';
    control.dispatchEvent(new window.Event('change'));
    assert.equal(filter.bookingKindQuery(), '?kind=package');
    assert.equal(window.sessionStorage.getItem('bookingKind'), 'package');
    assert.equal(refreshed, 1);
    assert.equal(pricing.bookingKindQuery(), '?kind=package');
  } finally {
    state.bookingKind = previous.kind;
    Object.assign(globalThis, {window:previous.window, document:previous.document});
    dom.window.close();
  }
});

test('Manila calendar keeps the next date correct across local midnight', async () => {
  const calendar = await import('../public/js/manila-calendar.js').catch(() => null);
  assert.equal(typeof calendar?.nextManilaDay, 'function', 'focused calendar capability exists');
  const originalNow = Date.now;
  try {
    Date.now = () => Date.parse('2026-11-19T15:59:59Z');
    assert.equal(calendar.nextManilaDay(), '2026-11-20');
    Date.now = () => Date.parse('2026-11-19T16:00:00Z');
    assert.equal(calendar.nextManilaDay(), '2026-11-21');
    assert.equal(pricing.nextManilaDay(), '2026-11-21');
  } finally { Date.now = originalNow; }
});

function accountingApp(serializers) {
  const app = express();
  app.use((req,res,next) => {
    req.actor = {id:'admin', role:'admin'};
    req.db = {rpc:async (name,args) => {
      assert.equal(name, 'app_read');
      assert.equal(args.p_action, 'accounting');
      return {data:{expenses:[{
        id:'expense', incurred_on:'2026-11-19', amount_centavos:4500,
        category:'Venue', description:'Room'
      }]}};
    }};
    next();
  });
  app.use(accountingRoutes({serializers}));
  app.use(errorHandler);
  return app;
}

test('accounting accepts an additional serializer without changing dispatch', async () => {
  const serializers = {
    json:{filename:'transactions.json', contentType:'application/json',
      serialize:async rows => JSON.stringify(rows)}
  };
  const response = await request(accountingApp(serializers))
    .get('/accounting/export?format=json&from=2026-11-01&to=2026-11-19')
    .expect(200);
  assert.match(response.headers['content-disposition'], /transactions\.json/);
  assert.match(response.headers['content-type'], /^application\/json/);
  assert.equal(response.body[0].id, 'expense');
  assert.equal(response.body[0].amount_centavos, -4500);
});

test('unknown accounting serializers reject before reading report data', async () => {
  const app = express();
  let reads = 0;
  app.use((req,res,next) => {
    req.actor = {role:'admin'};
    req.db = {rpc:async () => {reads++; return {data:{}};}};
    next();
  });
  app.use(accountingRoutes());
  app.use(errorHandler);
  for (const format of ['unknown','constructor','__proto__','toString']) {
    await request(app).get('/accounting/export?format='+format).expect(400);
  }
  assert.equal(reads, 0);
});

test('booking lookup policy derives net paid totals through a narrow reader', async () => {
  const policy = await import('../src/features/bookings/lookup.js').catch(() => null);
  assert.equal(typeof policy?.createBookingLookup, 'function', 'lookup policy exists');
  const lookup = policy.createBookingLookup({readBooking:async (id,extras) => {
    assert.equal(id, 'booking');
    assert.equal(extras, ',tickets(*)');
    return {id, total_centavos:10000, payments:[
      {status:'paid', amount_centavos:9000, refunds:[{amount_centavos:2000}]},
      {status:'paid', amount_centavos:5000, reconciliation_required:true},
      {status:'pending', amount_centavos:7000}
    ]};
  }});
  const booking = await lookup('booking', ',tickets(*)');
  assert.equal(booking.paid_centavos, 7000);
  assert.equal(booking.outstanding_centavos, 3000);
});

test('booking lookup preserves missing-row errors and does not mask reader failure', async () => {
  const policy = await import('../src/features/bookings/lookup.js').catch(() => null);
  assert.equal(typeof policy?.createBookingLookup, 'function', 'lookup policy exists');
  const missing = policy.createBookingLookup({readBooking:async () => null});
  await assert.rejects(missing('hidden'), {status:404, code:'NOT_FOUND'});
  const failure = new Error('reader unavailable');
  const unavailable = policy.createBookingLookup({readBooking:async () => {throw failure;}});
  await assert.rejects(unavailable('booking'), error => error === failure);
  assert.equal(policy.bookingTotals({total_centavos:100, payments:[
    {status:'paid',amount_centavos:200}
  ]}).outstanding_centavos, 0);
});

test('booking adapter keeps the supplied database scope and extra selection', async () => {
  const adapter = await import('../src/features/bookings/reader.js').catch(() => null);
  assert.equal(typeof adapter?.scopedBookingReader, 'function', 'scoped reader exists');
  const db = {from(table) {
    assert.equal(table, 'bookings');
    return {
      select(columns) {
        assert.equal(columns, '*,packages(*),events(*),resources(*),' +
          'profiles!bookings_customer_id_fkey(id,display_name,phone),' +
          'payments(*,refunds(*)),' +
          'cancellation_requests!cancellation_requests_booking_id_fkey(*),' +
          'refund_requests(*),tickets(*)');
        return this;
      },
      eq(key,value) {assert.equal(key,'id'); assert.equal(value,'booking'); return this;},
      maybeSingle:async () => ({data:{id:'booking', total_centavos:1000}})
    };
  }};
  const row = await adapter.scopedBookingReader(db)('booking', ',tickets(*)');
  assert.equal(row.id, 'booking');
});
