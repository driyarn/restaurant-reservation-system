import { api, esc, state, date, localDate, imgUrl, formError, notify, modal, closeModal, submit } from '../core.js';

const audienceAllowed = item => item.audience === 'staff_admin' ? Boolean(state.session) && ['staff','admin'].includes(state.user?.role) : item.audience !== 'customer' || (!state.user && !state.session) || (state.user?.role === 'customer' && Boolean(state.session));
const audienceLabel = audience => audience === 'staff_admin' ? 'Staff and Admin' : audience === 'public' ? 'All guests' : 'Customers and guests';
const icon = name => `<img src="/assets/${name}.svg" alt="">`;
export const visibleAnnouncements = () => (state.promotions || []).filter(p => p.kind === 'announcement' && audienceAllowed(p));
export function announcementBanners() {
 return visibleAnnouncements().map(p =>
  `<aside class="announcement-banner" aria-label="Announcement"><strong>${esc(p.title)}</strong><p>${esc(p.message)}</p></aside>`).join('');
}
export function boostBadge(p, event) {
 if (!p.published || p.archived) return '';
 return (state.promotions || []).filter(b => b.kind === 'boost' && audienceAllowed(b) && b.placement === (event ? 'event' : 'package') && b.target_id === p.id).map(b =>
  `<div class="promotion-badge"><strong>${esc(b.title)}</strong><span>${esc(b.message)}</span></div>`).join('');
}
const statusOf = row => row.status === 'published' ? row.starts_at && new Date(row.starts_at) > new Date() ? 'Scheduled' : row.ends_at && new Date(row.ends_at) <= new Date() ? 'Expired' : 'Live' : row.status === 'draft' ? 'Draft' : 'Archived';
const options = (values, value) => values.map(([key, label]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`).join('');
export async function promotionsView(path) {
 const boosts = path.endsWith('boosts');
 const endpoint = '/settings/' + (boosts ? 'boosts' : 'announcements');
 const rows = await api(endpoint);
 const targets = boosts ? (await Promise.all([api('/packages'), api('/events')])).flatMap((items, i) => items.filter(p => p.published && !p.archived).map(p => ({...p, placement: i ? 'event' : 'package'}))) : [];
 // Editing stays local until the user explicitly saves the reviewed form.
 const encode = value => esc(JSON.stringify(value));
 return `<div id="promotion-settings" data-endpoint="${endpoint}" data-rows="${encode(rows)}" data-targets="${encode(targets)}" class="promotion-settings ${boosts ? 'boost-settings' : ''}">
 ${boosts ? `<div class="section-heading"><div><h2>Promotion Boosting</h2><p>Create targeted offers for restaurant events and services.</p></div><button class="btn btn-primary" data-new-promotion>${icon('22e5a')} Create promotion</button></div><div class="stats-grid">${['Live','Scheduled','Draft','Archived'].map(status => `<article class="stat-card"><span class="eyebrow">${status === 'Live' ? 'Active Promotions' : status}</span><strong>${rows.filter(r => statusOf(r) === status).length}</strong></article>`).join('')}</div>` : ''}
 <div class="promotion-grid"><section class="panel"><div class="panel-body"><h2>${boosts ? 'Create promotion' : 'Create announcement'}</h2><p class="muted small">${boosts ? 'Feature a published package or event.' : 'Publish a banner or member notification.'}</p>
 <form id="promotion-editor"><input type="hidden" name="id"><div data-form-error class="alert alert-danger" role="alert" tabindex="-1" hidden></div>
 <label class="form-label" for="promo-title">Title</label><input id="promo-title" class="form-control mb-3" name="title" maxlength="120" placeholder="${boosts ? 'Promotion' : 'Announcement'} title" required>
 <label class="form-label" for="promo-message">Message</label><textarea id="promo-message" class="form-control mb-3" name="message" maxlength="2000" rows="4" placeholder="Write your ${boosts ? 'promotion' : 'announcement'}…" required></textarea>
 <label class="form-label" for="promo-audience">Audience</label><select id="promo-audience" class="form-select mb-3" name="audience">${options([['public','All guests'],['customer','Customers and guests'],['staff_admin','Staff and Admin']], 'public')}</select>
 ${boosts ? `<label class="form-label" for="promo-target">Package or event</label><select id="promo-target" class="form-select mb-3" name="target_id" required><option value="" disabled selected hidden>Choose published content</option>${targets.map(t => `<option value="${t.id}" data-placement="${t.placement}">${t.placement==='package'?'Package':'Event'} · ${esc(t.title)}</option>`).join('')}</select>` : ''}
 <label class="form-label" for="promo-status">Publication status</label><select id="promo-status" class="form-select mb-3" name="status">${options([['draft','Draft'],['published','Published'],['archived','Archived']], 'draft')}</select>
 <p class="form-text">Optional schedule · Asia/Manila (UTC+08:00)</p><div class="row g-2 mb-3">${[['starts_at','Starts'],['ends_at','Ends']].map(([name,label]) => `<div class="col-sm-6"><label class="form-label" for="promo-${name}">${label}</label><input id="promo-${name}" type="datetime-local" step="900" class="form-control" name="${name}"></div>`).join('')}</div>
 <button class="btn btn-outline-primary" type="button" data-promotion-preview>Preview</button> <button class="btn btn-primary" type="submit">${icon('887a6')} Save ${boosts ? 'promotion' : 'announcement'}</button>
 </form></div></section>
 <section class="panel"><div class="panel-header"><div><h2>${boosts ? 'Promotions' : 'Announcements'}</h2><small class="muted">${rows.length} ${boosts ? 'promotions' : 'announcements'}</small></div><button class="btn btn-outline-primary btn-sm" data-show-archive>View archive</button></div>
 ${boosts ? `<div class="d-flex gap-2 flex-wrap p-3" role="group" aria-label="Promotion status">${['All','Live','Scheduled','Expired','Draft'].map(status => `<button type="button" class="btn btn-sm btn-outline-primary" data-status-filter="${status}" aria-pressed="${status === 'All'}">${status === 'Live' ? 'Active' : status}</button>`).join('')}</div>` : ''}<div class="promotion-list">${rows.length ? rows.map(r => `<article class="promotion-row" data-status="${statusOf(r)}" data-searchable="${esc(r.title+' '+r.message)}" ${r.status === 'archived' ? 'hidden' : ''}>${boosts ? (() => {const target=targets.find(t=>t.id===r.target_id);const image=target?.image_url||target?.packages?.image_url;return image ? `<img class="promotion-thumbnail" src="${imgUrl(image)}" alt="">` : '<span class="promotion-thumbnail" aria-hidden="true"></span>';})() : icon('ed334')}<div><strong>${esc(r.title)}</strong><p class="muted small mb-0">${audienceLabel(r.audience)}${boosts ? ' · '+esc(r.placement) : ''}</p><small class="muted">${r.starts_at ? esc(date(r.starts_at)) : 'Immediate'} — ${r.ends_at ? esc(date(r.ends_at)) : 'No end'}</small></div><span class="status">${statusOf(r)}</span><button class="btn btn-sm btn-outline-primary" data-edit-promotion="${r.id}">Edit</button>${r.status !== 'archived' ? `<button class="btn btn-sm btn-outline-primary" data-archive-promotion="${r.id}">${boosts ? icon('666e5') : ''}Archive</button>` : ''}</article>`).join('') : '<div class="panel-body muted">No saved content yet.</div>'}</div>
 </section></div>${boosts ? '<p class="muted small">Promotion copy does not change checkout prices. Activity metrics are not collected.</p>' : ''}</div>`;
}
export function bindPromotions() {
 const container = document.querySelector('#promotion-settings');
 const rows = JSON.parse(container.dataset.rows); const targets = JSON.parse(container.dataset.targets);
 const form = container.querySelector('form'); const endpoint = container.dataset.endpoint;
 const refresh = () => window.dispatchEvent(new Event('app:refresh'));
 function payload() {
  const values = Object.fromEntries(new FormData(form));
  const {id, ...body} = values;
  body.placement = targets.length || endpoint.endsWith('boosts') ? targets.find(t => t.id === body.target_id)?.placement : 'announcement';
  body.target_id ||= null;
  for (const key of ['starts_at', 'ends_at']) body[key] = body[key] ? body[key]+':00+08:00' : null;
  return {id, body};
 }
 form.onsubmit = event => {event.preventDefault(); submit(form, async () => {
  const {id,body} = payload(); await api(endpoint+(id?'/'+id:''), {method:id?'PUT':'POST',body}); notify('Content saved.'); refresh();
 });};
 container.querySelector('[data-promotion-preview]').onclick = () => {
  if (!form.reportValidity()) return;
  const {body} = payload();
  modal('Preview '+(endpoint.endsWith('boosts') ? 'promotion' : 'announcement'), `<aside class="announcement-banner"><strong>${esc(body.title)}</strong><p>${esc(body.message)}</p></aside><p class="muted">Preview only. ${body.status === 'published' ? 'Saving publishes for the selected schedule.' : 'Saving keeps this content '+esc(body.status)+'.'}</p><button class="btn btn-outline-primary" data-preview-close type="button">Close preview</button>`).querySelector('[data-preview-close]').onclick = closeModal;
 };
 container.querySelectorAll('[data-edit-promotion]').forEach(button => {button.onclick = () => {
  const row = rows.find(r => r.id === button.dataset.editPromotion);
  for (const key of ['id','title','message','audience','status','target_id','starts_at','ends_at']) if (form.elements[key]) form.elements[key].value = key.endsWith('_at') ? localDate(row[key]) : row[key] || '';
  form.querySelector('input[name=title]').focus();
 };});
 container.querySelectorAll('[data-archive-promotion]').forEach(button => {button.onclick = async () => {
  if(button.disabled)return;
  try {await api(endpoint+'/'+button.dataset.archivePromotion, {method:'DELETE',button}); notify('Content archived.'); refresh();} catch(error) {notify(error.message,true);}
 };});
 let archived = false; let statusFilter = 'All';
 const filter = () => {
  const term = document.querySelector('#content-quick-search').value.toLowerCase();
  container.querySelectorAll('[data-searchable]').forEach(row => {row.hidden = (row.dataset.status === 'Archived') !== archived || !row.dataset.searchable.toLowerCase().includes(term) || (statusFilter !== 'All' && row.dataset.status !== statusFilter);});
 };
 container.querySelector('[data-show-archive]').onclick = event => {archived=!archived;event.target.textContent=archived?'View current':'View archive';filter();};
 document.querySelector('#content-quick-search').oninput = filter;
 container.querySelectorAll('[data-status-filter]').forEach(button => {button.onclick = () => {statusFilter=button.dataset.statusFilter;container.querySelectorAll('[data-status-filter]').forEach(b => b.setAttribute('aria-pressed',String(b===button)));filter();};});
 container.querySelector('[data-new-promotion]')?.addEventListener('click', () => {form.reset();form.elements.id.value='';form.elements.title.focus();});
}
