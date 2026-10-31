import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createPaymongo } from '../src/features/payments/paymongo.js';
import { verifyWebhook } from '../src/features/payments/webhook.js';

const secretKey = 'sk_test_fixture';
const webhookSecret = 'whsec_fixture';
const baseUrl = 'http://localhost:3000';
const booking = { id: '00000000-0000-4000-8000-000000000001', package_name: 'Private Package' };
const checkout = { id: 'cs_fixture', type: 'checkout_session', attributes: {
  checkout_url: 'https://checkout.paymongo.com/cs_fixture', livemode: false, payments: [],
} };
const fixtureResponse = (data, status = 200) => new Response(JSON.stringify({ data }), { status });

test('checkout posts official v2 line-item JSON with server amount and trusted identifiers', async () => {
  let actual;
  const provider = createPaymongo({ secretKey, webhookSecret, baseUrl, fetchImpl: async (url, options) => {
    actual = { url, options };
    return fixtureResponse(checkout);
  } });
  const result = await provider.createCheckout({ booking: { ...booking, metadata: { booking_id: 'spoof' }, success_url: 'https://attacker.test' }, amountCentavos: 10001, idempotencyKey: 'attempt-fixture' });
  assert.equal(actual.url, 'https://api.paymongo.com/v2/checkout_sessions');
  assert.equal(actual.options.method, 'POST');
  assert.equal(actual.options.headers.Authorization, `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`);
  assert.equal(actual.options.headers['Idempotency-Key'], 'attempt-fixture');
  assert.equal(actual.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(actual.options.body), { data: { attributes: {
    line_items: [{ name: 'Private Package', amount: 10001, currency: 'PHP', quantity: 1 }],
    payment_method_types: ['card', 'gcash', 'qrph'],
    reference_number: booking.id, metadata: { booking_id: booking.id },
    success_url: `${baseUrl}/?payment=success`, cancel_url: `${baseUrl}/?payment=cancelled`,
  } } });
  assert.deepEqual(result, { id: checkout.id, url: checkout.attributes.checkout_url, raw: checkout });
});

test('retrieve methods return resources and use documented endpoints', async () => {
  const paths = [];
  const refund = { id: 'ref_fixture', type: 'refund', attributes: { amount: 5000, currency: 'PHP', livemode: false, status: 'succeeded', payment_id: 'pay_fixture' } };
  const provider = createPaymongo({ secretKey, baseUrl, fetchImpl: async (url, options) => {
    paths.push([url, options.method]);
    return fixtureResponse(url.includes('checkout_sessions') ? checkout : refund);
  } });
  assert.deepEqual(await provider.retrieveCheckout('cs_fixture'), checkout);
  assert.deepEqual(await provider.retrieveRefund('ref_fixture'), refund);
  assert.deepEqual(paths, [['https://api.paymongo.com/v1/checkout_sessions/cs_fixture', 'GET'], ['https://api.paymongo.com/refunds/ref_fixture', 'GET']]);
});

test('only configured test keys permit API calls, and configuration failures are sanitized', async () => {
  for (const key of [undefined, '', 'pk_test_fixture', 'sk_live_fixture', 'sk_test_']) {
    const provider = createPaymongo({ secretKey: key, baseUrl, fetchImpl: () => assert.fail('must not call provider') });
    await assert.rejects(() => provider.retrieveCheckout('cs_fixture'), { status: 503, code: 'PAYMONGO_UNAVAILABLE' });
  }
});

test('checkout rejects fractional, negative, zero and unsafe centavo amounts before HTTP', async () => {
  const provider = createPaymongo({ secretKey, baseUrl, fetchImpl: () => assert.fail('must not call provider') });
  for (const amountCentavos of [0, -1, 1.5, NaN, Infinity, '10000', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => provider.createCheckout({ booking, amountCentavos, idempotencyKey: 'valid' }), { status: 400 });
  }
  for (const idempotencyKey of ['', 'has\nnewline']) {
    await assert.rejects(() => provider.createCheckout({ booking, amountCentavos: 100, idempotencyKey }), { status: 400 });
  }
  await assert.rejects(() => provider.retrieveCheckout('../refunds/ref_fixture'), { status: 400 });
});

