import {state,esc} from './core.js';

function savedKind() {
  if (state.bookingKind === undefined) {
    try {
      const value = window.sessionStorage.getItem('bookingKind');
      state.bookingKind = ['table','package','event'].includes(value) ? value : '';
    } catch { state.bookingKind = ''; }
  }
  return state.bookingKind;
}

export const bookingKindQuery = () => savedKind()
  ? '?kind=' + encodeURIComponent(savedKind()) : '';

export function kindFilter() {
  savedKind();
  const options = [
    ['','All kinds'], ['table','Table'],
    ['package','Private package'], ['event','Scheduled event']
  ].map(([value,label]) => `<option value="${value}" ${
    state.bookingKind === value ? 'selected' : ''
  }>${esc(label)}</option>`).join('');
  return '<div><label for="booking-kind">Reservation kind</label>' +
    '<select class="form-select" id="booking-kind">' + options + '</select></div>';
}

export function bindKindFilter() {
  document.querySelector('#booking-kind')?.addEventListener('change', event => {
    state.bookingKind = event.target.value;
    try { window.sessionStorage.setItem('bookingKind', state.bookingKind); }
    catch { /* Filtering still works when browser storage is unavailable. */ }
    window.dispatchEvent(new window.Event('app:refresh'));
  });
}
