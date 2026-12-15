const CATEGORY_LABELS = {
  playbook: 'Playbook',
  sistem: 'Sistem',
  nota: 'Nota'
};

const state = {
  user: null,
  catalog: [],
  buyers: [],
  catalogFilter: 'all',
  buyerSearch: '',
  recentPasswords: {}, // in-memory only for current admin session so WhatsApp copy includes newly set password
  activeCopyBuyer: null,
  activeGrantedItems: []
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message, type = 'success') {
  const container = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

async function copyText(text, successMsg = 'Pautan berjaya disalin!') {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg, 'success');
  } catch {
    showToast('Gagal menyalin ke papan klip.', 'error');
  }
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Permintaan gagal.');
  }
  return data;
}

function openModal(id) {
  $(`#${id}`).classList.remove('hidden');
}

function closeModal(id) {
  $(`#${id}`).classList.add('hidden');
}

function generatePassword(length = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#';
  let out = '';
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  for (let i = 0; i < length; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

async function bootstrap() {
  try {
    const { user } = await api('/api/auth/me');
    state.user = user;
    await renderApp();
  } catch {
    showLogin();
  }
}

function showLogin() {
  state.user = null;
  $('#app-shell').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
  $('#login-error').classList.add('hidden');
}

async function renderApp() {
  $('#login-view').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#topbar-user-email').textContent = state.user.email;

  if (state.user.role === 'admin') {
    $('#topbar-role-label').textContent = 'Panel Pentadbir (Admin)';
    $('#buyer-view').classList.add('hidden');
    $('#admin-view').classList.remove('hidden');
    await loadAdminData();
  } else {
    $('#topbar-role-label').textContent = 'Portal Pelanggan';
    $('#admin-view').classList.add('hidden');
    $('#buyer-view').classList.remove('hidden');
    await loadBuyerPortal();
  }
}

// ==================== BUYER PORTAL ====================
async function loadBuyerPortal() {
  const { items } = await api('/api/catalog');
  state.catalog = items;

  const displayName = state.user.name ? `${state.user.name} (${state.user.email})` : state.user.email;
  $('#buyer-welcome').textContent = `Selamat Datang, ${displayName}`;
  $('#buyer-access-count').textContent = String(items.length);

  const container = $('#buyer-catalog-groups');
  container.innerHTML = '';

  if (items.length === 0) {
    $('#buyer-empty').classList.remove('hidden');
    return;
  }
  $('#buyer-empty').classList.add('hidden');

  for (const cat of ['playbook', 'sistem', 'nota']) {
    const groupItems = items.filter((i) => i.category === cat);
    if (groupItems.length === 0) continue;

    const section = document.createElement('section');
    section.innerHTML = `
      <h3 class="group-title">
        <span class="tag tag-${cat}">${CATEGORY_LABELS[cat]}</span>
        <span>Koleksi ${CATEGORY_LABELS[cat]} (${groupItems.length})</span>
      </h3>
      <div class="catalog-grid">
        ${groupItems
          .map(
            (item) => `
          <article class="catalog-card">
            <div>
              <span class="tag tag-${item.category}">${CATEGORY_LABELS[item.category]}</span>
              <h4>${escapeHtml(item.title)}</h4>
              <p>${escapeHtml(item.description || 'Akses penuh telah diaktifkan untuk akaun anda.')}</p>
            </div>
            <div class="catalog-card-footer">
              <a class="btn btn-primary btn-sm" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Buka Akses ↗</a>
              <button type="button" class="btn btn-outline btn-sm copy-single-url" data-url="${escapeHtml(item.url)}">Salin Link</button>
            </div>
          </article>
        `
          )
          .join('')}
      </div>
    `;
    container.appendChild(section);
  }
}

// ==================== ADMIN DASHBOARD ====================
async function loadAdminData() {
  const [catRes, buyersRes] = await Promise.all([api('/api/catalog'), api('/api/buyers')]);
  state.catalog = catRes.items;
  state.buyers = buyersRes.buyers;

  renderAdminStats();
  renderBuyersList();
  renderAdminCatalog();
}

function renderAdminStats() {
  $('#stat-buyers').textContent = String(state.buyers.length);
  $('#stat-active').textContent = String(state.buyers.filter((b) => b.active).length);
  $('#stat-catalog').textContent = String(state.catalog.length);
}

function renderBuyersList() {
  const listEl = $('#buyers-list');
  const emptyEl = $('#buyers-empty');
  const q = state.buyerSearch.trim().toLowerCase();

  const filtered = state.buyers.filter(
    (b) => b.email.toLowerCase().includes(q) || (b.name || '').toLowerCase().includes(q) || (b.note || '').toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const catalogMap = new Map(state.catalog.map((c) => [c.id, c]));

  listEl.innerHTML = filtered
    .map((buyer) => {
      const grantedItems = (buyer.accessIds || []).map((id) => catalogMap.get(id)).filter(Boolean);
      const tagsHtml =
        grantedItems.length > 0
          ? grantedItems.map((item) => `<span class="tag tag-${item.category}">${escapeHtml(item.title)}</span>`).join('')
          : '<span class="buyer-note">Tiada akses dipilih lagi</span>';

      return `
      <div class="buyer-card">
        <div class="buyer-main">
          <div class="buyer-head">
            <span class="buyer-email">${escapeHtml(buyer.email)}</span>
            ${buyer.name ? `<span class="buyer-name">• ${escapeHtml(buyer.name)}</span>` : ''}
            <span class="status-badge ${buyer.active ? 'status-active' : 'status-inactive'}">
              ${buyer.active ? 'Aktif' : 'Digantung'}
            </span>
          </div>
          ${buyer.note ? `<div class="buyer-note">Nota: ${escapeHtml(buyer.note)}</div>` : ''}
          <div class="access-tags">${tagsHtml}</div>
        </div>
        <div class="buyer-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-copy-links" data-id="${escapeHtml(buyer.id)}">
            Salin Link Akses (${grantedItems.length})
          </button>
          <button type="button" class="btn btn-outline btn-sm btn-edit-buyer" data-id="${escapeHtml(buyer.id)}">Edit Akses</button>
          <button type="button" class="btn btn-danger btn-sm btn-delete-buyer" data-id="${escapeHtml(buyer.id)}" data-email="${escapeHtml(buyer.email)}">Padam</button>
        </div>
      </div>
    `;
    })
    .join('');
}

function renderAdminCatalog() {
  const grid = $('#admin-catalog-list');
  const items =
    state.catalogFilter === 'all'
      ? state.catalog
      : state.catalog.filter((c) => c.category === state.catalogFilter);

  grid.innerHTML = items
    .map(
      (item) => `
    <article class="catalog-card">
      <div>
        <span class="tag tag-${item.category}">${CATEGORY_LABELS[item.category]}</span>
        <h4>${escapeHtml(item.title)}</h4>
        <p>${escapeHtml(item.description || '')}</p>
        <div class="catalog-url">${escapeHtml(item.url)}</div>
      </div>
      <div class="catalog-card-footer">
        <button type="button" class="btn btn-outline btn-sm copy-single-url" data-url="${escapeHtml(item.url)}">Salin Link</button>
        <a class="btn btn-ghost btn-sm" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Buka ↗</a>
        <button type="button" class="btn btn-ghost btn-sm btn-edit-catalog" data-id="${escapeHtml(item.id)}">Edit</button>
        <button type="button" class="btn btn-danger btn-sm btn-delete-catalog" data-id="${escapeHtml(item.id)}" data-title="${escapeHtml(item.title)}">Padam</button>
      </div>
    </article>
  `
    )
    .join('');
}

// ==================== BUYER MODAL ====================
function renderAccessCheckboxes(selectedIds = []) {
  const selected = new Set(selectedIds);
  const container = $('#buyer-access-checkboxes');
  container.innerHTML = ['playbook', 'sistem', 'nota']
    .map((cat) => {
      const items = state.catalog.filter((c) => c.category === cat);
      if (items.length === 0) return '';
      return `
      <div class="access-group-box">
        <div class="access-group-head">
          <span>${CATEGORY_LABELS[cat]} (${items.length})</span>
          <button type="button" class="btn-link btn-toggle-cat" data-cat="${cat}">Pilih Semua ${CATEGORY_LABELS[cat]}</button>
        </div>
        <div class="access-items-list">
          ${items
            .map(
              (item) => `
            <label class="check-item">
              <input type="checkbox" name="accessIds" value="${escapeHtml(item.id)}" data-cat="${cat}" ${selected.has(item.id) ? 'checked' : ''} />
              <span>${escapeHtml(item.title)}</span>
            </label>
          `
            )
            .join('')}
        </div>
      </div>
    `;
    })
    .join('');
}

function openBuyerModal(buyer = null) {
  $('#buyer-form-error').classList.add('hidden');
  if (buyer) {
    $('#modal-buyer-title').textContent = 'Edit Akses & Maklumat Pembeli';
    $('#buyer-id').value = buyer.id;
    $('#buyer-email').value = buyer.email;
    $('#buyer-name').value = buyer.name || '';
    $('#buyer-password').value = '';
    $('#buyer-password').required = false;
    $('#buyer-pw-hint').textContent = '(Biarkan kosong jika tidak tukar)';
    $('#buyer-status').value = buyer.active ? 'true' : 'false';
    $('#buyer-note').value = buyer.note || '';
    renderAccessCheckboxes(buyer.accessIds || []);
  } else {
    $('#modal-buyer-title').textContent = 'Daftar Pembeli Baru';
    $('#buyer-id').value = '';
    $('#buyer-email').value = '';
    $('#buyer-name').value = '';
    $('#buyer-password').value = generatePassword(8);
    $('#buyer-password').required = true;
    $('#buyer-pw-hint').textContent = '(Minimum 6 aksara)';
    $('#buyer-status').value = 'true';
    $('#buyer-note').value = '';
    renderAccessCheckboxes([]);
  }
  openModal('modal-buyer');
}

// ==================== COPY GRANTED LINKS MODAL ====================
async function openCopyLinksModal(buyerId) {
  const { buyer, items } = await api(`/api/buyers/${encodeURIComponent(buyerId)}/granted-links`);
  state.activeCopyBuyer = buyer;
  state.activeGrantedItems = items;

  const label = buyer.name ? `${buyer.name} (${buyer.email})` : buyer.email;
  $('#copy-links-buyer-label').textContent = `Pelanggan: ${label}`;

  const listEl = $('#copy-links-list');
  const emptyEl = $('#copy-links-empty');
  const previewWrap = $('#whatsapp-preview-wrap');

  if (items.length === 0) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    previewWrap.classList.add('hidden');
    $('#btn-copy-all-granted').disabled = true;
    $('#btn-copy-whatsapp-msg').disabled = true;
  } else {
    emptyEl.classList.add('hidden');
    $('#btn-copy-all-granted').disabled = false;
    $('#btn-copy-whatsapp-msg').disabled = false;

    listEl.innerHTML = items
      .map(
        (item) => `
      <div class="granted-link-row">
        <div class="granted-link-info">
          <div class="granted-link-title">
            <span class="tag tag-${item.category}">${CATEGORY_LABELS[item.category]}</span>
            <span>${escapeHtml(item.title)}</span>
          </div>
          <div class="granted-link-url">${escapeHtml(item.url)}</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm copy-single-url" data-url="${escapeHtml(item.url)}">Salin Link</button>
      </div>
    `
      )
      .join('');

    previewWrap.classList.remove('hidden');
    $('#whatsapp-preview-text').value = buildCustomerMessage(buyer, items);
  }

  openModal('modal-copy-links');
}

function buildGrantedLinksText(items) {
  const lines = [];
  for (const cat of ['playbook', 'sistem', 'nota']) {
    const group = items.filter((i) => i.category === cat);
    if (group.length === 0) continue;
    lines.push(`[${CATEGORY_LABELS[cat].toUpperCase()}]`);
    for (const item of group) {
      lines.push(`- ${item.title}: ${item.url}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

function buildCustomerMessage(buyer, items) {
  const portalUrl = window.location.origin;
  const knownPw = state.recentPasswords[buyer.id];
  const pwLine = knownPw ? `Kata Laluan: ${knownPw}` : `Kata Laluan: (seperti yang telah ditetapkan)`;

  return [
    `Assalamualaikum / Salam Sejahtera${buyer.name ? ' ' + buyer.name : ''},`,
    ``,
    `Berikut adalah akses anda yang telah diaktifkan:`,
    ``,
    `Portal Log Masuk: ${portalUrl}`,
    `Emel: ${buyer.email}`,
    pwLine,
    ``,
    `Senarai Pautan Akses Anda:`,
    buildGrantedLinksText(items),
    ``,
    `Terima kasih!`
  ].join('\n');
}

// ==================== EVENT LISTENERS ====================
document.addEventListener('click', async (e) => {
  const target = e.target;

  // Toggle password visibility
  if (target.classList.contains('toggle-pw')) {
    const input = $(`#${target.dataset.target}`);
    input.type = input.type === 'password' ? 'text' : 'password';
    return;
  }

  // Close modal
  if (target.classList.contains('close-modal')) {
    closeModal(target.dataset.modal);
    return;
  }
  if (target.classList.contains('modal-backdrop')) {
    target.classList.add('hidden');
    return;
  }

  // Copy single URL
  if (target.classList.contains('copy-single-url')) {
    await copyText(target.dataset.url, 'Pautan berjaya disalin!');
    return;
  }

  // Tabs
  if (target.classList.contains('tab-btn')) {
    $$('.tab-btn').forEach((b) => b.classList.remove('active'));
    target.classList.add('active');
    const tab = target.dataset.tab;
    $('#tab-buyers').classList.toggle('hidden', tab !== 'buyers');
    $('#tab-catalog').classList.toggle('hidden', tab !== 'catalog');
    return;
  }

  // Catalog filter pills
  if (target.classList.contains('pill')) {
    $$('.pill').forEach((p) => p.classList.remove('active'));
    target.classList.add('active');
    state.catalogFilter = target.dataset.cat;
    renderAdminCatalog();
    return;
  }

  // Buyer actions
  if (target.classList.contains('btn-copy-links')) {
    await openCopyLinksModal(target.dataset.id);
    return;
  }

  if (target.classList.contains('btn-edit-buyer')) {
    const buyer = state.buyers.find((b) => b.id === target.dataset.id);
    if (buyer) openBuyerModal(buyer);
    return;
  }

  if (target.classList.contains('btn-delete-buyer')) {
    const email = target.dataset.email;
    if (!confirm(`Adakah anda pasti mahu memadam pembeli "${email}"?`)) return;
    try {
      await api(`/api/buyers/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
      showToast('Pembeli berjaya dipadam.');
      await loadAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  // Toggle category checkboxes inside buyer modal
  if (target.classList.contains('btn-toggle-cat')) {
    const cat = target.dataset.cat;
    const boxes = $$(`input[name="accessIds"][data-cat="${cat}"]`);
    const allChecked = [...boxes].every((b) => b.checked);
    boxes.forEach((b) => (b.checked = !allChecked));
    return;
  }

  // Catalog actions
  if (target.classList.contains('btn-edit-catalog')) {
    const item = state.catalog.find((c) => c.id === target.dataset.id);
    if (!item) return;
    $('#modal-catalog-title').textContent = 'Edit Produk / Link';
    $('#cat-id').value = item.id;
    $('#cat-category').value = item.category;
    $('#cat-title').value = item.title;
    $('#cat-url').value = item.url;
    $('#cat-desc').value = item.description || '';
    $('#catalog-form-error').classList.add('hidden');
    openModal('modal-catalog');
    return;
  }

  if (target.classList.contains('btn-delete-catalog')) {
    if (!confirm(`Padam "${target.dataset.title}" daripada katalog?`)) return;
    try {
      await api(`/api/catalog/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
      showToast('Produk berjaya dipadam.');
      await loadAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
});

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#login-error');
  errEl.classList.add('hidden');
  try {
    const { user } = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: $('#login-email').value.trim(),
        password: $('#login-password').value
      })
    });
    state.user = user;
    $('#login-form').reset();
    await renderApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

$('#btn-logout').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  showLogin();
});

$('#btn-change-pw').addEventListener('click', () => {
  $('#password-form').reset();
  $('#pw-form-error').classList.add('hidden');
  openModal('modal-password');
});

$('#password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#pw-form-error');
  errEl.classList.add('hidden');
  try {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: $('#pw-current').value,
        newPassword: $('#pw-new').value
      })
    });
    closeModal('modal-password');
    showToast('Kata laluan berjaya dikemas kini.');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

