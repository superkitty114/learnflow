// Application shell: login, menus, toolbar, window manager, sticky notes.
'use strict';

const App = { user: null, settings: {}, roles: {} };
App.can = (perm) => !!App.user && (App.user.perms.includes('*') || App.user.perms.includes(perm));
App.levelName = (n) => (App.settings.price_level_names || [])[(n || 1) - 1] || `Price ${n}`;

// ---------------- Window manager ----------------
const WM = {
  wins: [], active: null, seq: 0,
  open(view, args, key) {
    key = key || view;
    const existing = WM.wins.find((w) => w.key === key);
    if (existing) { WM.activate(existing); if (existing.onReopen) existing.onReopen(args); return existing; }
    const v = Views[view];
    if (!v) { UI.error('Screen not found: ' + view); return null; }
    if (v.perm && !App.can(v.perm)) { UI.error('You do not have permission to open ' + (v.title || view) + '.'); return null; }
    const win = {
      id: ++WM.seq, key, view, title: v.title || view, side: [], el: el(`<div class="window" data-view="${view}"></div>`),
      setTitle(t) { win.title = t; WM.renderTabs(); if (WM.active === win) $('#ws-title').textContent = t; },
      setSide(btns) { win.side = btns || []; if (WM.active === win) WM.renderSide(); },
      close: (force) => WM.close(win, force),
    };
    $('#windows').appendChild(win.el);
    WM.wins.push(win);
    WM.activate(win);
    try { const r = v.render(win, args || {}); if (r && r.catch) r.catch((e) => UI.error(e.message)); } catch (e) { UI.error(e.message); console.error(e); }
    return win;
  },
  activate(win) {
    WM.active = win;
    for (const w of WM.wins) w.el.classList.toggle('active', w === win);
    $('#ws-title').textContent = win.title;
    WM.renderTabs(); WM.renderSide();
    if (win.onActivate) win.onActivate();
  },
  async close(win, force) {
    if (!force && win.canClose && !(await win.canClose())) return;
    win.el.remove();
    WM.wins = WM.wins.filter((w) => w !== win);
    if (win.onClose) win.onClose();
    if (WM.active === win) { const next = WM.wins[WM.wins.length - 1]; if (next) WM.activate(next); else WM.open('home'); }
    else WM.renderTabs();
  },
  closeAll() { for (const w of [...WM.wins]) { w.el.remove(); } WM.wins = []; WM.active = null; },
  renderTabs() {
    $('#tabs').innerHTML = WM.wins.map((w) => `<div class="tab ${w === WM.active ? 'active' : ''}" data-id="${w.id}"><span>${esc(w.title)}</span>${w.view !== 'home' ? '<b class="tab-x" title="Close">✕</b>' : ''}</div>`).join('');
  },
  renderSide() {
    const w = WM.active; const box = $('#side-buttons');
    const btns = (w && w.side.length ? w.side : Views.home.sideButtons()).filter((b) => !b.perm || App.can(b.perm));
    box.innerHTML = btns.map((b, i) => b.sep ? '<div class="side-sep"></div>' : `<button class="side-btn" data-i="${i}" title="${esc(b.hint || '')}">${esc(b.label)}${b.key ? `<small>${esc(b.key)}</small>` : ''}</button>`).join('');
    $$('.side-btn', box).forEach((btn) => { btn.onclick = () => { const b = btns[+btn.dataset.i]; try { const r = b.action(); if (r && r.catch) r.catch((e) => UI.error(e.message)); } catch (e) { UI.error(e.message); } }; });
  },
};

