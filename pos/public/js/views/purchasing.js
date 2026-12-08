// Purchasing: purchase orders, receiving vouchers, returns to vendor, vendor list.
'use strict';

Views.purchasing = {
  async editVendor(id, presetName) {
    const v = id ? await API.get('/vendors/' + id) : { company: presetName || '', active: 1 };
    return UI.form(id ? `Vendor — ${v.company}` : 'New Vendor', [
      { key: 'company', label: 'Company', required: true }, { key: 'code', label: 'Vendor code' }, { key: 'contact', label: 'Contact' }, { key: 'phone', label: 'Phone' },
      { key: 'phone2', label: 'Phone 2 / fax' }, { key: 'email', label: 'Email' }, { key: 'street', label: 'Street' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'zip', label: 'ZIP' },
      { key: 'account_no', label: 'Our account #' }, { key: 'terms', label: 'Terms' }, { key: 'notes', label: 'Notes', type: 'textarea', wide: true }, { key: 'active', label: 'Status', type: 'checkbox', text: 'Active' },
    ], v, { width: 640, save: (d) => (id ? API.put('/vendors/' + id, d) : API.post('/vendors', d)) });
  },
  editPO(id, args) { return WM.open('po', { id, ...(args || {}) }, id ? 'po:' + id : 'po:new:' + (++Views.sale.seq)); },
  editVoucher(id, args) { return WM.open('voucher', { id, ...(args || {}) }, id ? 'voucher:' + id : 'voucher:new:' + (++Views.sale.seq)); },
};

Views.vendors = {
  title: 'Vendor List', perm: 'purchasing',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="filters"><input class="q" placeholder="Search vendors"><button class="btn primary new">New Vendor</button><button class="btn csv">Export</button></div><div class="g"></div></div>';
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'company', label: 'Company' }, { key: 'code', label: 'Code' }, { key: 'contact', label: 'Contact' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'terms', label: 'Terms' }, { key: 'items', label: 'Items', type: 'number' }],
      onOpen: async (r) => { if (await Views.purchasing.editVendor(r.id)) load(); } });
    const load = debounce(async () => grid.setRows(await API.get('/vendors' + API.qs({ q: $('.q', win.el).value }))), 200);
    $('.q', win.el).oninput = load;
    $('.new', win.el).onclick = async () => { if (await Views.purchasing.editVendor(null)) load(); };
    $('.csv', win.el).onclick = () => API.download('/export/vendors');
    win.setSide([
      { label: 'New Vendor', action: async () => { if (await Views.purchasing.editVendor(null)) load(); } },
      { label: 'New PO for Vendor', action: () => { const r = grid.current(); if (r) Views.purchasing.editPO(null, { vendor_id: r.id }); } },
      { label: 'Reorder Low Stock', action: () => { const r = grid.current(); if (r) Views.purchasing.editPO(null, { vendor_id: r.id, suggest: true }); } },
      { label: 'Receive from Vendor', action: () => { const r = grid.current(); if (r) Views.purchasing.editVoucher(null, { vendor_id: r.id }); } },
    ]);
    win.onActivate = load; load();
  },
};

Views.pos = {
  title: 'Purchase Orders', perm: 'purchasing',
  async render(win) {
    win.el.innerHTML = `<div class="list-view"><div class="filters"><label>Status <select class="status"><option value="open">Open / partial</option><option value="closed">Closed</option><option value="cancelled">Cancelled</option><option value="all">All</option></select></label>
      <input class="q" placeholder="PO #, vendor, notes"><button class="btn primary new">New PO</button></div><div class="g"></div></div>`;
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'po_no', label: 'PO #', type: 'number' }, { key: 'ts', label: 'Date', type: 'date' }, { key: 'vendor', label: 'Vendor' }, { key: 'status', label: 'Status' },
      { key: 'expected', label: 'Expected', type: 'date' }, { key: 'qty_ordered', label: 'Ordered', type: 'number' }, { key: 'qty_received', label: 'Received', type: 'number' }, { key: 'total', label: 'Total', type: 'money' }, { key: 'employee', label: 'By' }],
    onOpen: (r) => Views.purchasing.editPO(r.id) });
    const load = debounce(async () => grid.setRows(await API.get('/pos' + API.qs({ status: $('.status', win.el).value, q: $('.q', win.el).value }))), 200);
    $$('.status,.q', win.el).forEach((x) => { x.oninput = load; x.onchange = load; });
    $('.new', win.el).onclick = () => Views.purchasing.editPO(null);
    win.setSide([
      { label: 'New Purchase Order', action: () => Views.purchasing.editPO(null) },
      { label: 'Receive Selected PO', action: () => { const r = grid.current(); if (r) Views.purchasing.editVoucher(null, { po_id: r.id }); } },
      { label: 'Print Selected PO', action: async () => { const r = grid.current(); if (r) Printer.print(Prints.po(await API.get('/pos/' + r.id)), {}); } },
      { label: 'Vendor List', action: () => WM.open('vendors') },
    ]);
    win.onActivate = load; load();
  },
};

