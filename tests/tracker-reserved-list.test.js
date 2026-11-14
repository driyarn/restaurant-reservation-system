import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { state } from '../public/js/core.js';
import { reservationsView, bindReservations, receipt } from '../public/js/views/reservations.js';

for (const role of ['admin', 'staff', 'customer']) {
  test(`${role} can search the displayed booking ID and filter by readable status labels`, async () => {
    const dom = new JSDOM('<main></main>');
    const originalFetch = globalThis.fetch;
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    const booking = { id: '11111111-1111-4111-8111-111111111111', kind: 'table', status: 'confirmed', profiles: { display_name: 'Test Guest' } };
    Object.assign(state, { user: { role }, session: null, client: null, events: [], resources: [] });
    globalThis.fetch = async () => Response.json({ data: [booking] });
    try {
      document.querySelector('main').innerHTML = await reservationsView();
      bindReservations();
      const list = document.querySelector('#bookings-list');
      assert.deepEqual([...list.querySelectorAll('th')].slice(0, 2).map(th => th.textContent),
        ['Booking ID', role === 'customer' ? 'Occasion' : 'Customer']);
      assert.equal(list.querySelector('tbody td:first-child').textContent, booking.id);
      const status = document.querySelector('#booking-status');
      assert.deepEqual([...status.options].slice(1).map(o => [o.textContent, o.value]), [
        ['Pending', 'pending'], ['Confirmed', 'confirmed'], ['Completed', 'completed'], ['Cancelled', 'cancelled']
      ]);
      status.value = 'pending';
      status.dispatchEvent(new window.Event('change'));
      assert.equal(list.querySelector('tbody tr'), null);
      status.value = 'confirmed';
      status.dispatchEvent(new window.Event('change'));
      const search = document.querySelector('#booking-search');
      search.value = booking.id;
      search.dispatchEvent(new window.Event('input'));
      assert.equal(list.querySelector('[data-booking]').dataset.booking, booking.id);
      assert.equal(list.querySelector('tbody td:first-child').textContent, booking.id);
    } finally {
      globalThis.fetch = originalFetch;
      dom.window.close();
    }
  });

  test(`${role} sees capitalized payment methods in reservation details`, async () => {
    const dom = new JSDOM('<dialog id="dialog"></dialog>');
    const originalFetch = globalThis.fetch;
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    document.querySelector('dialog').showModal = function () { this.open = true; };
    Object.assign(state, { user: { role }, session: null, client: null });
    globalThis.fetch = async () => Response.json({ data: {
      id: 'booking', kind: 'table', status: 'completed', total_centavos: 100,
      paid_centavos: 100, payments: ['cash', 'paymongo'].map(method => ({ method, status: 'paid' }))
    } });
    try {
      await receipt('booking');
      assert.deepEqual([...document.querySelectorAll('tbody td:first-child')].map(td => td.textContent), ['Cash', 'PayMongo']);
    } finally {
      globalThis.fetch = originalFetch;
      dom.window.close();
    }
  });
}
