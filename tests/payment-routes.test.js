import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { paymentRoutes } from '../src/features/payments/routes.js';
import { errorHandler } from '../src/lib/errors.js';

const bookingId = '11111111-1111-4111-8111-111111111111';
const paymentId = '22222222-2222-4222-8222-222222222222';
const actorId = '33333333-3333-4333-8333-333333333333';
const secret = 'whsec_test_fixture';
const attempt = { id: paymentId, booking_id: bookingId, method: 'xendit', status: 'creating', amount_centavos: 10000, idempotency_key: 'attempt-test', created_at: new Date().toISOString(), expires_at: new Date(Date.now()+1800000).toISOString() };
const paid = { id: 'pay_fixture', type: 'payment', attributes: { amount: 10000, currency: 'PHP', status: 'paid', livemode: false } };
const checkout = { id: 'cs_fixture', type: 'checkout_session', attributes: { livemode: false, metadata: { booking_id: bookingId }, payments: [paid] } };
const payment = { id: paymentId, booking_id: bookingId, method: 'cash', status: 'paid', amount_centavos: 10000, provider_payment_id: 'pay_fixture' };
const event = { data: { id: 'evt_fixture', type: 'event', attributes: { type: 'checkout_session.payment.paid', livemode: false, data: checkout } } };

function harness(options = {}) {
  const calls = [];
  const queryCalls = [];
  const db = {
    rpc: async (name, args) => { calls.push({ name, args }); return { data: args?.p_action === 'create_checkout_attempt' || name === 'claim_provider_checkout' ? (options.attempt || attempt) : { id: paymentId, ...args?.p_payload } }; },
    from: table => {
      const q = { then(resolve, reject) { return Promise.resolve({ data: table === 'payments' ? options.pendingPayments || [] : [], count: 0 }).then(resolve, reject); }, maybeSingle: async () => ({ data: table === 'bookings' ? { id: bookingId, package_title: 'Dinner Experience' } : options.payment || payment }) };
      for (const method of ['select', 'eq', 'order', 'range']) q[method] = (...args) => { queryCalls.push({ table, method, args }); return q; };
      return q;
    },
  };
  const paymongo = {
    createCheckout: async input => { calls.push({ name: 'createCheckout', input }); if (options.checkoutError) throw new Error('sk_test_sensitive failure'); return { id: 'cs_fixture', url: 'https://checkout.paymongo.com/cs_fixture' }; },
    retrieveCheckout: async id => { calls.push({ name: 'retrieveCheckout', id }); return options.checkout || checkout; },
    retrieveRefund: async id => { calls.push({ name: 'retrieveRefund', id }); return { id, type: 'refund', attributes: { amount: 5000, currency: 'PHP', status: 'succeeded', livemode: false, payment_id: 'pay_fixture', ...options.refundAttributes } }; },
  };
  const app = express();
  app.use('/webhooks/paymongo', express.raw({ type: 'application/json' }));
  app.use(express.json());
  app.use((req, res, next) => { req.actor = { id: actorId, role: options.role || 'customer' }; req.db = db; next(); });
  const xendit = { createCheckout: async input => { calls.push({ name: 'createCheckout', input }); if (options.checkoutError) throw new Error('sk_test_sensitive failure'); return { id: 'ps-fixture', url: 'https://dev.xen.to/fixture' }; } };
  app.use(paymentRoutes({ config: { paymentsEnabled: options.enabled !== false, ...(options.legacyEnabled === undefined ? {} : { legacyPaymentsEnabled: options.legacyEnabled }), paymongoWebhookSecret: secret }, clients: { admin: db }, paymongo, xendit }));
  app.use(errorHandler);
  return { app, calls, queryCalls };
}

function signature(raw) {
  const now = Math.floor(Date.now() / 1000);
  return `t=${now},te=${createHmac('sha256', secret).update(`${now}.${raw}`).digest('hex')},li=`;
}

test('payment routes deny customer cash mutations before any database command', async () => {
  const { app, calls } = harness();
  const response = await request(app).post(`/bookings/${bookingId}/payments/cash`).send({ amount_centavos: 100, idempotency_key: 'cash-test' });
  assert.equal(response.status, 403);
  assert.deepEqual(calls, []);
});

test('staff cash payment validates and dispatches the trusted financial command', async () => {
  const { app, calls } = harness({ role: 'staff' });
  const response = await request(app).post(`/bookings/${bookingId}/payments/cash`).send({ amount_centavos: 12345, idempotency_key: 'cash-test' });
  assert.equal(response.status, 201);
  assert.deepEqual(calls, [{ name: 'app_command', args: { p_action: 'record_cash_payment', p_payload: { booking_id: bookingId, amount_centavos: 12345, idempotency_key: 'cash-test' } } }]);
});

