// Sales Receipt (Make a Sale) — scan items, pick customer, discounts, returns, tenders, hold, save & print.
'use strict';

Views.sale = {
  title: 'Sales Receipt', perm: 'sales',
  seq: 0,
  newSale(args) {
    args = args || {};
    // Reuse an empty sale window if there is one.
    if (!args.held && !args.order && !args.quote) {
      const empty = WM.wins.find((w) => w.view === 'sale' && !w.dirty());
      if (empty) { WM.activate(empty); if (args.returnMode) empty.startReturn(); return empty; }
    }
    return WM.open('sale', args, 'sale:' + (++Views.sale.seq));
  },

  render(win, args) {
    const blank = () => ({
      lines: [], customer: null, price_level: 1, discount_pct: 0, discount_amt: 0, shipping: 0, ship_to: null, pickup_location: '',
      notes: '', po_number: '', employee_id: App.user.id, employee_name: App.user.first_name, tax_exempt: 0, held_id: null, order_id: null,
      order: null, quote_id: null, original_receipt_id: null, tenders: [],
    });
    let s = blank(); let sel = -1; let employees = [];
    API.get('/employees').then((e) => { employees = e.filter((x) => x.active !== 0); });
    const S = () => App.settings;

    win.el.innerHTML = `
      <div class="sale">
        <div class="sale-top">
          <div class="scan-wrap"><input class="scan" placeholder="Scan or enter item information (item #, UPC, name…)   ·   tip: 5*UPC adds 5" autocomplete="off"><button class="mini scan-find" title="Find item (F3)">🔍</button></div>
          <div class="cust-wrap"><input class="cust-in" placeholder="Enter customer name or phone" autocomplete="off"><button class="mini cust-find" title="Find customer (F5)">▾</button></div>
        </div>
        <div class="cust-strip"></div>
        <div class="sale-banner"></div>
        <div class="sale-grid-wrap"><table class="sale-grid"><thead><tr>
          <th style="width:28px"></th><th style="width:70px">Item #</th><th>Item Name</th><th>Item Description</th><th style="width:70px">Size</th>
          <th style="width:70px" class="number">Qty</th><th style="width:90px" class="money">Price</th><th style="width:60px" class="number">Disc %</th>
          <th style="width:100px" class="money">Ext Price</th><th style="width:42px">Tax</th><th style="width:24px"></th></tr></thead><tbody></tbody></table>
          <div class="sale-empty">Scan a barcode or type an item number, name or UPC above and press Enter.</div></div>
        <div class="sale-bottom">
          <div class="sale-info"></div>
          <div class="totals"></div>
        </div>
        <div class="tender-row">
          <div class="tenders"></div>
          <div class="due"><span>Amount Due</span><b class="due-amt">$0.00</b></div>
        </div>
        <div class="tender-list"></div>
        <div class="action-row">
          <span class="hint-keys">F5 Customer · F6 Discount · F8 Cash · F9 Credit · F12 Save &amp; Print · Del removes line</span>
          <button class="btn hold">Put on Hold</button><button class="btn cancel">Cancel</button>
          <button class="btn green save">Save Only</button><button class="btn green saveprint">Save &amp; Print</button>
        </div>
      </div>`;
    const E = (c) => $(c, win.el);
    const scan = E('.scan');

    win.dirty = () => s.lines.length > 0;
    win.canClose = async () => !win.dirty() || UI.confirm('Discard this sale? (Use "Put on Hold" to keep it for later.)', 'Close Sale', 'Discard');
    win.onActivate = () => setTimeout(() => scan.focus(), 50);
    win.startReturn = () => acceptReturn();

    // ---------- Side buttons ----------
    win.setSide([
      { label: 'Give Discount', key: 'F6', action: () => giveDiscount() },
      { label: 'Accept Return', action: () => acceptReturn() },
      { label: 'Ship Items / Pickup', action: () => shipItems() },
      { label: 'Sell Misc Item', action: () => miscItem() },
      { label: 'Sell Gift Card', action: () => sellGift(), perm: 'giftcards' },
      { sep: true },
      { label: 'Price Level', action: () => chooseLevel() },
      { label: 'Tax Exempt On/Off', action: () => { s.tax_exempt = s.tax_exempt ? 0 : 1; refresh(); } },
      { label: 'Sales Associate', action: () => chooseAssociate() },
      { label: 'Notes / Customer PO #', action: () => editNotes() },
      { sep: true },
      { label: 'Recall Held Receipt', action: () => WM.open('held') },
      { label: 'Save as Quote', action: () => toOrder('quote') },
      { label: 'Save as Customer Order', action: () => toOrder('special') },
      { label: 'Save as Layaway', action: () => toOrder('layaway') },
    ]);

    // ---------- Rendering ----------
    function totals() { return Calc.totals({ lines: s.lines, discount_pct: s.discount_pct, discount_amt: s.discount_amt, shipping: s.shipping, tax_exempt: s.tax_exempt }, { tax_rate: S().tax_rate, tax_shipping: S().tax_shipping === '1' }); }
    function paid() { return Calc.r2(s.tenders.reduce((a, t) => a + t.amount, 0)); }
    function refresh() {
      const tb = E('.sale-grid tbody');
      tb.innerHTML = s.lines.map((l, i) => `<tr data-i="${i}" class="${i === sel ? 'sel' : ''} ${l.qty < 0 ? 'ret' : ''}">
        <td class="ln">${i + 1}</td><td>${esc(l.item_no || '')}</td>
        <td>${esc(l.name)}${l.gift_card_no ? ` <small>(card ${esc(l.gift_card_no)})</small>` : ''}${l.orig_line_id ? ' <small class="tag">return</small>' : ''}${l.on_hand !== undefined && l.on_hand !== null && l.qty > l.on_hand && l.item_type === 'inventory' ? ` <small class="warn" title="Only ${num(l.on_hand)} on hand">⚠ ${num(l.on_hand)} on hand</small>` : ''}</td>
        <td><input class="cell desc" value="${esc(l.description || '')}"></td><td>${esc(l.size || '')}</td>
        <td class="number"><input class="cell qty" type="number" step="any" value="${l.qty}" ${l.gift_card_no ? 'readonly' : ''}></td>
        <td class="money"><input class="cell price" type="number" step="0.01" value="${Calc.r2(l.price).toFixed(2)}" ${l.gift_card_no || l.orig_line_id ? 'readonly' : ''}></td>
        <td class="number"><input class="cell disc" type="number" step="any" value="${l.discount_pct || ''}" ${l.gift_card_no ? 'readonly' : ''}></td>
        <td class="money">${money(l.ext)}</td><td class="center"><span class="taxflag" title="Click to toggle">${l.taxable ? 'Tax' : 'Non'}</span></td>
        <td><b class="del" title="Remove line">✕</b></td></tr>`).join('');
      E('.sale-empty').style.display = s.lines.length ? 'none' : 'block';
      const t = totals(); // also fills l.ext
      $$('tr', tb).forEach((tr, i) => { tr.children[8].textContent = money(s.lines[i].ext); });
      E('.totals').innerHTML = `<table>
        <tr><td>Subtotal</td><td>${money(t.subtotal)}</td></tr>
        ${t.discount ? `<tr><td>Discount${s.discount_pct ? ` (${s.discount_pct}%)` : ''}</td><td>-${money(t.discount)}</td></tr>` : ''}
        ${t.shipping ? `<tr><td>Shipping</td><td>${money(t.shipping)}</td></tr>` : ''}
        <tr><td>${esc(S().tax_name || 'Tax')} ${s.tax_exempt ? '<b class="exempt">EXEMPT</b>' : `(${S().tax_rate}%)`}</td><td>${money(t.tax)}</td></tr>
        <tr class="total"><td>Total</td><td>${money(t.total)}</td></tr></table>`;
      const due = Calc.r2(t.total - paid());
      E('.due-amt').textContent = money(due);
      E('.due').classList.toggle('paid', s.lines.length > 0 && Math.abs(due) < 0.005);
      E('.due span').textContent = due < 0 ? (paid() === 0 ? 'Refund Due' : 'Change / Refund') : 'Amount Due';
      E('.tender-list').innerHTML = s.tenders.length ? s.tenders.map((tn, i) => `<span class="tchip">${esc(tn.tender)}${tn.card_type ? ' ' + esc(tn.card_type) : ''}${tn.reference ? ' #' + esc(tn.reference) : ''}: <b>${money(tn.amount)}</b>${tn.tender === 'Cash' && tn.tendered > tn.amount ? ` (given ${money(tn.tendered)})` : ''} <b class="tx" data-i="${i}" title="Remove payment">✕</b></span>`).join('') : '';
      renderTenderButtons();
      renderCustomer();
      const info = [];
      info.push(`Associate: <a class="lnk assoc">${esc(s.employee_name)}</a>`);
      info.push(`Price level: <a class="lnk lvl">${esc(App.levelName(s.price_level))}</a>`);
      if (s.po_number) info.push(`PO #: ${esc(s.po_number)}`);
      if (s.pickup_location) info.push(`Pickup: ${esc(s.pickup_location)}`);
      if (s.ship_to) info.push(`Ship to: ${esc(s.ship_to.name || '')} ${esc(s.ship_to.street || '')}`);
      if (s.notes) info.push(`Notes: ${esc(s.notes)}`);
      E('.sale-info').innerHTML = info.map((x) => `<div>${x}</div>`).join('');
      const banners = [];
      if (s.order) banners.push(`Completing ${s.order.kind} order #${s.order.order_no} — deposits on file: ${money(s.order.deposits)}`);
      if (s.quote_id) banners.push('Ringing up a quote — the quote will be closed when this sale is saved.');
      if (s.held_id) banners.push('Recalled from hold.');
      if (s.lines.some((l) => l.qty < 0)) banners.push('This receipt includes returned items (shown in red).');
      E('.sale-banner').innerHTML = banners.map((b) => `<div>${esc(b)}</div>`).join('');
      win.setTitle(s.lines.some((l) => l.qty < 0) && s.lines.every((l) => l.qty < 0) ? 'Return Receipt' : 'Sales Receipt');
    }

    function renderTenderButtons() {
      const list = ['Cash', 'Credit', 'Debit', 'Check', 'Gift', 'Account'];
      if (s.customer && S().rewards_enabled === '1' && s.customer.reward_points > 0) list.push('Reward');
      if (s.order && s.order.deposits > 0) list.push('Deposit');
      E('.tenders').innerHTML = list.map((t) => `<button class="tbtn-pay" data-t="${t}">${t}</button>`).join('');
    }

    function renderCustomer() {
      const c = s.customer; const strip = E('.cust-strip');
      if (!c) { strip.innerHTML = '<span class="muted">No customer selected (walk-in sale).</span>'; return; }
      strip.innerHTML = `<div class="cs-name"><b>${esc(lastFirst(c))}</b>${c.company && c.first_name ? `<br>${esc(c.company)}` : ''}</div>
        <div><b>Contact:</b> ${esc(c.phone || '')}<br><b>Email:</b> <span class="link">${esc(c.email || '')}</span></div>
        <div><b>History:</b> ${c.last_receipt ? `${fmtDate(c.last_receipt.ts)} Sales Receipt` : 'none'}<br>${c.account_enabled || c.balance ? `<b>Balance:</b> ${money(c.balance)}${c.credit_limit ? ` / limit ${money(c.credit_limit)}` : ''}` : ''}</div>
        <div>${S().rewards_enabled === '1' && c.rewards_member ? `<b>Rewards:</b> ${num(c.reward_points)} pts<br>` : ''}${c.tax_exempt ? '<b class="exempt">Tax exempt</b> ' : ''}${c.price_level > 1 ? `<b>${esc(App.levelName(c.price_level))}</b>` : ''}</div>
        <div class="cs-notes">${c.alert ? `<b class="warn">⚠ ${esc(c.alert)}</b><br>` : ''}<b>Notes</b> ${esc(c.notes || '')}</div>
        <div class="cs-btns"><button class="mini more">More info</button><button class="mini clear" title="Remove customer">✕</button></div>`;
      $('.more', strip).onclick = () => WM.open('customer', { id: c.id }, 'customer:' + c.id);
      $('.clear', strip).onclick = () => setCustomer(null);
    }

    // ---------- Items ----------
    async function addByCode(raw) {
      raw = raw.trim(); if (!raw) return;
      let qty = 1; let code = raw;
      const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*[*xX]\s*(.+)$/);
      if (m) { qty = parseFloat(m[1]); code = m[2].trim(); }
      let item = await API.get('/items/lookup/' + encodeURIComponent(code));
      if (!item) item = await UI.pick('item', code);
      if (item) addItem(item, qty);
    }
    function addItem(item, qty) {
      qty = qty || 1;
      const price = Calc.priceFor(item, s.price_level);
      const existing = s.lines.findIndex((l) => l.item_id === item.id && !l.orig_line_id && l.qty > 0 && !l.price_overridden && qty > 0);
      if (existing >= 0) { s.lines[existing].qty = Calc.r2(s.lines[existing].qty + qty); sel = existing; }
      else {
        s.lines.push({
          item_id: item.id, item_no: item.item_no, name: item.name, description: item.description || '', size: item.size || '', qty, price,
          std_price: item, discount_pct: s.customer && s.customer.discount_pct ? s.customer.discount_pct : 0, taxable: item.taxable ? 1 : 0,
          on_hand: item.qty, item_type: item.item_type,
        });
        sel = s.lines.length - 1;
      }
      if (item.notes && /special|custom|note/i.test(item.notes)) UI.toast(item.notes);
      refresh();
    }
    function repriceAll() {
      for (const l of s.lines) if (l.std_price && !l.price_overridden && !l.orig_line_id) l.price = Calc.priceFor(l.std_price, s.price_level);
    }

    // ---------- Customer ----------
    async function setCustomer(c) {
      if (c) {
        c = await API.get('/customers/' + c.id);
        s.customer = c; s.price_level = c.price_level || 1; s.tax_exempt = c.tax_exempt ? 1 : 0;
        for (const l of s.lines) if (!l.discount_pct && c.discount_pct) l.discount_pct = c.discount_pct;
        if (c.alert) UI.alert(c.alert, `Note for ${fullName(c)}`);
      } else {
        s.customer = null; s.price_level = 1; s.tax_exempt = 0;
        s.tenders = s.tenders.filter((t) => !['Account', 'Reward'].includes(t.tender));
      }
      repriceAll();
      E('.cust-in').value = c ? lastFirst(c) : '';
      refresh();
    }
    async function findCustomer() {
      const c = await UI.pick('customer', s.customer ? '' : E('.cust-in').value);
      if (c) await setCustomer(c);
    }

    // ---------- Side actions ----------
    async function giveDiscount() {
      const line = s.lines[sel];
      const v = await UI.form('Give Discount', [
        { key: 'scope', label: 'Apply to', type: 'select', options: [{ value: 'receipt', label: 'Whole receipt' }, ...(line ? [{ value: 'line', label: `Selected line: ${line.name}` }] : [])] },
        { key: 'kind', label: 'Discount type', type: 'select', options: [{ value: 'pct', label: 'Percent off (%)' }, { value: 'amt', label: 'Dollar amount off ($)' }, { value: 'price', label: 'New total price for receipt ($)' }] },
        { key: 'value', label: 'Amount', type: 'number', required: true },
      ], { scope: line ? 'line' : 'receipt', kind: 'pct' }, { ok: 'Apply', intro: `Cashiers can give up to ${S().cashier_max_discount}% without a manager.` });
      if (!v) return;
      const val = parseFloat(v.value) || 0;
      if (v.scope === 'line' && line) {
        if (v.kind === 'pct') line.discount_pct = val;
        else if (v.kind === 'amt') line.discount_pct = Calc.r2(val / (line.qty * line.price) * 100 * 1000) / 1000;
        else line.discount_pct = Calc.r2((1 - val / (line.qty * line.price)) * 100 * 1000) / 1000;
      } else {
        s.discount_pct = 0; s.discount_amt = 0;
        const sub = totals().subtotal;
        if (v.kind === 'pct') s.discount_pct = val;
        else if (v.kind === 'amt') s.discount_amt = val;
        else {
          // Target a final total (incl. tax): back out the tax to find the pre-tax discount.
          const rate = s.tax_exempt ? 0 : parseFloat(S().tax_rate) / 100;
          s.discount_amt = Calc.r2(sub - (val - s.shipping) / (1 + rate));
        }
      }
      refresh();
    }

    async function acceptReturn() {
      const no = await UI.prompt('Original receipt # (leave blank to return without a receipt)', '', 'Accept Return');
      if (no === null) return;
      if (!String(no).trim()) {
        UI.toast('No-receipt return: scan the items, they will be added as returns. A manager may need to approve.');
        const item = await UI.pick('item', '');
        if (item) { addItem(item, -1); s.lines[s.lines.length - 1].qty = -1; refresh(); }
        return;
      }
      const rc = await API.get('/receipts/by-no/' + encodeURIComponent(String(no).trim()));
      if (rc.status !== 'completed') throw new Error(`Receipt #${rc.receipt_no} was reversed and cannot be returned against.`);
      const factor = rc.subtotal ? (rc.subtotal - rc.discount_amt) / rc.subtotal : 1;
      const lines = rc.lines.filter((l) => l.qty > 0 && l.qty - (l.qty_returned || 0) > 0);
      if (!lines.length) throw new Error('Everything on that receipt has already been returned.');
      const body = el(`<div><p>Receipt #${rc.receipt_no} — ${fmtDateTime(rc.ts)} — ${esc(fullName(rc) || 'walk-in')} — ${money(rc.total)}</p>
        <table class="simple"><thead><tr><th>Return</th><th>Item</th><th>Sold</th><th>Already returned</th><th>Refund each</th><th>Qty to return</th></tr></thead><tbody>
        ${lines.map((l, i) => `<tr><td><input type="checkbox" data-i="${i}" checked></td><td>${esc(l.name)}</td><td>${num(l.qty)}</td><td>${num(l.qty_returned || 0)}</td>
          <td>${money(l.ext / l.qty * factor)}</td><td><input type="number" class="rq" data-i="${i}" value="${l.qty - (l.qty_returned || 0)}" min="0" max="${l.qty - (l.qty_returned || 0)}" step="any" style="width:70px"></td></tr>`).join('')}
        </tbody></table></div>`);
      const ok = await UI.dialog({ title: 'Return Items from Receipt', width: 760, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Add to Return', primary: true, value: true }] });
      if (!ok) return;
      if (rc.customer_id && !s.customer) await setCustomer({ id: rc.customer_id });
      if (rc.tax_exempt) s.tax_exempt = 1;
      s.original_receipt_id = rc.id;
      $$('input[type=checkbox]', body).forEach((cb) => {
        if (!cb.checked) return;
        const l = lines[+cb.dataset.i];
        const q = parseFloat($(`.rq[data-i="${cb.dataset.i}"]`, body).value) || 0;
        if (q <= 0) return;
        s.lines.push({ item_id: l.item_id, item_no: l.item_no, name: l.name, description: l.description, size: l.size, qty: -q,
          price: Calc.r2(l.ext / l.qty * factor), discount_pct: 0, taxable: l.taxable, orig_line_id: l.id });
      });
      sel = s.lines.length - 1;
      // Suggest refunding to the original payment type.
      if (rc.tenders.length === 1) UI.toast(`Original payment: ${rc.tenders[0].tender}${rc.tenders[0].card_type ? ' ' + rc.tenders[0].card_type : ''}`);
      refresh();
    }

    async function shipItems() {
      const c = s.customer || {};
      const locs = S().pickup_locations || [];
      const st = s.ship_to || {};
      const v = await UI.form('Ship Items / Pickup Location', [
        { key: 'pickup_location', label: 'Pickup at', type: 'select', options: [{ value: '', label: '(none / take now)' }, ...locs.map((l) => ({ value: l.name, label: l.name }))], hint: 'Directions for this location print on the pick ticket.' },
        { type: 'section', label: 'Delivery (leave blank if not shipping)' },
        { key: 'name', label: 'Ship to name' }, { key: 'street', label: 'Street' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'zip', label: 'ZIP' },
        { key: 'phone', label: 'Phone' }, { key: 'date', label: 'Delivery date', type: 'date' }, { key: 'instructions', label: 'Instructions', type: 'textarea' },
        { key: 'shipping', label: 'Delivery charge', type: 'money' },
      ], {
        pickup_location: s.pickup_location, name: st.name || fullName(c), street: st.street || c.ship_street || c.street, city: st.city || c.ship_city || c.city,
        state: st.state || c.ship_state || c.state, zip: st.zip || c.ship_zip || c.zip, phone: st.phone || c.phone, date: st.date, instructions: st.instructions, shipping: s.shipping || '',
      }, { ok: 'Apply', extraButtons: [{ label: 'Clear Delivery', action: () => ({ clear: true }) }] });
      if (!v) return;
      if (v.clear) { s.ship_to = null; s.shipping = 0; s.pickup_location = ''; refresh(); return; }
      s.pickup_location = v.pickup_location;
      s.shipping = parseFloat(v.shipping) || 0;
      s.ship_to = v.street || v.name && v.shipping ? { name: v.name, street: v.street, city: v.city, state: v.state, zip: v.zip, phone: v.phone, date: v.date, instructions: v.instructions } : null;
      refresh();
    }

    async function miscItem() {
      const v = await UI.form('Sell Misc. Item', [{ key: 'name', label: 'Description', required: true }, { key: 'qty', label: 'Quantity', type: 'number', default: 1 },
        { key: 'price', label: 'Price each', type: 'money', required: true }, { key: 'taxable', label: 'Taxable', type: 'checkbox', default: 1 }], {}, { ok: 'Add' });
      if (!v) return;
      s.lines.push({ item_id: null, name: v.name, qty: v.qty || 1, price: v.price, discount_pct: 0, taxable: v.taxable, description: '' });
      sel = s.lines.length - 1; refresh();
    }

    async function sellGift() {
      const v = await UI.form('Sell / Reload Gift Card', [{ key: 'number', label: 'Gift card # (scan or type)', required: true }, { key: 'amount', label: 'Amount to load', type: 'money', required: true }], {}, { ok: 'Add' });
      if (!v) return;
      s.lines.push({ item_id: null, name: 'Gift Card', gift_card_no: v.number.trim(), qty: 1, price: v.amount, discount_pct: 0, taxable: 0, description: `Card ${v.number}` });
      sel = s.lines.length - 1; refresh();
    }

    async function chooseLevel() {
      const v = await UI.form('Price Level', [{ key: 'lvl', label: 'Price level for this sale', type: 'select', options: [1, 2, 3, 4].map((n) => ({ value: n, label: `${n} - ${App.levelName(n)}` })) }], { lvl: s.price_level }, { ok: 'Apply' });
      if (!v) return; s.price_level = parseInt(v.lvl, 10); repriceAll(); refresh();
    }
    async function chooseAssociate() {
      const v = await UI.form('Sales Associate', [{ key: 'id', label: 'Credit this sale to', type: 'select', options: employees.map((e) => ({ value: e.id, label: `${e.first_name} ${e.last_name || ''}` })) }], { id: s.employee_id }, { ok: 'Apply' });
      if (!v) return; s.employee_id = +v.id; const e = employees.find((x) => x.id === +v.id); s.employee_name = e ? e.first_name : ''; refresh();
    }
    async function editNotes() {
      const v = await UI.form('Receipt Notes', [{ key: 'po_number', label: 'Customer PO / Job name' }, { key: 'notes', label: 'Notes (print on receipt)', type: 'textarea' }], s, { ok: 'Apply' });
      if (!v) return; Object.assign(s, v); refresh();
    }

    async function toOrder(kind) {
      if (!s.lines.length) throw new Error('Add items first.');
      if (s.lines.some((l) => l.qty < 0 || l.gift_card_no)) throw new Error('Returns and gift cards cannot go on an order or quote.');
      Views.orders.edit(null, { kind, fromSale: { customer: s.customer, lines: s.lines.map((l) => ({ ...l })), price_level: s.price_level, discount_pct: s.discount_pct, discount_amt: s.discount_amt, shipping: s.shipping, ship_to: s.ship_to, notes: s.notes, po_number: s.po_number, pickup_location: s.pickup_location, tax_exempt: s.tax_exempt } });
      s = blank(); E('.cust-in').value = ''; sel = -1; refresh();
    }

    // ---------- Tenders ----------
    async function tender(type) {
      if (!s.lines.length) { UI.toast('Add items first'); return; }
      const t = totals(); const due = Calc.r2(t.total - paid());
      const amtDefault = due;
      let fields; let intro = '';
      if (type === 'Cash') {
        fields = [{ key: 'amount', label: due < 0 ? 'Cash refund' : 'Amount to apply', type: 'money' }, ...(due > 0 ? [{ key: 'tendered', label: 'Cash received from customer', type: 'money' }] : [])];
      } else if (type === 'Credit' || type === 'Debit') {
        fields = [{ key: 'amount', label: 'Amount', type: 'money' }, ...(type === 'Credit' ? [{ key: 'card_type', label: 'Card type', type: 'select', options: S().card_types || [] }] : []),
          { key: 'reference', label: 'Last 4 digits / approval code (optional)' }];
        intro = 'Run the card on your card terminal first, then record it here.';
      } else if (type === 'Check') {
        fields = [{ key: 'amount', label: 'Amount', type: 'money' }, { key: 'reference', label: 'Check #', required: due > 0 }];
      } else if (type === 'Gift') {
        fields = [{ key: 'reference', label: 'Gift card # (scan or type)', required: true }, { key: 'amount', label: 'Amount', type: 'money' }];
        intro = due < 0 ? 'Refund will be loaded onto this card.' : 'The card balance is checked when you press OK.';
      } else if (type === 'Account') {
        if (!s.customer) { await findCustomer(); if (!s.customer) return; }
        const c = s.customer;
        intro = `Charge to ${esc(fullName(c))}'s account. Current balance ${money(c.balance)}${c.credit_limit ? `, limit ${money(c.credit_limit)}` : ''}.${!c.account_enabled ? ' <b>This customer does not have a charge account set up — a manager must approve.</b>' : ''}`;
        fields = [{ key: 'amount', label: 'Amount', type: 'money' }];
      } else if (type === 'Reward') {
        const c = s.customer;
        const perDollar = parseFloat(S().reward_points_needed) / parseFloat(S().reward_value || 1);
        const avail = Calc.r2(Math.floor(c.reward_points / perDollar * 100) / 100);
        intro = `${fullName(c)} has ${num(c.reward_points)} points, worth up to ${money(avail)}.`;
        fields = [{ key: 'amount', label: 'Reward amount', type: 'money' }];
        if (avail < amtDefault) { const v0 = await UI.form('Redeem Rewards', fields, { amount: avail }, { intro, ok: 'Apply' }); if (v0) addTender(type, v0); return; }
      } else if (type === 'Deposit') {
        fields = [{ key: 'amount', label: 'Apply deposit', type: 'money' }];
        intro = `Deposits on file: ${money(s.order.deposits)}`;
        const v0 = await UI.form('Apply Deposit', fields, { amount: Math.min(s.order.deposits, due) }, { intro, ok: 'Apply' }); if (v0) addTender(type, v0); return;
      }
      const v = await UI.form(`${type} Payment`, fields, { amount: amtDefault, tendered: '' }, {
        intro, ok: 'OK',
        onOpen: (body) => {
          if (type !== 'Cash' || due <= 0) return;
          const quick = el(`<div class="quick-cash">${[due, ...[5, 10, 20, 50, 100].map((d) => Math.ceil(due / d) * d)].filter((x, i, a) => a.indexOf(x) === i).slice(0, 6)
            .map((x) => `<button class="btn" data-v="${x}">${money(x)}</button>`).join('')}</div>`);
          $('.form-grid', body).after(quick);
          $$('button', quick).forEach((b) => { b.onclick = () => { $('[name=tendered]', body).value = b.dataset.v; $('.modal-buttons .primary', body.parentElement).click(); }; });
          $('[name=tendered]', body).focus();
        },
      });
      if (v) addTender(type, v);
    }
    async function addTender(type, v) {
      let amount = Calc.r2(v.amount || 0);
      if (!amount) return;
      if (type === 'Gift' && amount > 0) {
        const card = await API.get('/giftcards/' + encodeURIComponent(v.reference.trim())).catch(() => null);
        if (!card) throw new Error('Gift card not found.');
        if (card.balance < amount) { UI.toast(`Card only has ${money(card.balance)} — applying that.`); amount = card.balance; }
      }
      let tendered = amount;
      if (type === 'Cash' && v.tendered) tendered = Calc.r2(v.tendered);
      if (type === 'Cash' && tendered < amount) { amount = tendered; }
      s.tenders.push({ tender: type, amount, tendered, reference: (v.reference || '').trim() || null, card_type: v.card_type || null });
      refresh();
      const due = Calc.r2(totals().total - paid());
      if (Math.abs(due) < 0.005) { E('.saveprint').focus(); }
    }

    // ---------- Save / hold / cancel ----------
    async function save(print) {
      if (!s.lines.length) { UI.toast('Nothing to save'); return; }
      const t = totals();
      let due = Calc.r2(t.total - paid());
      if (Math.abs(due) >= 0.005) {
        if (s.tenders.length === 0) {
          // Default to cash when no payment chosen.
          await tender('Cash');
          due = Calc.r2(totals().total - paid());
          if (Math.abs(due) >= 0.005) return;
        } else { UI.error(`There is still ${money(due)} ${due < 0 ? 'to refund' : 'due'}. Add another payment.`); return; }
      }
      const body = {
        customer_id: s.customer && s.customer.id, price_level: s.price_level, tax_exempt: s.tax_exempt, discount_pct: s.discount_pct, discount_amt: s.discount_amt,
        shipping: s.shipping, ship_to: s.ship_to, pickup_location: s.pickup_location, notes: s.notes, po_number: s.po_number, employee_id: s.employee_id,
        held_id: s.held_id, order_id: s.order_id, original_receipt_id: s.original_receipt_id,
        lines: s.lines.map((l) => ({ item_id: l.item_id, name: l.name, description: l.description, size: l.size, qty: l.qty, price: l.price, discount_pct: l.discount_pct, taxable: l.taxable, orig_line_id: l.orig_line_id, gift_card_no: l.gift_card_no })),
        tenders: s.tenders,
      };
      const rc = await API.post('/sales', body);
      if (s.quote_id) await API.post(`/orders/${s.quote_id}/close`, { receipt_id: rc.id }).catch(() => {});
      s = blank(); sel = -1; E('.cust-in').value = ''; refresh();
      if (print) Printer.print(Prints.receipt(rc), { receipt: App.settings.receipt_format !== 'letter', title: 'Receipt ' + rc.receipt_no });
      if (rc.pickup_location && print) setTimeout(() => Printer.print(Prints.pickTicket(rc), { title: 'Pick Ticket' }), 800);
      const ch = rc.change_due > 0 ? `<div class="change-big">Change Due<br><b>${money(rc.change_due)}</b></div>` : (rc.total < 0 ? `<div class="change-big">Refund<br><b>${money(-rc.total)}</b></div>` : '');
      await UI.dialog({
        title: `Receipt #${rc.receipt_no} saved`, width: 420,
        body: `${ch}<p class="msg center">Total ${money(rc.total)}${rc.points_earned ? ` · ${rc.points_earned} reward points earned` : ''}</p>`,
        buttons: [
          { label: 'Print Receipt', action: () => { Printer.print(Prints.receipt(rc), { receipt: App.settings.receipt_format !== 'letter' }); return false; } },
          { label: 'Full-Page Invoice', action: () => { Printer.print(Prints.invoice(rc), {}); return false; } },
          ...(rc.pickup_location || rc.ship_to ? [{ label: 'Pick Ticket', action: () => { Printer.print(Prints.pickTicket(rc), {}); return false; } }] : []),
          { label: 'New Sale', primary: true, value: true }],
      });
      Notes.load();
      scan.focus();
    }

    async function hold() {
      if (!s.lines.length) { UI.toast('Nothing to hold'); return; }
      const label = await UI.prompt('Label for this held receipt (e.g. customer name or reason)', s.customer ? fullName(s.customer) : '', 'Put on Hold');
      if (label === null) return;
      const data = { ...s, tenders: [], customer: s.customer ? { id: s.customer.id } : null };
      await API.post('/held', { id: s.held_id, label, data, customer_name: s.customer ? fullName(s.customer) : '', total: totals().total });
      UI.toast('Receipt put on hold');
      s = blank(); sel = -1; E('.cust-in').value = ''; refresh(); Notes.load();
    }
    async function cancel() {
      if (!s.lines.length && !s.customer) return;
      if (!(await UI.confirm('Cancel this receipt and clear the screen?', 'Cancel Receipt', 'Clear'))) return;
      s = blank(); sel = -1; E('.cust-in').value = ''; refresh(); scan.focus();
    }

    // ---------- Events ----------
    scan.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const v = scan.value; scan.value = ''; try { await addByCode(v); } catch (er) { UI.error(er.message); } scan.focus(); }
      if (e.key === 'ArrowDown' && s.lines.length) { sel = Math.min(s.lines.length - 1, sel + 1); refresh(); }
      if (e.key === 'ArrowUp' && s.lines.length) { sel = Math.max(0, sel - 1); refresh(); }
    });
    E('.scan-find').onclick = async () => { const it = await UI.pick('item', scan.value); scan.value = ''; if (it) addItem(it, 1); };
    E('.cust-in').addEventListener('keydown', async (e) => { if (e.key === 'Enter') { e.preventDefault(); await findCustomer(); } });
    E('.cust-find').onclick = () => findCustomer();
    const tb = E('.sale-grid tbody');
    tb.addEventListener('click', (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const i = +tr.dataset.i;
      if (e.target.classList.contains('del')) { s.lines.splice(i, 1); sel = Math.min(sel, s.lines.length - 1); refresh(); return; }
      if (e.target.classList.contains('taxflag')) { s.lines[i].taxable = s.lines[i].taxable ? 0 : 1; refresh(); return; }
      if (sel !== i) { sel = i; $$('tr', tb).forEach((t) => t.classList.toggle('sel', +t.dataset.i === i)); }
    });
    tb.addEventListener('change', (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const l = s.lines[+tr.dataset.i];
      if (e.target.classList.contains('qty')) {
        let q = parseFloat(e.target.value) || 0;
        if (l.orig_line_id && q > 0) q = -q;
        l.qty = q;
      }
      if (e.target.classList.contains('price')) { l.price = Calc.r2(e.target.value); l.price_overridden = true; }
      if (e.target.classList.contains('disc')) l.discount_pct = parseFloat(e.target.value) || 0;
      if (e.target.classList.contains('desc')) l.description = e.target.value;
      refresh();
    });
    tb.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('cell')) { e.preventDefault(); e.target.blur(); scan.focus(); } });
    E('.tenders').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) tender(b.dataset.t).catch((er) => UI.error(er.message)); });
    E('.tender-list').addEventListener('click', (e) => { if (e.target.classList.contains('tx')) { s.tenders.splice(+e.target.dataset.i, 1); refresh(); } });
    E('.sale-info').addEventListener('click', (e) => { if (e.target.classList.contains('assoc')) chooseAssociate(); if (e.target.classList.contains('lvl')) chooseLevel(); });
    const wrap = (fn) => () => fn().catch((er) => UI.error(er.message));
    E('.save').onclick = wrap(() => save(false));
    E('.saveprint').onclick = wrap(() => save(true));
    E('.hold').onclick = wrap(hold);
    E('.cancel').onclick = wrap(cancel);

    win.onKey = (e) => {
      const k = { F3: () => E('.scan-find').click(), F5: () => findCustomer(), F6: () => giveDiscount(), F8: () => tender('Cash'), F9: () => tender('Credit'), F12: () => save(true) }[e.key];
      if (k) { e.preventDefault(); const p = k(); if (p && p.catch) p.catch((er) => UI.error(er.message)); return true; }
      if (e.key === 'Delete' && document.activeElement === scan && !scan.value && sel >= 0) { s.lines.splice(sel, 1); sel = Math.min(sel, s.lines.length - 1); refresh(); return true; }
      return false;
    };

    // ---------- Load initial content ----------
    (async () => {
      if (args.held) {
        const h = await API.get('/held/' + args.held);
        s = Object.assign(blank(), h.data, { held_id: h.id, tenders: [] });
        if (h.data.customer) await setCustomer(h.data.customer);
      }
      if (args.order || args.quote) {
        const o = await API.get('/orders/' + (args.order || args.quote));
        s = blank();
        if (args.order) { s.order_id = o.id; s.order = o; } else s.quote_id = o.id;
        if (o.customer_id) await setCustomer({ id: o.customer_id });
        s.price_level = o.price_level; s.tax_exempt = o.tax_exempt; s.discount_pct = o.discount_pct; s.discount_amt = o.discount_pct ? 0 : o.discount_amt;
        s.shipping = o.shipping; s.ship_to = o.ship_to; s.pickup_location = o.pickup_location || ''; s.notes = o.notes || ''; s.po_number = o.po_number || '';
        s.lines = o.lines.map((l) => ({ item_id: l.item_id, item_no: l.item_no, name: l.name, description: l.description, size: l.size, qty: l.qty, price: l.price, discount_pct: l.discount_pct, taxable: l.taxable, price_overridden: true, on_hand: l.on_hand }));
      }
      if (args.customer) await setCustomer({ id: args.customer });
      refresh();
      if (args.returnMode) acceptReturn().catch((er) => UI.error(er.message));
      scan.focus();
    })().catch((e) => UI.error(e.message));
    refresh();
  },
};