// ---------------- Menus ----------------
function menus() {
  const go = (v, a, k) => () => WM.open(v, a, k);
  return {
    File: [
      ['Preferences…', go('preferences'), 'settings'], ['Import Data (from QuickBooks POS, Excel, CSV)…', go('importer'), 'import'],
      ['Export Lists to Excel (CSV)…', () => Views.importer.exportMenu()], '-',
      ['Back Up Data…', go('backups'), 'settings'], ['Restore Data…', go('backups'), 'settings'], '-',
      ['Change My PIN…', () => changePin()], ['Set This Register\'s Name…', () => setWorkstation()], '-',
      ['Switch User / Log Off', () => logout()], ['Lock Screen', () => logout(true)],
    ],
    'Point of Sale': [
      ['Make a Sale', () => Views.sale.newSale(), 'sales', 'F2'], ['Accept Return', () => Views.sale.newSale({ returnMode: true }), 'sales'],
      ['Sales History', go('history'), 'sales'], ['Held Receipts', go('held'), 'sales'], '-',
      ['Customer Orders & Layaways', go('orders', { kind: 'orders' }, 'orders'), 'sales'], ['New Customer Order', () => Views.orders.edit(null, { kind: 'special' }), 'sales'],
      ['Quotes / Estimates', go('orders', { kind: 'quote' }, 'quotes'), 'sales'], ['New Quote', () => Views.orders.edit(null, { kind: 'quote' }), 'sales'], '-',
      ['Take Payment on Account', () => Views.customers.takePayment(), 'sales'], ['Gift Card Balance / Lookup', () => Views.customers.giftLookup(), 'sales'], '-',
      ['Pay Out from Drawer…', () => Views.eod.drawer('payout'), 'drawer'], ['Pay In to Drawer…', () => Views.eod.drawer('payin'), 'drawer'],
      ['No Sale (Open Drawer)', () => Views.eod.drawer('no_sale'), 'drawer'], '-', ['End of Day', go('eod'), 'eod'],
    ],
    Customers: [
      ['Customer List', go('customers'), 'customers', 'F4'], ['New Customer…', () => Views.customers.edit(null), 'customers.edit'],
      ['Take Payment on Account', () => Views.customers.takePayment(), 'sales'], ['Print Customer Statements', () => Views.customers.statementsMenu(), 'customers'],
      ['Reward Manager', go('rewards'), 'customers'], ['Gift Cards', go('giftcards'), 'giftcards'],
    ],
    Inventory: [
      ['Item List', go('items'), 'inventory', 'F3'], ['New Item…', () => Views.items.edit(null), 'inventory.edit'], ['Department List', go('departments'), 'inventory'], '-',
      ['Adjust Quantity / Cost…', () => Views.items.adjust('qty'), 'inventory.adjust'], ['Physical Inventory Count…', () => Views.items.adjust('count'), 'inventory.adjust'],
      ['Adjustment History', go('adjustments'), 'inventory'], ['Change Prices for Many Items…', go('items'), 'inventory.edit'], '-',
      ['Print Price Tags & Barcode Labels…', () => Views.labels.open([]), 'inventory'], ['Inventory Reminders (low stock)', () => Views.reports.run('reorder'), 'inventory'],
    ],
    Purchasing: [
      ['Purchase Orders', go('pos'), 'purchasing'], ['New Purchase Order…', () => Views.purchasing.editPO(null), 'purchasing'], '-',
      ['Receive Items (Receiving Voucher)…', () => Views.purchasing.editVoucher(null), 'purchasing'], ['Held Vouchers', go('vouchers', { status: 'held' }, 'vouchers'), 'purchasing'],
      ['Receiving History', go('vouchers', { status: 'completed' }, 'vouchers'), 'purchasing'], ['Return Items to Vendor…', () => Views.purchasing.editVoucher(null, { kind: 'return' }), 'purchasing'], '-',
      ['Vendor List', go('vendors'), 'purchasing'],
    ],
    Employees: [
      ['Clock In / Out…', () => clockInOut()], ['Time Clock History', go('timeclock')], '-', ['Employee List', go('employees'), 'employees.view'],
    ],
    Financial: [
      ['End of Day', go('eod'), 'eod'], ['End of Day History', () => Views.reports.run('eod_history'), 'reports'], ['Sales Tax Report', () => Views.reports.run('sales_tax'), 'reports'],
      ['Customer Account Balances', () => Views.reports.run('ar'), 'reports'], ['Gift Card Liability', () => Views.reports.run('gift_cards'), 'reports'],
    ],
    Reports: [['Report Center', go('reports'), 'reports'], '-', ['Sales Summary', () => Views.reports.run('sales_summary'), 'reports'], ['Sales by Item', () => Views.reports.run('sales_by_item'), 'reports'],
      ['Sales by Department', () => Views.reports.run('sales_by_department'), 'reports'], ['Sales by Associate', () => Views.reports.run('sales_by_employee'), 'reports'],
      ['Inventory Valuation', () => Views.reports.run('inventory_value'), 'inventory.cost'], ['Reorder / Low Stock', () => Views.reports.run('reorder'), 'inventory'],
      ['Activity Log', () => Views.reports.run('audit'), 'settings']],
    Windows: 'windows',
    Help: [['Getting Started & Keyboard Shortcuts', go('help')], ['Moving from QuickBooks POS', go('help', { topic: 'import' }, 'help')], ['System Information', go('system'), 'settings']],
  };
}