test('financial input rejects fractional amounts and client price or status overrides', async () => {
  const { app, calls } = harness({ role: 'staff' });
  for (const body of [{ amount_centavos: 1.2, idempotency_key: 'cash-test' }, { amount_centavos: 100, idempotency_key: 'cash-test', status: 'paid' }]) {
    assert.equal((await request(app).post(`/bookings/${bookingId}/payments/cash`).send(body)).status, 400);
  }
  assert.equal((await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test', amount_centavos: 1 })).status, 400);
  assert.deepEqual(calls, []);
});

test('unconfigured checkout returns actionable 503 before preparing an attempt', async () => {
  const { app, calls } = harness({ enabled: false });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 503);
  assert.deepEqual(calls, []);
});

test('checkout charges only the prepared server balance and persists provider reference', async () => {
  const { app, calls } = harness();
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.checkout_url, 'https://dev.xen.to/fixture');
  assert.deepEqual(calls[0], { name: 'app_command', args: { p_action: 'create_checkout_attempt', p_payload: { booking_id: bookingId, idempotency_key: 'checkout-test' } } });
  assert.equal(calls[1].name, 'claim_provider_checkout');
  assert.equal(calls[2].input.amountCentavos, 10000);
  assert.equal(calls[2].input.booking.id, bookingId);
  assert.equal(calls[2].input.booking.package_name, 'Dinner Experience');
  assert.equal(calls[2].input.referenceId, paymentId);
  assert.equal(calls[3].name, 'finalize_provider_checkout');
  assert.equal(calls[3].args.p_payload.booking_id, bookingId);
});

test('ambiguous checkout failure preserves the creating attempt and sanitizes recovery errors', async () => {
  const { app, calls } = harness({ checkoutError: true });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 503);
  assert.doesNotMatch(JSON.stringify(response.body), /sk_test_sensitive/);
  assert.match(response.body.error.message, /same request key|reconcil/i);
  assert.equal(calls.some(call => call.args?.p_action === 'release_checkout_attempt'), false);
});

test('existing pending checkout is reused without creating another provider session', async () => {
  const { app, calls } = harness({ attempt: { ...attempt, method: 'paymongo', status: 'pending', provider_checkout_id: 'cs_fixture', checkout_url: 'https://checkout.paymongo.com/cs_fixture' } });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.checkout_url, 'https://checkout.paymongo.com/cs_fixture');
  assert.equal(calls.some(call => call.name === 'createCheckout'), false);
});

test('webhook rejects missing signature and malformed raw payload before privileged RPCs', async () => {
  const { app, calls } = harness();
  for (const raw of ['{', JSON.stringify(event)]) {
    const response = await request(app).post('/webhooks/paymongo').set('Content-Type', 'application/json').set('Paymongo-Signature', raw === '{' ? signature(raw) : 'bad').send(raw);
    assert.equal(response.status, 400);
  }
  assert.deepEqual(calls, []);
});

test('signed webhook verifies retrieved checkout and dispatches payment atomically through admin client', async () => {
  const { app, calls } = harness();
  const raw = JSON.stringify(event);
  const response = await request(app).post('/webhooks/paymongo').set('Content-Type', 'application/json').set('Paymongo-Signature', signature(raw)).send(raw);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ name: 'retrieveCheckout', id: 'cs_fixture' }, { name: 'apply_provider_payment', args: { p_payload: { booking_id: bookingId, provider_event_id: 'evt_fixture', provider_checkout_id: 'cs_fixture', provider_payment_id: 'pay_fixture', amount_centavos: 10000, currency: 'PHP' } } }]);
});

test('webhook refuses mismatched provider identity, currency or amount without recording a receipt', async () => {
  for (const attributes of [{ amount: 1 }, { currency: 'USD' }, { livemode: true }]) {
    const changed = structuredClone(checkout);
    Object.assign(changed.attributes.payments[0].attributes, attributes);
    const { app, calls } = harness({ checkout: changed });
    const raw = JSON.stringify(event);
    assert.equal((await request(app).post('/webhooks/paymongo').set('Content-Type', 'application/json').set('Paymongo-Signature', signature(raw)).send(raw)).status, 400);
    assert.equal(calls.some(call => call.name === 'apply_provider_payment'), false);
  }
});

test('modern webhook envelope receives a stable deduplication key on repeat delivery', async () => {
  const { app, calls } = harness();
  const raw = JSON.stringify({ event_type: 'send.webhook', data: { type: 'checkout_session.payment.paid', livemode: false, data: checkout } });
  for (let index = 0; index < 2; index++) assert.equal((await request(app).post('/webhooks/paymongo').set('Content-Type', 'application/json').set('Paymongo-Signature', signature(raw)).send(raw)).status, 200);
  const receipts = calls.filter(call => call.name === 'apply_provider_payment');
  assert.equal(receipts.length, 2);
  assert.equal(receipts[0].args.p_payload.provider_event_id, receipts[1].args.p_payload.provider_event_id);
});

