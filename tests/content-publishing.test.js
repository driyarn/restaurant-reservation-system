import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function setup() {
  let active = true;
  let draft = { text: {}, images: {}, revision: 0 };
  let published = { ...draft };
  const objects = new Map();
  const admin = {
    from() {
      return { select() { return this; }, eq() { return this; }, async single() {
        return { data: {
          draft_text: draft.text, draft_images: draft.images, draft_revision: draft.revision,
          published_text: published.text, published_images: published.images, published_revision: published.revision
        } };
      } };
    },
    storage: { from() { return {
      async upload(path, bytes, { contentType }) {
        objects.set(path, new Blob([bytes], { type: contentType }));
        return { data: {} };
      },
      async download(path) { return { data: objects.get(path) }; },
      async remove(paths) { paths.forEach(path => objects.delete(path)); return { data: {} }; }
    }; } },
    async rpc(name, { p_action: action, p_revision: revision, p_text: text, p_images: images }) {
      assert.equal(name, 'change_website_content');
      if (revision !== draft.revision) return { error: { message: 'CONFLICT: Draft changed' } };
      if (action === 'publish') published = { ...draft };
      else draft = { revision: revision + 1, text: { ...draft.text, ...text }, images: { ...draft.images, ...images } };
      return this.from().single();
    }
  };
  const app = createApp({ config: loadConfig({}), clients: { admin, forToken: role => ({
    auth: { getUser: async () => ({ data: { user: { id: role } } }) },
    from() { return { select() { return this; }, eq() { return this; }, async maybeSingle() {
      return { data: { id: role, role, active } };
    } }; }
  }) } });
  return { http: request(app), disable: () => { active = false; } };
}

const root = '/api/settings/content';
const auth = req => req.set('Authorization', 'Bearer super_admin');

test('uses shipped content when the database is unconfigured', async () => {
  const http = request(createApp({ config: loadConfig({}), clients: null }));
  const { body } = await http.get('/api/content').expect(200);
  assert.equal(body.data.revision, 0);
  assert.equal(body.data.text.restaurantName, 'Krusty Krab');
  assert.equal(body.data.images.homeHero, '/assets/1732c.png');
  await http.get('/api/content/media/homeHero/81000000-0000-4000-8000-000000000002').expect(404);
});

test('ships the current public defaults and publishes the exact preview revision', async () => {
  const { http } = setup();
  const before = await http.get('/api/content').expect(200);
  assert.equal(before.body.data.text.restaurantName, 'Krusty Krab');
  const draft = await auth(http.put(root + '/draft')).send({ revision: 0, text: { restaurantName: 'New name' } }).expect(200);
  assert.equal(draft.body.data.draft.text.restaurantName, 'New name');
  await http.get('/api/content').expect(200).expect(res => assert.equal(res.body.data.text.restaurantName, 'Krusty Krab'));
  await auth(http.post(root + '/publish')).send({ revision: 0 }).expect(409);
  await auth(http.post(root + '/publish')).send({ revision: draft.body.data.draft.revision }).expect(200);
  await http.get('/api/content').expect(200).expect(res => assert.equal(res.body.data.text.restaurantName, 'New name'));
});

test('rejects non-Super Admins and disabled users and validates the slot allowlist', async () => {
  const { http, disable } = setup();
  await http.get(root).expect(401);
  await http.get(root).set('Authorization', 'Bearer admin').expect(403);
  await auth(http.put(root + '/draft')).send({ revision: 0, text: { custom: 'Injected' } }).expect(400);
  await auth(http.put(root + '/draft')).send({ revision: 0, text: { restaurantName: 'x'.repeat(71) } }).expect(400);
  await auth(http.put(root + '/draft')).send({ revision: 0, text: { contactEmail: 'wrong@example.com?bcc=other@example.com' } }).expect(400);
  disable();
  await auth(http.get(root)).expect(403);
  await auth(http.post(root + '/publish')).send({ revision: 0 }).expect(403);
});

test('validates image uploads and keeps uploaded bytes private until publication', async () => {
  const { http } = setup();
  const route = root + '/images/homeHero?revision=0';
  await auth(http.put(route)).set('Content-Type', 'image/svg+xml').send('<svg/>').expect(415);
  await auth(http.put(route)).set('Content-Type', 'image/png').send(Buffer.from('not a PNG')).expect(415);
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a85kAAAAASUVORK5CYII=', 'base64');
  await auth(http.put(route)).set('Content-Type', 'image/png').send(bytes.subarray(0, 24)).expect(415);
  await auth(http.put(route)).set('Content-Type', 'image/png').send(Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
  const result = await auth(http.put(route)).set('Content-Type', 'image/png').send(bytes).expect(200);
  const draftUrl = result.body.data.draft.images.homeHero;
  const publicUrl = draftUrl.replace('/settings/content/', '/content/');
  await http.get(publicUrl).expect(404);
  await http.get(draftUrl).expect(401);
  await auth(http.get(draftUrl)).expect(200).expect('Content-Type', 'image/png').expect(res => assert.deepEqual(res.body, bytes));
  await auth(http.post(root + '/publish')).send({ revision: result.body.data.draft.revision }).expect(200);
  await http.get(publicUrl).expect(200).expect('Content-Type', 'image/png');
});
