import {unwrap} from '../../lib/errors.js';

export const bookingSelection = '*,packages(*),events(*),resources(*),' +
  'profiles!bookings_customer_id_fkey(id,display_name,phone),' +
  'payments(*,refunds(*)),' +
  'cancellation_requests!cancellation_requests_booking_id_fkey(*),refund_requests(*)';

// The caller supplies req.db so its authenticated RLS scope is retained.
export function scopedBookingReader(db) {
  return async (id,extras='') => unwrap(await db.from('bookings')
    .select(bookingSelection+extras).eq('id',id).maybeSingle());
}
