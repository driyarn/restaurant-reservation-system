const API_ORIGIN = 'https://api.paymongo.com';
const identifier = /^[A-Za-z0-9_-]{1,128}$/;

function unavailable() {
  return Object.assign(new Error('PayMongo test payments are unavailable. Check server configuration or try again later.'), {
    status: 503, code: 'PAYMONGO_UNAVAILABLE',
  });
}

function invalid() {
  return Object.assign(new Error('A valid booking, integer amount and payment reference are required.'), {
    status: 400, code: 'INVALID_PAYMENT_INPUT',
  });
}

function appUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw unavailable();
    return url;
  } catch {
    throw unavailable();
  }
}

function resource(data, type, expectedId) {
  if (!data || data.type !== type || typeof data.id !== 'string' || !identifier.test(data.id)
    || (expectedId && data.id !== expectedId) || !data.attributes || data.attributes.livemode !== false) throw unavailable();
  return data;
}

/** Server-only, test-mode adapter. Never forward provider error details to clients. */
export function createPaymongo({ secretKey, webhookSecret, baseUrl, fetchImpl = fetch } = {}) {
  // webhookSecret is deliberately not sent to PayMongo; the raw-body verifier uses it locally.
  async function request(path, { method = 'GET', body, idempotencyKey } = {}) {
    if (typeof secretKey !== 'string' || !/^sk_test_[A-Za-z0-9_-]+$/.test(secretKey) || typeof fetchImpl !== 'function') throw unavailable();
    let response;
    let json;
    try {
      response = await fetchImpl(`${API_ORIGIN}${path}`, {
        method,
        headers: {
          Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
      if (!response.ok) throw unavailable();
      json = await response.json();
    } catch {
      // Do not retain a cause: fetch errors or provider details may contain secrets.
      throw unavailable();
    }
    if (!json || typeof json !== 'object') throw unavailable();
    return json.data;
  }

  return {
    async createCheckout({ booking, amountCentavos, idempotencyKey } = {}) {
      if (!booking || typeof booking.id !== 'string' || !identifier.test(booking.id)
        || !Number.isSafeInteger(amountCentavos) || amountCentavos < 1
        || typeof idempotencyKey !== 'string' || !identifier.test(idempotencyKey)) throw invalid();
      const origin = appUrl(baseUrl);
      const name = typeof booking.package_name === 'string' && booking.package_name.trim()
        ? booking.package_name.slice(0, 255) : 'Booking payment';
      // Amount is the server's outstanding balance. A single quantity prevents
      // multiplying a per-guest price after deposits have already been collected.
      const result = resource(await request('/v2/checkout_sessions', {
        method: 'POST', idempotencyKey,
        body: { data: { attributes: {
          line_items: [{ name, amount: amountCentavos, currency: 'PHP', quantity: 1 }],
          payment_method_types: ['card', 'gcash', 'qrph'],
          reference_number: booking.id,
          metadata: { booking_id: booking.id },
          success_url: new URL('/?payment=success', origin).href,
          cancel_url: new URL('/?payment=cancelled', origin).href,
        } } },
      }), 'checkout_session');
      let checkoutUrl;
      try { checkoutUrl = new URL(result.attributes.checkout_url); } catch { throw unavailable(); }
      if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'checkout.paymongo.com'
        || checkoutUrl.username || checkoutUrl.password || checkoutUrl.port) throw unavailable();
      return { id: result.id, url: checkoutUrl.href, raw: result };
    },

    async retrieveCheckout(id) {
      if (typeof id !== 'string' || !/^cs_[A-Za-z0-9_-]+$/.test(id) || id.length > 128) throw invalid();
      return resource(await request(`/v1/checkout_sessions/${id}`), 'checkout_session', id);
    },

    async retrieveRefund(id) {
      if (typeof id !== 'string' || !/^ref_[A-Za-z0-9_-]+$/.test(id) || id.length > 128) throw invalid();
      // Current Retrieve a Refund API reference uses the unversioned endpoint.
      return resource(await request(`/refunds/${id}`), 'refund', id);
    },
  };
}
