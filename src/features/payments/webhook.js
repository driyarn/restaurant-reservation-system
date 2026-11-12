import { createHmac, timingSafeEqual } from 'node:crypto';

function invalid() {
  return Object.assign(new Error('Invalid PayMongo test webhook.'), { status: 400, code: 'INVALID_WEBHOOK' });
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function verifyXenditWebhook(body, token, secret) {
 if(typeof token!=='string'||typeof secret!=='string'||!secret)throw invalid();
 const received=Buffer.from(token),expected=Buffer.from(secret);
 if(received.length!==expected.length||!timingSafeEqual(received,expected)||!object(body)||typeof body.event!=='string'||!object(body.data))throw invalid();
 return body;
}

/** Verify exact request bytes before parsing; persistence handles event deduplication. */
export function verifyWebhook(rawBody, signatureHeader, secret, {
  nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300,
} = {}) {
  if ((!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') || typeof signatureHeader !== 'string'
    || signatureHeader.length > 2048 || typeof secret !== 'string' || !secret
    || !Number.isSafeInteger(nowSeconds) || !Number.isSafeInteger(toleranceSeconds) || toleranceSeconds < 0) throw invalid();
  const values = Object.create(null);
  for (const entry of signatureHeader.split(',')) {
    const match = /^\s*(t|te|li)=([^=]*)\s*$/.exec(entry);
    if (!match || Object.hasOwn(values, match[1])) throw invalid();
    values[match[1]] = match[2].trim();
  }
  if (!/^\d{1,12}$/.test(values.t ?? '') || !/^[a-fA-F0-9]{64}$/.test(values.te ?? '') || values.li) throw invalid();
  const timestamp = Number(values.t);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) throw invalid();
  const expected = createHmac('sha256', secret).update(`${values.t}.`).update(rawBody).digest();
  const received = Buffer.from(values.te, 'hex');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) throw invalid();

  let event;
  try { event = JSON.parse(rawBody.toString()); } catch { throw invalid(); }
  if (!object(event) || !object(event.data)) throw invalid();
  let details;
  if (event.data.type === 'event' && typeof event.data.id === 'string' && event.data.id.startsWith('evt_')) {
    details = event.data.attributes;
  } else if (event.event_type === 'send.webhook') {
    details = event.data;
  }
  if (!object(details) || typeof details.type !== 'string' || !details.type || details.type.length > 128
    || details.livemode !== false || !object(details.data) || typeof details.data.id !== 'string' || !details.data.id
    || !object(details.data.attributes) || details.data.attributes.livemode === true) throw invalid();
  return event;
}
