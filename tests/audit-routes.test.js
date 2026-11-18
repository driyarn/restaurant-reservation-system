import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const activities = [
  { id: 'super-log', actor_id: 'super_admin', actor_name: 'Super Operator', actor_role: 'super_admin', module: 'bookings', action: 'confirm', entity_type: 'bookings', entity_id: 'booking-3', result: 'success', created_at: '2026-11-10T12:00:00Z' },
  { id: 'other-super-log', actor_id: 'other-super', actor_name: 'Other Super Operator', actor_role: 'super_admin', module: 'bookings', action: 'confirm', entity_type: 'bookings', entity_id: 'booking-4', result: 'success', created_at: '2026-11-10T11:00:00Z' },
  { id: 'staff-log', actor_id: 'staff-user', actor_name: '=Example Staff', actor_role: 'staff', module: 'bookings', action: 'confirm', entity_type: 'bookings', entity_id: 'booking-1', result: 'success', created_at: '2026-11-10T10:00:00Z' },
  { id: 'admin-log', actor_id: 'admin-user', actor_name: 'Example Admin', actor_role: 'admin', module: 'bookings', action: 'confirm', entity_type: 'bookings', entity_id: 'booking-2', result: 'success', created_at: '2026-11-10T09:00:00Z' }
];

function createTestApp() {
  const calls = [];
  const app = createApp({
    config: loadConfig({}),
    clients: { forToken: role => ({
      auth: { getUser: async () => ({ data: { user: { id: role } } }) },
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: { role, active: true } }; }
        };
      },
      async rpc(name, args) {
        calls.push([name, args.p_action, args.p_payload]);
        const { role: filter, module, q, limit, offset } = args.p_payload;
        const rows = activities.filter(row => (['staff', 'admin'].includes(row.actor_role) || role === 'super_admin')
          && (!filter || row.actor_role === filter) && (!module || row.module === module)
          && (!q || row.action.includes(q)));
        return { data: { rows: rows.slice(offset, offset + limit), total: rows.length, counts: {} } };
      }
    }) }
  });
  return { app, calls };
}

test('audit list and export use the same scoped read and filters', async () => {
  const { app, calls } = createTestApp();
  const query = '?module=bookings&q=confirm';
  for (const [role, expected] of [['admin', ['staff-log', 'admin-log']], ['super_admin', ['super-log', 'other-super-log', 'staff-log', 'admin-log']]]) {
    const list = await request(app).get('/api/audit' + query).set('Authorization', 'Bearer ' + role).expect(200);
    const file = await request(app).get('/api/audit/export' + query).set('Authorization', 'Bearer ' + role).expect(200);
    assert.deepEqual(list.body.data.rows.map(row => row.id), expected);
    assert.deepEqual(file.text.trimEnd().split('\r\n').slice(1).map(line => line.split(',')[0]), expected.map(id => '"' + id + '"'));
    assert.ok(file.text.includes('"\'=Example Staff"'));
    assert.match(file.headers['content-type'], /^text\/csv/);
    assert.equal(file.headers['cache-control'], 'private, no-store');
  }
  assert.equal(calls.length, 4);
  for (const [name, action, filters] of calls) {
    assert.equal(name, 'app_read');
    assert.equal(action, 'audit');
    assert.equal(filters.q, 'confirm');
    assert.equal(filters.module, 'bookings');
  }
});

test('audit endpoints reject Staff and Customer and allow the Admin activity filter', async () => {
  const { app, calls } = createTestApp();
  for (const route of ['/api/audit', '/api/audit/export']) {
    await request(app).get(route).expect(401);
    for (const role of ['staff', 'customer']) {
      await request(app).get(route).set('Authorization', 'Bearer ' + role).expect(403);
    }
    await request(app).get(route + '?role=customer').set('Authorization', 'Bearer admin').expect(400);
  }
  assert.deepEqual(calls, []);
  const list = await request(app).get('/api/audit?role=admin').set('Authorization', 'Bearer admin').expect(200);
  const file = await request(app).get('/api/audit/export?role=admin').set('Authorization', 'Bearer admin').expect(200);
  assert.deepEqual(list.body.data.rows.map(row => row.id), ['admin-log']);
  assert.deepEqual(file.text.trimEnd().split('\r\n').slice(1).map(line => line.split(',')[0]), ['"admin-log"']);
});

test('Super Admin can filter its own role in list and CSV while Admin cannot see Super Admin activity', async () => {
  const { app } = createTestApp();
  for (const [role, expected] of [['super_admin', ['super-log', 'other-super-log']], ['admin', []]]) {
    const query = '?role=super_admin&module=bookings&q=confirm';
    const list = await request(app).get('/api/audit' + query).set('Authorization', 'Bearer ' + role).expect(200);
    const file = await request(app).get('/api/audit/export' + query).set('Authorization', 'Bearer ' + role).expect(200);
    assert.deepEqual(list.body.data.rows.map(row => row.id), expected);
    assert.deepEqual(file.text.trimEnd().split('\r\n').slice(1).map(line => line.split(',')[0]), expected.map(id => '"' + id + '"'));
  }
});
