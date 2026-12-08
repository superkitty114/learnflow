// Printable documents: receipts, invoices, quotes, pick tickets, statements, purchase orders, Z-out, price tags.
'use strict';

const Barcode = {
  // Code 128 (set B) pattern widths, values 0..106.
  P: ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
    '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
    '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
    '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
    '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
    '114131 311141 411131 211412 211214 211232 2331112').split(' '),
  svg(text, height, moduleWidth) {
    text = String(text || '').replace(/[^\x20-\x7e]/g, '');
    if (!text) return '';
    const codes = [104];
    for (const ch of text) codes.push(ch.charCodeAt(0) - 32);
    let sum = 104; for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
    codes.push(sum % 103, 106);
    const mw = moduleWidth || 1.4; const h = height || 40;
    let x = 10 * mw; let bars = '';
    for (const c of codes) {
      const p = Barcode.P[c];
      for (let i = 0; i < p.length; i++) { const w = +p[i] * mw; if (i % 2 === 0) bars += `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${h}"/>`; x += w; }
    }
    const width = x + 10 * mw;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(1)} ${h}" width="${width.toFixed(1)}" height="${h}" preserveAspectRatio="none" class="barcode">${bars}</svg>`;
  },
};

const Prints = {
  header(title, right) {
    const s = App.settings;
    const addr = [s.company_street, [s.company_city, s.company_state].filter(Boolean).join(', ') + (s.company_zip ? ' ' + s.company_zip : '')].filter((x) => x && x.trim()).map(esc).join('<br>');
    return `<div class="doc-head"><div class="co"><div class="co-name">${esc(s.company_name)}</div><div>${addr}</div><div>${esc(s.company_phone || '')} ${esc(s.company_email || '')}</div>${s.company_website ? `<div>${esc(s.company_website)}</div>` : ''}</div>
      <div class="doc-title"><h1>${esc(title)}</h1>${right || ''}</div></div>`;
  },
  addrBlock(label, c) {
    if (!c) return '';
    const lines = [fullName(c), c.company && c.first_name ? c.company : '', c.street, [c.city, c.state].filter(Boolean).join(', ') + (c.zip ? ' ' + c.zip : ''), c.phone].filter((x) => x && String(x).trim());
    return `<div class="addr"><div class="lbl">${esc(label)}</div>${lines.map(esc).join('<br>')}</div>`;
  },
  linesTable(lines, opts) {
    opts = opts || {};
    return `<table class="lines"><thead><tr><th>Item #</th><th>Description</th><th class="r">Qty</th><th class="r">Price</th>${opts.disc ? '<th class="r">Disc</th>' : ''}<th class="r">Amount</th></tr></thead><tbody>
      ${lines.map((l) => `<tr><td>${esc(l.item_no || '')}</td><td>${esc(l.name)}${l.description && l.description !== l.name ? `<div class="sub">${esc(l.description)}</div>` : ''}${l.size ? `<div class="sub">Size: ${esc(l.size)}</div>` : ''}${l.gift_card_no ? `<div class="sub">Card ${esc(l.gift_card_no)}</div>` : ''}</td>
        <td class="r">${num(l.qty)}</td><td class="r">${money(l.price)}</td>${opts.disc ? `<td class="r">${l.discount_pct ? num(l.discount_pct) + '%' : ''}</td>` : ''}<td class="r">${money(l.ext)}</td></tr>`).join('')}
      </tbody></table>`;
  },
  totalsTable(d) {
    const s = App.settings;
    return `<table class="tot">
      <tr><td>Subtotal</td><td>${money(d.subtotal)}</td></tr>
      ${d.discount_amt ? `<tr><td>Discount</td><td>-${money(d.discount_amt)}</td></tr>` : ''}
      ${d.shipping ? `<tr><td>Delivery</td><td>${money(d.shipping)}</td></tr>` : ''}
      <tr><td>${esc(s.tax_name || 'Tax')}${d.tax_exempt ? ' (exempt)' : ''}</td><td>${money(d.tax_amt)}</td></tr>
      <tr class="grand"><td>Total</td><td>${money(d.total)}</td></tr></table>`;
  },

  receipt(rc) {
    const s = App.settings;
    const kindTitle = { sale: 'SALES RECEIPT', return: 'RETURN RECEIPT', payment: 'PAYMENT RECEIPT', deposit: rc.total < 0 ? 'DEPOSIT REFUND' : 'DEPOSIT RECEIPT' }[rc.kind] || 'RECEIPT';
    if (s.receipt_format === 'letter') return Prints.invoice(rc);
    const lines = (rc.lines || []).map((l) => `<div class="rl"><div class="rl-n">${esc(l.name)}${l.size ? ' ' + esc(l.size) : ''}</div>
      <div class="rl-d"><span>${num(l.qty)} @ ${money(l.price)}${l.discount_pct ? ` -${num(l.discount_pct)}%` : ''}${l.taxable ? '' : ' N'}</span><span>${money(l.ext)}</span></div></div>`).join('');
    const tenders = (rc.tenders || []).map((t) => `<div class="rt"><span>${esc(t.tender)}${t.card_type ? ' ' + esc(t.card_type) : ''}${t.reference ? ' #' + esc(t.reference) : ''}</span><span>${money(t.tendered && t.tender === 'Cash' ? t.tendered : t.amount)}</span></div>`).join('');
    return `<div class="r-head"><div class="r-co">${esc(s.company_name)}</div><div>${esc(s.company_street || '')}</div><div>${esc([s.company_city, s.company_state, s.company_zip].filter(Boolean).join(' '))}</div><div>${esc(s.company_phone || '')}</div></div>
      <div class="r-title">${kindTitle}${rc.status === 'void' ? ' — VOID' : ''}</div>
      <div class="r-meta"><div>Receipt #${rc.receipt_no}</div><div>${fmtDateTime(rc.ts)}</div><div>Register: ${esc(rc.workstation || '')}  Associate: ${esc(rc.employee || '')}</div>
        ${rc.customer_id ? `<div>Customer: ${esc(fullName(rc))}${rc.company && rc.first_name ? ' / ' + esc(rc.company) : ''}</div>` : ''}${rc.po_number ? `<div>PO/Job: ${esc(rc.po_number)}</div>` : ''}
        ${rc.order_no ? `<div>Order #${rc.order_no}</div>` : ''}${rc.original_receipt_no ? `<div>Return of receipt #${rc.original_receipt_no}</div>` : ''}</div>
      <div class="r-lines">${lines || `<div class="rl"><div class="rl-n">${esc(rc.notes || '')}</div></div>`}</div>
      <div class="r-tot">
        ${rc.lines && rc.lines.length ? `<div><span>Subtotal</span><span>${money(rc.subtotal)}</span></div>${rc.discount_amt ? `<div><span>Discount</span><span>-${money(rc.discount_amt)}</span></div>` : ''}
        ${rc.shipping ? `<div><span>Delivery</span><span>${money(rc.shipping)}</span></div>` : ''}<div><span>${esc(s.tax_name || 'Tax')} ${rc.tax_exempt ? 'EXEMPT' : (rc.tax_rate ?? s.tax_rate) + '%'}</span><span>${money(rc.tax_amt)}</span></div>` : ''}
        <div class="big"><span>TOTAL</span><span>${money(rc.total)}</span></div></div>
      <div class="r-tend">${tenders}${rc.change_due ? `<div class="rt"><span>Change</span><span>${money(rc.change_due)}</span></div>` : ''}</div>
      ${rc.customer_id && (rc.points_earned || rc.customer_points) && s.rewards_enabled === '1' ? `<div class="r-note">Reward points earned: ${num(rc.points_earned || 0)} · Total points: ${num(rc.customer_points || 0)}</div>` : ''}
      ${rc.kind === 'payment' || (rc.tenders || []).some((t) => t.tender === 'Account') ? `<div class="r-note">Account balance: ${money(rc.customer_balance)}</div><div class="r-sign">Signature: ____________________</div>` : ''}
      ${rc.pickup_location ? `<div class="r-note"><b>PICKUP:</b> ${esc(rc.pickup_location)}</div>` : ''}
      ${rc.notes ? `<div class="r-note">${esc(rc.notes)}</div>` : ''}
      <div class="r-foot">${esc(s.receipt_footer || '')}</div><div class="r-policy">${esc(s.return_policy || '')}</div>
      <div class="r-bc">${Barcode.svg(String(rc.receipt_no), 34, 1.2)}</div>`;
  },

  invoice(rc) {
    const title = { sale: 'Invoice', return: 'Credit Memo', payment: 'Payment Receipt', deposit: 'Deposit Receipt' }[rc.kind] || 'Receipt';
    const st = rc.ship_to;
    return `${Prints.header(title, `<table class="meta"><tr><td>Receipt #</td><td>${rc.receipt_no}</td></tr><tr><td>Date</td><td>${fmtDate(rc.ts)}</td></tr>${rc.po_number ? `<tr><td>PO / Job</td><td>${esc(rc.po_number)}</td></tr>` : ''}<tr><td>Associate</td><td>${esc(rc.employee || '')}</td></tr></table>`)}
      <div class="addrs">${rc.customer_id ? Prints.addrBlock('Bill To', rc) : ''}${st ? Prints.addrBlock('Deliver To', { first_name: st.name, street: st.street, city: st.city, state: st.state, zip: st.zip, phone: st.phone }) : ''}</div>
      ${rc.status === 'void' ? '<div class="void-stamp">VOID</div>' : ''}
      ${Prints.linesTable(rc.lines || [], { disc: (rc.lines || []).some((l) => l.discount_pct) })}
      <div class="bottom"><div class="pay">${(rc.tenders || []).map((t) => `<div>${esc(t.tender)}${t.card_type ? ' ' + esc(t.card_type) : ''}${t.reference ? ' #' + esc(t.reference) : ''}: ${money(t.amount)}</div>`).join('')}${rc.change_due ? `<div>Change: ${money(rc.change_due)}</div>` : ''}
        ${(rc.tenders || []).some((t) => t.tender === 'Account') ? `<div>Charged to account. Balance now ${money(rc.customer_balance)}.</div>` : ''}${rc.notes ? `<div class="notes">${esc(rc.notes)}</div>` : ''}</div>${Prints.totalsTable(rc)}</div>
      ${st && st.instructions ? `<div class="notes"><b>Delivery instructions:</b> ${esc(st.instructions)}${st.date ? ` — ${fmtDate(st.date)}` : ''}</div>` : ''}
      <div class="foot">${esc(App.settings.receipt_footer || '')}<br><small>${esc(App.settings.return_policy || '')}</small></div>`;
  },

  pickTicket(rc) {
    const loc = (App.settings.pickup_locations || []).find((l) => l.name === rc.pickup_location) || {};
    const st = rc.ship_to;
    return `${Prints.header(st && !rc.pickup_location ? 'Delivery Ticket' : 'Pick-Up Ticket', `<table class="meta"><tr><td>Receipt #</td><td>${rc.receipt_no || ''}</td></tr><tr><td>Date</td><td>${fmtDate(rc.ts)}</td></tr>${rc.po_number ? `<tr><td>PO / Job</td><td>${esc(rc.po_number)}</td></tr>` : ''}</table>`)}
      <div class="addrs">${rc.customer_id ? Prints.addrBlock('Customer', rc) : ''}${st ? Prints.addrBlock('Deliver To', { first_name: st.name, street: st.street, city: st.city, state: st.state, zip: st.zip, phone: st.phone }) : ''}</div>
      ${rc.pickup_location ? `<div class="pickup"><h2>Pick up at: ${esc(rc.pickup_location)}</h2>${loc.address ? `<div class="pk-addr">${esc(loc.address)}</div>` : ''}${loc.directions ? `<div class="pk-dir"><b>Directions</b><ul>${loc.directions.split(/\n+/).filter(Boolean).map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}</div>` : ''}
      <table class="lines"><thead><tr><th>✓</th><th>Item #</th><th>Description</th><th>Size</th><th class="r">Qty</th></tr></thead><tbody>
      ${(rc.lines || []).filter((l) => l.qty > 0 && !l.gift_card_no).map((l) => `<tr><td>☐</td><td>${esc(l.item_no || '')}</td><td>${esc(l.name)}${l.description && l.description !== l.name ? `<div class="sub">${esc(l.description)}</div>` : ''}</td><td>${esc(l.size || '')}</td><td class="r"><b>${num(l.qty)}</b></td></tr>`).join('')}
      </tbody></table>
      ${st && st.instructions ? `<div class="notes"><b>Instructions:</b> ${esc(st.instructions)}</div>` : ''}${rc.notes ? `<div class="notes">${esc(rc.notes)}</div>` : ''}
      <div class="sign"><div>Picked by: ____________________</div><div>Received by: ____________________ Date: ________</div></div>
      <div class="r-bc center">${Barcode.svg(String(rc.receipt_no || ''), 40, 1.5)}</div>`;
  },

  order(o) {
    const isQuote = o.kind === 'quote';
    const title = isQuote ? 'Quote / Estimate' : { special: 'Customer Order', layaway: 'Layaway Agreement', work: 'Work Order' }[o.kind] || 'Order';
    return `${Prints.header(title, `<table class="meta"><tr><td>${isQuote ? 'Quote' : 'Order'} #</td><td>${o.order_no}</td></tr><tr><td>Date</td><td>${fmtDate(o.ts)}</td></tr>${o.due_date ? `<tr><td>${isQuote ? 'Valid until' : 'Due'}</td><td>${fmtDate(o.due_date)}</td></tr>` : ''}${o.po_number ? `<tr><td>PO / Job</td><td>${esc(o.po_number)}</td></tr>` : ''}<tr><td>Prepared by</td><td>${esc(o.employee || '')}</td></tr></table>`)}
      <div class="addrs">${o.customer_id ? Prints.addrBlock(isQuote ? 'Prepared For' : 'Customer', o) : ''}${o.ship_to ? Prints.addrBlock('Deliver To', { first_name: o.ship_to.name, street: o.ship_to.street, city: o.ship_to.city, state: o.ship_to.state, zip: o.ship_to.zip }) : ''}</div>
      ${o.status !== 'open' ? `<div class="void-stamp">${esc(o.status.toUpperCase())}</div>` : ''}
      ${Prints.linesTable(o.lines.map((l) => ({ ...l, ext: Calc.r2(l.qty * l.price * (1 - (l.discount_pct || 0) / 100)) })), { disc: o.lines.some((l) => l.discount_pct) })}
      <div class="bottom"><div class="pay">${o.payments && o.payments.length ? '<b>Deposits</b>' + o.payments.map((p) => `<div>${fmtDate(p.ts)} #${p.receipt_no} ${esc(p.tenders || '')}: ${money(p.total)}</div>`).join('') : ''}
        ${o.notes ? `<div class="notes">${esc(o.notes)}</div>` : ''}</div>
        <div>${Prints.totalsTable(o)}${!isQuote ? `<table class="tot"><tr><td>Deposits</td><td>${money(o.deposits)}</td></tr><tr class="grand"><td>Balance Due</td><td>${money(o.total - o.deposits)}</td></tr></table>` : ''}</div></div>
      <div class="terms">${esc(isQuote ? App.settings.quote_terms : (o.kind === 'layaway' ? `Layaway: minimum deposit ${App.settings.layaway_min_deposit_pct}%. Items held until paid in full.` : App.settings.quote_terms) || '')}</div>
      ${isQuote ? '<div class="sign"><div>Accepted by: ____________________ Date: ________</div></div>' : '<div class="sign"><div>Customer signature: ____________________</div></div>'}`;
  },

  statement(st) {
    const c = st.customer;
    return `${Prints.header('Statement', `<table class="meta"><tr><td>Statement date</td><td>${fmtDate(st.to)}</td></tr><tr><td>Period</td><td>${fmtDate(st.from)} – ${fmtDate(st.to)}</td></tr><tr><td>Account #</td><td>${c.customer_no}</td></tr><tr><td><b>Amount due</b></td><td><b>${money(st.closing)}</b></td></tr></table>`)}
      <div class="addrs">${Prints.addrBlock('Bill To', c)}</div>
      <table class="lines"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="r">Charges</th><th class="r">Payments / Credits</th><th class="r">Balance</th></tr></thead><tbody>
      <tr><td>${fmtDate(st.from)}</td><td colspan="4">Balance forward</td><td class="r">${money(st.opening)}</td></tr>
      ${st.rows.map((r) => `<tr><td>${fmtDate(r.ts)}</td><td>${esc(r.kind)}</td><td>${esc(r.ref || '')} ${esc(r.notes || '')}</td><td class="r">${r.amount > 0 ? money(r.amount) : ''}</td><td class="r">${r.amount < 0 ? money(-r.amount) : ''}</td><td class="r">${money(r.balance_after)}</td></tr>`).join('')}
      </tbody></table>
      <table class="aging"><tr><th>Current</th><th>31-60 days</th><th>61-90 days</th><th>Over 90 days</th><th>Total Due</th></tr>
      <tr><td>${money(st.aging.current)}</td><td>${money(st.aging.d30)}</td><td>${money(st.aging.d60)}</td><td>${money(st.aging.d90)}</td><td><b>${money(st.closing)}</b></td></tr></table>
      <div class="foot">Please make checks payable to ${esc(App.settings.company_name)}. Thank you!</div>`;
  },

  po(po) {
    return `${Prints.header('Purchase Order', `<table class="meta"><tr><td>PO #</td><td>${po.po_no}</td></tr><tr><td>Date</td><td>${fmtDate(po.ts)}</td></tr>${po.expected ? `<tr><td>Expected</td><td>${fmtDate(po.expected)}</td></tr>` : ''}${po.terms ? `<tr><td>Terms</td><td>${esc(po.terms)}</td></tr>` : ''}${po.account_no ? `<tr><td>Our account</td><td>${esc(po.account_no)}</td></tr>` : ''}</table>`)}
      <div class="addrs">${Prints.addrBlock('Vendor', { first_name: po.vendor, street: po.vendor_street, city: po.vendor_city, state: po.vendor_state, zip: po.vendor_zip, phone: po.vendor_phone })}
        ${Prints.addrBlock('Ship To', { first_name: App.settings.company_name, street: App.settings.company_street, city: App.settings.company_city, state: App.settings.company_state, zip: App.settings.company_zip, phone: App.settings.company_phone })}</div>
      <table class="lines"><thead><tr><th>Our #</th><th>Vendor Part #</th><th>Description</th><th class="r">Qty</th><th class="r">Unit Cost</th><th class="r">Amount</th></tr></thead><tbody>
      ${po.lines.map((l) => `<tr><td>${l.item_no}</td><td>${esc(l.vendor_code || '')}</td><td>${esc(l.name)}${l.size ? ' ' + esc(l.size) : ''}</td><td class="r">${num(l.qty)}</td><td class="r">${money(l.cost)}</td><td class="r">${money(l.qty * l.cost)}</td></tr>`).join('')}
      </tbody></table><div class="bottom"><div class="pay">${esc(po.notes || '')}</div><table class="tot"><tr class="grand"><td>Total</td><td>${money(po.total)}</td></tr></table></div>
      <div class="sign"><div>Authorized by: ____________________</div></div>`;
  },

  eod(e) {
    const s = e.summary || e;
    const rows = (arr, cols) => arr.map((r) => `<tr>${cols.map((c) => `<td class="${c[2] || ''}">${c[1] ? c[1](r[c[0]]) : esc(r[c[0]] ?? '')}</td>`).join('')}</tr>`).join('');
    return `<div class="r-head"><div class="r-co">${esc(App.settings.company_name)}</div><div class="r-title">END OF DAY (Z-OUT)</div>
      <div>${esc(e.workstation)} · ${fmtDateTime(e.ts || new Date())}</div><div>Since: ${s.since ? fmtDateTime(s.since) : 'first sale'}</div>${s.range && s.range.count ? `<div>Receipts #${s.range.first_no} – #${s.range.last_no} (${s.range.count})</div>` : ''}</div>
      <h3>Sales</h3><table class="z">${rows(s.kinds || [], [['kind'], ['count', null, 'r'], ['total', money, 'r']])}</table>
      <h3>Tenders</h3><table class="z">${rows(s.tenders || [], [['tender'], ['count', null, 'r'], ['amount', money, 'r']])}</table>
      ${(s.cards || []).length ? `<h3>Cards</h3><table class="z">${rows(s.cards, [['card_type'], ['count', null, 'r'], ['amount', money, 'r']])}</table>` : ''}
      <h3>Departments</h3><table class="z">${rows(s.departments || [], [['department'], ['amount', money, 'r']])}</table>
      <h3>Cash Drawer</h3><table class="z"><tr><td>Opening float</td><td class="r">${money(s.opening_float)}</td></tr><tr><td>Cash sales</td><td class="r">${money(s.cash_sales)}</td></tr>
        <tr><td>Paid in</td><td class="r">${money(s.payins)}</td></tr><tr><td>Paid out</td><td class="r">-${money(s.payouts)}</td></tr><tr><td><b>Expected cash</b></td><td class="r"><b>${money(s.expected_cash)}</b></td></tr>
        ${e.counted ? Object.entries(e.counted).filter(([, v]) => v !== '' && v !== null).map(([k, v]) => `<tr><td>Counted ${esc(k)}</td><td class="r">${money(v)}</td></tr>`).join('') : ''}
        ${e.over_short !== undefined ? `<tr><td><b>Over / Short</b></td><td class="r"><b>${money(e.over_short)}</b></td></tr>` : ''}${e.deposit ? `<tr><td>Bank deposit</td><td class="r">${money(e.deposit)}</td></tr>` : ''}</table>
      ${s.voids ? `<div>Voided receipts: ${s.voids}</div>` : ''}${e.employee ? `<div>Closed by: ${esc(e.employee)}</div>` : ''}${e.notes ? `<div>${esc(e.notes)}</div>` : ''}`;
  },

  // Price tags / barcode labels. format: '2x1' (thermal 2.25"x1.25"), 'avery5160' (30/sheet), 'shelf' (3.5"x1.5" shelf tag)
  labels(items, format) {
    const one = (it) => `<div class="label ${format}"><div class="lb-name">${esc(it.name)}</div>${it.size ? `<div class="lb-size">${esc(it.size)}</div>` : ''}
      <div class="lb-row"><div class="lb-bc">${Barcode.svg(it.upc || String(it.item_no), format === 'shelf' ? 34 : 28, 1)}<div class="lb-code">${esc(it.upc || it.item_no)}</div></div><div class="lb-price">${money(it.price)}${it.unit ? `<small>/${esc(it.unit)}</small>` : ''}</div></div></div>`;
    return `<div class="labels ${format}">${items.map(one).join('')}</div>`;
  },
};
