import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { state } from '../public/js/core.js';
import { contentDefaults } from '../public/js/website-content.js';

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
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==', 'base64');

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
  const bytes = png;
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

test('rejects corrupt images with plausible headers before saving a draft', async () => {
  const { http } = setup();
  const route = root + '/images/homeHero?revision=0';
  const corrupt = {
    'image/png': Buffer.concat([png.subarray(0, 33), png.subarray(-12)]),
    'image/jpeg': Buffer.from('ffd8ffe000104a4649460001010000010001ffd9', 'hex'),
    'image/webp': Buffer.from('524946461000000057454250565038200400000000000000', 'hex')
  };
  for (const [type, bytes] of Object.entries(corrupt)) {
    await auth(http.put(route)).set('Content-Type', type).send(bytes).expect(415);
  }
  await auth(http.get(root)).expect(200).expect(res => {
    assert.equal(res.body.data.draft.revision, 0);
    assert.equal(res.body.data.draft.images.homeHero, '/assets/1732c.png');
  });
});

test('accepts fully decoded JPEG and WebP and rejects excessive image dimensions and pixels', async () => {
  const { http } = setup();
  let revision = 0;
  for (const format of ['jpeg', 'webp']) {
    const bytes = await sharp(png).toFormat(format).toBuffer();
    await auth(http.put(root + '/images/homeHero?revision=' + revision))
      .set('Content-Type', 'image/' + format).send(bytes).expect(200);
    revision++;
  }
  for (const [width, height] of [[8193, 1], [4097, 4097]]) {
    const bytes = await sharp({ create: { width, height, channels: 3, background: 'red' } }).png().toBuffer();
    await auth(http.put(root + '/images/homeHero?revision=' + revision))
      .set('Content-Type', 'image/png').send(bytes).expect(415);
  }
  await auth(http.get(root)).expect(200).expect(res => {
    assert.equal(res.body.data.draft.revision, revision);
  });
});

test('customer navigation and app refresh load current published text and image IDs', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="notifications"></div><dialog id="dialog"></dialog>', { url: 'https://example.com/#/' });
  const { window } = dom;
  const { document } = window;
  const previousGlobals = Object.fromEntries(['window', 'document', 'location', 'history', 'fetch'].map(key => [key, globalThis[key]]));
  const previousContent = state.content;
  Object.assign(globalThis, { window, document, location: window.location, history: window.history });
  window.scrollTo = () => {};
  document.querySelector('dialog').close = () => {};
  const media = revision => '/api/content/media/brandLogo/81000000-0000-4000-8000-00000000000' + revision;
  let revision = 1;
  let fail = false;
  globalThis.fetch = async url => {
    if (url === '/api/content/promotions') return Response.json({ data: [] });
    if (url === '/api/content') {
      if (fail) return Response.json({ error: { message: 'Transient error' } }, { status: 503 });
      return Response.json({ data: { revision, text: { ...contentDefaults.text, restaurantName: 'Restaurant ' + revision },
        images: { ...contentDefaults.images, brandLogo: media(revision) } } });
    }
    return Response.json({ data: {} });
  };
  const check = async (selector, expected) => {
    for (let count = 0; count < 30; count++) {
      if (document.querySelector(selector) && document.querySelector('.public-logo img')?.alt === 'Restaurant ' + expected) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(document.querySelector(selector));
    const logo = document.querySelector('.public-logo img');
    assert.equal(logo.alt, 'Restaurant ' + expected);
    assert.equal(logo.getAttribute('src'), media(expected));
  };
  try {
    await import('../public/js/app.js?content-refresh');
    await check('.public-home', 1);
    revision = 2;
    window.location.hash = '/about';
    await check('.about-page', 2);
    fail = true;
    window.location.hash = '/contact';
    await check('.contact-page', 2);
    fail = false;
    revision = 3;
    window.dispatchEvent(new window.Event('app:refresh'));
    await check('.contact-page', 3);
  } finally {
    dom.window.close();
    state.content = previousContent;
    Object.assign(globalThis, previousGlobals);
  }
});