function iWantTo() {
  return [
    ['Make a sale', () => Views.sale.newSale(), 'sales'], ['Return an item', () => Views.sale.newSale({ returnMode: true }), 'sales'],
    ['Take a payment on account', () => Views.customers.takePayment(), 'sales'], ['Create a customer order / layaway', () => Views.orders.edit(null, { kind: 'special' }), 'sales'],
    ['Create a quote / estimate', () => Views.orders.edit(null, { kind: 'quote' }), 'sales'], ['Recall a held receipt', () => WM.open('held'), 'sales'],
    ['Look up a gift card balance', () => Views.customers.giftLookup(), 'sales'], '-',
    ['Add a new item', () => Views.items.edit(null), 'inventory.edit'], ['Add a new customer', () => Views.customers.edit(null), 'customers.edit'],
    ['Receive items', () => Views.purchasing.editVoucher(null), 'purchasing'], ['Create a purchase order', () => Views.purchasing.editPO(null), 'purchasing'],
    ['Adjust inventory quantity', () => Views.items.adjust('qty'), 'inventory.adjust'], ['Print price tags', () => Views.labels.open([]), 'inventory'], '-',
    ['Clock in or out', () => clockInOut()], ['Pay out cash from the drawer', () => Views.eod.drawer('payout'), 'drawer'], ['Close the day (End of Day)', () => WM.open('eod'), 'eod'],
    ['Import my QuickBooks POS data', () => WM.open('importer'), 'import'],
  ];
}

