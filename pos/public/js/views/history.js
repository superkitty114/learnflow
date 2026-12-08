// Sales History & receipt viewer.
'use strict';

Views.history = {
  title: 'Sales History', perm: 'sales',
  async render(win, args) {
    win.el.innerHTML = `<div class="list-view">
      <div class="filters">
        <label>From <input type="date" class="from" value="${args.from || daysAgo(6)}"></label><label>To <input type="date" class="to" value="${today()}"></label>
        <label>Type <select class="kind"><option value="">All</option><option value="sale">Sales</option><option value="return">Returns</option><option value="payment">Account payments</option><option value="deposit">Deposits</option></select></label>
        <label>Status <select class="status"><option value="">All</option><option value="completed">Completed</option><option value="void">Reversed</option></select></label>
        <label>Register <input class="ws" placeholder="any" style="width:90px"></label>
        <input class="q" placeholder="Receipt #, customer, item, PO…" style="width:220px">
        <button class="btn primary go">Find</button><button class="btn csv">Export</button>
      </div>
      <div class="g"></div><div class="list-foot"></div></div>`;
    const grid = UI.grid($('.g', win.el), {
      columns: [{ key: 'receipt_no', label: 'Receipt #', type: 'number', width: 70 }, { key: 'ts', label: 'Date', type: 'datetime', width: 130 }, { key: 'kind', label: 'Type', width: 70 },
        { key: 'status', label: 'Status', width: 80, render: (r) => (r.status === 'void' ? '<b class="bad">Reversed</b>' : 'Completed') },
        { key: 'customer', label: 'Customer', render: (r) => esc(r.customer || r.company || '') }, { key: 'employee', label: 'Associate', width: 90 },
        { key: 'workstation', label: 'Register', width: 90 }, { key: 'tenders', label: 'Paid By', width: 110 }, { key: 'line_count', label: 'Lines', type: 'number', width: 50 },
        { key: 'total', label: 'Total', type: 'money', width: 90 }],
      onOpen: (r) => Views.history.show(r.id), rowClass: (r) => (r.status === 'void' ? 'voided' : ''),
    });
    const load = async () => {
      const rows = await API.get('/receipts' + API.qs({ from: $('.from', win.el).value, to: $('.to', win.el).value, kind: $('.kind', win.el).value, status: $('.status', win.el).value, ws: $('.ws', win.el).value, q: $('.q', win.el).value, customer_id: args.customer_id }));
      grid.setRows(rows);
      const done = rows.filter((r) => r.status === 'completed' && ['sale', 'return'].includes(r.kind));
      $('.list-foot', win.el).textContent = `${rows.length} receipts · Sales total ${money(done.reduce((a, r) => a + r.total, 0))} · Tax ${money(done.reduce((a, r) => a + (r.tax_amt || 0), 0))}`;
    };
    $('.go', win.el).onclick = load;
    $('.q', win.el).onkeydown = (e) => { if (e.key === 'Enter') load(); };
    $('.csv', win.el).onclick = () => downloadCSV('sales-history.csv', grid.rows.length ? Object.keys(grid.rows[0]).map((k) => ({ key: k, label: k })) : [], grid.rows);
    win.setSide([
      { label: 'View Receipt', action: () => grid.current() && Views.history.show(grid.current().id) },
      { label: 'Reprint Receipt', action: async () => { const r = grid.current(); if (r) Printer.print(Prints.receipt(await API.get('/receipts/' + r.id)), { receipt: App.settings.receipt_format !== 'letter' }); } },
      { label: 'Return Items', action: () => { const r = grid.current(); if (r) Views.history.startReturn(r.receipt_no); } },
      { label: 'Reverse Receipt', action: () => grid.current() && Views.history.reverse(grid.current().id, load), perm: 'sales' },
      { label: 'Make a Sale', action: () => Views.sale.newSale() },
    ]);
    win.onActivate = load;
    load();
  },

  async show(id) {
    const rc = await API.get('/receipts/' + id);
    const body = `<div class="receipt-view">
      <div class="rv-head"><div><b>Receipt #${rc.receipt_no}</b> · ${esc(rc.kind)} · ${fmtDateTime(rc.ts)}<br>Register ${esc(rc.workstation || '')} · Associate ${esc(rc.employee || '')}${rc.cashier && rc.cashier !== rc.employee ? ` · Cashier ${esc(rc.cashier)}` : ''}</div>
        <div>${rc.customer_id ? `<b>${esc(fullName(rc))}</b>${rc.company ? '<br>' + esc(rc.company) : ''}<br>${esc(rc.phone || '')}` : 'Walk-in'}</div></div>
      ${rc.status === 'void' ? `<div class="callout bad">Reversed ${fmtDateTime(rc.voided_at)}${rc.void_reason ? ' — ' + esc(rc.void_reason) : ''}</div>` : ''}
      <table class="simple"><thead><tr><th>Item #</th><th>Item</th><th>Qty</th><th>Price</th><th>Disc</th><th>Ext</th><th>Returned</th></tr></thead><tbody>
      ${rc.lines.map((l) => `<tr><td>${esc(l.item_no || '')}</td><td>${esc(l.name)}</td><td>${num(l.qty)}</td><td>${money(l.price)}</td><td>${l.discount_pct ? num(l.discount_pct) + '%' : ''}</td><td>${money(l.ext)}</td><td>${l.qty_returned ? num(l.qty_returned) : ''}</td></tr>`).join('')}
      </tbody></table>
      <div class="rv-bottom"><div>${rc.tenders.map((t) => `<div>${esc(t.tender)} ${esc(t.card_type || '')} ${t.reference ? '#' + esc(t.reference) : ''}: <b>${money(t.amount)}</b></div>`).join('')}${rc.change_due ? `<div>Change given: ${money(rc.change_due)}</div>` : ''}
        ${rc.notes ? `<div><i>${esc(rc.notes)}</i></div>` : ''}${rc.order_no ? `<div>Order #${rc.order_no}</div>` : ''}${rc.original_receipt_no ? `<div>Return of #${rc.original_receipt_no}</div>` : ''}</div>
        <table class="tot-small"><tr><td>Subtotal</td><td>${money(rc.subtotal)}</td></tr>${rc.discount_amt ? `<tr><td>Discount</td><td>-${money(rc.discount_amt)}</td></tr>` : ''}${rc.shipping ? `<tr><td>Delivery</td><td>${money(rc.shipping)}</td></tr>` : ''}<tr><td>Tax</td><td>${money(rc.tax_amt)}</td></tr><tr><td><b>Total</b></td><td><b>${money(rc.total)}</b></td></tr></table></div></div>`;
    const receiptOpts = { receipt: App.settings.receipt_format !== 'letter' };
    await UI.dialog({
      title: `Receipt #${rc.receipt_no}`, width: 820, body,
      buttons: [
        { label: 'Print Receipt', action: () => { Printer.print(Prints.receipt(rc), receiptOpts); return false; } },
        { label: 'Invoice (full page)', action: () => { Printer.print(Prints.invoice(rc), {}); return false; } },
        { label: 'Pick Ticket', action: () => { Printer.print(Prints.pickTicket(rc), {}); return false; } },
        ...(rc.status === 'completed' && ['sale'].includes(rc.kind) ? [{ label: 'Return Items', action: () => { Views.history.startReturn(rc.receipt_no); } }] : []),
        ...(rc.status === 'completed' ? [{ label: 'Reverse', danger: true, action: async (b, close) => { close(); await Views.history.reverse(rc.id); } }] : []),
        { label: 'Close', primary: true }],
    });
  },

  startReturn(no) {
    const w = Views.sale.newSale();
    // Fill the return prompt automatically.
    setTimeout(() => { w.startReturn(); setTimeout(() => { const i = $('.modal-back input'); if (i) { i.value = no; $('.modal-back .btn.primary').click(); } }, 120); }, 80);
  },

  async reverse(id, after) {
    const rc = await API.get('/receipts/' + id);
    const reason = await UI.prompt(`Reverse receipt #${rc.receipt_no} for ${money(rc.total)}? Stock, account balances, gift cards and reward points will be put back.\n\nReason:`, '', 'Reverse Receipt');
    if (reason === null) return;
    await API.post(`/receipts/${id}/void`, { reason });
    const cash = rc.tenders.filter((t) => t.tender === 'Cash').reduce((a, t) => a + t.amount, 0);
    const card = rc.tenders.filter((t) => ['Credit', 'Debit'].includes(t.tender)).reduce((a, t) => a + t.amount, 0);
    UI.alert(`Receipt #${rc.receipt_no} reversed.${cash ? `\nGive back ${money(cash)} cash.` : ''}${card ? `\nRefund ${money(card)} on the card terminal.` : ''}`);
    if (after) after();
  },
};