test('upstream errors never disclose provider details or credentials', async () => {
  const provider = createPaymongo({ secretKey, baseUrl, fetchImpl: async () => new Response(JSON.stringify({ errors: [{ code: secretKey, detail: `sensitive ${webhookSecret}` }] }), { status: 401 }) });
  await assert.rejects(() => provider.retrieveCheckout('cs_fixture'), error => {
    assert.equal(error.status, 503);
    assert.equal(error.code, 'PAYMONGO_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(error) + error.message, /sk_test_fixture|whsec_fixture|sensitive/);
    return true;
  });
  const network = createPaymongo({ secretKey, baseUrl, fetchImpl: async () => { throw new Error(secretKey); } });
  await assert.rejects(() => network.retrieveRefund('ref_fixture'), { status: 503, code: 'PAYMONGO_UNAVAILABLE' });
});

test('malformed, live-mode and off-provider checkout results are refused', async () => {
  for (const response of [{}, { ...checkout, attributes: { ...checkout.attributes, livemode: true } }, { ...checkout, attributes: { ...checkout.attributes, checkout_url: 'https://attacker.test/' } }]) {
    const provider = createPaymongo({ secretKey, baseUrl, fetchImpl: async () => fixtureResponse(response) });
    await assert.rejects(() => provider.createCheckout({ booking, amountCentavos: 100, idempotencyKey: 'valid' }), { status: 503 });
  }
});

const nowSeconds = 1793424000;
const event = { data: { id: 'evt_fixture', type: 'event', attributes: { type: 'checkout_session.payment.paid', livemode: false, data: checkout } } };
function signed(body, timestamp = nowSeconds, secret = webhookSecret) {
  return `t=${timestamp},te=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')},li=`;
}

test('valid test-mode webhook verifies original bytes and returns parsed envelope', () => {
  const raw = Buffer.from(JSON.stringify(event, null, 2));
  assert.deepEqual(verifyWebhook(raw, signed(raw), webhookSecret, { nowSeconds }), event);
  assert.throws(() => verifyWebhook(Buffer.from(JSON.stringify(event)), signed(raw), webhookSecret, { nowSeconds }), { status: 400 });
});

test('current documented send.webhook envelope is supported in test mode', () => {
  const modern = { event_type: 'send.webhook', data: { type: 'checkout_session.payment.paid', resource: 'checkout_session', livemode: false, data: checkout } };
  const raw = JSON.stringify(modern);
  assert.deepEqual(verifyWebhook(raw, signed(raw), webhookSecret, { nowSeconds }), modern);
});

test('stale replay and excessively future signatures are rejected', () => {
  const raw = JSON.stringify(event);
  for (const timestamp of [nowSeconds - 301, nowSeconds + 301]) {
    assert.throws(() => verifyWebhook(raw, signed(raw, timestamp), webhookSecret, { nowSeconds }), { status: 400 });
  }
  assert.deepEqual(verifyWebhook(raw, signed(raw, nowSeconds - 300), webhookSecret, { nowSeconds }), event);
});

test('wrong, malformed, live-only, duplicate and unsigned signatures are rejected', () => {
  const raw = JSON.stringify(event);
  for (const signature of [undefined, '', signed(raw, nowSeconds, 'wrong'), `t=${nowSeconds},te=abc,li=`, signed(raw).replace('te=', 'li='), `${signed(raw)},t=${nowSeconds}`, `t=x,te=${'a'.repeat(64)}`, `t=${nowSeconds},te=${'g'.repeat(64)}`]) {
    assert.throws(() => verifyWebhook(raw, signature, webhookSecret, { nowSeconds }), { status: 400 });
  }
});

test('correctly signed live-mode, malformed JSON and incomplete event payloads are rejected', () => {
  const liveEvent = structuredClone(event);
  liveEvent.data.attributes.livemode = true;
  for (const raw of ['{', 'null', '[]', '{}', JSON.stringify(liveEvent), JSON.stringify({ data: { id: 'evt_fixture', type: 'event', attributes: { type: 'payment.paid', livemode: false } } })]) {
    assert.throws(() => verifyWebhook(raw, signed(raw), webhookSecret, { nowSeconds }), { status: 400 });
  }
  assert.throws(() => verifyWebhook(event, signed(JSON.stringify(event)), webhookSecret, { nowSeconds }), { status: 400 });
});
