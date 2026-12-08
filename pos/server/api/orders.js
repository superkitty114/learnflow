'use strict';
// Customer orders: special orders, layaways, work orders and quotes/estimates.
const { HttpError } = require('../router');
const { r2, Calc, taxOpts, nowLocal } = require('../lib');

const KINDS = ['special', 'layaway', 'work', 'quote'];

module.exports = function (r, db) {
  function getOrder(id) {
    const o = db.get(`SELECT o.*, c.first_name, c.last_name, c.company, c.phone, c.email, c.street, c.city, c.state, c.zip,
        e.first_name AS employee, rc.receipt_no AS closed_receipt_no
      FROM orders o LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN employees e ON e.id=o.employee_id
      LEFT JOIN receipts rc ON rc.id=o.closed_receipt_id WHERE o.id=?`, id);
    if (!o) throw new HttpError(404, 'Order not found');
    o.lines = db.all(`SELECT ol.*, i.qty AS on_hand FROM order_lines ol LEFT JOIN items i ON i.id=ol.item_id WHERE ol.order_id=? ORDER BY ol.line_no`, id);
    o.payments = db.all(`SELECT r.id, r.receipt_no, r.ts, r.total, r.status, (SELECT group_concat(tender,'/') FROM receipt_tenders WHERE receipt_id=r.id) AS tenders
      FROM receipts r WHERE r.order_id=? AND r.kind='deposit' ORDER BY r.id`, id);
    if (o.ship_to) { try { o.ship_to = JSON.parse(o.ship_to); } catch (_) { /* keep */ } }
    o.balance_due = r2((o.total || 0) - (o.deposits || 0));
    return o;
  }

  r.get('/orders', (ctx) => {
    const { status, kind, q, customer_id } = ctx.query;
    const where = []; const p = [];
    if (status && status !== 'all') { where.push('o.status=?'); p.push(status); }
    if (kind === 'orders') where.push("o.kind!='quote'");
    else if (kind) { where.push('o.kind=?'); p.push(kind); }
    if (customer_id) { where.push('o.customer_id=?'); p.push(customer_id); }
    if (q) {
      where.push('(CAST(o.order_no AS TEXT)=? OR c.first_name LIKE ? OR c.last_name LIKE ? OR c.company LIKE ? OR o.po_number LIKE ? OR o.notes LIKE ?)');
      p.push(q, `${q}%`, `${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    return db.all(`SELECT o.*, TRIM(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')) AS customer, c.company, c.phone,
        e.first_name AS employee, (SELECT COUNT(*) FROM order_lines WHERE order_id=o.id) AS line_count
      FROM orders o LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN employees e ON e.id=o.employee_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 2000`, ...p);
  });
  r.get('/orders/:id', (ctx) => getOrder(ctx.params.id));

  function saveLines(orderId, lines, level) {
    db.run('DELETE FROM order_lines WHERE order_id=?', orderId);
    const out = [];
    lines.forEach((l, i) => {
      const qty = parseFloat(l.qty); if (!qty) return;
      const row = {
        order_id: orderId, line_no: i + 1, item_id: l.item_id || null, item_no: null, name: l.name || 'Misc. item',
        description: l.description || null, size: l.size || null, qty, qty_fulfilled: 0, price: r2(l.price),
        discount_pct: parseFloat(l.discount_pct) || 0, taxable: l.taxable === 0 || l.taxable === false ? 0 : 1, notes: l.notes || null,
      };
      if (l.item_id) {
        const it = db.get('SELECT * FROM items WHERE id=?', l.item_id);
        if (it) { row.item_no = it.item_no; row.name = it.name; row.taxable = row.taxable && it.taxable ? 1 : 0; if (l.price == null) row.price = Calc.priceFor(it, level); }
      }
      out.push(row);
    });
    return out;
  }

  function save(ctx, id) {
    const b = ctx.body;
    const kind = KINDS.includes(b.kind) ? b.kind : 'special';
    if (kind !== 'quote' && !b.customer_id) throw new HttpError(400, 'Customer orders need a customer.');
    const customer = b.customer_id ? db.get('SELECT * FROM customers WHERE id=?', b.customer_id) : null;
    const level = parseInt(b.price_level || (customer && customer.price_level) || 1, 10);
    return db.tx(() => {
      let order;
      if (id) {
        order = db.get('SELECT * FROM orders WHERE id=?', id);
        if (!order) throw new HttpError(404, 'Order not found');
        if (order.status !== 'open') throw new HttpError(400, 'Only open orders can be changed.');
      } else {
        const order_no = db.nextNumber('next_order_no', 'orders', 'order_no');
        id = db.insert('orders', { order_no, kind, status: 'open', employee_id: b.employee_id || ctx.user.id, ts: nowLocal() });
      }
      const lines = saveLines(id, b.lines || [], level);
      const doc = { lines, discount_pct: b.discount_pct, discount_amt: b.discount_amt, shipping: b.shipping, tax_exempt: b.tax_exempt || (customer && customer.tax_exempt) };
      const t = Calc.totals(doc, taxOpts(db));
      for (const l of lines) db.insert('order_lines', l);
      db.update('orders', id, {
        kind, customer_id: customer ? customer.id : null, due_date: b.due_date || null, expires: b.expires || null, price_level: level,
        tax_exempt: doc.tax_exempt ? 1 : 0, subtotal: t.subtotal, discount_pct: parseFloat(b.discount_pct) || 0, discount_amt: t.discount,
        tax_amt: t.tax, shipping: t.shipping, total: t.total, ship_to: b.ship_to ? JSON.stringify(b.ship_to) : null,
        pickup_location: b.pickup_location || null, notes: b.notes || null, po_number: b.po_number || null,
      });
      ctx.audit(order ? 'order_edit' : 'order_new', `${kind} #${db.val('SELECT order_no FROM orders WHERE id=?', id)}`);
      return getOrder(id);
    });
  }
  r.post('/orders', { perm: 'sales' }, (ctx) => save(ctx, null));
  r.put('/orders/:id', { perm: 'sales' }, (ctx) => save(ctx, +ctx.params.id));

  // Take a deposit / layaway payment.
  r.post('/orders/:id/deposit', { perm: 'sales' }, (ctx) => db.tx(() => {
    const o = getOrder(ctx.params.id);
    if (o.status !== 'open') throw new HttpError(400, 'Order is not open.');
    if (o.kind === 'quote') throw new HttpError(400, 'Turn the quote into an order before taking a deposit.');
    const amount = r2(ctx.body.amount);
    const tender = ctx.body.tender || 'Cash';
    if (!(amount > 0)) throw new HttpError(400, 'Enter the deposit amount.');
    if (['Account', 'Deposit', 'Reward'].includes(tender)) throw new HttpError(400, `${tender} cannot be used for a deposit.`);
    if (amount - o.balance_due > 0.005) throw new HttpError(400, `Deposit is more than the ${Calc.money(o.balance_due)} balance due.`);
    const receipt_no = db.nextNumber('next_receipt_no', 'receipts', 'receipt_no');
    const tendered = ctx.body.tendered ? r2(ctx.body.tendered) : amount;
    const rid = db.insert('receipts', {
      receipt_no, kind: 'deposit', status: 'completed', ts: nowLocal(), customer_id: o.customer_id, employee_id: ctx.user.id, cashier_id: ctx.user.id,
      workstation: ctx.workstation, subtotal: 0, tax_amt: 0, total: amount, order_id: o.id,
      change_due: tender === 'Cash' && tendered > amount ? r2(tendered - amount) : 0, notes: `Deposit on ${o.kind} order #${o.order_no}`,
    });
    db.insert('receipt_tenders', { receipt_id: rid, tender, amount, tendered, reference: ctx.body.reference, card_type: ctx.body.card_type });
    if (tender === 'Gift') require('../lib').giftCard(db, ctx.body.reference, -amount, rid, 'Order deposit');
    db.run('UPDATE orders SET deposits=deposits+? WHERE id=?', amount, o.id);
    ctx.audit('deposit', `Order #${o.order_no} ${Calc.money(amount)}`);
    return { receipt_id: rid, receipt_no, order: getOrder(o.id) };
  }));

  // Cancel an order; refunds any deposit.
  r.post('/orders/:id/cancel', { perm: 'sales' }, (ctx) => db.tx(() => {
    const o = getOrder(ctx.params.id);
    if (o.status !== 'open') throw new HttpError(400, 'Order is not open.');
    let refund = null;
    if (o.deposits > 0) {
      ctx.require('sales.return');
      const tender = ctx.body.tender || 'Cash';
      const receipt_no = db.nextNumber('next_receipt_no', 'receipts', 'receipt_no');
      const rid = db.insert('receipts', {
        receipt_no, kind: 'deposit', status: 'completed', ts: nowLocal(), customer_id: o.customer_id, employee_id: ctx.user.id, cashier_id: ctx.user.id,
        workstation: ctx.workstation, subtotal: 0, tax_amt: 0, total: -o.deposits, order_id: o.id, notes: `Deposit refund, order #${o.order_no} cancelled`,
      });
      db.insert('receipt_tenders', { receipt_id: rid, tender, amount: -o.deposits, tendered: -o.deposits, reference: ctx.body.reference });
      if (tender === 'Gift') require('../lib').giftCard(db, ctx.body.reference, o.deposits, rid, 'Deposit refund');
      refund = { receipt_id: rid, receipt_no, amount: o.deposits };
    }
    db.run(`UPDATE orders SET status='cancelled', deposits=0 WHERE id=?`, o.id);
    ctx.audit('order_cancel', `#${o.order_no} ${ctx.body.reason || ''}`);
    return { refund, order: getOrder(o.id) };
  }));

  // Turn a quote into a special order / layaway, or copy any order as a new quote.
  r.post('/orders/:id/convert', { perm: 'sales' }, (ctx) => {
    const o = getOrder(ctx.params.id);
    const kind = KINDS.includes(ctx.body.kind) ? ctx.body.kind : 'special';
    if (o.kind === 'quote' && o.status === 'open') {
      if (kind !== 'quote' && !o.customer_id) throw new HttpError(400, 'Add a customer to the quote first.');
      db.run('UPDATE orders SET kind=? WHERE id=?', kind, o.id);
      ctx.audit('quote_convert', `#${o.order_no} → ${kind}`);
      return getOrder(o.id);
    }
    throw new HttpError(400, 'Only open quotes can be converted.');
  });

  // Mark a quote closed after it was rung up as a sale.
  r.post('/orders/:id/close', { perm: 'sales' }, (ctx) => {
    db.run(`UPDATE orders SET status='closed', closed_receipt_id=COALESCE(?, closed_receipt_id) WHERE id=?`, ctx.body.receipt_id || null, ctx.params.id);
    return getOrder(ctx.params.id);
  });
};
