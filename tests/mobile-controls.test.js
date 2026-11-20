import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {enhanceReservationControls,enhanceTicketControls} from '../public/js/mobile-controls.js';

test('mobile reservation controls expose counted status chips and compact search',()=>{
 const dom=new JSDOM('<div class="stats-grid"></div><div class="toolbar"><div class="flex-grow-1"><label for="booking-search">Search reservations</label><input id="booking-search"></div><div><label for="booking-status">Status</label><select id="booking-status"><option value="">Filter</option><option value="confirmed">Confirmed</option></select></div><button id="clear-booking-status">Clear status filter</button></div>');
 state.bookings=[{status:'confirmed'},{status:'confirmed'},{status:'cancelled'}];
 enhanceReservationControls(dom.window.document);
 assert.equal(dom.window.document.querySelector('#booking-search').placeholder,'Search by occasion or booking ID');
 assert.equal(dom.window.document.querySelector('.reservation-stats').classList.contains('reservation-stats'),true);
 assert.deepEqual([...dom.window.document.querySelectorAll('.reservation-status-chip')].map(button=>button.textContent),['All3','Pending0','Confirmed2','Completed0','Cancelled1']);
 const confirmed=dom.window.document.querySelector('[data-booking-status="confirmed"]');confirmed.click();
 assert.equal(dom.window.document.querySelector('#booking-status').value,'confirmed');
 assert.equal(dom.window.document.querySelector('#clear-booking-status').hidden,false);
 dom.window.document.querySelector('#clear-booking-status').click();
});

test('mobile ticket controls move counts into the filter bar and hide statistic cards',()=>{
 const dom=new JSDOM('<div class="stats-grid"></div><div class="tabs" role="group" aria-label="Filter tickets"><button data-ticket-status="" class="active">All</button><button data-ticket-status="valid">Upcoming</button><button data-ticket-status="used">Attended</button><button data-ticket-status="void">Cancelled</button></div>');
 state.tickets=[{status:'valid'},{status:'used'},{status:'void'},{status:'valid'}];
 enhanceTicketControls(dom.window.document);
 assert.equal(dom.window.document.querySelector('.ticket-stats').classList.contains('ticket-stats'),true);
 assert.deepEqual([...dom.window.document.querySelectorAll('[data-ticket-status]')].map(button=>button.textContent),['All4','Upcoming Events2','Events Attended1','Cancelled Tickets1']);
});
