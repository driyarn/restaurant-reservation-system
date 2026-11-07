import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createClient } from '@supabase/supabase-js';
import { ticketRoutes } from '../src/features/tickets/routes.js';

test('ticket list sorts numerically by guest number before applying pagination', async () => {
  let ticketQuery;
  const db = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async url => {
      ticketQuery = new URL(url).searchParams;
      return Response.json([], { headers: { 'content-range': '10-11/15' } });
    } }
  });
  const app = express();
  app.use((req, res, next) => { req.db = db; next(); }, ticketRoutes());

  await request(app).get('/tickets?limit=2&offset=10').expect(200);
  assert.equal(ticketQuery.get('order'), 'guest_number.asc,created_at.desc,id.asc');
  assert.equal(ticketQuery.get('offset'), '10');
  assert.equal(ticketQuery.get('limit'), '2');
});
