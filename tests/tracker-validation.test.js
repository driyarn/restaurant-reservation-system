import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingSchema,bookingPatch} from '../src/features/bookings/schemas.js';
test('reservation times reject non-quarter-hour minutes and seconds',()=>{
 for(const starts_at of ['2026-12-20T10:07:00Z','2026-12-20T10:15:01Z'])assert.equal(bookingPatch.safeParse({starts_at}).success,false);
 assert.equal(bookingPatch.safeParse({starts_at:'2026-12-20T18:15:00+08:00'}).success,true);
});
test('SQL-looking identifiers cannot reach reservation commands',()=>{
 assert.equal(bookingSchema.safeParse({kind:'event',event_id:"' OR 1=1 --",guests:1,idempotency_key:'validation-test'}).success,false);
});
