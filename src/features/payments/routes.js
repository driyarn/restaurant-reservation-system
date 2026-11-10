import { Router } from 'express';
import { createHash } from 'node:crypto';
import { z, parse, uuid, amount, text, paging } from '../../middleware/validate.js';
import { ADMIN_ROLES, OPERATIONAL_ROLES, requireRole } from '../../middleware/auth.js';
import { AppError, unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
import { createPaymongo } from './paymongo.js';
import { verifyWebhook } from './webhook.js';

const key = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/);
const cashInput = z.object({ amount_centavos: amount, idempotency_key: key }).strict();
const checkoutInput = z.object({ idempotency_key: key }).strict();
const refundInput = z.object({
  amount_centavos: amount, reason: text(1000), idempotency_key: key,
  provider_refund_id: z.string().max(128).regex(/^ref_[A-Za-z0-9_-]+$/).optional(),
}).strict();

const unavailable = (message = 'PayMongo test payments are unavailable. Check server configuration and try again.') =>
  new AppError(503, 'PAYMONGO_UNAVAILABLE', message);
const badWebhook = () => new AppError(400, 'INVALID_WEBHOOK', 'The webhook does not match a verified test payment.');

async function providerRead(operation) {
  try { return await operation(); } catch { throw unavailable(); }
}

function paidPayment(session) {
  if (!session || session.type !== 'checkout_session' || !/^cs_[A-Za-z0-9_-]+$/.test(session.id || '')
    || session.attributes?.livemode !== false || !uuid.safeParse(session.attributes?.metadata?.booking_id).success) throw badWebhook();
  const paid = session.attributes.payments?.filter(payment => payment.attributes?.status === 'paid');
  if (!Array.isArray(paid) || paid.length !== 1) throw badWebhook();
  const payment = paid[0];
  if (!/^pay_[A-Za-z0-9_-]+$/.test(payment.id || '') || !amount.safeParse(payment.attributes.amount).success
    || payment.attributes.currency !== 'PHP' || payment.attributes.livemode !== false) throw badWebhook();
  return payment;
}

