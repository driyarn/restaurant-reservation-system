import {promotionsView, bindPromotions} from './promotions.js';
import { api, buttonBusy, closeModal, date, esc, formError, formFooter, modal, notify, state, submit } from '../core.js';
import { imageSlots, textGroups } from '../website-content.js';

const endpoint = '/settings/content';
const icon = file => `<img src="/assets/${file}.svg" alt="">`;
const allImages = Object.entries(imageSlots);
const privateMedia = '/api/settings/content/media/';
const titles = {
  '/settings/general': ['General Details', 'Edit customer-facing business information'],
  '/settings/images': ['Image Details', 'Manage customer-facing imagery'],
  '/settings/announcements': ['Announcements', 'Publish banners and customer notifications'],
  '/settings/boosts': ['Boosting', 'Feature published packages and events']
};
export const settingsTitle = path => titles[path]?.[0];
export const settingsSubtitle = path => titles[path]?.[1];
export const settingsHeader = () => '<input type="search" id="content-quick-search" class="form-control" aria-label="Search this settings page" placeholder="Quick search…">';

export function settingsNavigation(path) {
  const active = Boolean(settingsTitle(path));
  return `<details class="settings-nav" ${active ? 'open' : ''}>
    <summary class="${active ? 'active' : ''}">${icon('ca53e')} System Settings <span class="ms-auto">${icon('2e2b7')}</span></summary>
    <div>${Object.entries(titles).map(([url, [label]]) =>
      `<a href="#${url}" ${path === url ? 'class="selected" aria-current="page"' : ''}>${label}</a>`).join('')}</div>
  </details>`;
}

function textPanel(label, slots, snapshot) {
  return `<section class="panel"><div class="panel-body">
    <h2>${esc(label)}</h2>
    <div class="row g-3">${Object.entries(slots).map(([key, slot]) => {
      const value = esc(snapshot.text[key]);
      const attrs = `class="form-control" id="content-${key}" name="${key}" maxlength="${slot.max}" required`;
      const field = slot.multiline
        ? `<textarea ${attrs} rows="3">${value}</textarea>`
        : `<input ${attrs} type="${slot.type || 'text'}" value="${value}">`;
      const fullWidth = slot.multiline || key === 'homeKicker';
      return `<div class="${fullWidth ? 'col-12' : 'col-md-6'}" data-searchable="${esc(label + ' ' + slot.label)}">
        <label class="form-label" for="content-${key}">${esc(slot.label)}</label>${field}
      </div>`;
    }).join('')}</div>
  </div></section>`;
}

function reviewControls(buttons, copy = 'Review draft changes before they go live.') {
  return `<div class="settings-controls">
    <div><strong>Website content controls</strong><p>${esc(copy)}</p></div>
    <div class="d-flex flex-wrap gap-2">${buttons}</div>
  </div>`;
}

function checklist(editor) {
  return `<aside class="panel settings-checklist"><div class="panel-body">
    <h2>Publishing checklist</h2>
    ${['Contact details verified', 'Opening hours current', 'Telephone details verified', 'Page copy reviewed', 'Images reviewed'].map(label =>
      `<label class="form-check"><input type="checkbox" class="form-check-input"> ${esc(label)}</label>`).join('')}
    <div class="settings-published"><span class="eyebrow">Last published</span>
      <strong>${editor.publishedAt ? esc(date(editor.publishedAt)) : 'Using shipped defaults'}</strong>
      ${editor.publisherName ? `<div class="muted small">by ${esc(editor.publisherName)}</div>` : ''}
    </div>
  </div></aside>`;
}

const errorRegion = '<div data-form-error class="alert alert-danger" tabindex="-1" role="alert" hidden></div>';
const publishButton = `<button type="button" class="btn btn-primary" data-publish>${icon('bc84b')} Publish changes</button>`;
const previewButton = '<button type="button" class="btn btn-outline-primary" data-preview>Preview</button>';

function generalView(editor) {
  const panels = Object.entries(textGroups).map(([label, slots]) => textPanel(label, slots, editor.draft));
  return `<form id="content-editor">${reviewControls(previewButton + publishButton, 'Preview saves a draft for review before changes go live.')}
    ${errorRegion}
    <fieldset>
      <div class="settings-general"><div>${panels.slice(0, 2).join('')}</div>${checklist(editor)}</div>
      <div class="settings-general"><div>${panels.slice(2).join('')}</div></div>
    </fieldset>
  </form>`;
}

