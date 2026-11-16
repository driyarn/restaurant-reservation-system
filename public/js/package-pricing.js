import {state,money,esc} from './core.js';
export const flatPackage=p=>p?.pricing_model==='flat';
export const packagePrice=p=>flatPackage(p)?p.full_price_centavos:p?.unit_price_centavos;
export const packageGuests=p=>flatPackage(p)?`${p.included_guests} included guests`:`${p?.min_guests}–${p?.max_guests} guests`;
export const packagePriceLabel=p=>`${money(packagePrice(p))} ${flatPackage(p)?'full package':'per guest'}`;
function savedKind(){if(state.bookingKind===undefined){try{const value=window.sessionStorage.getItem('bookingKind');state.bookingKind=['table','package','event'].includes(value)?value:'';}catch{state.bookingKind='';}}return state.bookingKind;}
export const bookingKindQuery=()=>savedKind()?'?kind='+encodeURIComponent(savedKind()):'';
export function kindFilter(){savedKind();return `<div><label for="booking-kind">Reservation kind</label><select class="form-select" id="booking-kind">${[['','All kinds'],['table','Table'],['package','Private package'],['event','Scheduled event']].map(([value,label])=>`<option value="${value}" ${state.bookingKind===value?'selected':''}>${esc(label)}</option>`).join('')}</select></div>`;}
export function bindKindFilter(){document.querySelector('#booking-kind')?.addEventListener('change',e=>{state.bookingKind=e.target.value;try{window.sessionStorage.setItem('bookingKind',state.bookingKind);}catch{}window.dispatchEvent(new window.Event('app:refresh'));});}
export const nextManilaDay=()=>new Date(Date.now()+8*3600000+86400000).toISOString().slice(0,10);
