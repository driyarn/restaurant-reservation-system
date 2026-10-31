import test from 'node:test';
import assert from 'node:assert/strict';
import { refundQuote } from '../src/features/bookings/policy.js';

const base = { bookedAt: '2026-10-01T02:00:00Z', startsAt: '2026-10-10T02:00:00Z', paidCentavos: 10001 };
const quote = (cancelledAt, overrides = {}) => refundQuote({ ...base, cancelledAt, ...overrides });

test('scheduled Manila date takes precedence over next day after booking', () => {
  assert.deepEqual(quote('2026-10-09T16:00:00Z', { bookedAt: '2026-10-09T04:00:00Z' }), {
    percent: 0, amountCentavos: 0, requiresReview: false,
  });
});

for (const day of [7, 8, 9]) {
  test(`${10 - day} Manila calendar days before starts yields half paid with floor rounding`, () => {
    assert.deepEqual(quote(`2026-10-0${day}T02:00:00Z`), {
      percent: 50, amountCentavos: 5000, requiresReview: false,
    });
  });
}

test('three-day half refund takes precedence over next day after booking', () => {
  assert.equal(quote('2026-10-07T02:00:00Z', { bookedAt: '2026-10-06T02:00:00Z' }).percent, 50);
});

test('next Manila day after booking outside three-day window yields full paid amount', () => {
  assert.deepEqual(quote('2026-10-01T16:00:00Z', { bookedAt: '2026-10-01T15:59:59Z' }), {
    percent: 100, amountCentavos: 10001, requiresReview: false,
  });
});

test('a UTC date change within the same Manila date is not a next-day cancellation', () => {
  assert.equal(quote('2026-10-02T00:01:00Z', { bookedAt: '2026-10-01T17:00:00Z' }).requiresReview, true);
});

test('Manila midnight starts the three-day window even when UTC date has not changed', () => {
  assert.equal(quote('2026-10-06T15:59:59Z').percent, null);
  assert.equal(quote('2026-10-06T16:00:00Z').percent, 50);
});

test('uncovered cancellation timing requires administrator review without an invented amount', () => {
  for (const cancelledAt of ['2026-10-01T03:00:00Z', '2026-10-05T03:00:00Z', '2026-10-11T03:00:00Z']) {
    assert.deepEqual(quote(cancelledAt), { percent: null, amountCentavos: null, requiresReview: true });
  }
});

test('half refunds work at safe integer limits without multiplying into an unsafe integer', () => {
  assert.equal(quote('2026-10-07T02:00:00Z', { paidCentavos: Number.MAX_SAFE_INTEGER }).amountCentavos,
    Math.floor(Number.MAX_SAFE_INTEGER / 2));
  assert.equal(quote('2026-10-07T02:00:00Z', { paidCentavos: 1 }).amountCentavos, 0);
});

test('policy rejects invalid money, dates, ambiguous timezone input and cancellation before booking', () => {
  for (const paidCentavos of [-1, 1.5, NaN, '100', Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => quote('2026-10-07T02:00:00Z', { paidCentavos }), { status: 400 });
  }
  for (const cancelledAt of ['not a date', '2026-10-07T02:00:00', '2026-09-01T00:00:00Z']) {
    assert.throws(() => quote(cancelledAt), { status: 400 });
  }
});

test('policy rejects impossible calendar dates rather than normalizing them into another month', () => {
  assert.throws(() => refundQuote({ bookedAt: '2026-02-01T00:00:00Z', startsAt: '2026-03-10T00:00:00Z', cancelledAt: '2026-02-30T00:00:00Z', paidCentavos: 100 }), { status: 400 });
});

test('explicit Manila offsets produce the same calendar entitlement as UTC instants', () => {
  assert.deepEqual(quote('2026-10-07T10:00:00+08:00'), quote('2026-10-07T02:00:00Z'));
});
