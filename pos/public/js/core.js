// Core helpers: API calls, dialogs, data grids, formatting, printing.
'use strict';

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n === null || n === undefined || n === '' ? '' : Calc.money(n));
const num = (n) => (n === null || n === undefined || n === '' ? '' : (Math.round(n * 1000) / 1000).toLocaleString('en-US'));
const today = () => new Date().toLocaleString('sv-SE').slice(0, 10);
const daysAgo = (d) => new Date(Date.now() - d * 864e5).toLocaleString('sv-SE').slice(0, 10);
function fmtDate(s) { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleDateString('en-US'); }
function fmtDateTime(s) { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' }); }
function fullName(c) { if (!c) return ''; const n = [c.first_name, c.last_name].filter(Boolean).join(' '); return n || c.company || ''; }
function lastFirst(c) { if (!c) return ''; const n = [c.last_name, c.first_name].filter(Boolean).join(', '); return n || c.company || ''; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// ---------------- API ----------------
const API = {
  token: localStorage.getItem('pos.token') || '',
  ws: localStorage.getItem('pos.ws') || 'Register 1',
  onAuthLost: null,
  async req(method, path, body, retried) {
    const res = await fetch('/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Token': API.token, 'X-Workstation': API.ws },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new Error('Cannot reach the POS server. Make sure the server computer is on and "Start POS Server" is running.'); });
    let data = null;
    try { data = await res.json(); } catch (_) { /* empty */ }
    if (res.status === 401 && path !== '/login' && API.onAuthLost) { API.onAuthLost(); throw new Error('Please log in again.'); }
    if (res.status === 403 && data && data.code === 'override' && !retried && method !== 'GET') {
      const ov = await UI.managerOverride(data.error);
      if (!ov) throw new Error('Cancelled — manager approval required.');
      return API.req(method, path, Object.assign({}, body || {}, { _override: ov }), true);
    }
    if (!res.ok) throw new Error((data && data.error) || `Error ${res.status}`);
    return data;
  },
  get(p) { return API.req('GET', p); },
  post(p, b) { return API.req('POST', p, b || {}); },
  put(p, b) { return API.req('PUT', p, b || {}); },
  del(p) { return API.req('DELETE', p); },
  qs(o) { const p = Object.entries(o || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false); return p.length ? '?' + p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : ''; },
  download(path) { window.open('/api' + path + (path.includes('?') ? '&' : '?') + 'token=' + API.token + '&ws=' + encodeURIComponent(API.ws), '_blank'); },
};

