// Reusable editable line grid + Customer Orders / Layaways / Quotes.
'use strict';

function LineEditor(container, opts) {
  const ed = { lines: opts.lines || [] };
  container.innerHTML = `${opts.readonly ? '' : `<div class="scan-wrap"><input class="le-scan" placeholder="${esc(opts.placeholder || 'Scan or type item #, UPC or name and press Enter')}"><button class="mini le-find">🔍</button>${opts.misc ? '<button class="mini le-misc" title="Add a line that is not in the item list">+ Misc / custom line</button>' : ''}</div>`}
    <table class="simple edit le"><thead><tr><th style="width:24px">#</th>${opts.cols.map((c) => `<th class="${c.type || ''}" style="${c.width ? `width:${c.width}px` : ''}">${esc(c.label)}</th>`).join('')}${opts.readonly ? '' : '<th style="width:24px"></th>'}</tr></thead><tbody></tbody><tfoot></tfoot></table>`;
  const tb = $('tbody', container);
  ed.render = () => {
    tb.innerHTML = ed.lines.map((l, i) => `<tr data-i="${i}"><td>${i + 1}</td>${opts.cols.map((c) => {
      const v = c.calc ? c.calc(l) : l[c.key];
      if (c.edit && !opts.readonly && !(c.editIf && !c.editIf(l))) return `<td class="${c.type || ''}"><input data-k="${c.key}" ${c.type === 'money' || c.type === 'number' ? `type="number" step="${c.type === 'money' ? '0.01' : 'any'}"` : ''} value="${esc(v ?? '')}"></td>`;
      return `<td class="${c.type || ''}">${c.type === 'money' ? money(v) : c.type === 'number' ? num(v) : esc(v ?? '')}</td>`;
    }).join('')}${opts.readonly ? '' : '<td><b class="del">✕</b></td>'}</tr>`).join('');
    if (opts.footer) $('tfoot', container).innerHTML = opts.footer(ed.lines);
    if (opts.onChange) opts.onChange(ed.lines);
  };
  ed.add = async (code) => {
    let it = code ? await API.get('/items/lookup/' + encodeURIComponent(code)) : null;
    if (!it) it = await UI.pick('item', code);
    if (!it) return;
    const ex = opts.merge !== false && ed.lines.find((l) => l.item_id === it.id);
    if (ex) ex.qty = (parseFloat(ex.qty) || 0) + 1; else ed.lines.push(opts.makeLine(it));
    ed.render();
    const inputs = $$(`tr[data-i="${ed.lines.length - 1}"] input[data-k=qty]`, tb); if (inputs[0]) inputs[0].select();
  };
  if (!opts.readonly) {
    const scan = $('.le-scan', container);
    scan.addEventListener('keydown', async (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const v = scan.value.trim(); scan.value = ''; try { await ed.add(v); } catch (er) { UI.error(er.message); } } });
    $('.le-find', container).onclick = () => ed.add('').catch((er) => UI.error(er.message));
    if ($('.le-misc', container)) $('.le-misc', container).onclick = async () => {
      const v = await UI.form('Custom Line', [{ key: 'name', label: 'Description', required: true }, { key: 'qty', label: 'Qty', type: 'number', default: 1 }, { key: 'price', label: 'Price each', type: 'money', required: true }, { key: 'taxable', label: 'Taxable', type: 'checkbox', default: 1 }], {}, { ok: 'Add' });
      if (v) { ed.lines.push({ item_id: null, ...v, discount_pct: 0 }); ed.render(); }
    };
    tb.addEventListener('change', (e) => {
      const tr = e.target.closest('tr'); if (!tr || !e.target.dataset.k) return;
      const c = opts.cols.find((x) => x.key === e.target.dataset.k);
      ed.lines[+tr.dataset.i][c.key] = c.type === 'money' || c.type === 'number' ? (e.target.value === '' ? null : parseFloat(e.target.value)) : e.target.value;
      ed.render();
    });
    tb.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); scan.focus(); } });
    tb.addEventListener('click', (e) => { if (e.target.classList.contains('del')) { ed.lines.splice(+e.target.closest('tr').dataset.i, 1); ed.render(); } });
  }
  ed.render();
  return ed;
}

const ORDER_KINDS = { special: 'Special Order', layaway: 'Layaway', work: 'Work Order', quote: 'Quote' };

