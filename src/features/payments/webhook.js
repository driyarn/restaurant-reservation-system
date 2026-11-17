import { timingSafeEqual } from 'node:crypto';

function invalid() {
  return Object.assign(new Error('Invalid Xendit webhook.'), { status: 400, code: 'INVALID_WEBHOOK' });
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