// ---------------- Dialogs ----------------
const UI = {
  dialog({ title, body, buttons, width, onOpen, className }) {
    return new Promise((resolve) => {
      const back = el(`<div class="modal-back"><div class="modal ${className || ''}" style="width:${width || 460}px">
        <div class="modal-title"><span>${esc(title || '')}</span><button class="x" title="Close">✕</button></div>
        <div class="modal-body"></div><div class="modal-buttons"></div></div></div>`);
      const bodyEl = $('.modal-body', back);
      if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
      let done = false;
      const close = (v) => { if (done) return; done = true; back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
      const bwrap = $('.modal-buttons', back);
      (buttons || [{ label: 'OK', primary: true, value: true }]).forEach((b) => {
        const btn = el(`<button class="btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}">${esc(b.label)}</button>`);
        btn.onclick = async () => {
          if (b.action) {
            btn.disabled = true;
            try { const v = await b.action(bodyEl, close); if (v !== false) close(v === undefined ? b.value : v); } catch (e) { UI.error(e.message); } finally { btn.disabled = false; }
          } else close(b.value);
        };
        bwrap.appendChild(btn);
      });
      $('.x', back).onclick = () => close(null);
      function onKey(e) {
        if (back !== $$('.modal-back').pop()) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
        if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && !e.target.closest('.no-enter')) {
          const p = $('.modal-buttons .btn.primary', back); if (p) { e.preventDefault(); e.stopPropagation(); p.click(); }
        }
      }
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(back);
      const first = $('input:not([type=hidden]):not([readonly]), select, textarea', bodyEl);
      if (first) setTimeout(() => { first.focus(); if (first.select) first.select(); }, 30);
      if (onOpen) onOpen(bodyEl, close);
    });
  },
  alert(msg, title) { return UI.dialog({ title: title || 'Store POS', body: `<p class="msg">${esc(msg).replace(/\n/g, '<br>')}</p>` }); },
  error(msg) { return UI.dialog({ title: 'Problem', body: `<p class="msg error-msg">${esc(msg).replace(/\n/g, '<br>')}</p>`, buttons: [{ label: 'OK', primary: true }] }); },
  confirm(msg, title, yes) {
    return UI.dialog({ title: title || 'Please confirm', body: `<p class="msg">${esc(msg).replace(/\n/g, '<br>')}</p>`,
      buttons: [{ label: 'Cancel', value: false }, { label: yes || 'Yes', primary: true, value: true }] }).then((v) => !!v);
  },
  async prompt(label, value, title, type) {
    const v = await UI.form(title || label, [{ key: 'v', label, type: type || 'text' }], { v: value ?? '' });
    return v ? v.v : null;
  },
  toast(msg, kind) {
    const t = el(`<div class="toast ${kind || ''}">${esc(msg)}</div>`);
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 2600);
  },

  // Generic form. fields: [{key,label,type:text|number|money|select|checkbox|textarea|date|datetime|password|section, options, required, width, placeholder, readonly}]
  formHTML(fields, values) {
    values = values || {};
    return `<div class="form-grid">${fields.map((f) => {
      if (f.type === 'section') return `<div class="form-section">${esc(f.label)}</div>`;
      const v = values[f.key] ?? f.default ?? '';
      const id = 'f_' + f.key;
      const ro = f.readonly ? 'readonly' : '';
      let input;
      if (f.type === 'select') {
        const opts = (typeof f.options === 'function' ? f.options() : f.options) || [];
        input = `<select id="${id}" name="${f.key}" ${f.readonly ? 'disabled' : ''}>${opts.map((o) => {
          const ov = typeof o === 'object' ? o.value : o; const ol = typeof o === 'object' ? o.label : o;
          return `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`;
        }).join('')}</select>`;
      } else if (f.type === 'checkbox') {
        input = `<label class="check"><input type="checkbox" id="${id}" name="${f.key}" ${v && v !== '0' ? 'checked' : ''} ${f.readonly ? 'disabled' : ''}> ${esc(f.text || '')}</label>`;
      } else if (f.type === 'textarea') {
        input = `<textarea id="${id}" name="${f.key}" rows="${f.rows || 3}" ${ro} placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
      } else {
        const type = { money: 'number', number: 'number', date: 'date', datetime: 'datetime-local', password: 'password', email: 'email' }[f.type] || 'text';
        const step = f.type === 'money' ? 'step="0.01"' : f.type === 'number' ? 'step="any"' : '';
        const val = f.type === 'datetime' && v ? String(v).replace(' ', 'T').slice(0, 16) : v;
        input = `<input type="${type}" ${step} id="${id}" name="${f.key}" value="${esc(val)}" ${ro} placeholder="${esc(f.placeholder || '')}" ${f.type === 'password' ? 'inputmode="numeric" autocomplete="off"' : ''}>`;
      }
      return `<label class="form-label ${f.wide ? 'wide' : ''}" for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label><div class="form-input ${f.wide ? 'wide' : ''}">${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  },
  readForm(root, fields) {
    const out = {};
    for (const f of fields) {
      if (f.type === 'section') continue;
      const e = $(`[name="${f.key}"]`, root);
      if (!e) continue;
      if (f.type === 'checkbox') out[f.key] = e.checked ? 1 : 0;
      else if (f.type === 'money' || f.type === 'number') out[f.key] = e.value === '' ? null : parseFloat(e.value);
      else out[f.key] = e.value;
      if (f.required && (out[f.key] === '' || out[f.key] === null)) throw new Error(`${f.label} is required.`);
    }
    return out;
  },
  form(title, fields, values, opts) {
    opts = opts || {};
    return UI.dialog({
      title, width: opts.width || 520, body: (opts.intro ? `<p class="intro">${opts.intro}</p>` : '') + UI.formHTML(fields, values),
      onOpen: opts.onOpen,
      buttons: [...(opts.extraButtons || []), { label: 'Cancel', value: null }, { label: opts.ok || 'Save', primary: true, action: async (body) => {
        const v = UI.readForm(body, fields);
        if (opts.save) return (await opts.save(v)) ?? v;
        return v;
      } }],
    });
  },

  async managerOverride(reason) {
    return UI.dialog({
      title: 'Manager Approval Needed', width: 400,
      body: `<p class="msg">${esc(reason)}</p>${UI.formHTML([{ key: 'login', label: 'Manager login' }, { key: 'pin', label: 'PIN', type: 'password' }])}`,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Approve', primary: true, action: (b) => {
        const v = UI.readForm(b, [{ key: 'login' }, { key: 'pin' }]);
        if (!v.login || !v.pin) throw new Error('Enter the manager login and PIN.');
        return v;
      } }],
    });
  },

  // Picker that searches a list (customers, items, vendors).
  async pick(kind, initial) {
    const cfg = Pickers[kind];
    let rows = []; let grid;
    return UI.dialog({
      title: cfg.title, width: cfg.width || 760, className: 'picker',
      body: `<div class="picker-top"><input class="picker-q" placeholder="${esc(cfg.placeholder)}" value="${esc(initial || '')}">${cfg.newLabel ? `<button class="btn new-btn">${cfg.newLabel}</button>` : ''}</div><div class="picker-grid"></div>`,
      onOpen: (body, close) => {
        grid = UI.grid($('.picker-grid', body), { columns: cfg.columns, onOpen: (r) => close(r), height: 380 });
        const load = debounce(async () => { rows = await API.get(cfg.url($('.picker-q', body).value)); grid.setRows(rows); }, 200);
        $('.picker-q', body).addEventListener('input', load);
        $('.picker-q', body).addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); grid.move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); grid.move(-1); }
          else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const s = grid.current(); if (s) close(s); }
        });
        if ($('.new-btn', body)) $('.new-btn', body).onclick = async () => { const n = await cfg.create($('.picker-q', body).value); if (n) close(n); };
        load();
      },
      buttons: [{ label: 'Cancel', value: null }, { label: 'Select', primary: true, action: () => grid.current() || false }],
    });
  },

  // Data grid with sorting, keyboard navigation, multi-select and double-click to open.
  grid(container, opts) {
    const g = { rows: [], sel: -1, sortKey: null, sortDir: 1, checked: new Set() };
    container.innerHTML = `<div class="grid" tabindex="0" style="${opts.height ? `max-height:${opts.height}px` : ''}"><table><thead><tr>${opts.multi ? '<th class="chk"><input type="checkbox" class="all"></th>' : ''}${opts.columns.map((c) => `<th data-k="${c.key}" class="${c.type || ''}" style="${c.width ? `width:${c.width}px` : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody>${opts.footer ? '<tfoot></tfoot>' : ''}</table><div class="grid-empty">${esc(opts.empty || 'Nothing to show.')}</div></div>`;
    const wrap = $('.grid', container); const tbody = $('tbody', container);
    const fmt = (c, r) => {
      if (c.render) return c.render(r);
      const v = r[c.key];
      if (c.type === 'money') return esc(money(v));
      if (c.type === 'number') return esc(num(v));
      if (c.type === 'pct') return v === null || v === undefined ? '' : esc(num(v)) + '%';
      if (c.type === 'date') return esc(fmtDate(v));
      if (c.type === 'datetime') return esc(fmtDateTime(v));
      if (c.type === 'bool') return v ? '✓' : '';
      return esc(v);
    };
    g.render = () => {
      tbody.innerHTML = g.rows.map((r, i) => `<tr data-i="${i}" class="${i === g.sel ? 'sel' : ''} ${opts.rowClass ? opts.rowClass(r) : ''}">${opts.multi ? `<td class="chk"><input type="checkbox" ${g.checked.has(r) ? 'checked' : ''}></td>` : ''}${opts.columns.map((c) => `<td class="${c.type || ''}">${fmt(c, r)}</td>`).join('')}</tr>`).join('');
      $('.grid-empty', container).style.display = g.rows.length ? 'none' : 'block';
      if (opts.footer) $('tfoot', container).innerHTML = opts.footer(g.rows);
    };
    g.setRows = (rows) => { g.rows = rows || []; g.checked = new Set([...g.checked].filter((r) => g.rows.includes(r))); if (g.sortKey) g.sort(g.sortKey, true); g.sel = g.rows.length ? Math.min(Math.max(g.sel, 0), g.rows.length - 1) : -1; g.render(); };
    g.current = () => g.rows[g.sel];
    g.selected = () => (g.checked.size ? [...g.checked] : (g.current() ? [g.current()] : []));
    g.select = (i) => { g.sel = i; $$('tr.sel', tbody).forEach((t) => t.classList.remove('sel')); const tr = $(`tr[data-i="${i}"]`, tbody); if (tr) { tr.classList.add('sel'); tr.scrollIntoView({ block: 'nearest' }); } if (opts.onSelect) opts.onSelect(g.current()); };
    g.move = (d) => { if (!g.rows.length) return; g.select(Math.max(0, Math.min(g.rows.length - 1, g.sel + d))); };
    g.sort = (k, keep) => {
      if (!keep) { g.sortDir = g.sortKey === k ? -g.sortDir : 1; g.sortKey = k; }
      g.rows.sort((a, b) => { const x = a[k]; const y = b[k]; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * g.sortDir; });
      $$('th', container).forEach((th) => th.classList.toggle('sorted', th.dataset.k === k));
      if (!keep) g.render();
    };
    $('thead', container).addEventListener('click', (e) => {
      if (e.target.classList.contains('all')) { if (e.target.checked) g.rows.forEach((r) => g.checked.add(r)); else g.checked.clear(); g.render(); return; }
      const th = e.target.closest('th'); if (th && th.dataset.k) g.sort(th.dataset.k);
    });
    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const i = +tr.dataset.i;
      if (e.target.type === 'checkbox') { const r = g.rows[i]; if (e.target.checked) g.checked.add(r); else g.checked.delete(r); return; }
      g.select(i);
    });
    tbody.addEventListener('dblclick', (e) => { const tr = e.target.closest('tr'); if (tr && opts.onOpen) opts.onOpen(g.rows[+tr.dataset.i]); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); g.move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); g.move(-1); }
      else if (e.key === 'Enter' && opts.onOpen && g.current()) { e.preventDefault(); opts.onOpen(g.current()); }
    });
    g.render();
    return g;
  },
};