Views.orders = {
  title: 'Customer Orders', perm: 'sales',
  async render(win, args) {
    const isQuote = args.kind === 'quote';
    win.setTitle(isQuote ? 'Quotes / Estimates' : 'Customer Orders & Layaways');
    win.el.innerHTML = `<div class="list-view"><div class="filters">
      <label>Status <select class="status"><option value="open">Open</option><option value="closed">Closed</option><option value="cancelled">Cancelled</option><option value="all">All</option></select></label>
      ${isQuote ? '' : '<label>Type <select class="kind"><option value="orders">All orders</option><option value="special">Special orders</option><option value="layaway">Layaways</option><option value="work">Work orders</option></select></label>'}
      <input class="q" placeholder="Order #, customer, PO, notes" style="width:240px"><button class="btn primary new">New ${isQuote ? 'Quote' : 'Order'}</button></div><div class="g"></div><div class="list-foot"></div></div>`;
    const grid = UI.grid($('.g', win.el), {
      columns: [{ key: 'order_no', label: isQuote ? 'Quote #' : 'Order #', type: 'number', width: 70 }, { key: 'kind', label: 'Type', render: (r) => esc(ORDER_KINDS[r.kind] || r.kind) }, { key: 'status', label: 'Status' },
        { key: 'ts', label: 'Date', type: 'date' }, { key: 'due_date', label: isQuote ? 'Valid Until' : 'Due', type: 'date' }, { key: 'customer', label: 'Customer', render: (r) => esc(r.customer || r.company || '') },
        { key: 'phone', label: 'Phone' }, { key: 'po_number', label: 'PO / Job' }, { key: 'total', label: 'Total', type: 'money' }, ...(isQuote ? [] : [{ key: 'deposits', label: 'Deposits', type: 'money' }, { key: 'bal', label: 'Balance', type: 'money', render: (r) => money(r.total - r.deposits) }]),
        { key: 'employee', label: 'By' }],
      onOpen: (r) => Views.orders.edit(r.id),
      rowClass: (r) => (r.status === 'open' && r.due_date && r.due_date <= today() && !isQuote ? 'low' : ''),
    });
    const load = debounce(async () => {
      const rows = await API.get('/orders' + API.qs({ status: $('.status', win.el).value, kind: isQuote ? 'quote' : ($('.kind', win.el) ? $('.kind', win.el).value : 'orders'), q: $('.q', win.el).value }));
      grid.setRows(rows); $('.list-foot', win.el).textContent = `${rows.length} ${isQuote ? 'quotes' : 'orders'} · total ${money(rows.reduce((a, r) => a + r.total, 0))}`;
    }, 200);
    $$('.status,.kind,.q', win.el).forEach((x) => { x.oninput = load; x.onchange = load; });
    $('.new', win.el).onclick = () => Views.orders.edit(null, { kind: isQuote ? 'quote' : 'special' });
    win.setSide([
      { label: isQuote ? 'New Quote' : 'New Customer Order', action: () => Views.orders.edit(null, { kind: isQuote ? 'quote' : 'special' }) },
      ...(isQuote ? [] : [{ label: 'New Layaway', action: () => Views.orders.edit(null, { kind: 'layaway' }) }]),
      { label: 'Open Selected', action: () => grid.current() && Views.orders.edit(grid.current().id) },
      { label: 'Print Selected', action: async () => { const r = grid.current(); if (r) Printer.print(Prints.order(await API.get('/orders/' + r.id)), {}); } },
    ]);
    win.onActivate = load; load();
  },

  // Order / quote editor window.
  edit(id, args) {
    args = args || {};
    return WM.open('order', { id, ...args }, id ? 'order:' + id : 'order:new:' + (++Views.sale.seq));
  },
};