export function paymentRoutes({ config = {}, clients, paymongo } = {}) {
  const r = Router();
  const provider = paymongo || createPaymongo({
    secretKey: config.paymongoSecretKey, webhookSecret: config.paymongoWebhookSecret, baseUrl: config.appUrl,
  });
  function ready() {
    if (!config.paymentsEnabled || !clients?.admin) throw unavailable();
  }

  async function releaseIfExpired(providerCheckoutId, bookingId) {
    ready();
    const checkout = await providerRead(() => provider.retrieveCheckout(providerCheckoutId));
    if (checkout?.id !== providerCheckoutId || checkout.type !== 'checkout_session'
      || checkout.attributes?.livemode !== false || checkout.attributes?.metadata?.booking_id !== bookingId) throw unavailable();
    if (checkout.attributes.status !== 'expired') return false;
    unwrap(await clients.admin.rpc('release_provider_checkout', { p_payload: {
      provider_checkout_id: providerCheckoutId, status: 'expired',
    } }));
    return true;
  }

  r.get('/payments', async (req, res) => {
    const { limit, offset } = paging(req.query);
    let query = req.db.from('payments')
      .select('*,bookings!inner(id,customer_id,package_title,starts_at,guests,status),refunds(*)', { count: 'exact' })
      .order('created_at', { ascending: false }).range(offset, offset + limit - 1);
    if (req.actor.role === 'customer') query = query.eq('bookings.customer_id', req.actor.id);
    const result = await query;
    res.json({ data: unwrap(result), meta: { total: result.count, limit, offset } });
  });

  r.post('/bookings/:id/payments/cash', requireRole(...OPERATIONAL_ROLES), async (req, res) => {
    const body = parse(cashInput, req.body);
    const booking_id = parse(uuid, req.params.id);
    const pending = unwrap(await req.db.from('payments').select('provider_checkout_id')
      .eq('booking_id', booking_id).eq('method', 'paymongo').eq('status', 'pending'));
    for (const online of pending) {
      if (!online.provider_checkout_id || !await releaseIfExpired(online.provider_checkout_id, booking_id)) {
        throw new AppError(409, 'ONLINE_CHECKOUT_ACTIVE', 'An online checkout is still active. Complete it or have an administrator expire it in PayMongo before taking cash.');
      }
    }
    res.status(201).json({ data: await command(req, 'record_cash_payment', { booking_id, ...body }) });
  });

  r.post('/bookings/:id/checkout', async (req, res) => {
    const body = parse(checkoutInput, req.body);
    const booking_id = parse(uuid, req.params.id);
    ready();
    const attempt = await command(req, 'create_checkout_attempt', { booking_id, ...body });
    if (attempt.status === 'pending' && attempt.provider_checkout_id && attempt.checkout_url) {
      if (await releaseIfExpired(attempt.provider_checkout_id, booking_id)) {
        throw new AppError(409, 'CHECKOUT_EXPIRED', 'This checkout has expired. Start another payment using a new request key.');
      }
      return res.json({ data: attempt });
    }
    if (attempt.status !== 'creating' || attempt.booking_id !== booking_id || !uuid.safeParse(attempt.id).success
      || !amount.safeParse(attempt.amount_centavos).success) throw new AppError(409, 'CHECKOUT_STATE', 'This payment attempt cannot start a checkout. Review the booking payments.');
    const age = Date.now() - Date.parse(attempt.created_at);
    // Provider keys expire after 24 hours. Leave a margin rather than risking a
    // new payable session when an old ambiguous result has left that window.
    if (!Number.isFinite(age) || age < -60000 || age >= 23 * 60 * 60 * 1000) {
      throw new AppError(409, 'CHECKOUT_RECONCILIATION_REQUIRED', 'This unfinished checkout needs administrator reconciliation before another payment can start.');
    }
    const booking = unwrap(await req.db.from('bookings').select('id,package_title').eq('id', booking_id).maybeSingle());
    if (!booking) throw new AppError(404, 'NOT_FOUND', 'This booking is not available.');
    let checkout;
    try {
      // A retry always uses the prepared payment UUID as the provider key. The
      // same attempt can recover the cached provider response after a timeout.
      checkout = await provider.createCheckout({
        booking: { id: booking_id, package_name: booking.package_title },
        amountCentavos: attempt.amount_centavos, idempotencyKey: attempt.id,
      });
    } catch {
      // A timeout does not prove creation failed. Keep the creating attempt so
      // cash/other checkout attempts remain blocked until it is reconciled.
      throw unavailable('Checkout creation needs reconciliation. Retry with the same request key or ask an administrator to review this payment.');
    }
    const finished = unwrap(await clients.admin.rpc('finalize_provider_checkout', { p_payload: {
      payment_id: attempt.id, booking_id, provider_checkout_id: checkout.id, checkout_url: checkout.url,
    } }));
    res.status(201).json({ data: { ...finished, checkout_url: checkout.url } });
  });

  r.post('/payments/:id/refunds', requireRole(...OPERATIONAL_ROLES), async (req, res) => {
    const body = parse(refundInput, req.body);
    const payment_id = parse(uuid, req.params.id);
    const payment = unwrap(await req.db.from('payments').select('*,bookings!inner(id,customer_id)').eq('id', payment_id).maybeSingle());
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'This payment is not available.');
    if (payment.status !== 'paid') throw new AppError(409, 'PAYMENT_STATE', 'Only a confirmed payment can be refunded.');
    if (payment.method === 'paymongo') {
      if (!ADMIN_ROLES.includes(req.actor.role)) throw new AppError(403, 'FORBIDDEN', 'An administrator must reconcile online refunds.');
      if (!body.provider_refund_id) throw new AppError(400, 'REFUND_REFERENCE_REQUIRED', 'Enter the confirmed PayMongo refund reference.');
      ready();
      const refund = await providerRead(() => provider.retrieveRefund(body.provider_refund_id));
      const attributes = refund?.attributes;
      if (refund?.id !== body.provider_refund_id || refund.type !== 'refund' || attributes?.status !== 'succeeded'
        || attributes.livemode !== false || attributes.currency !== 'PHP' || attributes.amount !== body.amount_centavos
        || !payment.provider_payment_id || attributes.payment_id !== payment.provider_payment_id) {
        throw new AppError(422, 'REFUND_NOT_VERIFIED', 'The provider refund must be succeeded and match this payment, amount and currency.');
      }
      const confirmed = unwrap(await clients.admin.rpc('finalize_provider_refund', { p_payload: {
        payment_id, ...body, actor_id: req.actor.id,
      } }));
      return res.status(201).json({ data: confirmed });
    } else if (payment.method !== 'cash' || body.provider_refund_id) {
      throw new AppError(400, 'INVALID_REFUND_METHOD', 'A cash refund cannot use an online provider reference.');
    }
    // The database locks the booking/payment and enforces policy entitlement,
    // cumulative refund limits, review authority and the idempotency key.
    res.status(201).json({ data: await command(req, 'record_refund', { payment_id, ...body }) });
  });

  r.post('/webhooks/paymongo', async (req, res) => {
    ready();
    const event = verifyWebhook(req.body, req.headers['paymongo-signature'], config.paymongoWebhookSecret);
    const details = event.data.type === 'event' ? event.data.attributes : event.data;
    if (details.type !== 'checkout_session.payment.paid') return res.json({ data: { received: true, ignored: true } });
    const signedSession = details.data;
    const signedPayment = paidPayment(signedSession);
    const session = await providerRead(() => provider.retrieveCheckout(signedSession.id));
    const payment = paidPayment(session);
    if (session.id !== signedSession.id || session.attributes.metadata.booking_id !== signedSession.attributes.metadata.booking_id
      || payment.id !== signedPayment.id || payment.attributes.amount !== signedPayment.attributes.amount
      || payment.attributes.currency !== signedPayment.attributes.currency) throw badWebhook();
    // Legacy envelopes have a provider event ID. The current documented envelope
    // omits one; a stable digest handles identical deliveries and SQL additionally
    // deduplicates provider_payment_id across differently serialized deliveries.
    const provider_event_id = event.data.type === 'event' ? event.data.id
      : typeof event.data.id === 'string' && event.data.id.startsWith('evt_') ? event.data.id
        : `body_${createHash('sha256').update(req.body).digest('hex')}`;
    const result = await clients.admin.rpc('apply_provider_payment', { p_payload: {
      booking_id: session.attributes.metadata.booking_id,
      provider_event_id, provider_checkout_id: session.id, provider_payment_id: payment.id,
      amount_centavos: payment.attributes.amount, currency: payment.attributes.currency,
    } });
    unwrap(result);
    res.json({ data: { received: true } });
  });
  return r;
}
