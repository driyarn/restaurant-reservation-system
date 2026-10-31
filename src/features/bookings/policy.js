const manilaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

function invalid() {
  return Object.assign(new Error('Valid timestamps and a nonnegative integer amount are required.'), {
    status: 400, code: 'INVALID_REFUND_INPUT',
  });
}

function timestamp(value) {
  // Require an explicit timezone, so the server's local timezone cannot alter policy.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw invalid();
  const [year, month, day, hour, minute, second] = value.slice(0, 19).split(/[-T:]/).map(Number);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || hour > 23 || minute > 59 || second > 59) throw invalid();
  const result = Date.parse(value);
  if (!Number.isFinite(result)) throw invalid();
  return result;
}

function calendarDay(instant) {
  const parts = Object.fromEntries(manilaDate.formatToParts(instant).map(({ type, value }) => [type, value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000;
}

/** Calculate entitlement only; this does not record or execute a refund. */
export function refundQuote({ bookedAt, startsAt, cancelledAt, paidCentavos }) {
  if (!Number.isSafeInteger(paidCentavos) || paidCentavos < 0) throw invalid();
  const booked = timestamp(bookedAt);
  const starts = timestamp(startsAt);
  const cancelled = timestamp(cancelledAt);
  if (cancelled < booked || starts < booked) throw invalid();
  const beforeStart = calendarDay(starts) - calendarDay(cancelled);
  let percent = null;
  if (beforeStart === 0) percent = 0;
  else if (beforeStart >= 1 && beforeStart <= 3) percent = 50;
  else if (beforeStart > 0 && calendarDay(cancelled) - calendarDay(booked) === 1) percent = 100;
  return {
    percent,
    amountCentavos: percent === null ? null : percent === 50 ? Math.floor(paidCentavos / 2) : percent === 100 ? paidCentavos : 0,
    requiresReview: percent === null,
  };
}
