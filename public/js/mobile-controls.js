import {state} from './core.js';

const statusLabels=[['','All'],['pending','Pending'],['confirmed','Confirmed'],['completed','Completed'],['cancelled','Cancelled']];

export function enhanceReservationControls(document){
 const search=document.querySelector('#booking-search');
 const select=document.querySelector('#booking-status');
 if(!search||!select)return;
 search.placeholder='Search by occasion or booking ID';
 const toolbar=search.closest('.toolbar');
 search.closest('.flex-grow-1')?.classList.add('reservation-search');
 toolbar?.previousElementSibling?.classList.contains('stats-grid')&&toolbar.previousElementSibling.classList.add('reservation-stats');
 let filterButton=document.querySelector('.reservation-filter-button');
 if(!filterButton){
  filterButton=document.createElement('button');
  filterButton.type='button';filterButton.className='reservation-filter-button';filterButton.setAttribute('aria-label','Show reservation filters');filterButton.textContent='☰';
  search.insertAdjacentElement('afterend',filterButton);
  filterButton.addEventListener('click',()=>document.querySelector('#booking-status')?.closest('div')?.classList.toggle('is-open'));
 }
 select.closest('div')?.classList.add('reservation-filter-select');
 let chips=document.querySelector('.reservation-status-chips');
 if(!chips){
  chips=document.createElement('div');chips.className='reservation-status-chips';chips.setAttribute('role','group');chips.setAttribute('aria-label','Reservation status');
  select.closest('div')?.insertAdjacentElement('beforebegin',chips);
 }
 if(!chips.dataset.bound){
  const rows=Array.isArray(state.bookings)?state.bookings:[];
  const counts=Object.fromEntries(statusLabels.map(([value])=>[value,value?rows.filter(row=>row.status===value).length:rows.length]));
  chips.innerHTML=statusLabels.map(([value,label])=>`<button type="button" class="reservation-status-chip${!value?' active':''}" data-booking-status="${value}">${label}<span>${counts[value]}</span></button>`).join('');
  chips.querySelectorAll('[data-booking-status]').forEach(button=>button.addEventListener('click',()=>{select.value=button.dataset.bookingStatus;const EventCtor=document.defaultView?.Event||Event;select.dispatchEvent(new EventCtor('change',{bubbles:true}));}));
  chips.dataset.bound='true';
 }
 const clear=document.querySelector('#clear-booking-status');
 const sync=()=>{chips.querySelectorAll('[data-booking-status]').forEach(button=>button.classList.toggle('active',button.dataset.bookingStatus===select.value));if(clear)clear.hidden=!select.value;};
 if(!select.dataset.mobileControlsBound){select.addEventListener('change',sync);select.dataset.mobileControlsBound='true';}
 sync();
}

export function enhanceTicketControls(document){
 const tabs=document.querySelector('.tabs[aria-label="Filter tickets"]');
 if(!tabs)return;
 tabs.classList.add('ticket-filter-tabs');
 const tickets=Array.isArray(state.tickets)?state.tickets:[];
 const counts={'':tickets.length,valid:tickets.filter(ticket=>ticket.status==='valid').length,used:tickets.filter(ticket=>ticket.status==='used').length,void:tickets.filter(ticket=>ticket.status==='void').length};
 tabs.querySelectorAll('[data-ticket-status]').forEach(button=>{if(button.dataset.mobileControlsBound)return;const label={"":'All',valid:'Upcoming Events',used:'Events Attended',void:'Cancelled Tickets'}[button.dataset.ticketStatus]||button.textContent.trim();button.textContent='';button.append(label);const count=document.createElement('span');count.className='ticket-count';count.textContent=counts[button.dataset.ticketStatus]??0;button.append(count);button.dataset.mobileControlsBound='true';});
 tabs.previousElementSibling?.classList.contains('stats-grid')&&tabs.previousElementSibling.classList.add('ticket-stats');
}

export function installMobileControls(document){
 const apply=()=>{enhanceReservationControls(document);enhanceTicketControls(document);};
 apply();
 const Observer=document.defaultView?.MutationObserver||globalThis.MutationObserver;
 if(Observer) new Observer(apply).observe(document.body,{childList:true,subtree:true});
}