// Searchable pickers
const Pickers = {
  customer: {
    title: 'Select Customer', placeholder: 'Type name, phone, company, email or customer #', newLabel: '+ New Customer', width: 820,
    url: (q) => '/customers' + API.qs({ q }),
    columns: [{ key: 'customer_no', label: '#', type: 'number', width: 50 }, { key: 'last_name', label: 'Last' }, { key: 'first_name', label: 'First' }, { key: 'company', label: 'Company' },
      { key: 'phone', label: 'Phone' }, { key: 'balance', label: 'Balance', type: 'money' }, { key: 'price_level', label: 'Lvl', width: 30 }],
    create: (q) => Views.customers.edit(null, q),
  },
  item: {
    title: 'Select Item', placeholder: 'Type item #, UPC, ALU, name or words in the description', width: 900,
    url: (q) => '/items' + API.qs({ q, limit: 300 }),
    columns: [{ key: 'item_no', label: 'Item #', type: 'number', width: 60 }, { key: 'name', label: 'Item Name' }, { key: 'size', label: 'Size', width: 70 },
      { key: 'department', label: 'Department' }, { key: 'qty', label: 'On Hand', type: 'number', width: 70 }, { key: 'price', label: 'Price', type: 'money', width: 80 }],
    newLabel: '+ New Item', create: (q) => Views.items.edit(null, { name: q }),
  },
  vendor: {
    title: 'Select Vendor', placeholder: 'Type vendor name or phone', newLabel: '+ New Vendor',
    url: (q) => '/vendors' + API.qs({ q }),
    columns: [{ key: 'company', label: 'Company' }, { key: 'contact', label: 'Contact' }, { key: 'phone', label: 'Phone' }],
    create: (q) => Views.purchasing.editVendor(null, q),
  },
};