function showMenu(anchor, items) {
  closeMenus();
  const m = el('<div class="dropdown"></div>');
  if (items === 'windows') {
    items = WM.wins.map((w) => [(w === WM.active ? '✓ ' : '   ') + w.title, () => WM.activate(w)]);
    items.push('-', ['Close Current Window', () => WM.active && WM.close(WM.active)], ['Close All Windows', async () => { for (const w of [...WM.wins]) if (w.view !== 'home') await WM.close(w); }]);
  }
  for (const it of items) {
    if (it === '-') { m.appendChild(el('<div class="dd-sep"></div>')); continue; }
    const [label, fn, perm, key] = it;
    const allowed = !perm || App.can(perm);
    const row = el(`<div class="dd-item ${allowed ? '' : 'disabled'}"><span>${esc(label)}</span><small>${esc(key || '')}</small></div>`);
    if (allowed) row.onclick = () => { closeMenus(); try { const r = fn(); if (r && r.catch) r.catch((e) => UI.error(e.message)); } catch (e) { UI.error(e.message); } };
    m.appendChild(row);
  }
  const r = anchor.getBoundingClientRect();
  m.style.left = r.left + 'px'; m.style.top = r.bottom + 'px';
  document.body.appendChild(m);
  anchor.classList.add('open');
}
function closeMenus() { $$('.dropdown').forEach((d) => d.remove()); $$('.menubar .open, .toolbar .open').forEach((x) => x.classList.remove('open')); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.dropdown') && !e.target.closest('[data-menu]')) closeMenus(); });

// ---------------- Shell ----------------
function renderShell() {
  document.body.innerHTML = `
  <div id="app">
    <div class="titlebar"><span class="app-icon">▣</span><span id="tb-company"></span><span class="tb-sep">—</span><span>Store POS</span><span class="tb-ws" id="tb-ws"></span></div>
    <div class="menubar">${Object.keys(menus()).map((m) => `<span class="menu" data-menu="${m}">${m}</span>`).join('')}
      <span class="spacer"></span><span class="clock" id="clock"></span><span class="userbox" id="userbox" title="Click to log off"></span></div>
    <div class="toolbar">
      <button class="tbtn" id="tb-home">🏠 Home</button>
      <button class="tbtn" data-menu="Windows" id="tb-windows">🗗 Windows ▾</button>
      <button class="tbtn iwant" data-menu="iwant" id="tb-iwant">▶ I Want to… ▾</button>
      <span class="search-label">Search</span>
      <div class="qf-wrap"><input id="quickfind" placeholder="Quick Find: customer, item, receipt #, phone, UPC…" autocomplete="off"><div id="qf-results"></div></div>
      <span class="spacer"></span><span id="ws-title" class="ws-title"></span>
    </div>
    <div class="main">
      <aside class="leftnav" id="leftnav"><div id="side-buttons"></div><div class="nav-foot"><span id="side-min">◀ Minimize</span></div></aside>
      <section class="workspace"><div class="tabs" id="tabs"></div><div id="windows"></div></section>
      <aside class="notes" id="notes">
        <div class="notes-top"><input id="notes-q" placeholder="Search notes"><button class="mini" id="note-add" title="New note">＋</button></div>
        <div class="notes-list" id="notes-list"></div>
        <div class="nav-foot"><span id="notes-min">Minimize ▶</span><span>Notes</span></div>
      </aside>
    </div>
    <div class="statusbar"><span id="sb-left"></span><span class="spacer"></span><span id="sb-server">● Connected</span></div>
  </div>`;
  $('#tb-company').textContent = App.settings.company_name;
  $('#tb-ws').textContent = API.ws;
  $('#userbox').textContent = `👤 ${App.user.first_name} (${App.user.role_name})`;
  $('#userbox').onclick = () => logout();
  $('#sb-left').textContent = `Register: ${API.ws}   •   Logged in: ${App.user.first_name} ${App.user.last_name || ''}`;
  $$('.menubar .menu').forEach((m) => { m.onclick = () => showMenu(m, menus()[m.dataset.menu]); m.onmouseenter = () => { if ($('.dropdown') && !m.classList.contains('open')) showMenu(m, menus()[m.dataset.menu]); }; });
  $('#tb-windows').onclick = (e) => showMenu(e.currentTarget, 'windows');
  $('#tb-iwant').onclick = (e) => showMenu(e.currentTarget, iWantTo());
  $('#tb-home').onclick = () => WM.open('home');
  $('#tabs').onclick = (e) => {
    const t = e.target.closest('.tab'); if (!t) return;
    const w = WM.wins.find((x) => x.id === +t.dataset.id);
    if (e.target.classList.contains('tab-x')) WM.close(w); else WM.activate(w);
  };
  $('#side-min').onclick = () => document.getElementById('app').classList.toggle('nav-min');
  $('#notes-min').onclick = () => { document.getElementById('app').classList.toggle('notes-min'); localStorage.setItem('pos.notesMin', document.getElementById('app').classList.contains('notes-min') ? '1' : ''); };
  if (localStorage.getItem('pos.notesMin')) document.getElementById('app').classList.add('notes-min');
  tick(); setInterval(tick, 15000);
  QuickFind.init();
  Notes.init();
  setInterval(ping, 20000);
}
function tick() {
  const d = new Date();
  const c = $('#clock'); if (c) c.textContent = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ' ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
async function ping() {
  try { await API.get('/me'); $('#sb-server').textContent = '● Connected'; $('#sb-server').className = ''; }
  catch (e) { $('#sb-server').textContent = '● Server not reachable'; $('#sb-server').className = 'bad'; }
}

// ---------------- Quick Find ----------------
const QuickFind = {
  init() {
    const inp = $('#quickfind'); const box = $('#qf-results');
    const run = debounce(async () => {
      const q = inp.value.trim();
      if (q.length < 2) { box.innerHTML = ''; box.style.display = 'none'; return; }
      const tasks = [App.can('customers') ? API.get('/customers' + API.qs({ q })) : [], App.can('inventory') ? API.get('/items' + API.qs({ q, limit: 15 })) : [],
        /^\d+$/.test(q) && App.can('sales') ? API.get('/receipts/by-no/' + q).catch(() => null) : null];
      const [cs, its, rc] = await Promise.all(tasks.map((p) => Promise.resolve(p).catch(() => [])));
      const parts = [];
      if (rc) parts.push(`<div class="qf-h">Receipt</div><div class="qf-r" data-t="r" data-id="${rc.id}">Receipt #${rc.receipt_no} — ${fmtDate(rc.ts)} — ${money(rc.total)}</div>`);
      if (cs && cs.length) parts.push('<div class="qf-h">Customers</div>' + cs.slice(0, 8).map((c) => `<div class="qf-r" data-t="c" data-id="${c.id}">${esc(lastFirst(c))} ${c.company && c.first_name ? '· ' + esc(c.company) : ''} <small>${esc(c.phone || '')}</small></div>`).join(''));
      if (its && its.length) parts.push('<div class="qf-h">Items</div>' + its.slice(0, 10).map((i) => `<div class="qf-r" data-t="i" data-id="${i.id}">#${i.item_no} ${esc(i.name)} <small>${money(i.price)} · ${num(i.qty)} on hand</small></div>`).join(''));
      box.innerHTML = parts.join('') || '<div class="qf-none">No matches</div>';
      box.style.display = 'block';
    }, 250);
    inp.addEventListener('input', run);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { inp.value = ''; box.style.display = 'none'; } if (e.key === 'Enter') { const f = $('.qf-r', box); if (f) f.click(); } });
    box.addEventListener('mousedown', (e) => {
      const r = e.target.closest('.qf-r'); if (!r) return;
      e.preventDefault(); box.style.display = 'none'; inp.value = '';
      if (r.dataset.t === 'c') WM.open('customer', { id: +r.dataset.id }, 'customer:' + r.dataset.id);
      if (r.dataset.t === 'i') Views.items.edit(+r.dataset.id);
      if (r.dataset.t === 'r') Views.history.show(+r.dataset.id);
    });
    inp.addEventListener('blur', () => setTimeout(() => { box.style.display = 'none'; }, 200));
  },
};

