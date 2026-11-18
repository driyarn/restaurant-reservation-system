import test from 'node:test';
import assert from 'node:assert/strict';
import { createXendit } from '../src/features/payments/xendit.js';

const refundId = 'rfd-1402feb0-8b79-85ae-9d1e-e69394d3949c';
for (const [status, code] of [[404, 'REFUND_NOT_FOUND'], [401, 'REFUND_CONFIGURATION'], [403, 'REFUND_CONFIGURATION'], [429, 'REFUND_VERIFICATION_UNAVAILABLE'], [500, 'REFUND_VERIFICATION_UNAVAILABLE']]) {
  test(`refund retrieval reports sanitized actionable failure for provider HTTP ${status}`, async () => {
    const api = createXendit({ secretKey: 'test-only-key', fetchImpl: async () => Response.json({ message: 'secret-provider-payload' }, { status }) });
    await assert.rejects(api.retrieveRefund(refundId), error => {
      assert.equal(error.code, code);
      assert.equal(error.status, status === 404 ? 422 : 503);
      assert.doesNotMatch(error.message, /secret-provider-payload|test-only-key/);
      return true;
    });
  });
}

test('refund GET uses the V3 reference, API version and Basic authentication without checkout configuration', async () => {
  const details = { refund_id: refundId, payment_id: 'py-1402feb0-bb79-47ae-9d1e-e69394d3949c', status: 'SUCCEEDED', amount: 50, currency: 'PHP' };
  const api = createXendit({ secretKey: 'test-only-key', fetchImpl: async (url, options) => {
    assert.equal(url, `https://api.xendit.co/v3/refunds/${refundId}`);
    assert.equal(options.method, 'GET');
    assert.equal(options.headers['api-version'], '2024-11-11');
    assert.equal(options.headers.Authorization, `Basic ${Buffer.from('test-only-key:').toString('base64')}`);
    assert.equal(options.body, undefined);
    return Response.json(details);
  } });
  assert.deepEqual(await api.retrieveRefund(refundId), details);
});

test('refund retrieval network failure remains sanitized and retryable', async () => {
  const api = createXendit({ secretKey: 'test-only-key', fetchImpl: async () => { throw new Error('secret-network-details'); } });
  await assert.rejects(api.retrieveRefund(refundId), error => {
    assert.equal(error.code, 'REFUND_VERIFICATION_UNAVAILABLE');
    assert.doesNotMatch(error.message, /secret-network-details/);
    return true;
  });
});