// ---------------- Printing ----------------
const Printer = {
  doc(html, opts) {
    const page = opts.receipt ? '@page { size: 80mm auto; margin: 3mm; } body { width: 74mm; }' : '@page { size: letter; margin: 12mm; }';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(opts.title || 'Print')}</title><base href="${location.origin}/"><link rel="stylesheet" href="/css/print.css"><style>${page}</style></head><body class="${opts.receipt ? 'receipt' : 'page'}">${html}</body></html>`;
  },
  print(html, opts) {
    opts = opts || {};
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    let printed = false;
    const go = () => { if (printed) return; printed = true; frame.contentWindow.focus(); frame.contentWindow.print(); setTimeout(() => frame.remove(), 60000); };
    frame.onload = () => setTimeout(go, 150);
    frame.srcdoc = Printer.doc(html, opts);
  },
  preview(html, opts) {
    opts = opts || {};
    return UI.dialog({
      title: opts.title || 'Print Preview', width: opts.receipt ? 420 : 900, className: 'preview',
      body: `<iframe class="preview-frame ${opts.receipt ? 'receipt' : 'page'}"></iframe>`,
      onOpen: (body) => { $('iframe', body).srcdoc = Printer.doc(html, opts); },
      buttons: [...(opts.extra || []), { label: 'Close', value: null }, { label: '🖨 Print', primary: true, action: () => { Printer.print(html, opts); return false; } }],
    });
  },
};

// CSV for any on-screen table
function downloadCSV(filename, columns, rows) {
  const escv = (v) => { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = '﻿' + [columns.map((c) => escv(c.label)).join(','), ...rows.map((r) => columns.map((c) => escv(r[c.key])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
function chooseFile(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '';
    i.onchange = () => resolve(i.files[0] || null);
    i.click();
  });
}

const Views = {};
