import { api, date, empty, esc, formValues, notify, roleLabels, superAdmin, table, today } from '../core.js';

const pageSize = 25;
const modules = {
  bookings: 'Reservations', payments: 'Payments', refunds: 'Refunds', tickets: 'Ticketing',
  profiles: 'User Management', events: 'Events', packages: 'Packages', resources: 'Resources', expenses: 'Accounting',
  website_content: 'Website Content', promotional_content: 'Promotional Content'
};
const headers = ['Log ID', 'User', 'Role', 'Module', 'Description', 'Date & time', 'Status'];

export const auditTitle = () => superAdmin() ? 'General Logs' : 'Audit Logs';

export function auditHeader() {
  return `<label class="audit-search audit-quick-search">
    <span class="visually-hidden">Quick search audit logs</span><img alt="" src="/assets/0b331.svg">
    <input class="form-control" id="audit-quick-search" type="search" maxlength="120" placeholder="Quick search…">
  </label>`;
}

function query(filters) {
  return new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '')).toString();
}

function load(filters, offset, button) {
  return api('/audit?' + query({ ...filters, limit: pageSize, offset }), {button});
}

function rowsView(rows) {
  if (!rows.length) return empty('No matching activities', 'Recorded activity that matches your filters appears here.');
  return table(headers, rows.map(row => {
    const words = row.action.replaceAll('_', ' ');
    const action = words.charAt(0).toUpperCase() + words.slice(1);
    return `<tr>
      <td class="muted" title="${esc(row.id)}">${esc(row.id.slice(0, 8))}</td>
      <td class="fw-semibold" title="${esc(row.actor_id)}">${esc(row.actor_name || row.actor_id || '—')}</td>
      <td><span class="audit-chip audit-role-${esc(row.actor_role)}">${esc(roleLabels[row.actor_role])}</span></td>
      <td><span class="audit-chip">${esc(modules[row.module] || row.module)}</span></td>
      <td title="${esc(row.entity_id)}">${esc(action)}</td>
      <td class="muted">${esc(date(row.created_at))}</td>
      <td><span class="audit-chip audit-result">${esc(row.result === 'success' ? 'Success' : row.result)}</span></td>
    </tr>`;
  }));
}

function summary({ total, counts = {} }) {
  const count = value => Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.floor(Number(value)) : 0;
  const activities = count(total);
  const roles = (superAdmin() ? ['super_admin', 'admin', 'staff'] : ['admin', 'staff']).map(role => {
    const value = count(counts[role]);
    const share = activities ? Math.min(100, value / activities * 100) : 0;
    return { role, value, share, percent: Number(share.toFixed(1)) };
  });
  return `<div class="audit-summary">
    <section class="audit-summary-card" aria-label="Activity summary">
      <h2>Total activities</h2>
      <strong class="audit-summary-total audit-activity-total">${activities}</strong>
      <div class="audit-summary-bar" aria-hidden="true">${roles.map(({ role, share }) =>
        `<span class="audit-summary-segment audit-summary-${role}" style="width:${share}%"></span>`).join('')}</div>
      <ul class="audit-summary-legend" aria-label="Activities by role">${roles.map(({ role, value, percent }) =>
        `<li data-audit-role="${role}"><span class="audit-summary-label"><span class="audit-summary-dot audit-summary-${role}" aria-hidden="true"></span>${esc(roleLabels[role])}</span> <strong>${value}</strong> <span class="audit-summary-percent">${percent}%</span></li>`).join('')}</ul>
    </section>
    <section class="audit-summary-card audit-summary-bookings" aria-label="Booking summary">
      <h2>Total bookings</h2>
      <strong class="audit-summary-total audit-bookings-total">${count(counts.bookings)}</strong>
      <a href="#/reservations">View bookings <span aria-hidden="true">→</span></a>
    </section>
  </div>`;
}