$('#buyer-search').addEventListener('input', (e) => {
  state.buyerSearch = e.target.value;
  renderBuyersList();
});

$('#btn-new-buyer').addEventListener('click', () => openBuyerModal(null));
$('#btn-gen-pw').addEventListener('click', () => {
  $('#buyer-password').value = generatePassword(8);
});
$('#btn-select-all').addEventListener('click', () => {
  $$('input[name="accessIds"]').forEach((b) => (b.checked = true));
});
$('#btn-clear-all').addEventListener('click', () => {
  $$('input[name="accessIds"]').forEach((b) => (b.checked = false));
});

$('#buyer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#buyer-form-error');
  errEl.classList.add('hidden');

  const id = $('#buyer-id').value;
  const password = $('#buyer-password').value;
  const accessIds = [...$$('input[name="accessIds"]:checked')].map((el) => el.value);

  const payload = {
    email: $('#buyer-email').value.trim(),
    name: $('#buyer-name').value.trim(),
    active: $('#buyer-status').value === 'true',
    note: $('#buyer-note').value.trim(),
    accessIds
  };
  if (password) payload.password = password;

  try {
    let res;
    if (id) {
      res = await api(`/api/buyers/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showToast('Maklumat pembeli dikemas kini.');
    } else {
      res = await api('/api/buyers', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      showToast('Pembeli baharu berjaya didaftarkan.');
    }
    if (password && res.buyer) {
      state.recentPasswords[res.buyer.id] = password;
    }
    closeModal('modal-buyer');
    await loadAdminData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

$('#btn-copy-all-granted').addEventListener('click', async () => {
  if (!state.activeGrantedItems.length) return;
  const text = buildGrantedLinksText(state.activeGrantedItems);
  await copyText(text, 'Semua link yang diberi akses berjaya disalin!');
});

$('#btn-copy-whatsapp-msg').addEventListener('click', async () => {
  if (!state.activeCopyBuyer || !state.activeGrantedItems.length) return;
  const text = buildCustomerMessage(state.activeCopyBuyer, state.activeGrantedItems);
  await copyText(text, 'Mesej lengkap pelanggan berjaya disalin!');
});

$('#btn-new-catalog').addEventListener('click', () => {
  $('#modal-catalog-title').textContent = 'Tambah Link Baru';
  $('#cat-id').value = '';
  $('#catalog-form').reset();
  $('#catalog-form-error').classList.add('hidden');
  openModal('modal-catalog');
});

$('#catalog-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#catalog-form-error');
  errEl.classList.add('hidden');
  const id = $('#cat-id').value;
  const payload = {
    category: $('#cat-category').value,
    title: $('#cat-title').value.trim(),
    url: $('#cat-url').value.trim(),
    description: $('#cat-desc').value.trim()
  };

  try {
    if (id) {
      await api(`/api/catalog/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showToast('Produk berjaya dikemas kini.');
    } else {
      await api('/api/catalog', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      showToast('Produk baharu berjaya ditambah.');
    }
    closeModal('modal-catalog');
    await loadAdminData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

bootstrap();