test('online refund reconciliation is restricted to Admin and Super Admin and verifies provider success', async () => {
  const body = { amount_centavos: 5000, reason: 'Customer cancellation', provider_refund_id: 'ref_fixture', idempotency_key: 'refund-test' };
  const online = { ...payment, method: 'paymongo' };
  const staff = harness({ role: 'staff', payment: online });
  assert.equal((await request(staff.app).post(`/payments/${paymentId}/refunds`).send(body)).status, 403);
  assert.equal(staff.calls.length, 0);
  for (const role of ['admin','super_admin']) {
    const admin = harness({ role, payment: online });
    assert.equal((await request(admin.app).post(`/payments/${paymentId}/refunds`).send(body)).status, 201);
    assert.equal(admin.calls[0].name, 'retrieveRefund');
    assert.equal(admin.calls[1].name, 'finalize_provider_refund');
    assert.equal(admin.calls[1].args.p_payload.actor_id, actorId);
  }
  const failed = harness({ role: 'admin', payment: online, refundAttributes: { status: 'processing' } });
  assert.equal((await request(failed.app).post(`/payments/${paymentId}/refunds`).send(body)).status, 422);
  assert.equal(failed.calls.some(call => call.args?.p_action === 'record_refund'), false);
});

test('payment listing applies explicit customer ownership and bounded pagination', async () => {
  const { app, queryCalls } = harness();
  const response = await request(app).get('/payments?limit=10&offset=20');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.meta, { total: 0, limit: 10, offset: 20 });
  assert.ok(queryCalls.some(call => call.method === 'eq' && call.args[0] === 'bookings.customer_id' && call.args[1] === actorId));
  assert.ok(queryCalls.some(call => call.method === 'range' && call.args[0] === 20 && call.args[1] === 29));
});

test('cash can release an online hold only after server retrieval proves the matching checkout expired', async () => {
  const expired = structuredClone(checkout);
  expired.attributes.status = 'expired';
  const { app, calls } = harness({ role: 'staff', pendingPayments: [{ provider_checkout_id: 'cs_fixture' }], checkout: expired });
  const response = await request(app).post(`/bookings/${bookingId}/payments/cash`).send({ amount_centavos: 12345, idempotency_key: 'cash-test' });
  assert.equal(response.status, 201);
  assert.deepEqual(calls.slice(0, 2), [{ name: 'retrieveCheckout', id: 'cs_fixture' }, { name: 'release_provider_checkout', args: { p_payload: { provider_checkout_id: 'cs_fixture', status: 'expired' } } }]);
  assert.equal(calls[2].args.p_action, 'record_cash_payment');
});

test('an active online checkout cannot be released by cash collection', async () => {
  const active = structuredClone(checkout);
  active.attributes.status = 'active';
  const { app, calls } = harness({ role: 'staff', pendingPayments: [{ provider_checkout_id: 'cs_fixture' }], checkout: active });
  assert.equal((await request(app).post(`/bookings/${bookingId}/payments/cash`).send({ amount_centavos: 100, idempotency_key: 'cash-test' })).status, 409);
  assert.equal(calls.some(call => call.name === 'release_provider_checkout' || call.args?.p_action === 'record_cash_payment'), false);
});

test('checkout retry releases a verified expired session and requires a new attempt key', async () => {
  const expired = structuredClone(checkout);
  expired.attributes.status = 'expired';
  const { app, calls } = harness({ checkout: expired, attempt: { ...attempt, method: 'paymongo', status: 'pending', provider_checkout_id: 'cs_fixture', checkout_url: 'https://checkout.paymongo.com/cs_fixture' } });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 409);
  assert.equal(calls.some(call => call.name === 'release_provider_checkout'), true);
  assert.equal(calls.some(call => call.name === 'createCheckout'), false);
});

test('an old creating attempt requires administrator reconciliation', async () => {
  const { app, calls } = harness({ attempt: { ...attempt, created_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() } });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'checkout-test' });
  assert.equal(response.status, 409);
  assert.match(response.body.error.message, /reconcil/i);
  assert.equal(calls.some(call => call.name === 'createCheckout'), false);
});

test('legacy pending PayMongo checkout remains recoverable while new Xendit checkout is unconfigured', async () => {
  const legacy = { ...attempt, method: 'paymongo', status: 'pending', provider_checkout_id: 'cs_fixture', checkout_url: 'https://checkout.paymongo.com/cs_fixture' };
  const { app, calls } = harness({ enabled: false, legacyEnabled: true, payment: legacy });
  const response = await request(app).post(`/bookings/${bookingId}/checkout`).send({ idempotency_key: 'attempt-test' });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.checkout_url, legacy.checkout_url);
  assert.equal(calls.some(call => call.name === 'createCheckout' || call.args?.p_action === 'create_checkout_attempt'), false);
});