// ---------------- Sticky notes (shared across registers) ----------------
const Notes = {
  list: [], editing: null,
  async init() {
    $('#note-add').onclick = async () => { const n = await API.post('/notes', { text: '' }); Notes.editing = n.id; await Notes.load(); };
    $('#notes-q').oninput = () => Notes.render();
    await Notes.load();
    setInterval(() => { if (!Notes.editing) Notes.load(); }, 30000);
  },
  async load() {
    try {
      const [list, dash] = await Promise.all([API.get('/notes'), API.get('/dashboard')]);
      Notes.list = list; Notes.dash = dash; Notes.render();
    } catch (_) { /* offline */ }
  },
  render() {
    const q = ($('#notes-q').value || '').toLowerCase();
    const box = $('#notes-list');
    const d = Notes.dash || {};
    const reminders = [];
    if (d.lowStock) reminders.push(`<a data-r="reorder">${d.lowStock} item(s) at or below reorder point</a>`);
    if (d.negative) reminders.push(`<a data-r="negative_stock">${d.negative} item(s) with negative stock</a>`);
    if (d.dueOrders) reminders.push(`<a data-w="orders">${d.dueOrders} customer order(s) due</a>`);
    if (d.heldVouchers) reminders.push(`<a data-w="vouchers">${d.heldVouchers} held receiving voucher(s)</a>`);
    if (d.held) reminders.push(`<a data-w="held">${d.held} held receipt(s)</a>`);
    box.innerHTML = (reminders.length ? `<div class="note blue reminder"><b>You have reminders:</b>${reminders.map((r) => `<div>• ${r}</div>`).join('')}</div>` : '') +
      Notes.list.filter((n) => !q || (n.text || '').toLowerCase().includes(q)).map((n) => `<div class="note ${esc(n.color || 'yellow')}" data-id="${n.id}">
        ${Notes.editing === n.id ? `<textarea>${esc(n.text)}</textarea><div class="note-tools"><span data-c="yellow" class="sw yellow"></span><span data-c="pink" class="sw pink"></span><span data-c="green" class="sw green"></span><span data-c="blue" class="sw blue"></span><b class="note-del" title="Delete">🗑</b><b class="note-done">Done</b></div>`
    : `<div class="note-text">${esc(n.text || '(empty note — click to type)')}</div>`}
        <div class="note-foot">${fmtDate(n.updated_at || n.ts)} · ${esc(n.author || '')}</div></div>`).join('');
    $$('[data-r]', box).forEach((a) => { a.onclick = () => Views.reports.run(a.dataset.r); });
    $$('[data-w]', box).forEach((a) => { a.onclick = () => WM.open(a.dataset.w); });
    $$('.note[data-id]', box).forEach((nEl) => {
      const id = +nEl.dataset.id;
      if (Notes.editing === id) {
        const ta = $('textarea', nEl); ta.focus();
        const save = async (color) => { await API.put('/notes/' + id, { text: ta.value, color }); };
        $$('.sw', nEl).forEach((s) => { s.onmousedown = async (e) => { e.preventDefault(); await save(s.dataset.c); await Notes.load(); }; });
        $('.note-del', nEl).onmousedown = async (e) => { e.preventDefault(); if (await UI.confirm('Delete this note?')) { await API.del('/notes/' + id); Notes.editing = null; Notes.load(); } };
        $('.note-done', nEl).onmousedown = async (e) => { e.preventDefault(); await save(); Notes.editing = null; Notes.load(); };
        ta.onblur = async () => { await save(); Notes.editing = null; Notes.load(); };
      } else nEl.onclick = () => { Notes.editing = id; Notes.render(); };
    });
  },
};