Views.order = {
  title: 'Order', perm: 'sales',
  async render(win, args) {
    let o;
    if (args.id) o = await API.get('/orders/' + args.id);
    else {
      o = { kind: args.kind || 'special', status: 'open', lines: [], price_level: 1, discount_pct: 0, discount_amt: 0, shipping: 0, deposits: 0, payments: [] };
      if (args.fromSale) {
        const f = args.fromSale;
        Object.assign(o, { customer_id: f.customer && f.customer.id, price_level: f.price_level, discount_pct: f.discount_pct, discount_amt: f.discount_amt, shipping: f.shipping, ship_to: f.ship_to, notes: f.notes, po_number: f.po_number, pickup_location: f.pickup_location, tax_exempt: f.tax_exempt });
        o.lines = f.lines.map((l) => ({ item_id: l.item_id, item_no: l.item_no, name: l.name, description: l.description, size: l.size, qty: l.qty, price: l.price, discount_pct: l.discount_pct, taxable: l.taxable }));
      }
      if (args.customer_id) o.customer_id = args.customer_id;
      if (o.kind === 'quote') o.due_date = new Date(Date.now() + 30 * 864e5).toLocaleString('sv-SE').slice(0, 10);
    }
    let customer = o.customer_id ? await API.get('/customers/' + o.customer_id) : null;
    const ro = o.status !== 'open';
    const label = () => `${ORDER_KINDS[o.kind]}${o.order_no ? ' #' + o.order_no : ' (new)'}`;
    win.setTitle(label());
    win.el.innerHTML = `<div class="doc-edit">
      <div class="doc-edit-head">
        <div class="cust-box"><b>Customer</b><div class="cb"></div>${ro ? '' : '<button class="btn pick-c">Choose Customer…</button>'}</div>
        <div class="fields">${UI.formHTML([
    { key: 'kind', label: 'Type', type: 'select', options: Object.entries(ORDER_KINDS).map(([value, l]) => ({ value, label: l })), readonly: ro || !!o.id },
    { key: 'due_date', label: o.kind === 'quote' ? 'Valid until' : 'Due / promised date', type: 'date', readonly: ro },
    { key: 'po_number', label: 'Customer PO / Job', readonly: ro },
    { key: 'price_level', label: 'Price level', type: 'select', options: [1, 2, 3, 4].map((n) => ({ value: n, label: App.levelName(n) })), readonly: ro },
    { key: 'pickup_location', label: 'Pickup at', type: 'select', options: [{ value: '', label: '(none)' }, ...(App.settings.pickup_locations || []).map((l) => ({ value: l.name, label: l.name }))], readonly: ro },
    { key: 'tax_exempt', label: 'Tax', type: 'checkbox', text: 'Tax exempt', readonly: ro },
  ], o)}</div>
        <div class="status-box"><div>Status: <b>${esc(o.status)}</b></div>${o.closed_receipt_no ? `<div>Receipt #${o.closed_receipt_no}</div>` : ''}<div class="deps"></div></div>
      </div>
      <div class="lines-box"></div>
      <div class="doc-edit-foot"><div class="notes-in">${UI.formHTML([{ key: 'notes', label: 'Notes (print on the order)', type: 'textarea', readonly: ro }], o)}
        <div class="disc-in">${UI.formHTML([{ key: 'discount_pct', label: 'Order discount %', type: 'number', readonly: ro }, { key: 'shipping', label: 'Delivery charge', type: 'money', readonly: ro }], o)}</div></div>
        <div class="totals"></div></div>
      <div class="action-row">${ro ? '' : '<button class="btn save">Save</button><button class="btn green saveprint">Save &amp; Print</button>'}<button class="btn print">Print</button><button class="btn close">Close</button></div></div>`;
    const E = (s) => $(s, win.el);
    const drawCust = () => { E('.cb').innerHTML = customer ? `${esc(lastFirst(customer))}<br>${esc(customer.company || '')}<br>${esc(customer.phone || '')}` : '<span class="muted">none</span>'; };
    drawCust();
    const header = () => UI.readForm(E('.doc-edit'), [{ key: 'kind' }, { key: 'due_date' }, { key: 'po_number' }, { key: 'price_level' }, { key: 'pickup_location' }, { key: 'tax_exempt', type: 'checkbox' }, { key: 'notes' }, { key: 'discount_pct', type: 'number' }, { key: 'shipping', type: 'money' }]);
    const totals = () => {
      const h = header();
      return Calc.totals({ lines: ed.lines.map((l) => ({ ...l })), discount_pct: h.discount_pct, shipping: h.shipping, tax_exempt: h.tax_exempt || (customer && customer.tax_exempt) }, { tax_rate: App.settings.tax_rate, tax_shipping: App.settings.tax_shipping === '1' });
    };
    const drawTotals = () => {
      const t = totals();
      E('.totals').innerHTML = `<table><tr><td>Subtotal</td><td>${money(t.subtotal)}</td></tr>${t.discount ? `<tr><td>Discount</td><td>-${money(t.discount)}</td></tr>` : ''}${t.shipping ? `<tr><td>Delivery</td><td>${money(t.shipping)}</td></tr>` : ''}<tr><td>Tax</td><td>${money(t.tax)}</td></tr><tr class="total"><td>Total</td><td>${money(t.total)}</td></tr>
        ${o.kind !== 'quote' ? `<tr><td>Deposits</td><td>${money(o.deposits)}</td></tr><tr class="total"><td>Balance Due</td><td>${money(t.total - o.deposits)}</td></tr>` : ''}</table>`;
      E('.deps').innerHTML = o.payments && o.payments.length ? '<b>Deposits:</b>' + o.payments.map((p) => `<div>${fmtDate(p.ts)} #${p.receipt_no} ${esc(p.tenders || '')} ${money(p.total)}</div>`).join('') : '';
    };
    const ed = LineEditor(E('.lines-box'), {
      readonly: ro, misc: true, lines: o.lines.map((l) => ({ ...l })),
      cols: [{ key: 'item_no', label: 'Item #', width: 60 }, { key: 'name', label: 'Item', edit: true, editIf: (l) => !l.item_id }, { key: 'description', label: 'Description', edit: true }, { key: 'size', label: 'Size', width: 60 },
        ...(o.id ? [{ key: 'on_hand', label: 'On Hand', type: 'number', width: 60 }] : []),
        { key: 'qty', label: 'Qty', type: 'number', edit: true, width: 70 }, { key: 'price', label: 'Price', type: 'money', edit: true, width: 90 }, { key: 'discount_pct', label: 'Disc %', type: 'number', edit: true, width: 60 },
        { key: 'ext', label: 'Ext', type: 'money', calc: (l) => Calc.r2((l.qty || 0) * (l.price || 0) * (1 - (l.discount_pct || 0) / 100)), width: 90 }],
      makeLine: (it) => ({ item_id: it.id, item_no: it.item_no, name: it.name, description: it.description, size: it.size, qty: 1, price: Calc.priceFor(it, header().price_level), discount_pct: customer && customer.discount_pct ? customer.discount_pct : 0, taxable: it.taxable, on_hand: it.qty }),
      onChange: () => drawTotals(),
    });
    E('.doc-edit-head').addEventListener('change', drawTotals);
    E('.doc-edit-foot').addEventListener('change', drawTotals);
    if (E('.pick-c')) E('.pick-c').onclick = async () => {
      const c = await UI.pick('customer', ''); if (!c) return;
      customer = await API.get('/customers/' + c.id);
      $('[name=price_level]', win.el).value = customer.price_level || 1;
      $('[name=tax_exempt]', win.el).checked = !!customer.tax_exempt;
      drawCust(); drawTotals();
    };
    const save = async () => {
      const h = header();
      const body = { ...h, customer_id: customer && customer.id, ship_to: o.ship_to, lines: ed.lines.map((l) => ({ item_id: l.item_id, name: l.name, description: l.description, size: l.size, qty: l.qty, price: l.price, discount_pct: l.discount_pct, taxable: l.taxable })) };
      if (!body.lines.length) throw new Error('Add at least one item.');
      const saved = o.id ? await API.put('/orders/' + o.id, body) : await API.post('/orders', body);
      UI.toast(`${ORDER_KINDS[saved.kind]} #${saved.order_no} saved`);
      return saved;
    };
    const reopen = (saved) => { win.close(true); Views.orders.edit(saved.id); };
    if (E('.save')) E('.save').onclick = () => save().then(reopen).catch((e) => UI.error(e.message));
    if (E('.saveprint')) E('.saveprint').onclick = () => save().then((s) => { Printer.print(Prints.order(s), {}); reopen(s); }).catch((e) => UI.error(e.message));
    E('.print').onclick = async () => { if (!o.id) return UI.toast('Save first'); Printer.print(Prints.order(await API.get('/orders/' + o.id)), {}); };
    E('.close').onclick = () => win.close();
    win.canClose = async () => ro || !!o.id || !ed.lines.length || UI.confirm('Close without saving?');

    const side = [];
    if (o.id && o.status === 'open') {
      if (o.kind !== 'quote') {
        side.push({ label: 'Take Deposit / Payment', action: async () => {
          const t = totals();
          const v = await UI.form('Take Deposit', [{ key: 'amount', label: 'Amount', type: 'money', required: true }, { key: 'tender', label: 'Paid by', type: 'select', options: ['Cash', 'Check', 'Credit', 'Debit', 'Gift', 'Other'] },
            { key: 'card_type', label: 'Card type', type: 'select', options: ['', ...(App.settings.card_types || [])] }, { key: 'reference', label: 'Check # / card last 4 / gift card #' }, { key: 'tendered', label: 'Cash received', type: 'money' }],
          { amount: o.kind === 'layaway' ? Calc.r2(t.total * (parseFloat(App.settings.layaway_min_deposit_pct) || 0) / 100) : Calc.r2((t.total - o.deposits) / 2), tender: 'Cash' }, { intro: `Balance due: <b>${money(t.total - o.deposits)}</b>`, ok: 'Take Deposit' });
          if (!v) return;
          const r = await API.post(`/orders/${o.id}/deposit`, v);
          const rc = await API.get('/receipts/' + r.receipt_id);
          Printer.print(Prints.receipt(rc), { receipt: App.settings.receipt_format !== 'letter' });
          if (v.tender === 'Cash' && v.tendered > v.amount) await UI.alert(`Change due: ${money(v.tendered - v.amount)}`);
          win.close(true); Views.orders.edit(o.id);
        } });
        side.push({ label: 'Ring Up / Complete Order', action: async () => { await save(); win.close(true); Views.sale.newSale({ order: o.id }); } });
      } else {
        side.push({ label: 'Ring Up as Sale', action: async () => { await save(); win.close(true); Views.sale.newSale({ quote: o.id }); } });
        side.push({ label: 'Convert to Customer Order', action: async () => { await save(); await API.post(`/orders/${o.id}/convert`, { kind: 'special' }); win.close(true); Views.orders.edit(o.id); } });
        side.push({ label: 'Convert to Layaway', action: async () => { await save(); await API.post(`/orders/${o.id}/convert`, { kind: 'layaway' }); win.close(true); Views.orders.edit(o.id); } });
      }
      side.push({ label: 'Delivery Address…', action: async () => {
        const st = o.ship_to || {}; const c = customer || {};
        const v = await UI.form('Delivery Address', [{ key: 'name', label: 'Name' }, { key: 'street', label: 'Street' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'zip', label: 'ZIP' }, { key: 'phone', label: 'Phone' }, { key: 'instructions', label: 'Instructions', type: 'textarea' }],
          { name: st.name || fullName(c), street: st.street || c.street, city: st.city || c.city, state: st.state || c.state, zip: st.zip || c.zip, phone: st.phone || c.phone, instructions: st.instructions });
        if (v) { o.ship_to = v; UI.toast('Delivery address set — click Save'); }
      } });
      side.push({ label: o.kind === 'quote' ? 'Close Quote (lost)' : 'Cancel Order', action: async () => {
        const v = await UI.form(o.kind === 'quote' ? 'Close Quote' : 'Cancel Order', [{ key: 'reason', label: 'Reason' }, ...(o.deposits > 0 ? [{ key: 'tender', label: `Refund ${money(o.deposits)} deposit by`, type: 'select', options: ['Cash', 'Check', 'Credit', 'Debit', 'Gift'] }, { key: 'reference', label: 'Reference / gift card #' }] : [])], {}, { ok: 'Cancel Order' });
        if (!v) return;
        const r = await API.post(`/orders/${o.id}/cancel`, v);
        if (r.refund) UI.alert(`Deposit refund receipt #${r.refund.receipt_no}: give back ${money(r.refund.amount)} by ${v.tender}.`);
        win.close(true); Views.orders.edit(o.id);
      } });
    }
    side.push({ label: 'Copy as New Quote', action: () => Views.orders.edit(null, { kind: 'quote', fromSale: { customer, lines: ed.lines, ...header(), ship_to: o.ship_to } }) });
    if (customer) side.push({ label: 'Customer Details', action: () => WM.open('customer', { id: customer.id }, 'customer:' + customer.id) });
    win.setSide(side);
    drawTotals();
  },
};