function results({ rows, total }, offset) {
  return rowsView(rows) + (total > pageSize ? `<nav class="audit-pagination" aria-label="Audit log pages">
    <button type="button" class="btn btn-sm btn-outline-primary" data-audit-page="${offset - pageSize}" ${offset === 0 ? 'disabled' : ''}>Previous</button>
    <span class="small muted">${offset + 1}–${offset + rows.length} of ${total}</span>
    <button type="button" class="btn btn-sm btn-outline-primary" data-audit-page="${offset + pageSize}" ${offset + rows.length >= total || offset >= 100000 ? 'disabled' : ''}>Next</button>
  </nav>` : '');
}

export async function auditView() {
  const data = await load({}, 0);
  return `<div class="audit-view">
    <div id="audit-summary">${summary(data)}</div>
    <section class="panel" aria-label="${auditTitle()}">
      <form class="audit-filters" id="audit-filters">
        <label class="audit-search">
          <span class="visually-hidden">Search audit logs</span><img alt="" src="/assets/e9dc6.svg">
          <input type="search" class="form-control" name="q" placeholder="Search" maxlength="120">
        </label>
        <div class="audit-options">
          <select class="form-select" name="role" aria-label="Actor role"><option value="">All roles</option>
            ${superAdmin() ? '<option value="super_admin">Super Admin</option>' : ''}<option value="admin">Admin</option><option value="staff">Staff</option>
          </select>
          <select class="form-select" name="module" aria-label="Module"><option value="">All modules</option>
            ${Object.entries(modules).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-outline-primary" id="audit-export"><img alt="" src="/assets/080ea.svg"> Export</button>
        </div>
      </form>
      <div class="visually-hidden" id="audit-status" role="status"></div>
      <div id="audit-results">${results(data, 0)}</div>
    </section>
  </div>`;
}

export function bindAudit() {
  const form = document.querySelector('#audit-filters');
  const output = document.querySelector('#audit-results');
  const statsContainer = document.querySelector('#audit-summary');
  const status = document.querySelector('#audit-status');
  const download = document.querySelector('#audit-export');
  const search = form.elements.namedItem('q');
  const quickSearch = document.querySelector('#audit-quick-search');
  let timer, version = 0, appliedFilters = {}, exporting = false, updating = false;
  const syncDownload = () => { download.disabled = exporting || updating; };

  async function update(offset = 0, button) {
    clearTimeout(timer);
    const request = ++version;
    const filters = formValues(form);
    output.setAttribute('aria-busy', 'true');
    updating = true;
    syncDownload();
    try {
      const data = await load(filters, offset, button);
      if (request !== version || !form.isConnected) return;
      appliedFilters = filters;
      statsContainer.innerHTML = summary(data);
      output.innerHTML = results(data, offset);
      status.textContent = `${data.total} matching activities`;
    } catch (error) {
      if (request === version && form.isConnected) {
        for (const name of ['q', 'role', 'module']) form.elements.namedItem(name).value = appliedFilters[name] || '';
        quickSearch.value = search.value;
        status.textContent = 'Could not load activities. Previous results restored; retry using the filters or page controls.';
        notify(error.message, true);
      }
    } finally {
      if (request === version) { output.removeAttribute('aria-busy'); updating = false; syncDownload(); }
    }
  }

  function scheduleSearch(value) {
    search.value = quickSearch.value = value;
    clearTimeout(timer);
    version++;
    updating = true;
    syncDownload();
    timer = setTimeout(() => { if (form.isConnected) update(); }, 250);
  }
  search.oninput = () => scheduleSearch(search.value);
  quickSearch.oninput = () => scheduleSearch(quickSearch.value);
  form.onsubmit = event => { event.preventDefault(); update(0, event.submitter); };
  form.querySelectorAll('select').forEach(select => { select.onchange = () => update(); });
  output.onclick = event => {
    const button = event.target.closest('[data-audit-page]');
    if (button && !download.disabled) update(Number(button.dataset.auditPage), button);
  };
  download.onclick = async () => {
    if (exporting || updating) return;
    exporting = true;
    syncDownload();
    try {
      const file = await api('/audit/export?' + query(appliedFilters), { blob: true, button: download });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `krusty-krab-audit-${today()}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notify(error.message, true);
    } finally {
      exporting = false;
      syncDownload();
    }
  };
}
