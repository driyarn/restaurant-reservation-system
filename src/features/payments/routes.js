import { Router } from 'express';
import { createHash } from 'node:crypto';
import { z, parse, uuid, amount, text, paging } from '../../middleware/validate.js';
import { ADMIN_ROLES, OPERATIONAL_ROLES, requireRole } from '../../middleware/auth.js';
import { AppError, unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
import { createPaymongo } from './paymongo.js';
import { createXendit, phpToCentavos } from './xendit.js';
import { verifyWebhook, verifyXenditWebhook } from './webhook.js';

const key = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/);
const cashInput = z.object({ amount_centavos: amount, idempotency_key: key }).strict();
const checkoutInput = z.object({ idempotency_key: key }).strict();
const refundInput = z.object({
  amount_centavos: amount, reason: text(1000), idempotency_key: key,
  provider_refund_id: z.string().max(128).regex(/^(ref_|rfd-)[A-Za-z0-9_-]+$/).optional(),
}).strict();

const unavailable = (message = 'Online payments are unavailable. Check server configuration and try again.') =>
  new AppError(503, 'PAYMENTS_UNAVAILABLE', message);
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

export function paymentRoutes({ config = {}, clients, paymongo, xendit } = {}) {
  const r = Router();
  const provider = paymongo || createPaymongo({
    secretKey: config.paymongoSecretKey, webhookSecret: config.paymongoWebhookSecret, baseUrl: config.appUrl,
  });
  const sessions = xendit || createXendit({ secretKey: config.xenditSecretKey, baseUrl: config.appUrl });
  function ready(method = 'xendit') {
    const enabled = method === 'paymongo' ? (config.legacyPaymentsEnabled ?? config.paymentsEnabled) : config.paymentsEnabled;
    if (!enabled || !clients?.admin) throw unavailable();
  }

  async function releaseIfExpired(providerCheckoutId, bookingId, online = {}) {
    const method = online.method || 'paymongo';
    ready(method);
    if (method === 'xendit') {
      const checkout = await providerRead(() => sessions.retrieveCheckout(providerCheckoutId));
      if (checkout?.payment_session_id !== providerCheckoutId || checkout.reference_id !== online.id
        || checkout.session_type !== 'PAY' || checkout.capture_method !== 'AUTOMATIC'
        || checkout.currency !== 'PHP' || phpToCentavos(checkout.amount) !== online.amount_centavos) throw unavailable();
      if (checkout.status !== 'EXPIRED') return false;
      unwrap(await clients.admin.rpc('release_provider_checkout', { p_payload: { provider_checkout_id: providerCheckoutId, status: 'expired' } }));
      return true;
    }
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
    const pending = unwrap(await req.db.from('payments').select('id,method,amount_centavos,provider_checkout_id')
      .eq('booking_id', booking_id).eq('status', 'pending'));
    for (const online of pending) {
      if (!online.provider_checkout_id || !await releaseIfExpired(online.provider_checkout_id, booking_id, online)) {
        throw new AppError(409, 'ONLINE_CHECKOUT_ACTIVE', 'An online checkout is still active. Complete it or have an administrator verify its expiry before taking cash.');
      }
    }
    res.status(201).json({ data: await command(req, 'record_cash_payment', { booking_id, ...body }) });
  });

  r.post('/bookings/:id/checkout', async (req, res) => {
    const body = parse(checkoutInput, req.body);
    const booking_id = parse(uuid, req.params.id);
    let attempt;
    if (!config.paymentsEnabled && config.legacyPaymentsEnabled) {
      ready('paymongo');
      // An unconfigured cutover must still permit recovery of an existing
      // authorized legacy attempt, without preparing a new payment.
      attempt = unwrap(await req.db.from('payments').select('*').eq('booking_id', booking_id).eq('idempotency_key', body.idempotency_key).maybeSingle());
      if (!attempt || attempt.method !== 'paymongo') throw unavailable();
    } else {
      ready();
      attempt = await command(req, 'create_checkout_attempt', { booking_id, ...body });
    }
    if (attempt.status === 'pending' && attempt.provider_checkout_id && attempt.checkout_url) {
      if (await releaseIfExpired(attempt.provider_checkout_id, booking_id, attempt)) {
        throw new AppError(409, 'CHECKOUT_EXPIRED', 'This checkout has expired. Start another payment using a new request key.');
      }
      return res.json({ data: attempt });
    }
    if (attempt.method === 'paymongo') throw new AppError(409, 'CHECKOUT_RECONCILIATION_REQUIRED', 'This legacy PayMongo attempt requires administrator reconciliation. New PayMongo sessions are disabled.');
    if (attempt.method !== 'xendit' || attempt.status !== 'creating' || attempt.booking_id !== booking_id || !uuid.safeParse(attempt.id).success
      || !amount.safeParse(attempt.amount_centavos).success) throw new AppError(409, 'CHECKOUT_STATE', 'This payment attempt cannot start a checkout. Review the booking payments.');
    const age = Date.now() - Date.parse(attempt.created_at);
    // Old ambiguous attempts require reconciliation, never a second remote POST.
    if (!Number.isFinite(age) || age < -60000 || age >= 23 * 60 * 60 * 1000) {
      throw new AppError(409, 'CHECKOUT_RECONCILIATION_REQUIRED', 'This unfinished checkout needs administrator reconciliation before another payment can start.');
    }
    const booking = unwrap(await req.db.from('bookings').select('id,package_title').eq('id', booking_id).maybeSingle());
    if (!booking) throw new AppError(404, 'NOT_FOUND', 'This booking is not available.');
    const claimed = unwrap(await clients.admin.rpc('claim_provider_checkout', { p_payload: { payment_id: attempt.id, booking_id } }));
    let checkout;
    try {
      checkout = await sessions.createCheckout({
        booking: { id: booking_id, package_name: booking.package_title },
        amountCentavos: attempt.amount_centavos, referenceId: attempt.id, expiresAt: claimed.expires_at,
      });
    } catch {
      // A timeout does not prove creation failed. Keep the creating attempt so
      // cash/other checkout attempts remain blocked until it is reconciled.
      throw unavailable('Checkout creation needs administrator reconciliation. Do not start another payment until the provider result has been verified.');
    }
    const finished = unwrap(await clients.admin.rpc('finalize_provider_checkout', { p_payload: {
      payment_id: attempt.id, booking_id, provider_checkout_id: checkout.id, checkout_url: checkout.url, expires_at: checkout.expiresAt,
    } }));
    res.status(201).json({ data: { ...finished, checkout_url: checkout.url } });
  });

  r.post('/payments/:id/refunds', requireRole(...OPERATIONAL_ROLES), async (req, res) => {
    const body = parse(refundInput, req.body);
    const payment_id = parse(uuid, req.params.id);
    const payment = unwrap(await req.db.from('payments').select('*,bookings!inner(id,customer_id)').eq('id', payment_id).maybeSingle());
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'This payment is not available.');
    if (payment.status !== 'paid') throw new AppError(409, 'PAYMENT_STATE', 'Only a confirmed payment can be refunded.');
    if (['paymongo', 'xendit'].includes(payment.method)) {
      if (!ADMIN_ROLES.includes(req.actor.role)) throw new AppError(403, 'FORBIDDEN', 'An administrator must reconcile online refunds.');
      if (!body.provider_refund_id) throw new AppError(400, 'REFUND_REFERENCE_REQUIRED', 'Enter the confirmed provider refund reference.');
      ready(payment.method);
      const refund = await providerRead(() => (payment.method === 'xendit' ? sessions : provider).retrieveRefund(body.provider_refund_id));
      const attributes = refund?.attributes;
      const verified = payment.method === 'xendit'
        ? refund?.refund_id === body.provider_refund_id && refund.status === 'SUCCEEDED' && refund.currency === 'PHP'
          && phpToCentavos(refund.amount) === body.amount_centavos && payment.provider_payment_id && refund.payment_id === payment.provider_payment_id
        : !(refund?.id !== body.provider_refund_id || refund.type !== 'refund' || attributes?.status !== 'succeeded'
        || attributes.livemode !== false || attributes.currency !== 'PHP' || attributes.amount !== body.amount_centavos
        || !payment.provider_payment_id || attributes.payment_id !== payment.provider_payment_id);
      if (!verified) {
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
    ready('paymongo');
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
  r.post('/webhooks/xendit', async (req, res) => {
    ready();
    const event = verifyXenditWebhook(req.body, req.headers['x-callback-token'], config.xenditWebhookToken);
    if (!['payment_session.completed', 'payment_session.expired'].includes(event.event)) return res.json({ data: { received: true, ignored: true } });
    const signed = event.data;
    if (!uuid.safeParse(signed.reference_id).success || typeof signed.payment_session_id !== 'string') throw badWebhook();
    const stored = unwrap(await clients.admin.from('payments').select('*').eq('id', signed.reference_id).maybeSingle());
    if (!stored || stored.method !== 'xendit' || stored.provider_checkout_id !== signed.payment_session_id) throw badWebhook();
    const session = await providerRead(() => sessions.retrieveCheckout(stored.provider_checkout_id));
    for (const data of [signed, session]) {
      if (data?.payment_session_id !== stored.provider_checkout_id || data.reference_id !== stored.id
        || data.session_type !== 'PAY' || data.mode !== 'PAYMENT_LINK' || data.currency !== 'PHP' || data.country !== 'PH'
        || phpToCentavos(data.amount) !== stored.amount_centavos) throw badWebhook();
    }
    if (session.capture_method !== 'AUTOMATIC') throw badWebhook();
    if (event.event === 'payment_session.expired') {
      if (session.status !== 'EXPIRED' || signed.status !== 'EXPIRED') throw badWebhook();
      unwrap(await clients.admin.rpc('release_provider_checkout', { p_payload: { provider_checkout_id: stored.provider_checkout_id, status: 'expired' } }));
      return res.json({ data: { received: true } });
    }
    if (session.status !== 'COMPLETED' || signed.status !== 'COMPLETED' || !session.payment_id || session.payment_id !== signed.payment_id) throw badWebhook();
    const payment = await providerRead(() => sessions.retrievePayment(session.payment_id));
    const captured = Array.isArray(payment?.captures) ? payment.captures.reduce((sum, capture) => sum + (phpToCentavos(capture.capture_amount) ?? NaN), 0) : NaN;
    if (payment?.payment_id !== session.payment_id || !session.payment_request_id || payment.payment_request_id !== session.payment_request_id
      || payment.status !== 'SUCCEEDED' || payment.capture_method !== 'AUTOMATIC' || payment.currency !== 'PHP' || payment.country !== 'PH'
      || phpToCentavos(payment.request_amount) !== stored.amount_centavos || captured !== stored.amount_centavos) throw badWebhook();
    unwrap(await clients.admin.rpc('apply_provider_payment', { p_payload: {
      booking_id: stored.booking_id, provider_event_id: `xendit:${stored.provider_checkout_id}:${payment.payment_id}`,
      provider_checkout_id: stored.provider_checkout_id, provider_payment_id: payment.payment_id, amount_centavos: stored.amount_centavos, currency: 'PHP',
    } }));
    res.json({ data: { received: true } });
  });
  return r;
}