Views.po = {
  title: 'Purchase Order', perm: 'purchasing',
  async render(win, args) {
    let po = args.id ? await API.get('/pos/' + args.id) : { status: 'open', lines: [], vendor_id: args.vendor_id || null };
    let vendor = po.vendor_id ? await API.get('/vendors/' + po.vendor_id) : null;
    if (!args.id && args.items && args.items.length) {
      po.lines = args.items.map((it) => ({ item_id: it.id, item_no: it.item_no, name: it.name, vendor_code: it.vendor_code, on_hand: it.qty, qty: 1, cost: it.cost || 0 }));
      if (!vendor && args.items[0].vendor_id) vendor = await API.get('/vendors/' + args.items[0].vendor_id);
    }
    const ro = ['closed', 'cancelled'].includes(po.status);
    win.setTitle(po.po_no ? `PO #${po.po_no}` : 'New Purchase Order');
    win.el.innerHTML = `<div class="doc-edit"><div class="doc-edit-head"><div class="cust-box"><b>Vendor</b><div class="vb"></div>${ro || po.id ? '' : '<button class="btn pick-v">Choose Vendor…</button>'}</div>
      <div class="fields">${UI.formHTML([{ key: 'expected', label: 'Expected date', type: 'date', readonly: ro }, { key: 'terms', label: 'Terms', readonly: ro }, { key: 'ship_via', label: 'Ship via', readonly: ro }, { key: 'notes', label: 'Notes', readonly: ro }], po)}</div>
      <div class="status-box">Status: <b>${esc(po.status)}</b>${po.vouchers && po.vouchers.length ? '<br>Vouchers: ' + po.vouchers.map((v) => `#${v.voucher_no} (${v.status})`).join(', ') : ''}</div></div>
      <div class="lines-box"></div><div class="doc-edit-foot"><div></div><div class="totals"></div></div>
      <div class="action-row">${ro ? '' : '<button class="btn save">Save</button><button class="btn green saveprint">Save &amp; Print</button>'}<button class="btn close">Close</button></div></div>`;
    const E = (s) => $(s, win.el);
    const drawV = () => { E('.vb').innerHTML = vendor ? `${esc(vendor.company)}<br>${esc(vendor.contact || '')} ${esc(vendor.phone || '')}` : '<span class="muted">none</span>'; };
    drawV();
    const canCost = App.can('inventory.cost');
    const ed = LineEditor(E('.lines-box'), {
      readonly: ro, lines: po.lines.map((l) => ({ ...l })),
      cols: [{ key: 'item_no', label: 'Item #', width: 60 }, { key: 'name', label: 'Item' }, { key: 'vendor_code', label: 'Vendor Part #' }, { key: 'on_hand', label: 'On Hand', type: 'number', width: 70 },
        { key: 'qty', label: 'Qty', type: 'number', edit: true, width: 80 }, ...(po.id ? [{ key: 'qty_received', label: 'Received', type: 'number', width: 70 }] : []),
        ...(canCost ? [{ key: 'cost', label: 'Unit Cost', type: 'money', edit: true, width: 90 }, { key: 'ext', label: 'Ext', type: 'money', calc: (l) => Calc.r2((l.qty || 0) * (l.cost || 0)), width: 90 }] : [])],
      makeLine: (it) => ({ item_id: it.id, item_no: it.item_no, name: it.name, vendor_code: it.vendor_code, on_hand: it.qty, qty: Math.max(1, (it.order_up_to || 0) - (it.qty || 0)), cost: it.cost || 0 }),
      onChange: (lines) => { E('.totals').innerHTML = `<table><tr class="total"><td>Total</td><td>${money(lines.reduce((a, l) => a + (l.qty || 0) * (l.cost || 0), 0))}</td></tr><tr><td>Units</td><td>${num(lines.reduce((a, l) => a + (l.qty || 0), 0))}</td></tr></table>`; },
    });
    const pickVendor = async () => { const v = await UI.pick('vendor', ''); if (v) { vendor = v; drawV(); } };
    if (E('.pick-v')) E('.pick-v').onclick = pickVendor;
    const suggest = async () => {
      if (!vendor) return UI.error('Choose a vendor first.');
      const rows = await API.get('/pos/suggest/' + vendor.id);
      if (!rows.length) return UI.alert(`No ${vendor.company} items are at or below their reorder point.`);
      for (const r of rows) if (!ed.lines.find((l) => l.item_id === r.item_id)) ed.lines.push({ item_id: r.item_id, item_no: r.item_no, name: r.name, vendor_code: r.vendor_code, on_hand: r.on_hand, qty: r.qty, cost: r.cost });
      ed.render(); UI.toast(`${rows.length} items added`);
    };
    const save = async () => {
      if (!vendor) throw new Error('Choose a vendor.');
      const h = UI.readForm(E('.doc-edit-head'), [{ key: 'expected' }, { key: 'terms' }, { key: 'ship_via' }, { key: 'notes' }]);
      const body = { ...h, vendor_id: vendor.id, lines: ed.lines.map((l) => ({ id: l.id, item_id: l.item_id, qty: l.qty, cost: l.cost })) };
      const saved = po.id ? await API.put('/pos/' + po.id, body) : await API.post('/pos', body);
      UI.toast(`PO #${saved.po_no} saved`); return saved;
    };
    const reopen = (s) => { win.close(true); Views.purchasing.editPO(s.id); };
    if (E('.save')) E('.save').onclick = () => save().then(reopen).catch((e) => UI.error(e.message));
    if (E('.saveprint')) E('.saveprint').onclick = () => save().then((s) => { Printer.print(Prints.po(s), {}); reopen(s); }).catch((e) => UI.error(e.message));
    E('.close').onclick = () => win.close();
    win.canClose = async () => ro || !!po.id || !ed.lines.length || UI.confirm('Close without saving?');
    win.setSide([
      ...(ro ? [] : [{ label: 'Add Low-Stock Items', action: suggest }]),
      ...(po.id && !ro ? [{ label: 'Receive This PO', action: async () => { await save(); win.close(true); Views.purchasing.editVoucher(null, { po_id: po.id }); } },
        { label: 'Close PO (done)', action: async () => { await API.post(`/pos/${po.id}/status`, { status: 'closed' }); win.close(true); } },
        { label: 'Cancel PO', action: async () => { if (await UI.confirm('Cancel this PO?')) { await API.post(`/pos/${po.id}/status`, { status: 'cancelled' }); win.close(true); } } }] : []),
      ...(po.id ? [{ label: 'Print PO', action: async () => Printer.print(Prints.po(await API.get('/pos/' + po.id)), {}) }] : []),
    ]);
    if (args.suggest) suggest();
  },
};

