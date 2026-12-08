// Customers: list, detail, edit, account payments, statements, rewards, gift cards.
'use strict';

const CUSTOMER_FIELDS = () => [
  { type: 'section', label: 'Name & contact' },
  { key: 'first_name', label: 'First name' }, { key: 'last_name', label: 'Last name' }, { key: 'company', label: 'Company' },
  { key: 'phone', label: 'Phone' }, { key: 'phone2', label: 'Phone 2 / cell' }, { key: 'email', label: 'Email', type: 'email' },
  { type: 'section', label: 'Address' },
  { key: 'street', label: 'Street' }, { key: 'street2', label: 'Street 2' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'zip', label: 'ZIP' },
  { key: 'ship_street', label: 'Ship-to street', hint: 'Leave blank to use the address above' }, { key: 'ship_city', label: 'Ship-to city' }, { key: 'ship_state', label: 'Ship-to state' }, { key: 'ship_zip', label: 'Ship-to ZIP' },
  { type: 'section', label: 'Pricing & tax' },
  { key: 'customer_type', label: 'Customer type', type: 'select', options: ['', 'Retail', 'Contractor', 'Wholesale', 'Business', 'Employee'] },
  { key: 'price_level', label: 'Price level', type: 'select', options: [1, 2, 3, 4].map((n) => ({ value: n, label: `${n} - ${App.levelName(n)}` })) },
  { key: 'discount_pct', label: 'Standard discount %', type: 'number' },
  { key: 'tax_exempt', label: 'Tax exempt', type: 'checkbox', text: 'Do not charge sales tax' }, { key: 'tax_id', label: 'Tax-exempt / resale #' },
  { type: 'section', label: 'Charge account & rewards' },
  { key: 'account_enabled', label: 'Charge account', type: 'checkbox', text: 'Can charge purchases to account (house account)', readonly: !App.can('customers.account') },
  { key: 'credit_limit', label: 'Credit limit', type: 'money', readonly: !App.can('customers.account'), hint: '0 = no limit' },
  { key: 'rewards_member', label: 'Rewards', type: 'checkbox', text: 'Earns reward points' },
  { type: 'section', label: 'Notes' },
  { key: 'alert', label: 'Pop-up alert', hint: 'Shows to the cashier when this customer is chosen', wide: true },
  { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
  { key: 'active', label: 'Status', type: 'checkbox', text: 'Active' },
];

Views.customers = {
  title: 'Customer List', perm: 'customers',
  async render(win) {
    win.el.innerHTML = `<div class="list-view"><div class="filters"><input class="q" placeholder="Search name, phone, company, email, customer #" style="width:300px">
      <label>Type <select class="type"><option value="">All</option><option>Retail</option><option>Contractor</option><option>Wholesale</option><option>Business</option></select></label>
      <label><input type="checkbox" class="bal"> Has balance</label><label><input type="checkbox" class="inactive"> Include inactive</label>
      <button class="btn primary new">New Customer</button><button class="btn csv">Export</button></div><div class="g"></div><div class="list-foot"></div></div>`;
    const grid = UI.grid($('.g', win.el), {
      columns: [{ key: 'customer_no', label: '#', type: 'number', width: 55 }, { key: 'last_name', label: 'Last Name' }, { key: 'first_name', label: 'First Name' }, { key: 'company', label: 'Company' },
        { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'customer_type', label: 'Type' }, { key: 'price_level', label: 'Price Lvl', width: 60 },
        { key: 'balance', label: 'Balance', type: 'money' }, { key: 'reward_points', label: 'Points', type: 'number', width: 60 }, { key: 'last_purchase', label: 'Last Purchase', type: 'date' }],
      onOpen: (r) => WM.open('customer', { id: r.id }, 'customer:' + r.id),
    });
    const load = debounce(async () => {
      const rows = await API.get('/customers' + API.qs({ q: $('.q', win.el).value, type: $('.type', win.el).value, balance: $('.bal', win.el).checked ? 1 : '', status: $('.inactive', win.el).checked ? 'all' : '' }));
      grid.setRows(rows); $('.list-foot', win.el).textContent = `${rows.length} customers`;
    }, 200);
    $$('.q,.type,.bal,.inactive', win.el).forEach((x) => { x.oninput = load; x.onchange = load; });
    $('.new', win.el).onclick = async () => { if (await Views.customers.edit(null)) load(); };
    $('.csv', win.el).onclick = () => API.download('/export/customers');
    win.setSide([
      { label: 'New Customer', action: async () => { if (await Views.customers.edit(null)) load(); }, perm: 'customers.edit' },
      { label: 'Edit Customer', action: async () => { const r = grid.current(); if (r && await Views.customers.edit(r.id)) load(); }, perm: 'customers.edit' },
      { label: 'Customer Details', action: () => { const r = grid.current(); if (r) WM.open('customer', { id: r.id }, 'customer:' + r.id); } },
      { label: 'Make a Sale for Customer', action: () => { const r = grid.current(); if (r) Views.sale.newSale({ customer: r.id }); } },
      { label: 'Take Payment', action: () => { const r = grid.current(); Views.customers.takePayment(r).then(load); } },
      { label: 'Print Statement', action: () => { const r = grid.current(); if (r) Views.customers.statement(r.id); } },
      { label: 'Merge Duplicates', action: () => Views.customers.merge(grid.current()).then(load), perm: 'customers.account' },
    ]);
    win.onActivate = load;
    load();
    setTimeout(() => $('.q', win.el).focus(), 50);
  },

  async edit(id, presetName) {
    const c = id ? await API.get('/customers/' + id) : { active: 1, rewards_member: 1, price_level: 1 };
    if (!id && presetName) {
      if (/^[\d\s()+-]{7,}$/.test(presetName)) c.phone = presetName;
      else { const p = presetName.trim().split(/\s+/); c.first_name = p.shift(); c.last_name = p.join(' '); }
    }
    return UI.form(id ? `Edit Customer — ${lastFirst(c)}` : 'New Customer', CUSTOMER_FIELDS(), c, {
      width: 760, save: async (v) => (id ? API.put('/customers/' + id, v) : API.post('/customers', v)),
    });
  },

  async takePayment(c) {
    if (!c || !c.id) c = await UI.pick('customer', '');
    if (!c) return;
    c = await API.get('/customers/' + c.id);
    const v = await UI.form(`Payment on Account — ${fullName(c)}`, [
      { key: 'amount', label: 'Payment amount', type: 'money', required: true },
      { key: 'tender', label: 'Paid by', type: 'select', options: ['Cash', 'Check', 'Credit', 'Debit', 'Other'] },
      { key: 'reference', label: 'Check # / card last 4' }, { key: 'tendered', label: 'Cash received (for change)', type: 'money' }, { key: 'notes', label: 'Memo' },
    ], { amount: c.balance > 0 ? c.balance : '', tender: 'Check' }, { intro: `Current balance: <b>${money(c.balance)}</b>`, ok: 'Record Payment' });
    if (!v) return;
    const r = await API.post(`/customers/${c.id}/payment`, v);
    const rc = await API.get('/receipts/' + r.receipt_id);
    const ch = v.tender === 'Cash' && v.tendered > v.amount ? `\nChange due: ${money(v.tendered - v.amount)}` : '';
    if (await UI.confirm(`Payment recorded. New balance ${money(r.balance)}.${ch}\n\nPrint a receipt?`, 'Payment Saved', 'Print')) Printer.print(Prints.receipt(rc), { receipt: App.settings.receipt_format !== 'letter' });
  },

  async statement(id) {
    const v = await UI.form('Customer Statement', [{ key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }], { from: daysAgo(30), to: today() }, { ok: 'Preview' });
    if (!v) return;
    const st = await API.get(`/customers/${id}/statement` + API.qs(v));
    Printer.preview(Prints.statement(st), { title: 'Statement' });
  },
  async statementsMenu() {
    const rows = (await API.get('/customers?balance=1')).filter((c) => c.balance > 0);
    if (!rows.length) return UI.alert('No customers have an open balance.');
    const v = await UI.form('Print Statements', [{ key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }], { from: daysAgo(30), to: today() }, { ok: `Print ${rows.length} statements`, intro: `${rows.length} customers have a balance.` });
    if (!v) return;
    const pages = [];
    for (const c of rows) pages.push(Prints.statement(await API.get(`/customers/${c.id}/statement` + API.qs(v))));
    Printer.print(pages.map((p) => `<div class="pagebreak">${p}</div>`).join(''), { title: 'Statements' });
  },

  async merge(c) {
    const keep = c || await UI.pick('customer', ''); if (!keep) return;
    UI.toast('Now pick the duplicate to merge INTO ' + fullName(keep));
    const dup = await UI.pick('customer', ''); if (!dup || dup.id === keep.id) return;
    if (!(await UI.confirm(`Merge "${lastFirst(dup)}" into "${lastFirst(keep)}"? All history, balance and points move over; the duplicate is made inactive.`))) return;
    await API.post('/customers/merge', { keep_id: keep.id, merge_id: dup.id });
    UI.toast('Customers merged');
  },

  async giftLookup() {
    const n = await UI.prompt('Scan or type the gift card #', '', 'Gift Card Balance');
    if (!n) return;
    const g = await API.get('/giftcards/' + encodeURIComponent(n.trim()));
    UI.dialog({ title: `Gift Card ${g.number}`, width: 560, body: `<p class="msg">Balance: <b style="font-size:20px">${money(g.balance)}</b></p>
      <table class="simple"><thead><tr><th>Date</th><th>Receipt</th><th>Amount</th><th>Balance</th><th>Note</th></tr></thead><tbody>${g.tx.map((t) => `<tr><td>${fmtDateTime(t.ts)}</td><td>${t.receipt_no || ''}</td><td>${money(t.amount)}</td><td>${money(t.balance_after)}</td><td>${esc(t.notes || '')}</td></tr>`).join('')}</tbody></table>` });
  },
};

// Customer detail window
Views.customer = {
  title: 'Customer', perm: 'customers',
  async render(win, args) {
    const draw = async () => {
      const c = await API.get('/customers/' + args.id);
      win.setTitle('Customer: ' + lastFirst(c));
      win.el.innerHTML = `<div class="detail">
        <div class="detail-head"><div><h2>${esc(lastFirst(c))}</h2>${c.company && c.first_name ? `<div>${esc(c.company)}</div>` : ''}<div>${esc(c.phone || '')} ${c.phone2 ? '· ' + esc(c.phone2) : ''} ${c.email ? '· ' + esc(c.email) : ''}</div>
          <div>${esc([c.street, c.city, c.state, c.zip].filter(Boolean).join(', '))}</div></div>
          <div class="kpis"><div class="kpi"><span>Account balance</span><b class="${c.balance > 0 ? 'warn' : ''}">${money(c.balance)}</b><small>${c.account_enabled ? `limit ${c.credit_limit ? money(c.credit_limit) : 'none'}` : 'no charge account'}</small></div>
          <div class="kpi"><span>Lifetime sales</span><b>${money(c.stats.total)}</b><small>${c.stats.receipts} receipts</small></div>
          <div class="kpi"><span>Reward points</span><b>${num(c.reward_points)}</b></div><div class="kpi"><span>Price level</span><b>${esc(App.levelName(c.price_level))}</b><small>${c.tax_exempt ? 'TAX EXEMPT' : ''} ${c.discount_pct ? c.discount_pct + '% disc' : ''}</small></div></div></div>
        ${c.alert ? `<div class="callout warn">⚠ ${esc(c.alert)}</div>` : ''}${c.notes ? `<div class="callout">${esc(c.notes)}</div>` : ''}
        <div class="subtabs"><span data-t="hist" class="on">Purchase History</span><span data-t="items">Items Bought</span><span data-t="ledger">Account Activity</span><span data-t="orders">Orders & Quotes</span></div>
        <div class="g"></div></div>`;
      const tabs = {
        hist: { url: `/customers/${c.id}/history`, cols: [{ key: 'receipt_no', label: 'Receipt #', type: 'number' }, { key: 'ts', label: 'Date', type: 'datetime' }, { key: 'kind', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'items', label: 'Items' }, { key: 'total', label: 'Total', type: 'money' }], open: (r) => Views.history.show(r.id) },
        items: { url: `/customers/${c.id}/items`, cols: [{ key: 'item_no', label: 'Item #', type: 'number' }, { key: 'name', label: 'Item' }, { key: 'qty', label: 'Qty', type: 'number' }, { key: 'amount', label: 'Amount', type: 'money' }, { key: 'last', label: 'Last Bought', type: 'date' }], open: (r) => r.item_id && Views.items.edit(r.item_id) },
        ledger: { url: `/customers/${c.id}/ledger`, cols: [{ key: 'ts', label: 'Date', type: 'datetime' }, { key: 'kind', label: 'Type' }, { key: 'ref', label: 'Reference' }, { key: 'amount', label: 'Amount', type: 'money' }, { key: 'balance_after', label: 'Balance', type: 'money' }, { key: 'notes', label: 'Notes' }], open: (r) => r.receipt_id && Views.history.show(r.receipt_id) },
        orders: { url: `/orders?customer_id=${c.id}&status=all`, cols: [{ key: 'order_no', label: 'Order #', type: 'number' }, { key: 'kind', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'ts', label: 'Date', type: 'date' }, { key: 'total', label: 'Total', type: 'money' }, { key: 'deposits', label: 'Deposits', type: 'money' }], open: (r) => Views.orders.edit(r.id) },
      };
      const show = async (t) => {
        $$('.subtabs span', win.el).forEach((s) => s.classList.toggle('on', s.dataset.t === t));
        const g = UI.grid($('.g', win.el), { columns: tabs[t].cols, onOpen: tabs[t].open });
        g.setRows(await API.get(tabs[t].url));
      };
      $$('.subtabs span', win.el).forEach((s) => { s.onclick = () => show(s.dataset.t); });
      show('hist');
      win.setSide([
        { label: 'Make a Sale', action: () => Views.sale.newSale({ customer: c.id }) },
        { label: 'Edit Customer', action: async () => { if (await Views.customers.edit(c.id)) draw(); }, perm: 'customers.edit' },
        { label: 'Take Payment', action: async () => { await Views.customers.takePayment(c); draw(); } },
        { label: 'Print Statement', action: () => Views.customers.statement(c.id) },
        { label: 'New Quote', action: () => Views.orders.edit(null, { kind: 'quote', customer_id: c.id }) },
        { label: 'New Customer Order', action: () => Views.orders.edit(null, { kind: 'special', customer_id: c.id }) },
        { label: 'Adjust Balance', perm: 'customers.account', action: async () => {
          const v = await UI.form('Adjust Account Balance', [{ key: 'amount', label: 'Amount (+ adds to what they owe, − reduces it)', type: 'money', required: true }, { key: 'notes', label: 'Reason', required: true }], {});
          if (v) { await API.post(`/customers/${c.id}/adjust-balance`, v); draw(); }
        } },
        { label: 'Adjust Reward Points', perm: 'customers.account', action: async () => {
          const v = await UI.form('Adjust Reward Points', [{ key: 'points', label: 'Points (+/−)', type: 'number', required: true }, { key: 'notes', label: 'Reason' }], {});
          if (v) { await API.post(`/customers/${c.id}/points`, v); draw(); }
        } },
      ]);
    };
    win.onActivate = () => {};
    await draw();
  },
};

// Reward Manager
Views.rewards = {
  title: 'Reward Manager', perm: 'customers',
  async render(win) {
    const s = App.settings;
    win.el.innerHTML = `<div class="doc-view"><h2>Reward Manager</h2>
      <div class="callout">${s.rewards_enabled === '1' ? `Rewards are <b>ON</b>. Customers earn <b>${esc(s.points_per_dollar)}</b> point(s) per $1 spent (before tax). <b>${esc(s.reward_points_needed)}</b> points = <b>${money(s.reward_value)}</b> off. Redeem with the "Reward" payment button on the sales screen.` : 'Rewards are <b>OFF</b>.'}
      ${App.can('settings') ? ' <a class="lnk cfg">Change settings</a>' : ''}</div><div class="g"></div></div>`;
    const cfg = $('.cfg', win.el);
    if (cfg) cfg.onclick = async () => {
      const v = await UI.form('Rewards Settings', [{ key: 'rewards_enabled', label: 'Rewards program', type: 'checkbox', text: 'Turn on' }, { key: 'points_per_dollar', label: 'Points per $1', type: 'number' },
        { key: 'reward_points_needed', label: 'Points for a reward', type: 'number' }, { key: 'reward_value', label: 'Reward value ($)', type: 'money' }], { ...s, rewards_enabled: s.rewards_enabled === '1' ? 1 : 0 });
      if (v) { await API.put('/settings', { ...v, rewards_enabled: v.rewards_enabled ? '1' : '0' }); await refreshSettings(); Views.rewards.render(win); }
    };
    const rep = await API.get('/reports/rewards').catch(() => ({ columns: [], rows: [] }));
    UI.grid($('.g', win.el), { columns: rep.columns, onOpen: () => {} }).setRows(rep.rows);
  },
};

// Gift card list
Views.giftcards = {
  title: 'Gift Cards', perm: 'giftcards',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="filters"><input class="q" placeholder="Card #"><button class="btn primary look">Look Up Balance</button><button class="btn adj">Adjust Balance</button></div><div class="g"></div></div>';
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'number', label: 'Card #' }, { key: 'issued_at', label: 'Issued', type: 'date' }, { key: 'first_name', label: 'Customer', render: (r) => esc(fullName(r)) }, { key: 'balance', label: 'Balance', type: 'money' }],
      onOpen: (r) => { const i = $('.q', win.el); i.value = r.number; } });
    const load = async () => grid.setRows(await API.get('/giftcards' + API.qs({ q: $('.q', win.el).value })));
    $('.q', win.el).oninput = debounce(load, 200);
    $('.look', win.el).onclick = () => Views.customers.giftLookup();
    $('.adj', win.el).onclick = async () => {
      const r = grid.current(); if (!r) return;
      const v = await UI.form(`Adjust card ${r.number}`, [{ key: 'amount', label: 'Amount (+/−)', type: 'money', required: true }, { key: 'notes', label: 'Reason' }], {});
      if (v) { await API.post(`/giftcards/${encodeURIComponent(r.number)}/adjust`, v); load(); }
    };
    load();
  },
};