// ---------------- Login / setup ----------------
async function boot() {
  let status;
  try { status = await API.get('/status'); } catch (e) { document.body.innerHTML = `<div class="login-screen"><div class="login-box"><h2>Cannot reach the POS server</h2><p>${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Try Again</button></div></div>`; return; }
  if (!status.setup_complete) return setupScreen();
  if (API.token) {
    try { const me = await API.get('/me'); return startApp(me); } catch (_) { API.token = ''; localStorage.removeItem('pos.token'); }
  }
  loginScreen(status);
}

function loginScreen(status) {
  WM.closeAll();
  document.body.innerHTML = `<div class="login-screen"><div class="login-box">
    <div class="login-brand"><span class="app-icon big">▣</span><div><h1>${esc(status.company_name)}</h1><div class="sub">Store POS · ${esc(API.ws)}</div></div></div>
    <label>Login name</label><select id="lg-user">${status.employees.map((e) => `<option value="${esc(e.login)}" ${localStorage.getItem('pos.lastLogin') === e.login ? 'selected' : ''}>${esc(e.first_name)} ${esc(e.last_name || '')} (${esc(e.login)})</option>`).join('')}</select>
    <label>PIN</label><input id="lg-pin" type="password" inputmode="numeric" autocomplete="off">
    <div class="login-err" id="lg-err"></div>
    <div class="login-btns"><button class="btn" id="lg-clock">⏱ Clock In / Out</button><button class="btn primary" id="lg-go">Log In</button></div>
    <div class="login-foot"><a id="lg-ws">Register name: ${esc(API.ws)} (change)</a></div>
  </div></div>`;
  const go = async () => {
    try {
      const r = await API.post('/login', { login: $('#lg-user').value, pin: $('#lg-pin').value });
      API.token = r.token; localStorage.setItem('pos.token', r.token); localStorage.setItem('pos.lastLogin', $('#lg-user').value);
      startApp(await API.get('/me'));
    } catch (e) { $('#lg-err').textContent = e.message; $('#lg-pin').value = ''; $('#lg-pin').focus(); }
  };
  $('#lg-go').onclick = go;
  $('#lg-pin').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  $('#lg-clock').onclick = () => clockInOut($('#lg-user').value);
  $('#lg-ws').onclick = async () => { await setWorkstation(); loginScreen(status); };
  $('#lg-pin').focus();
}

