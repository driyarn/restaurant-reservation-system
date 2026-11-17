import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

test('health reports explicit database configuration state', async () => {
  const app = createApp({ config: loadConfig({}) });
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.databaseConfigured, false);
});
test('public configuration never returns server secrets', async () => {
  const config = loadConfig({ SUPABASE_URL:'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY:'public-key', SUPABASE_SECRET_KEY:'private-secret', XENDIT_SECRET_KEY:'xnd_development_secret' });
  const res = await request(createApp({config})).get('/api/config');
  assert.equal(res.body.data.supabasePublishableKey, 'public-key');
  assert.equal(JSON.stringify(res.body).includes('private-secret'), false);
  assert.equal(JSON.stringify(res.body).includes('sk_test_secret'), false);
});
test('missing identity denies protected bookings', async () => {
  const res = await request(createApp({config:loadConfig({})})).get('/api/bookings');
  assert.equal(res.status,401);
});
test('cross-origin mutations are forbidden before reaching data services', async () => {
  const res = await request(createApp({config:loadConfig({})})).post('/api/bookings').set('Origin','https://evil.example').send({});
  assert.equal(res.status,403);
});
test('malformed JSON produces sanitized validation error', async () => {
  const res = await request(createApp({config:loadConfig({})})).post('/api/bookings').set('Content-Type','application/json').send('{bad');
  assert.equal(res.status,400);
  assert.equal(res.body.error.code,'INVALID_JSON');
});
test('unknown API paths return JSON rather than the frontend', async () => {
  const res=await request(createApp({config:loadConfig({})})).get('/api/no-such-path');
  assert.equal(res.status,404);
  assert.equal(res.type,'application/json');
});