Views.vouchers = {
  title: 'Receiving Vouchers', perm: 'purchasing',
  async render(win, args) {
    win.el.innerHTML = `<div class="list-view"><div class="filters"><label>Status <select class="status"><option value="held">Held (not yet received)</option><option value="completed">Completed (history)</option><option value="all">All</option></select></label>
      <input class="q" placeholder="Voucher #, vendor, invoice #"><button class="btn primary new">Receive Items</button></div><div class="g"></div></div>`;
    $('.status', win.el).value = args.status || 'held';
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'voucher_no', label: 'Voucher #', type: 'number' }, { key: 'kind', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'ts', label: 'Created', type: 'date' },
      { key: 'completed_at', label: 'Received', type: 'datetime' }, { key: 'vendor', label: 'Vendor' }, { key: 'po_no', label: 'PO #', type: 'number' }, { key: 'invoice_no', label: 'Invoice #' }, { key: 'qty', label: 'Qty', type: 'number' }, { key: 'total', label: 'Total', type: 'money' }],
    onOpen: (r) => Views.purchasing.editVoucher(r.id) });
    const load = debounce(async () => grid.setRows(await API.get('/vouchers' + API.qs({ status: $('.status', win.el).value, q: $('.q', win.el).value }))), 200);
    $$('.status,.q', win.el).forEach((x) => { x.oninput = load; x.onchange = load; });
    $('.new', win.el).onclick = () => Views.purchasing.editVoucher(null);
    win.onReopen = (a) => { if (a && a.status) { $('.status', win.el).value = a.status; load(); } };
    win.setSide([{ label: 'Receive Items', action: () => Views.purchasing.editVoucher(null) }, { label: 'Receive from PO', action: async () => {
      const pos = await API.get('/pos?status=open');
      if (!pos.length) return UI.alert('There are no open purchase orders.');
      const v = await UI.form('Receive from PO', [{ key: 'po', label: 'Purchase order', type: 'select', options: pos.map((p) => ({ value: p.id, label: `#${p.po_no} — ${p.vendor} — ${fmtDate(p.ts)}` })) }], {}, { ok: 'Continue' });
      if (v) Views.purchasing.editVoucher(null, { po_id: +v.po });
    } }, { label: 'Return to Vendor', action: () => Views.purchasing.editVoucher(null, { kind: 'return' }) }]);
    win.onActivate = load; load();
  },
};