function imageUrl(editor, key) {
  const draft = editor.draft.images[key];
  const published = editor.published.images[key];
  return draft.replace(privateMedia, '/api/content/media/') === published ? published : draft;
}

function imageTag(editor, key, cls = '') {
  const url = imageUrl(editor, key);
  const source = url.startsWith(privateMedia)
    ? `data-private-media="${esc(url)}" src="${esc(imageSlots[key].value)}"`
    : `src="${esc(url)}"`;
  return `<img class="${cls}" ${source} alt="${esc(imageSlots[key].label)}">`;
}

function imageView(editor) {
  const cards = allImages.map(([key, slot]) => `<article class="offer-card" data-searchable="${esc(slot.group + ' ' + slot.label)}">
    <div class="settings-image settings-image-${key}">
      ${imageTag(editor, key, 'offer-image')}
      <span class="badge rounded-pill ${imageUrl(editor, key).startsWith(privateMedia) ? 'text-bg-warning' : 'text-bg-primary'}">
        ${imageUrl(editor, key).startsWith(privateMedia) ? 'Draft' : 'Live'}
      </span>
    </div>
    <div class="offer-body"><h3>${esc(slot.label)}</h3><p>${esc(slot.group)}</p>
      <button class="btn btn-outline-primary btn-sm mt-auto" type="button" data-upload="${key}">${icon('0c920')} Replace image</button>
    </div>
  </article>`);
  return `<div class="section-heading"><div><h2>Visual asset library</h2>
    <p>Replace images used throughout the customer experience.</p></div>
    <button class="btn btn-primary btn-sm" type="button" data-upload>${icon('887a6')} Upload image</button>
  </div>
  ${editor.draft.revision !== editor.published.revision ? reviewControls(previewButton + publishButton) : ''}
  <div class="cards-grid settings-assets">${cards.slice(0, 3).join('')}</div>
  <details class="settings-additional-assets"><summary>More image placements</summary>
    <div class="cards-grid settings-assets">${cards.slice(3).join('')}</div>
  </details>`;
}

export async function settingsView(path) {
  if (['/settings/announcements','/settings/boosts'].includes(path)) return promotionsView(path);
  const editor = await api(endpoint);
  return `<div id="website-settings" data-revision="${editor.draft.revision}">
    ${path === '/settings/images' ? imageView(editor) : generalView(editor)}
  </div>`;
}

