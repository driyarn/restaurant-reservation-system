import {AppError} from '../../lib/errors.js';

export function bookingTotals(booking) {
  const paid = (booking.payments || [])
    .filter(payment => payment.status === 'paid' && !payment.reconciliation_required)
    .reduce((sum,payment) => sum + payment.amount_centavos -
      (payment.refunds || []).reduce((total,refund) => total + refund.amount_centavos,0),0);
  return {...booking, paid_centavos:paid,
    outstanding_centavos:Math.max(0,booking.total_centavos-paid)};
}

// readBooking(id, extras) resolves a row or null, and rejects storage failures.
export function createBookingLookup({readBooking}) {
  return async (id,extras='') => {
    const row = await readBooking(id,extras);
    if (!row) throw new AppError(404,'NOT_FOUND','This booking is not available.');
    return bookingTotals(row);
  };
}
