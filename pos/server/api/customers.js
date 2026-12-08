'use strict';
const { HttpError } = require('../router');
const { r2, ledger, giftCard, nowLocal } = require('../lib');

const FIELDS = ['first_name', 'last_name', 'company', 'phone', 'phone2', 'email', 'street', 'street2', 'city', 'state', 'zip',
  'ship_street', 'ship_city', 'ship_state', 'ship_zip', 'customer_type', 'price_level', 'discount_pct', 'tax_exempt', 'tax_id',
  'account_enabled', 'credit_limit', 'rewards_member', 'notes', 'alert', 'active'];

function pick(obj) {
  const o = {};
  for (const f of FIELDS) if (obj[f] !== undefined) o[f] = obj[f] === '' ? null : obj[f];
  return o;
}

module.exports = function (r, db) {
  const digits = (s) => String(s || '').replace(/\D/g, '');

  r.get('/customers', (ctx) => {
    const { q, type, balance, status } = ctx.query;
    const where = []; const p = [];
    if (q) {
      for (const w of String(q).trim().split(/\s+/)) {
        const d = digits(w);
        where.push(`(first_name LIKE ? OR last_name LIKE ? OR company LIKE ? OR email LIKE ? OR CAST(customer_no AS TEXT)=?
          ${d.length >= 3 ? "OR replace(replace(replace(replace(phone,'-',''),' ',''),'(',''),')','') LIKE ? OR replace(replace(replace(replace(phone2,'-',''),' ',''),'(',''),')','') LIKE ?" : ''})`);
        p.push(`${w}%`, `${w}%`, `%${w}%`, `%${w}%`, w);
        if (d.length >= 3) p.push(`%${d}%`, `%${d}%`);
      }
    }
    if (type) { where.push('customer_type=?'); p.push(type); }
    if (balance) where.push('balance<>0');
    if (status !== 'all') where.push('active=1');
    return db.all(`SELECT * FROM customers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY last_name, first_name, company LIMIT 5000`, ...p);
  });

  r.get('/customers/:id', (ctx) => {
    const c = db.get('SELECT * FROM customers WHERE id=?', ctx.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    c.last_receipt = db.get(`SELECT receipt_no, ts, total FROM receipts WHERE customer_id=? AND status='completed' ORDER BY id DESC LIMIT 1`, c.id);
    c.stats = db.get(`SELECT COUNT(*) AS receipts, COALESCE(SUM(total),0) AS total FROM receipts WHERE customer_id=? AND status='completed' AND kind IN ('sale','return')`, c.id);
    c.open_orders = db.val(`SELECT COUNT(*) FROM orders WHERE customer_id=? AND status='open'`, c.id);
    return c;
  });

  r.get('/customers/:id/history', (ctx) => db.all(`SELECT r.id, r.receipt_no, r.kind, r.status, r.ts, r.total, r.workstation,
      (SELECT group_concat(name, ', ') FROM (SELECT name FROM receipt_lines WHERE receipt_id=r.id LIMIT 4)) AS items
    FROM receipts r WHERE r.customer_id=? ORDER BY r.id DESC LIMIT 500`, ctx.params.id));

  r.get('/customers/:id/items', (ctx) => db.all(`SELECT l.item_id, l.item_no, l.name, SUM(l.qty) AS qty, SUM(l.ext) AS amount, MAX(r.ts) AS last
    FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id WHERE r.customer_id=? AND r.status='completed' GROUP BY l.item_id, l.name ORDER BY last DESC LIMIT 500`, ctx.params.id));

  r.get('/customers/:id/ledger', (ctx) => db.all(`SELECT * FROM customer_ledger WHERE customer_id=? ORDER BY id DESC LIMIT 1000`, ctx.params.id));

  r.post('/customers', { perm: 'customers.edit' }, (ctx) => {
    const data = pick(ctx.body);
    if (!data.first_name && !data.last_name && !data.company) throw new HttpError(400, 'Enter a name or company.');
    if ((data.account_enabled || data.credit_limit) && !ctx.can('customers.account')) { delete data.account_enabled; delete data.credit_limit; }
    data.customer_no = db.nextNumber('next_customer_no', 'customers', 'customer_no');
    const id = db.insert('customers', data);
    ctx.audit('customer_new', `${data.first_name || ''} ${data.last_name || ''} ${data.company || ''}`);
    return db.get('SELECT * FROM customers WHERE id=?', id);
  });

  r.put('/customers/:id', { perm: 'customers.edit' }, (ctx) => {
    const data = pick(ctx.body);
    if (!ctx.can('customers.account')) { delete data.account_enabled; delete data.credit_limit; }
    db.update('customers', ctx.params.id, data);
    ctx.audit('customer_edit', `#${ctx.params.id}`);
    return db.get('SELECT * FROM customers WHERE id=?', ctx.params.id);
  });

  r.post('/customers/merge', { perm: 'customers.account' }, (ctx) => {
    const { keep_id, merge_id } = ctx.body;
    if (!keep_id || !merge_id || keep_id === merge_id) throw new HttpError(400, 'Pick two different customers.');
    db.tx(() => {
      const m = db.get('SELECT * FROM customers WHERE id=?', merge_id);
      for (const t of ['receipts', 'orders', 'customer_ledger', 'gift_cards']) db.run(`UPDATE ${t} SET customer_id=? WHERE customer_id=?`, keep_id, merge_id);
      db.run('UPDATE customers SET balance=balance+?, reward_points=reward_points+? WHERE id=?', m.balance || 0, m.reward_points || 0, keep_id);
      db.run('UPDATE customers SET active=0, balance=0, reward_points=0, notes=COALESCE(notes,\'\') || ? WHERE id=?', ` [merged into #${keep_id}]`, merge_id);
    });
    ctx.audit('customer_merge', `${merge_id} → ${keep_id}`);
    return { ok: true };
  });

  // Payment on account (customer pays down their house-charge balance).
  r.post('/customers/:id/payment', { perm: 'sales' }, (ctx) => {
    const amount = r2(ctx.body.amount);
    const tender = ctx.body.tender || 'Cash';
    if (!(amount > 0)) throw new HttpError(400, 'Enter the payment amount.');
    return db.tx(() => {
      const c = db.get('SELECT * FROM customers WHERE id=?', ctx.params.id);
      if (!c) throw new HttpError(404, 'Customer not found');
      const receipt_no = db.nextNumber('next_receipt_no', 'receipts', 'receipt_no');
      const rid = db.insert('receipts', {
        receipt_no, kind: 'payment', status: 'completed', customer_id: c.id, employee_id: ctx.user.id, cashier_id: ctx.user.id,
        workstation: ctx.workstation, subtotal: 0, tax_amt: 0, total: amount, notes: ctx.body.notes || 'Payment on account',
        change_due: ctx.body.tendered && tender === 'Cash' ? r2(ctx.body.tendered - amount) : 0,
      });
      db.insert('receipt_tenders', { receipt_id: rid, tender, amount, tendered: ctx.body.tendered || amount, reference: ctx.body.reference, card_type: ctx.body.card_type });
      const after = ledger(db, c.id, 'payment', `Receipt #${receipt_no}`, -amount, rid, ctx.user.id, ctx.body.notes);
      ctx.audit('account_payment', `${c.first_name || ''} ${c.last_name || ''} ${amount}`);
      return { receipt_id: rid, receipt_no, balance: after };
    });
  });

  // Manual balance adjustment (e.g. carrying over old balances, write-offs).
  r.post('/customers/:id/adjust-balance', { perm: 'customers.account' }, (ctx) => {
    const amount = r2(ctx.body.amount);
    if (!amount) throw new HttpError(400, 'Enter an amount.');
    const after = db.tx(() => ledger(db, +ctx.params.id, 'adjustment', 'Manual', amount, null, ctx.user.id, ctx.body.notes));
    ctx.audit('account_adjust', `#${ctx.params.id} ${amount} ${ctx.body.notes || ''}`);
    return { balance: after };
  });

  r.post('/customers/:id/points', { perm: 'customers.account' }, (ctx) => {
    const pts = parseFloat(ctx.body.points) || 0;
    db.run('UPDATE customers SET reward_points=MAX(0, reward_points+?) WHERE id=?', pts, ctx.params.id);
    ctx.audit('points_adjust', `#${ctx.params.id} ${pts} ${ctx.body.notes || ''}`);
    return db.get('SELECT reward_points FROM customers WHERE id=?', ctx.params.id);
  });

  // Statement for account customers.
  r.get('/customers/:id/statement', (ctx) => {
    const c = db.get('SELECT * FROM customers WHERE id=?', ctx.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    const from = ctx.query.from || new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const to = ctx.query.to || nowLocal().slice(0, 10);
    const opening = db.val(`SELECT balance_after FROM customer_ledger WHERE customer_id=? AND date(ts)<? ORDER BY id DESC LIMIT 1`, c.id, from) || 0;
    const rows = db.all(`SELECT * FROM customer_ledger WHERE customer_id=? AND date(ts) BETWEEN ? AND ? ORDER BY id`, c.id, from, to);
    const aging = { current: 0, d30: 0, d60: 0, d90: 0 };
    // Age the open balance against the most recent charges (oldest charges are paid first).
    let remaining = c.balance;
    const charges = db.all(`SELECT ts, amount FROM customer_ledger WHERE customer_id=? AND amount>0 ORDER BY id DESC`, c.id);
    for (const ch of charges) {
      if (remaining <= 0) break;
      const amt = Math.min(remaining, ch.amount);
      const days = (Date.now() - new Date(ch.ts.replace(' ', 'T')).getTime()) / 864e5;
      if (days <= 30) aging.current += amt; else if (days <= 60) aging.d30 += amt; else if (days <= 90) aging.d60 += amt; else aging.d90 += amt;
      remaining = r2(remaining - amt);
    }
    if (remaining > 0) aging.d90 += remaining;
    for (const k in aging) aging[k] = r2(aging[k]);
    return { customer: c, from, to, opening, rows, closing: c.balance, aging };
  });

  // ---- Gift cards ----
  r.get('/giftcards', { perm: 'giftcards' }, (ctx) => db.all(`SELECT g.*, c.first_name, c.last_name FROM gift_cards g LEFT JOIN customers c ON c.id=g.customer_id
    WHERE (? IS NULL OR g.number LIKE ?) ORDER BY g.id DESC LIMIT 1000`, ctx.query.q || null, `%${ctx.query.q}%`));
  r.get('/giftcards/:number', (ctx) => {
    const g = db.get('SELECT * FROM gift_cards WHERE number=?', ctx.params.number);
    if (!g) throw new HttpError(404, 'Gift card not found');
    g.tx = db.all('SELECT t.*, r.receipt_no FROM gift_card_tx t LEFT JOIN receipts r ON r.id=t.receipt_id WHERE card_id=? ORDER BY t.id DESC', g.id);
    return g;
  });
  r.post('/giftcards/:number/adjust', { perm: 'customers.account' }, (ctx) => {
    const amt = r2(ctx.body.amount);
    const bal = db.tx(() => giftCard(db, ctx.params.number, amt, null, ctx.body.notes || 'Manual adjustment'));
    ctx.audit('giftcard_adjust', `${ctx.params.number} ${amt}`);
    return { balance: bal };
  });
};