// Held receipts list
Views.held = {
  title: 'Held Receipts', perm: 'sales',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="list-tools"><button class="btn primary recall">Recall Selected</button><button class="btn del">Delete</button><button class="btn refresh">Refresh</button></div><div class="g"></div></div>';
    const grid = UI.grid($('.g', win.el), {
      columns: [{ key: 'ts', label: 'Held', type: 'datetime' }, { key: 'label', label: 'Label' }, { key: 'customer_name', label: 'Customer' }, { key: 'total', label: 'Total', type: 'money' },
        { key: 'workstation', label: 'Register' }, { key: 'employee', label: 'By' }],
      onOpen: (r) => recall(r), empty: 'No held receipts.',
    });
    const load = async () => grid.setRows(await API.get('/held'));
    const recall = (r) => { if (!r) return; Views.sale.newSale({ held: r.id }); };
    $('.recall', win.el).onclick = () => recall(grid.current());
    $('.del', win.el).onclick = async () => { const r = grid.current(); if (r && await UI.confirm('Delete this held receipt?')) { await API.del('/held/' + r.id); load(); } };
    $('.refresh', win.el).onclick = load;
    win.onActivate = load;
    win.setSide([{ label: 'Make a Sale', action: () => Views.sale.newSale() }, { label: 'Recall Selected', action: () => recall(grid.current()) }]);
    load();
  },
};