async function loadPrivateImages(container) {
  return Promise.all([...container.querySelectorAll('[data-private-media]')].map(async img => {
    let url;
    try {
      const blob = await api(img.dataset.privateMedia.slice(4), { blob: true });
      if (!img.isConnected) return false;
      url = URL.createObjectURL(blob);
      img.src = url;
      await img.decode();
      return true;
    } catch {
      if (img.isConnected) {
        img.removeAttribute('src');
        img.alt += ' preview unavailable';
      }
      return false;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }));
}

function showPreview(editor, publish) {
  const summary = Object.entries(textGroups).map(([group, slots]) => `<section>
    <h3>${esc(group)}</h3><dl>${Object.entries(slots).map(([key, slot]) =>
      `<dt>${esc(slot.label)}</dt><dd>${esc(key === 'restaurantName' ? editor.draft.text[key] :
        editor.draft.text[key].replaceAll('{restaurantName}', () => editor.draft.text.restaurantName))}</dd>`).join('')}</dl>
  </section>`).join('');
  const dialog = modal('Preview website content', `<p class="muted">Draft revision ${editor.draft.revision}. Review the text and images that will go live.</p>
    <form class="settings-preview">
      <details open><summary>Website copy</summary><div class="settings-preview-copy">${summary}</div></details>
      <details open><summary>Website imagery</summary>
        <div class="cards-grid">${allImages.map(([key, slot]) =>
          `<figure>${imageTag(editor, key, 'offer-image')}<figcaption>${esc(slot.label)}</figcaption></figure>`).join('')}</div>
      </details>
      ${editor.draft.revision === editor.published.revision ? '<p class="muted mt-3 mb-0">This revision is already live.</p>' : formFooter('Publish this revision')}
    </form>`, { wide: true });
  const form = dialog.querySelector('form');
  const button = form.querySelector('[type="submit"]');
  if (button) { button.disabled = true; button.setAttribute('aria-busy','true'); }
  loadPrivateImages(dialog).then(results => {
    if (!button?.isConnected || !dialog.open) return;
    button.removeAttribute('aria-busy');
    if (results.every(Boolean)) button.disabled = false;
    else formError(form, new Error('A draft image could not be previewed. Reload settings and try again.'));
  });
  form.onsubmit = event => {
    event.preventDefault();
    submit(event.target, () => publish(editor.draft.revision));
  };
}

export function bindSettings() {
  if (document.querySelector('#promotion-settings')) return bindPromotions();
  const container = document.querySelector('#website-settings');
  const form = container.querySelector('#content-editor');
  let busy = false;
  loadPrivateImages(container);
  if (form) form.onsubmit = event => event.preventDefault();
  const search = document.querySelector('#content-quick-search');
  search.oninput = () => {
    const term = search.value.trim().toLowerCase();
    container.querySelectorAll('[data-searchable]').forEach(item => {
      item.hidden = !item.dataset.searchable.toLowerCase().includes(term);
    });
    if (form) form.querySelectorAll('section.panel').forEach(panel => {
      panel.hidden = !panel.querySelector('[data-searchable]:not([hidden])');
    });
    else if (term) container.querySelector('.settings-additional-assets').open = true;
  };

  // Use the revision that rendered the editor, including if it becomes stale in another session.
  const revision = () => Number(container.dataset.revision);
  async function review(event) {
    if (busy) return;
    if (form && search.value) {
      search.value = '';
      search.oninput();
    }
    if (form && !form.reportValidity()) return;
    busy = true;
    const text = form && Object.fromEntries([...new FormData(form)].filter(([key, value]) =>
      value.trim() !== form.elements.namedItem(key).defaultValue.trim()));
    const controls = [...container.querySelectorAll('button, input, textarea')].filter(input => !input.disabled);
    const release = buttonBusy(event?.currentTarget?.tagName === 'BUTTON' ? event.currentTarget : event?.submitter);
    controls.forEach(input => { input.disabled = true; });
    try {
      const editor = text && Object.keys(text).length
        ? await api(endpoint + '/draft', { method: 'PUT', body: { revision: revision(), text } })
        : await api(endpoint);
      if (!container.isConnected) return;
      if (text && Object.keys(text).length) {
        container.dataset.revision = editor.draft.revision;
        for (const [key, value] of Object.entries(editor.draft.text)) {
          const input = form.elements.namedItem(key);
          input.defaultValue = value;
          input.value = value;
        }
      } else if (editor.draft.revision !== revision()) {
        throw new Error('The draft changed. Reload the settings page to review it.');
      }
      showPreview(editor, async version => {
        const result = await api(endpoint + '/publish', { method: 'POST', body: { revision: version } });
        state.content = result.published;
        closeModal();
        notify('Website content published.');
        window.dispatchEvent(new Event('app:refresh'));
      });
    } catch (error) {
      if (form && container.isConnected) formError(form, error);
      else notify(error.message, true);
    } finally {
      controls.forEach(input => { input.disabled = false; });
      release();
      busy = false;
    }
  }
  container.querySelectorAll('[data-preview], [data-publish]').forEach(button => { button.onclick = review; });
  container.querySelectorAll('[data-upload]').forEach(button => {
    button.onclick = () => {
      const key = button.dataset.upload;
      const dialog = modal(key ? 'Replace image' : 'Upload image', `<form>
        <label for="upload-slot" class="form-label">Website placement</label>
        <select class="form-select mb-3" name="slot" id="upload-slot" required>${allImages.map(([slot, data]) =>
          `<option value="${slot}" ${slot === key ? 'selected' : ''}>${esc(data.group)} · ${esc(data.label)}</option>`).join('')}</select>
        <label for="upload-image" class="form-label">Image file</label>
        <input type="file" id="upload-image" name="image" class="form-control" accept="image/jpeg,image/png,image/webp" required>
        <p class="form-text mb-3">JPEG, PNG, or WebP up to 5 MB. The image stays in draft until published.</p>
        ${formFooter('Save draft image')}</form>`);
      dialog.querySelector('form').onsubmit = event => {
        event.preventDefault();
        submit(event.target, async ({ slot, image }) => {
          if (!image.size || image.size > 5 * 1024 * 1024) throw new Error('Choose an image up to 5 MB.');
          await api(`${endpoint}/images/${slot}?revision=${revision()}`, {
            method: 'PUT', body: image, contentType: image.type || 'application/octet-stream'
          });
          closeModal();
          notify('Draft image saved.');
          window.dispatchEvent(new Event('app:refresh'));
        });
      };
    };
  });
}