Views.voucher = {
  title: 'Receiving Voucher', perm: 'purchasing',
  async render(win, args) {
    let v = args.id ? await API.get('/vouchers/' + args.id) : { status: 'held', kind: args.kind || 'receive', lines: [], vendor_id: args.vendor_id, freight: 0, fees: 0 };
    let po = null;
    if (!args.id && args.po_id) {
      po = await API.get('/pos/' + args.po_id);
      v.vendor_id = po.vendor_id; v.po_id = po.id;
      v.lines = po.lines.filter((l) => l.qty > l.qty_received).map((l) => ({ item_id: l.item_id, item_no: l.item_no, name: l.name, upc: l.upc, po_line_id: l.id, po_qty: l.qty, po_received: l.qty_received, qty: l.qty - l.qty_received, cost: l.cost, price: l.price }));
    }
    let vendor = v.vendor_id ? await API.get('/vendors/' + v.vendor_id) : null;
    const ro = v.status !== 'held';
    const isRet = v.kind === 'return';
    win.setTitle(`${isRet ? 'Return to Vendor' : 'Receiving Voucher'} ${v.voucher_no ? '#' + v.voucher_no : '(new)'}`);
    win.el.innerHTML = `<div class="doc-edit"><div class="doc-edit-head"><div class="cust-box"><b>Vendor</b><div class="vb"></div>${ro || v.po_id ? '' : '<button class="btn pick-v">Choose Vendor…</button>'}${v.po_id ? `<div>From PO #${v.po_no || (po && po.po_no)}</div>` : ''}</div>
      <div class="fields">${UI.formHTML([{ key: 'invoice_no', label: isRet ? 'RA / credit memo #' : 'Vendor invoice #', readonly: ro }, { key: 'invoice_date', label: 'Invoice date', type: 'date', readonly: ro },
    { key: 'freight', label: 'Freight', type: 'money', readonly: ro }, { key: 'fees', label: 'Other fees', type: 'money', readonly: ro }, { key: 'notes', label: 'Notes', readonly: ro },
    ...(ro || isRet ? [] : [{ key: 'distribute_freight', label: 'Freight', type: 'checkbox', text: 'Add freight & fees into item cost' }])], v)}</div>
      <div class="status-box">Status: <b>${ro ? 'Completed' : 'Held — not in stock yet'}</b>${v.completed_at ? '<br>' + fmtDateTime(v.completed_at) : ''}</div></div>
      <div class="lines-box"></div><div class="doc-edit-foot"><div class="muted">${isRet ? 'Items are taken out of stock when you complete the return.' : 'Quantities and average cost update when you click "Receive into Stock". "Hold" saves without changing stock.'}</div><div class="totals"></div></div>
      <div class="action-row">${ro ? '' : `<button class="btn hold">Hold</button><button class="btn green complete">${isRet ? 'Complete Return' : 'Receive into Stock'}</button>`}<button class="btn tags">Print Tags</button><button class="btn close">Close</button></div></div>`;
    const E = (s) => $(s, win.el);
    const drawV = () => { E('.vb').innerHTML = vendor ? esc(vendor.company) : '<span class="muted">none</span>'; };
    drawV();
    const ed = LineEditor(E('.lines-box'), {
      readonly: ro, lines: v.lines.map((l) => ({ ...l, cost: l.cost })),
      cols: [{ key: 'item_no', label: 'Item #', width: 60 }, { key: 'name', label: 'Item' }, { key: 'upc', label: 'UPC' }, ...(v.po_id ? [{ key: 'po_qty', label: 'Ordered', type: 'number', width: 70 }, { key: 'po_received', label: 'Prev. Rcvd', type: 'number', width: 70 }] : []),
        { key: 'qty', label: isRet ? 'Qty Returned' : 'Qty Received', type: 'number', edit: true, width: 90 }, { key: 'cost', label: 'Unit Cost', type: 'money', edit: true, width: 90 },
        { key: 'ext', label: 'Ext', type: 'money', calc: (l) => Calc.r2((l.qty || 0) * (l.cost || 0)), width: 90 }, { key: 'price', label: 'Sell Price', type: 'money', width: 80 }],
      makeLine: (it) => ({ item_id: it.id, item_no: it.item_no, name: it.name, upc: it.upc, qty: 1, cost: it.cost || 0, price: it.price }),
      onChange: (lines) => {
        const h = ro ? v : UI.readForm(E('.doc-edit-head'), [{ key: 'freight', type: 'money' }, { key: 'fees', type: 'money' }]);
        const merch = lines.reduce((a, l) => a + (l.qty || 0) * (l.cost || 0), 0);
        E('.totals').innerHTML = `<table><tr><td>Items</td><td>${money(merch)}</td></tr><tr><td>Freight + fees</td><td>${money((h.freight || 0) + (h.fees || 0))}</td></tr><tr class="total"><td>Total</td><td>${money(merch + (h.freight || 0) + (h.fees || 0))}</td></tr></table>`;
      },
    });
    E('.doc-edit-head').addEventListener('change', () => ed.render());
    if (E('.pick-v')) E('.pick-v').onclick = async () => { const x = await UI.pick('vendor', ''); if (x) { vendor = x; drawV(); } };
    const save = async (complete) => {
      if (!vendor) throw new Error('Choose a vendor.');
      if (!ed.lines.length) throw new Error('Add items.');
      const h = UI.readForm(E('.doc-edit-head'), [{ key: 'invoice_no' }, { key: 'invoice_date' }, { key: 'freight', type: 'money' }, { key: 'fees', type: 'money' }, { key: 'notes' }, ...(isRet ? [] : [{ key: 'distribute_freight', type: 'checkbox' }])]);
      if (complete && !(await UI.confirm(isRet ? 'Take these items out of stock?' : `Add ${num(ed.lines.reduce((a, l) => a + (l.qty || 0), 0))} units into stock and update costs?`))) return null;
      const body = { ...h, kind: v.kind, vendor_id: vendor.id, po_id: v.po_id, complete, lines: ed.lines.map((l) => ({ item_id: l.item_id, po_line_id: l.po_line_id, qty: l.qty, cost: l.cost })) };
      const saved = v.id ? await API.put('/vouchers/' + v.id, body) : await API.post('/vouchers', body);
      UI.toast(`Voucher #${saved.voucher_no} ${complete ? 'completed' : 'held'}`);
      return saved;
    };
    if (E('.hold')) E('.hold').onclick = () => save(false).then((s) => { if (s) { win.close(true); Views.purchasing.editVoucher(s.id); } }).catch((e) => UI.error(e.message));
    if (E('.complete')) E('.complete').onclick = () => save(true).then(async (s) => {
      if (!s) return;
      win.close(true);
      if (!isRet && await UI.confirm('Items received. Print price tags for them?', 'Received', 'Print Tags')) Views.labels.open(s.lines.map((l) => ({ id: l.item_id, item_no: l.item_no, name: l.name, upc: l.upc, size: l.size, price: l.price, copies: l.qty })));
    }).catch((e) => UI.error(e.message));
    E('.tags').onclick = () => Views.labels.open(ed.lines.map((l) => ({ id: l.item_id, item_no: l.item_no, name: l.name, upc: l.upc, price: l.price })));
    E('.close').onclick = () => win.close();
    win.canClose = async () => ro || !!v.id || !ed.lines.length || UI.confirm('Close without saving?');
    if (v.id && !ro) win.setSide([{ label: 'Delete Held Voucher', action: async () => { if (await UI.confirm('Delete this held voucher?')) { await API.del('/vouchers/' + v.id); win.close(true); } } }]);
  },
};
