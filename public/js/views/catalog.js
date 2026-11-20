import {flatPackage,packagePrice,packageGuests,packagePriceLabel} from '../package-pricing.js';
import {boostBadge} from './promotions.js';
import {state,esc,money,date,title,imgUrl,empty,modal,closeModal,field,formFooter,submit,api,catalog,notify,requireLogin,operational,contentImage,contentText} from '../core.js';
import {contentDefaults} from '../website-content.js';
import {bookingForm} from './reservations.js';

const packageImageSlots = ['seasonTasting', 'chefsTable', 'privateCelebration'];

export async function availableUpcomingEvents(){
  const availability=await api('/availability');
  const availableIds=new Set((availability.events||[]).filter(e=>Number(e.available_guests)>0).map(e=>e.event_id));
  const now=Date.now();
  return state.events.filter(e=>e.published&&!e.archived&&new Date(e.starts_at).getTime()>now&&new Date(e.ends_at).getTime()>now&&availableIds.has(e.id))
    .sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
}

export function upcomingEventCards(events,{limit=events.length}={}){
  if(!events.length)return empty('No upcoming events','Our next events are being prepared. Check back soon.');
  return events.slice(0,limit).map(e=>offerCard(e,{event:true})).join('')+(events.length<3?comingSoonCard():'');
}

export function packageImage(pkg, fallback = pkg?.image_url) {
  if (pkg?.image_url?.startsWith('/api/package-images/')) return imgUrl(pkg.image_url);
  const slot = packageImageSlots.find(key => contentDefaults.images[key] === pkg?.image_url);
  return slot && state.content?.images?.[slot] !== contentDefaults.images[slot] && state.content?.images?.[slot]
    ? contentImage(slot) : fallback ? imgUrl(fallback) : '';
}

export function offerCard(p,{event=false,pos=false}={}){const pkg=event?(p.packages||state.packages.find(x=>x.id===p.package_id)||{}):p;return `<article class="offer-card">${packageImage(pkg)?`<img class="offer-image" src="${packageImage(pkg)}" alt="${esc(title(p))}" loading="lazy">`:''}<div class="offer-body">${!pos ? boostBadge(p,event) : ''}${event?`<span class="eyebrow">${esc(date(p.starts_at))}</span>`:''}<h3>${esc(title(p))}</h3><p>${esc(pkg.description||'A thoughtful experience for your next occasion.')}</p><div class="offer-meta">${event?esc(p.venue||'Venue to be confirmed'):`${esc(packageGuests(p))} · ${esc(p.duration_minutes)} minutes`}</div>${!event?`<ul class="inclusions">${(p.inclusions||[]).slice(0,3).map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`:''}<div class="offer-bottom"><div class="price">${money(event?(p.admission_price_centavos??pkg.unit_price_centavos):packagePrice(pkg))}<small>${!event&&flatPackage(pkg)?'full package':'per guest'}</small></div><button class="btn btn-primary" data-${event?'event':'package'}="${esc(p.id)}">${pos?'Select package':event?'View & book':'View package'}</button></div></div></article>`;}
export function eventHero(e){if(!e)return '';const pkg=e.packages||state.packages.find(p=>p.id===e.package_id)||{};return `<section class="hero-panel mb-4">${packageImage(pkg)?`<img src="${packageImage(pkg)}" alt="">`:''}<div class="hero-content"><span class="eyebrow">Featured experience</span><h2>${esc(e.title)}</h2><p>${esc(pkg.description)}</p><p>${esc(date(e.starts_at))} · ${esc(e.venue)}</p><button class="btn btn-gold" data-event="${esc(e.id)}">Reserve a spot → ${money(e.admission_price_centavos??pkg.unit_price_centavos)}</button></div></section>`;}
export function packagesView(){const packages=state.packages.filter(p=>p.published&&!p.archived);return `<div class="section-heading"><div><h2>Packages</h2><p>${contentText('packagesIntro')}</p></div></div>${packages.length?`<span class="eyebrow">Discover your occasion</span><div class="featured-grid">${packages.slice(0,2).map((p,i)=>`<article class="hero-panel">${p.image_url?`<img src="${packageImage(p, /chef|signature/i.test(p.title)?'/assets/dd7c0.png':/season/i.test(p.title)?'/assets/d609a.png':p.image_url)}" alt="">`:''}<div class="hero-content"><span class="eyebrow">${i?'Private celebration':'Signature experience'}</span><h2>${esc(p.title)}</h2><p>${esc(p.description)}</p><button class="btn btn-outline-primary" data-package="${esc(p.id)}">${esc(packagePriceLabel(p))}</button></div></article>`).join('')}</div><div class="cards-grid">${packages.map(p=>offerCard(p)).join('')}</div>`:empty('Our next experiences are being prepared','Published dining packages will appear here.')}<div class="help-card"><div><h3>${contentText('packagesHelpTitle')}</h3><p>${contentText('packagesHelp')}</p></div><a class="btn btn-gold" href="#/contact">Reservation assistance</a></div>`;}
export function bindOffers(container=document){container.querySelectorAll('[data-package]').forEach(b=>b.onclick=()=>packageDetail(b.dataset.package));container.querySelectorAll('[data-event]').forEach(b=>b.onclick=()=>eventDetail(b.dataset.event));}
function packageDetail(id){const p=state.packages.find(x=>x.id===id);if(!p)return;const d=modal(p.title,`${p.image_url?`<img class="offer-image rounded mb-3" src="${packageImage(p)}" alt="${esc(p.title)}">`:''}<p>${esc(p.description)}</p><p>${esc(packageGuests(p))} · ${esc(p.duration_minutes)} minutes</p><ul class="inclusions">${(p.inclusions||[]).map(i=>`<li>${esc(i)}</li>`).join('')}</ul><div class="offer-bottom"><span class="price">${money(packagePrice(p))}<small>${flatPackage(p)?`${esc(p.included_guests)} included guests · ${money(p.extra_guest_price_centavos)} per additional guest`:'per guest · final total confirmed when booked'}</small></span><button class="btn btn-primary" id="reserve-package">Book this package</button></div>`);d.querySelector('#reserve-package').onclick=()=>{closeModal();if(requireLogin())bookingForm({kind:'package',package_id:p.id});};}
function eventDetail(id){const e=state.events.find(x=>x.id===id);if(!e)return;const pkg=e.packages||state.packages.find(p=>p.id===e.package_id)||{};const d=modal(e.title,`${packageImage(pkg)?`<img class="offer-image rounded mb-3" src="${packageImage(pkg)}" alt="">`:''}<p>${esc(pkg.description)}</p><p><strong>${esc(date(e.starts_at))}</strong><br>${esc(e.venue)} · Capacity ${esc(e.capacity)} guests</p><p class="price">${money(e.admission_price_centavos??pkg.unit_price_centavos)}<small>per guest</small></p><p class="policy">Paid event registrations hold availability for 30 minutes. Tickets become available after full payment. Final availability is checked when you reserve.</p><button class="btn btn-primary" id="reserve-event">Reserve a spot</button>`);d.querySelector('#reserve-event').onclick=()=>{closeModal();if(requireLogin())bookingForm({kind:'event',event_id:e.id});};}

export function comingSoonCard(){return `<article class="offer-card coming-soon-card"><img src="${contentImage('eventsComingSoon')}" alt="" loading="lazy"><p>${contentText('eventsComingSoon')}</p></article>`;}
