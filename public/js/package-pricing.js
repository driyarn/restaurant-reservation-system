import {money} from './core.js';
export {bookingKindQuery,kindFilter,bindKindFilter} from './booking-kind-filter.js';
export {nextManilaDay} from './manila-calendar.js';
export const flatPackage=p=>p?.pricing_model==='flat';
export const packagePrice=p=>flatPackage(p)?p.full_price_centavos:p?.unit_price_centavos;
export const packageGuests=p=>flatPackage(p)?`${p.included_guests} included guests`:`${p?.min_guests}–${p?.max_guests} guests`;
export const packagePriceLabel=p=>`${money(packagePrice(p))} ${flatPackage(p)?'full package':'per guest'}`;
