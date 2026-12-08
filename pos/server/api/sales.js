'use strict';
const { HttpError } = require('../router');
const { r2, Calc, moveStock, ledger, giftCard, taxOpts, nowLocal } = require('../lib');

const TENDERS = ['Cash', 'Credit', 'Debit', 'Check', 'Gift', 'Account', 'Deposit', 'Reward', 'Other'];

module.exports = function (r, db) {
  // ---------------- Save a sales receipt ----------------
  r.post('/sales', { perm: 'sales' }, (ctx) => db.tx(() => saveSale(ctx)));

  function saveSale(ctx) {
    const b = ctx.body;
    const S = db.settings();
    const lines = Array.isArray(b.lines) ? b.lines : [];
    const tenders = (Array.isArray(b.tenders) ? b.tenders : []).filter((t) => r2(t.amount) !== 0 || t.tender === 'Cash');
    if (!lines.length) throw new HttpError(400, 'There are no items on this receipt.');

    const customer = b.customer_id ? db.get('SELECT * FROM customers WHERE id=?', b.customer_id) : null;
    if (b.customer_id && !customer) throw new HttpError(400, 'Customer not found.');
    const level = parseInt(b.price_level || (customer && customer.price_level) || 1, 10);
    const maxDisc = parseFloat(S.cashier_max_discount || '0');

    // Build lines from the database so cost, department and standard price are correct.
    const built = [];
    let needPrice = false; let needDiscount = false; let hasReturn = false; let needNoReceipt = false;
    lines.forEach((l, i) => {
      const qty = parseFloat(l.qty);
      if (!qty) return;
      const line = {
        line_no: i + 1, item_id: null, item_no: null, name: String(l.name || 'Misc. item').slice(0, 200), description: l.description || null,
        size: l.size || null, department_id: null, qty, price: r2(l.price), orig_price: r2(l.price), cost: 0,
        discount_pct: parseFloat(l.discount_pct) || 0, taxable: l.taxable === 0 || l.taxable === false ? 0 : 1,
        orig_line_id: l.orig_line_id || null, gift_card_no: l.gift_card_no || null, notes: l.notes || null,
      };
      if (l.item_id) {
        const it = db.get('SELECT * FROM items WHERE id=?', l.item_id);
        if (!it) throw new HttpError(400, `Item on line ${i + 1} no longer exists.`);
        Object.assign(line, { item_id: it.id, item_no: it.item_no, name: it.name, department_id: it.department_id, cost: it.cost || 0, taxable: line.taxable && it.taxable ? 1 : 0 });
        if (!l.description) line.description = it.description;
        if (!l.size) line.size = it.size;
        line.orig_price = r2(Calc.priceFor(it, level));
        if (!line.orig_line_id && Math.abs(line.price - line.orig_price) > 0.004) needPrice = true;
        if (qty > 0 && it.item_type === 'inventory' && S.allow_negative_stock !== '1' && it.qty < qty) {
          throw new HttpError(400, `Only ${it.qty} of "${it.name}" in stock.`);
        }
      }
      if (line.gift_card_no) { line.taxable = 0; line.discount_pct = 0; if (qty !== 1) throw new HttpError(400, 'Sell gift cards one at a time.'); }
      if (line.discount_pct > maxDisc) needDiscount = true;
      if (qty < 0) {
        hasReturn = true;
        if (line.orig_line_id) {
          const ol = db.get('SELECT * FROM receipt_lines WHERE id=?', line.orig_line_id);
          if (!ol) throw new HttpError(400, 'Original receipt line not found.');
          if (Math.abs(qty) - (ol.qty - (ol.qty_returned || 0)) > 0.0001) {
            throw new HttpError(400, `Only ${ol.qty - (ol.qty_returned || 0)} of "${ol.name}" can still be returned from that receipt.`);
          }
          line.cost = ol.cost;
        } else needNoReceipt = true;
      }
      built.push(line);
    });
    if (!built.length) throw new HttpError(400, 'There are no items on this receipt.');

    const doc = {
      lines: built, discount_pct: parseFloat(b.discount_pct) || 0, discount_amt: parseFloat(b.discount_amt) || 0,
      shipping: parseFloat(b.shipping) || 0, tax_exempt: b.tax_exempt || (customer && customer.tax_exempt) ? 1 : 0,
    };
    const t = Calc.totals(doc, taxOpts(db));
    const giftSold = built.filter((l) => l.gift_card_no).reduce((s, l) => s + l.ext, 0);
    const receiptDiscPct = t.subtotal - giftSold ? (t.discount / (t.subtotal - giftSold)) * 100 : 0;
    if (receiptDiscPct > maxDisc + 0.001) needDiscount = true;

    if (needPrice) ctx.require('sales.price');
    if (needDiscount) ctx.require('sales.discount');
    if (hasReturn) ctx.require('sales.return');
    if (needNoReceipt) ctx.require('sales.noreceipt_return');

    // ---- Tenders ----
    let paid = 0; let change = 0;
    const cleanTenders = tenders.map((tn) => {
      if (!TENDERS.includes(tn.tender)) throw new HttpError(400, 'Unknown payment type ' + tn.tender);
      const amount = r2(tn.amount);
      let tendered = tn.tendered != null && tn.tendered !== '' ? r2(tn.tendered) : amount;
      if (tn.tender === 'Cash' && amount > 0 && tendered > amount) change = r2(change + tendered - amount);
      else tendered = amount;
      paid = r2(paid + amount);
      return { tender: tn.tender, amount, tendered, reference: tn.reference || null, card_type: tn.card_type || null };
    }).filter((tn) => tn.amount !== 0);
    if (Math.abs(paid - t.total) > 0.005) {
      throw new HttpError(400, `Payments (${Calc.money(paid)}) do not match the receipt total (${Calc.money(t.total)}).`);
    }

    // ---- Save ----
    const allReturn = built.every((l) => l.qty < 0);
    const receipt_no = db.nextNumber('next_receipt_no', 'receipts', 'receipt_no');
    const rec = {
      receipt_no, kind: allReturn ? 'return' : 'sale', status: 'completed', ts: nowLocal(),
      customer_id: customer ? customer.id : null, employee_id: b.employee_id || ctx.user.id, cashier_id: ctx.user.id,
      workstation: ctx.workstation, price_level: level, tax_rate: taxOpts(db).tax_rate, tax_exempt: doc.tax_exempt,
      subtotal: t.subtotal, discount_pct: doc.discount_pct, discount_amt: t.discount, taxable_amt: t.taxable, tax_amt: t.tax,
      shipping: t.shipping, total: t.total, change_due: change, ship_to: b.ship_to ? JSON.stringify(b.ship_to) : null,
      pickup_location: b.pickup_location || null, notes: b.notes || null, po_number: b.po_number || null,
      order_id: b.order_id || null, original_receipt_id: b.original_receipt_id || null,
    };
    const rid = db.insert('receipts', rec);
    const ref = `Receipt #${receipt_no}`;
    for (const l of built) {
      l.receipt_id = rid;
      db.insert('receipt_lines', l);
      if (l.item_id) {
        moveStock(db, l.item_id, -l.qty, l.qty > 0 ? 'sale' : 'return', ref, ctx.user.id, null,
          l.qty > 0 ? ", last_sold=datetime('now','localtime')" : '');
      }
      if (l.orig_line_id) db.run('UPDATE receipt_lines SET qty_returned=COALESCE(qty_returned,0)+? WHERE id=?', -l.qty, l.orig_line_id);
      if (l.gift_card_no) giftCard(db, l.gift_card_no, l.ext, rid, 'Sold', customer && customer.id);
    }
    for (const tn of cleanTenders) {
      tn.receipt_id = rid;
      db.insert('receipt_tenders', tn);
      if (tn.tender === 'Account') {
        if (!customer) throw new HttpError(400, 'Choose a customer to charge to their account.');
        if (!customer.account_enabled && tn.amount > 0) ctx.require('customers.account');
        const newBal = r2((customer.balance || 0) + tn.amount);
        if (tn.amount > 0 && customer.credit_limit > 0 && newBal > customer.credit_limit + 0.005) {
          try { ctx.require('customers.account'); } catch (e) {
            throw new HttpError(403, `This puts ${customer.first_name || customer.company} over their ${Calc.money(customer.credit_limit)} credit limit. A manager must approve.`, 'override');
          }
        }
        ledger(db, customer.id, tn.amount > 0 ? 'charge' : 'credit', ref, tn.amount, rid, ctx.user.id);
      } else if (tn.tender === 'Gift') {
        giftCard(db, tn.reference, -tn.amount, rid, tn.amount > 0 ? 'Redeemed' : 'Refund to card');
      } else if (tn.tender === 'Reward') {
        if (!customer) throw new HttpError(400, 'Rewards need a customer.');
        const ptsPerDollar = parseFloat(S.reward_points_needed) / parseFloat(S.reward_value || 1);
        const pts = Math.ceil(tn.amount * ptsPerDollar);
        const have = db.val('SELECT reward_points FROM customers WHERE id=?', customer.id);
        if (pts > have + 0.001) throw new HttpError(400, `Customer has ${have} points; ${pts} are needed.`);
        db.run('UPDATE customers SET reward_points=reward_points-? WHERE id=?', pts, customer.id);
        db.run('UPDATE receipts SET points_used=? WHERE id=?', pts, rid);
      } else if (tn.tender === 'Deposit') {
        if (!b.order_id) throw new HttpError(400, 'Deposit can only be used when finishing a customer order.');
        const o = db.get('SELECT deposits FROM orders WHERE id=?', b.order_id);
        if (tn.amount - (o.deposits || 0) > 0.005) throw new HttpError(400, `Only ${Calc.money(o.deposits)} on deposit.`);
        db.run('UPDATE orders SET deposits=deposits-? WHERE id=?', tn.amount, b.order_id);
      }
    }

    // Rewards points earned (not on gift card sales).
    if (customer && customer.rewards_member && S.rewards_enabled === '1') {
      const base = t.subtotal - t.discount - giftSold;
      const pts = Math.trunc(base * parseFloat(S.points_per_dollar || '0'));
      if (pts) {
        db.run('UPDATE customers SET reward_points=MAX(0, reward_points+?) WHERE id=?', pts, customer.id);
        db.run('UPDATE receipts SET points_earned=? WHERE id=?', pts, rid);
      }
    }
    if (customer) db.run("UPDATE customers SET last_purchase=datetime('now','localtime') WHERE id=?", customer.id);

    if (b.order_id) {
      db.run(`UPDATE orders SET status='closed', closed_receipt_id=? WHERE id=?`, rid, b.order_id);
      db.run('UPDATE order_lines SET qty_fulfilled=qty WHERE order_id=?', b.order_id);
    }
    if (b.held_id) db.run('DELETE FROM held_receipts WHERE id=?', b.held_id);
    ctx.audit(rec.kind, `${ref} ${Calc.money(t.total)}${ctx.overrideBy ? ' (override)' : ''}`);
    return getReceipt(rid);
  }

  // ---------------- Receipts / sales history ----------------
  function getReceipt(id) {
    const rc = db.get(`SELECT r.*, e.first_name AS employee, e.last_name AS employee_last, ca.first_name AS cashier,
        c.first_name, c.last_name, c.company, c.phone, c.email, c.street, c.city, c.state, c.zip, c.balance AS customer_balance,
        c.reward_points AS customer_points, c.customer_no, o.order_no, o.kind AS order_kind, orr.receipt_no AS original_receipt_no
      FROM receipts r LEFT JOIN employees e ON e.id=r.employee_id LEFT JOIN employees ca ON ca.id=r.cashier_id
      LEFT JOIN customers c ON c.id=r.customer_id LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN receipts orr ON orr.id=r.original_receipt_id
      WHERE r.id=?`, id);
    if (!rc) throw new HttpError(404, 'Receipt not found');
    rc.lines = db.all('SELECT * FROM receipt_lines WHERE receipt_id=? ORDER BY line_no', id);
    rc.tenders = db.all('SELECT * FROM receipt_tenders WHERE receipt_id=?', id);
    if (rc.ship_to) { try { rc.ship_to = JSON.parse(rc.ship_to); } catch (_) { /* keep */ } }
    return rc;
  }

  r.get('/receipts', (ctx) => {
    const { from, to, q, kind, status, ws, customer_id, employee_id, tender } = ctx.query;
    const where = []; const p = [];
    if (from) { where.push('date(r.ts)>=?'); p.push(from); }
    if (to) { where.push('date(r.ts)<=?'); p.push(to); }
    if (kind) { where.push('r.kind=?'); p.push(kind); }
    if (status) { where.push('r.status=?'); p.push(status); }
    if (ws) { where.push('r.workstation=?'); p.push(ws); }
    if (customer_id) { where.push('r.customer_id=?'); p.push(customer_id); }
    if (employee_id) { where.push('r.employee_id=?'); p.push(employee_id); }
    if (tender) { where.push('EXISTS (SELECT 1 FROM receipt_tenders t WHERE t.receipt_id=r.id AND t.tender=?)'); p.push(tender); }
    if (q) {
      where.push(`(CAST(r.receipt_no AS TEXT)=? OR c.first_name LIKE ? OR c.last_name LIKE ? OR c.company LIKE ? OR r.po_number LIKE ? OR r.notes LIKE ?
        OR EXISTS (SELECT 1 FROM receipt_lines l WHERE l.receipt_id=r.id AND (l.name LIKE ? OR CAST(l.item_no AS TEXT)=?)))`);
      p.push(q, `${q}%`, `${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, q);
    }
    return db.all(`SELECT r.id, r.receipt_no, r.kind, r.status, r.ts, r.total, r.tax_amt, r.subtotal, r.discount_amt, r.workstation,
        r.customer_id, TRIM(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')) AS customer, c.company,
        e.first_name AS employee, (SELECT group_concat(tender, '/') FROM receipt_tenders WHERE receipt_id=r.id) AS tenders,
        (SELECT COUNT(*) FROM receipt_lines WHERE receipt_id=r.id) AS line_count
      FROM receipts r LEFT JOIN customers c ON c.id=r.customer_id LEFT JOIN employees e ON e.id=r.employee_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT 3000`, ...p);
  });
  r.get('/receipts/by-no/:no', (ctx) => {
    const id = db.val('SELECT id FROM receipts WHERE receipt_no=?', parseInt(ctx.params.no, 10));
    if (!id) throw new HttpError(404, `Receipt #${ctx.params.no} not found.`);
    return getReceipt(id);
  });
  r.get('/receipts/:id', (ctx) => getReceipt(ctx.params.id));

  r.put('/receipts/:id/notes', { perm: 'sales' }, (ctx) => {
    db.run('UPDATE receipts SET notes=? WHERE id=?', ctx.body.notes || null, ctx.params.id);
    return getReceipt(ctx.params.id);
  });

  // Reverse (void) a receipt: puts stock, account balances, gift cards and points back.
  r.post('/receipts/:id/void', { perm: 'sales' }, (ctx) => db.tx(() => {
    ctx.require('sales.void');
    const rc = getReceipt(ctx.params.id);
    if (rc.status !== 'completed') throw new HttpError(400, 'This receipt is already reversed.');
    if (rc.lines.some((l) => l.qty_returned > 0)) throw new HttpError(400, 'Some items on this receipt were already returned. Reverse those returns first.');
    const ref = `Void #${rc.receipt_no}`;
    for (const l of rc.lines) {
      if (l.item_id) moveStock(db, l.item_id, l.qty, 'void', ref, ctx.user.id);
      if (l.orig_line_id) db.run('UPDATE receipt_lines SET qty_returned=MAX(0,COALESCE(qty_returned,0)+?) WHERE id=?', l.qty, l.orig_line_id);
      if (l.gift_card_no) giftCard(db, l.gift_card_no, -l.ext, rc.id, 'Sale reversed');
    }
    for (const tn of rc.tenders) {
      if (tn.tender === 'Account' && rc.customer_id) ledger(db, rc.customer_id, 'void', ref, -tn.amount, rc.id, ctx.user.id);
      if (tn.tender === 'Gift') giftCard(db, tn.reference, tn.amount, rc.id, 'Receipt reversed');
      if (tn.tender === 'Deposit' && rc.order_id) db.run('UPDATE orders SET deposits=deposits+? WHERE id=?', tn.amount, rc.order_id);
    }
    if (rc.kind === 'payment' && rc.customer_id) ledger(db, rc.customer_id, 'void', ref, rc.total, rc.id, ctx.user.id);
    if (rc.kind === 'deposit' && rc.order_id) db.run('UPDATE orders SET deposits=deposits-? WHERE id=?', rc.total, rc.order_id);
    if (rc.customer_id) {
      db.run('UPDATE customers SET reward_points=MAX(0, reward_points-?+?) WHERE id=?', rc.points_earned || 0, rc.points_used || 0, rc.customer_id);
    }
    if (rc.order_id && rc.kind === 'sale') {
      db.run(`UPDATE orders SET status='open', closed_receipt_id=NULL WHERE id=? AND closed_receipt_id=?`, rc.order_id, rc.id);
      db.run('UPDATE order_lines SET qty_fulfilled=0 WHERE order_id=?', rc.order_id);
    }
    db.run(`UPDATE receipts SET status='void', voided_at=datetime('now','localtime'), voided_by=?, void_reason=? WHERE id=?`,
      ctx.overrideBy || ctx.user.id, ctx.body.reason || null, rc.id);
    ctx.audit('void', `${ref} ${Calc.money(rc.total)} ${ctx.body.reason || ''}`);
    return getReceipt(rc.id);
  }));

  // ---------------- Held receipts ----------------
  r.get('/held', () => db.all(`SELECT h.id, h.label, h.customer_name, h.total, h.workstation, h.ts, e.first_name AS employee
    FROM held_receipts h LEFT JOIN employees e ON e.id=h.employee_id ORDER BY h.id DESC`));
  r.get('/held/:id', (ctx) => {
    const h = db.get('SELECT * FROM held_receipts WHERE id=?', ctx.params.id);
    if (!h) throw new HttpError(404, 'That held receipt was already recalled or removed.');
    h.data = JSON.parse(h.data);
    return h;
  });
  r.post('/held', { perm: 'sales' }, (ctx) => {
    const d = ctx.body.data || {};
    if (!d.lines || !d.lines.length) throw new HttpError(400, 'Nothing to hold.');
    const row = { label: ctx.body.label || null, data: JSON.stringify(d), customer_name: ctx.body.customer_name || null, total: ctx.body.total || 0, employee_id: ctx.user.id, workstation: ctx.workstation };
    let id;
    if (ctx.body.id && db.get('SELECT id FROM held_receipts WHERE id=?', ctx.body.id)) { id = ctx.body.id; db.update('held_receipts', id, row); }
    else id = db.insert('held_receipts', row);
    return { id };
  });
  r.del('/held/:id', { perm: 'sales' }, (ctx) => { db.run('DELETE FROM held_receipts WHERE id=?', ctx.params.id); return { ok: true }; });

  r.get('/tenders', () => TENDERS);
};