function setupScreen() {
  const fields = [
    { type: 'section', label: 'Your business' },
    { key: 'company_name', label: 'Business name', required: true }, { key: 'company_street', label: 'Street' },
    { key: 'company_city', label: 'City' }, { key: 'company_state', label: 'State', default: 'PA' }, { key: 'company_zip', label: 'ZIP' },
    { key: 'company_phone', label: 'Phone' }, { key: 'tax_rate', label: 'Sales tax rate %', type: 'number', default: 8, hint: 'Philadelphia is 8% (6% PA + 2% local). Check with your accountant.' },
    { type: 'section', label: 'Owner account (full access)' },
    { key: 'owner_first', label: 'Your first name', required: true }, { key: 'owner_last', label: 'Last name' },
    { key: 'owner_login', label: 'Login name', required: true, hint: 'Short name you will pick at log in, e.g. "boss"' },
    { key: 'owner_pin', label: 'PIN (4+ digits)', type: 'password', required: true },
    { type: 'section', label: 'This computer' },
    { key: 'ws', label: 'Register name', default: 'Register 1', hint: 'Each computer gets its own name, e.g. "Register 1", "Back Office".' },
    { key: 'sample_data', label: 'Practice data', type: 'checkbox', text: 'Add a few sample items & customers to practice with' },
  ];
  document.body.innerHTML = `<div class="login-screen"><div class="login-box setup"><div class="login-brand"><span class="app-icon big">▣</span><div><h1>Welcome to Store POS</h1><div class="sub">One-time setup. This computer will be the server that keeps your data.</div></div></div>
    ${UI.formHTML(fields, {})}<div class="login-err" id="su-err"></div><div class="login-btns"><button class="btn primary" id="su-go">Finish Setup</button></div></div></div>`;
  $('#su-go').onclick = async () => {
    try {
      const v = UI.readForm(document.body, fields);
      if (String(v.owner_pin).length < 4) throw new Error('PIN must be at least 4 digits.');
      API.ws = v.ws || 'Register 1'; localStorage.setItem('pos.ws', API.ws);
      await API.post('/setup', v);
      const r = await API.post('/login', { login: v.owner_login, pin: v.owner_pin });
      API.token = r.token; localStorage.setItem('pos.token', r.token);
      startApp(await API.get('/me'));
      setTimeout(() => WM.open('help', { topic: 'welcome' }), 300);
    } catch (e) { $('#su-err').textContent = e.message; }
  };
}

function startApp(me) {
  App.user = me.user; App.settings = me.settings; App.roles = me.roles;
  API.onAuthLost = () => { API.token = ''; localStorage.removeItem('pos.token'); boot(); };
  renderShell();
  WM.open('home');
}
async function refreshSettings() { const me = await API.get('/me'); App.settings = me.settings; $('#tb-company').textContent = App.settings.company_name; }

async function logout(lock) {
  const busy = WM.wins.find((w) => w.view === 'sale' && w.dirty && w.dirty());
  if (busy && !(await UI.confirm('A sale is in progress on this register. Log off anyway? (Put it on hold first to keep it.)'))) return;
  try { await API.post('/logout'); } catch (_) { /* ignore */ }
  API.token = ''; localStorage.removeItem('pos.token');
  boot();
}

async function setWorkstation() {
  const v = await UI.prompt('Name for this register / computer', API.ws, 'Register Name');
  if (v) { API.ws = v.trim(); localStorage.setItem('pos.ws', API.ws); if ($('#tb-ws')) $('#tb-ws').textContent = API.ws; }
}
async function changePin() {
  await UI.form('Change My PIN', [{ key: 'old_pin', label: 'Current PIN', type: 'password' }, { key: 'new_pin', label: 'New PIN', type: 'password' }, { key: 'new2', label: 'Repeat new PIN', type: 'password' }], {}, {
    save: async (v) => { if (v.new_pin !== v.new2) throw new Error('New PINs do not match.'); await API.post('/change-pin', v); UI.toast('PIN changed'); },
  });
}
async function clockInOut(login) {
  const emps = await API.get('/status').then((s) => s.employees);
  await UI.form('Clock In / Out', [
    { key: 'login', label: 'Employee', type: 'select', options: emps.map((e) => ({ value: e.login, label: `${e.first_name} ${e.last_name || ''}` })) },
    { key: 'pin', label: 'PIN', type: 'password' }, { key: 'notes', label: 'Note (optional)' }],
  { login: login || (App.user && App.user.login) }, {
    ok: 'Punch',
    save: async (v) => {
      const r = await API.post('/timeclock/punch', v);
      UI.alert(r.action === 'in' ? `${r.name} clocked IN at ${fmtDateTime(r.time)}.` : `${r.name} clocked OUT at ${fmtDateTime(r.time)}.\nShift: ${r.hours} hours.`, 'Time Clock');
    },
  });
}

// Global keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (!App.user || $('.modal-back')) return;
  const map = { F2: () => Views.sale.newSale(), F3: () => WM.open('items'), F4: () => WM.open('customers') };
  if (map[e.key] && !(WM.active && WM.active.onKey && WM.active.onKey(e))) { e.preventDefault(); map[e.key](); return; }
  if (WM.active && WM.active.onKey) WM.active.onKey(e);
});
window.addEventListener('beforeunload', (e) => {
  if (WM.wins.some((w) => w.view === 'sale' && w.dirty && w.dirty())) { e.preventDefault(); e.returnValue = ''; }
});

boot();
