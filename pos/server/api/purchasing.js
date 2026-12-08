'use strict';
// Purchase orders and receiving vouchers (incl. returns to vendor).
const { HttpError } = require('../router');
const { r2, moveStock, nowLocal } = require('../lib');

module.exports = function (r, db) {
  // ---------------- Purchase orders ----------------
  function getPO(id) {
    const po = db.get(`SELECT po.*, v.company AS vendor, v.contact, v.phone AS vendor_phone, v.email AS vendor_email, v.street AS vendor_street,
        v.city AS vendor_city, v.state AS vendor_state, v.zip AS vendor_zip, v.account_no, e.first_name AS employee
      FROM purchase_orders po LEFT JOIN vendors v ON v.id=po.vendor_id LEFT JOIN employees e ON e.id=po.employee_id WHERE po.id=?`, id);
    if (!po) throw new HttpError(404, 'Purchase order not found');
    po.lines = db.all(`SELECT pl.*, i.item_no, i.name, i.upc, i.alu, i.vendor_code, i.size, i.qty AS on_hand, i.price
      FROM po_lines pl JOIN items i ON i.id=pl.item_id WHERE pl.po_id=? ORDER BY pl.id`, id);
    po.vouchers = db.all('SELECT id, voucher_no, status, ts, total FROM vouchers WHERE po_id=? ORDER BY id', id);
    return po;
  }

  r.get('/pos', { perm: 'purchasing' }, (ctx) => {
    const { status, vendor_id, q } = ctx.query;
    const where = []; const p = [];
    if (status === 'open') where.push("po.status IN ('open','partial')");
    else if (status && status !== 'all') { where.push('po.status=?'); p.push(status); }
    if (vendor_id) { where.push('po.vendor_id=?'); p.push(vendor_id); }
    if (q) { where.push('(CAST(po.po_no AS TEXT)=? OR v.company LIKE ? OR po.notes LIKE ?)'); p.push(q, `%${q}%`, `%${q}%`); }
    return db.all(`SELECT po.*, v.company AS vendor, e.first_name AS employee,
        (SELECT COALESCE(SUM(qty),0) FROM po_lines WHERE po_id=po.id) AS qty_ordered,
        (SELECT COALESCE(SUM(qty_received),0) FROM po_lines WHERE po_id=po.id) AS qty_received
      FROM purchase_orders po LEFT JOIN vendors v ON v.id=po.vendor_id LEFT JOIN employees e ON e.id=po.employee_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY po.id DESC LIMIT 2000`, ...p);
  });
  r.get('/pos/:id', { perm: 'purchasing' }, (ctx) => getPO(ctx.params.id));

  function savePO(ctx, id) {
    const b = ctx.body;
    if (!b.vendor_id) throw new HttpError(400, 'Choose a vendor.');
    return db.tx(() => {
      if (id) {
        const po = db.get('SELECT * FROM purchase_orders WHERE id=?', id);
        if (!po) throw new HttpError(404, 'Not found');
        if (po.status === 'closed' || po.status === 'cancelled') throw new HttpError(400, 'This PO is closed.');
      } else {
        id = db.insert('purchase_orders', { po_no: db.nextNumber('next_po_no', 'purchase_orders', 'po_no'), vendor_id: b.vendor_id, employee_id: ctx.user.id, ts: nowLocal() });
      }
      const existing = new Map(db.all('SELECT * FROM po_lines WHERE po_id=?', id).map((l) => [l.id, l]));
      const keep = new Set();
      let total = 0;
      for (const l of b.lines || []) {
        const qty = parseFloat(l.qty) || 0;
        if (!l.item_id || !qty) continue;
        const cost = r2(l.cost);
        total = r2(total + qty * cost);
        if (l.id && existing.has(l.id)) {
          const old = existing.get(l.id);
          if (qty < old.qty_received) throw new HttpError(400, 'Cannot order less than was already received.');
          db.run('UPDATE po_lines SET qty=?, cost=? WHERE id=?', qty, cost, l.id); keep.add(l.id);
        } else keep.add(db.insert('po_lines', { po_id: id, item_id: l.item_id, qty, cost }));
      }
      for (const [lid, l] of existing) {
        if (!keep.has(lid)) {
          if (l.qty_received > 0) throw new HttpError(400, 'Cannot remove a line that has been received.');
          db.run('DELETE FROM po_lines WHERE id=?', lid);
        }
      }
      db.update('purchase_orders', id, { vendor_id: b.vendor_id, expected: b.expected || null, cancel_date: b.cancel_date || null, terms: b.terms || null, ship_via: b.ship_via || null, notes: b.notes || null, total });
      ctx.audit('po_save', `PO #${db.val('SELECT po_no FROM purchase_orders WHERE id=?', id)}`);
      return getPO(id);
    });
  }
  r.post('/pos', { perm: 'purchasing' }, (ctx) => savePO(ctx, null));
  r.put('/pos/:id', { perm: 'purchasing' }, (ctx) => savePO(ctx, +ctx.params.id));
  r.post('/pos/:id/status', { perm: 'purchasing' }, (ctx) => {
    const st = ctx.body.status;
    if (!['open', 'closed', 'cancelled'].includes(st)) throw new HttpError(400, 'Bad status');
    db.run('UPDATE purchase_orders SET status=? WHERE id=?', st, ctx.params.id);
    ctx.audit('po_status', `${ctx.params.id} ${st}`);
    return getPO(ctx.params.id);
  });

  // Suggest what to reorder from a vendor (items at/below reorder point).
  r.get('/pos/suggest/:vendorId', { perm: 'purchasing' }, (ctx) => db.all(`SELECT i.id AS item_id, i.item_no, i.name, i.size, i.vendor_code, i.qty AS on_hand, i.reorder_point,
      i.order_up_to, i.cost,
      (SELECT COALESCE(SUM(pl.qty-pl.qty_received),0) FROM po_lines pl JOIN purchase_orders po ON po.id=pl.po_id WHERE pl.item_id=i.id AND po.status IN ('open','partial')) AS on_order
    FROM items i WHERE i.vendor_id=? AND i.active=1 AND i.item_type='inventory' AND i.reorder_point IS NOT NULL AND i.qty<=i.reorder_point ORDER BY i.name`, ctx.params.vendorId)
    .map((x) => ({ ...x, qty: Math.max(1, Math.ceil((x.order_up_to || x.reorder_point * 2 || 1) - x.on_hand - x.on_order)) }))
    .filter((x) => x.qty > 0));

  // ---------------- Receiving vouchers ----------------
  function getVoucher(id) {
    const v = db.get(`SELECT vo.*, v.company AS vendor, po.po_no, e.first_name AS employee FROM vouchers vo
      LEFT JOIN vendors v ON v.id=vo.vendor_id LEFT JOIN purchase_orders po ON po.id=vo.po_id LEFT JOIN employees e ON e.id=vo.employee_id WHERE vo.id=?`, id);
    if (!v) throw new HttpError(404, 'Voucher not found');
    v.lines = db.all(`SELECT vl.*, i.item_no, i.name, i.upc, i.size, i.qty AS on_hand, i.cost AS current_cost, i.price,
        pl.qty AS po_qty, pl.qty_received AS po_received
      FROM voucher_lines vl JOIN items i ON i.id=vl.item_id LEFT JOIN po_lines pl ON pl.id=vl.po_line_id WHERE vl.voucher_id=? ORDER BY vl.id`, id);
    return v;
  }

  r.get('/vouchers', { perm: 'purchasing' }, (ctx) => {
    const { status, vendor_id, q, from, to } = ctx.query;
    const where = []; const p = [];
    if (status && status !== 'all') { where.push('vo.status=?'); p.push(status); }
    if (vendor_id) { where.push('vo.vendor_id=?'); p.push(vendor_id); }
    if (from) { where.push('date(COALESCE(vo.completed_at, vo.ts))>=?'); p.push(from); }
    if (to) { where.push('date(COALESCE(vo.completed_at, vo.ts))<=?'); p.push(to); }
    if (q) { where.push('(CAST(vo.voucher_no AS TEXT)=? OR v.company LIKE ? OR vo.invoice_no LIKE ?)'); p.push(q, `%${q}%`, `%${q}%`); }
    return db.all(`SELECT vo.*, v.company AS vendor, po.po_no, e.first_name AS employee,
        (SELECT COALESCE(SUM(qty),0) FROM voucher_lines WHERE voucher_id=vo.id) AS qty
      FROM vouchers vo LEFT JOIN vendors v ON v.id=vo.vendor_id LEFT JOIN purchase_orders po ON po.id=vo.po_id LEFT JOIN employees e ON e.id=vo.employee_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY vo.id DESC LIMIT 2000`, ...p);
  });
  r.get('/vouchers/:id', { perm: 'purchasing' }, (ctx) => getVoucher(ctx.params.id));

  function saveVoucher(ctx, id) {
    const b = ctx.body;
    if (!b.vendor_id) throw new HttpError(400, 'Choose a vendor.');
    return db.tx(() => {
      if (id) {
        const v = db.get('SELECT * FROM vouchers WHERE id=?', id);
        if (!v) throw new HttpError(404, 'Not found');
        if (v.status !== 'held') throw new HttpError(400, 'This voucher is already completed.');
        db.run('DELETE FROM voucher_lines WHERE voucher_id=?', id);
      } else {
        id = db.insert('vouchers', { voucher_no: db.nextNumber('next_voucher_no', 'vouchers', 'voucher_no'), kind: b.kind === 'return' ? 'return' : 'receive', vendor_id: b.vendor_id, employee_id: ctx.user.id, ts: nowLocal() });
      }
      let total = 0;
      for (const l of b.lines || []) {
        const qty = parseFloat(l.qty) || 0;
        if (!l.item_id || !qty) continue;
        db.insert('voucher_lines', { voucher_id: id, item_id: l.item_id, po_line_id: l.po_line_id || null, qty, cost: r2(l.cost) });
        total = r2(total + qty * r2(l.cost));
      }
      total = r2(total + (parseFloat(b.freight) || 0) + (parseFloat(b.fees) || 0));
      db.update('vouchers', id, { vendor_id: b.vendor_id, po_id: b.po_id || null, invoice_no: b.invoice_no || null, invoice_date: b.invoice_date || null, freight: parseFloat(b.freight) || 0, fees: parseFloat(b.fees) || 0, notes: b.notes || null, total });
      if (b.complete) completeVoucher(ctx, id, b.distribute_freight);
      return getVoucher(id);
    });
  }

  function completeVoucher(ctx, id, distributeFreight) {
    const v = getVoucher(id);
    if (v.status !== 'held') throw new HttpError(400, 'Already completed.');
    if (!v.lines.length) throw new HttpError(400, 'Add items to receive.');
    const isReturn = v.kind === 'return';
    const merch = v.lines.reduce((s, l) => s + l.qty * l.cost, 0);
    const extra = distributeFreight ? (v.freight || 0) + (v.fees || 0) : 0;
    const ref = `${isReturn ? 'Return' : 'Voucher'} #${v.voucher_no}`;
    for (const l of v.lines) {
      const it = db.get('SELECT * FROM items WHERE id=?', l.item_id);
      let unit = l.cost;
      if (extra && merch) unit = r2(unit + (extra * (l.qty * l.cost / merch)) / l.qty);
      if (isReturn) {
        moveStock(db, it.id, -Math.abs(l.qty), 'vendor_return', ref, ctx.user.id);
      } else {
        // Average cost, like most retail systems.
        const oldQty = Math.max(0, it.qty || 0);
        const newCost = oldQty + l.qty > 0 ? r2((oldQty * (it.cost || 0) + l.qty * unit) / (oldQty + l.qty)) : unit;
        moveStock(db, it.id, l.qty, 'receive', ref, ctx.user.id, `cost ${unit}`, `, cost=${Number(newCost) || 0}, last_received=datetime('now','localtime')`);
        if (l.po_line_id) db.run('UPDATE po_lines SET qty_received=qty_received+? WHERE id=?', l.qty, l.po_line_id);
      }
    }
    if (v.po_id && !isReturn) {
      const rem = db.val('SELECT COALESCE(SUM(MAX(qty-qty_received,0)),0) FROM po_lines WHERE po_id=?', v.po_id);
      db.run('UPDATE purchase_orders SET status=? WHERE id=?', rem > 0 ? 'partial' : 'closed', v.po_id);
    }
    db.run(`UPDATE vouchers SET status='completed', completed_at=datetime('now','localtime') WHERE id=?`, id);
    ctx.audit(isReturn ? 'vendor_return' : 'receive', ref);
  }

  r.post('/vouchers', { perm: 'purchasing' }, (ctx) => saveVoucher(ctx, null));
  r.put('/vouchers/:id', { perm: 'purchasing' }, (ctx) => saveVoucher(ctx, +ctx.params.id));
  r.del('/vouchers/:id', { perm: 'purchasing' }, (ctx) => {
    const v = db.get('SELECT * FROM vouchers WHERE id=?', ctx.params.id);
    if (!v || v.status !== 'held') throw new HttpError(400, 'Only held vouchers can be deleted.');
    db.run('DELETE FROM voucher_lines WHERE voucher_id=?', v.id);
    db.run('DELETE FROM vouchers WHERE id=?', v.id);
    return { ok: true };
  });
};
