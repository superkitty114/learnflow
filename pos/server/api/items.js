'use strict';
const { HttpError } = require('../router');
const { itemHistory } = require('../lib');

const ITEM_FIELDS = ['upc', 'alu', 'name', 'description', 'attribute', 'size', 'unit', 'department_id', 'vendor_id', 'vendor_code',
  'item_type', 'cost', 'price', 'price2', 'price3', 'price4', 'msrp', 'qty', 'reorder_point', 'order_up_to', 'taxable',
  'active', 'location', 'notes'];

function pick(obj, fields) {
  const o = {};
  for (const f of fields) if (obj[f] !== undefined) o[f] = obj[f] === '' ? null : obj[f];
  return o;
}

module.exports = function (r, db) {
  const ITEM_SELECT = `SELECT i.*, d.name AS department, d.code AS department_code, v.company AS vendor
    FROM items i LEFT JOIN departments d ON d.id=i.department_id LEFT JOIN vendors v ON v.id=i.vendor_id`;

  // Item list with search/filter. Searches item #, UPC, ALU, name, description, vendor code.
  r.get('/items', (ctx) => {
    const { q, dept, vendor, status, low, limit } = ctx.query;
    const where = []; const p = [];
    if (q) {
      const words = String(q).trim().split(/\s+/);
      for (const w of words) {
        where.push(`(CAST(i.item_no AS TEXT)=? OR i.upc=? OR i.alu LIKE ? OR i.name LIKE ? OR i.description LIKE ? OR i.vendor_code LIKE ? OR i.size LIKE ? OR i.attribute LIKE ?)`);
        p.push(w, w, `%${w}%`, `%${w}%`, `%${w}%`, `%${w}%`, `%${w}%`, `%${w}%`);
      }
    }
    if (dept) { where.push('i.department_id=?'); p.push(dept); }
    if (vendor) { where.push('i.vendor_id=?'); p.push(vendor); }
    if (status === 'inactive') where.push('i.active=0');
    else if (status !== 'all') where.push('i.active=1');
    if (low) where.push(`i.item_type='inventory' AND i.reorder_point IS NOT NULL AND i.qty<=i.reorder_point`);
    const sql = `${ITEM_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.name LIMIT ${Math.min(parseInt(limit || '5000', 10), 50000)}`;
    const rows = db.all(sql, ...p);
    if (!ctx.can('inventory.cost')) rows.forEach((x) => { delete x.cost; });
    return rows;
  });

  // Exact lookup for the register's "Scan or enter item" box: item #, UPC, ALU.
  r.get('/items/lookup/:code', (ctx) => {
    const c = String(ctx.params.code).trim();
    let row = db.get(`${ITEM_SELECT} WHERE i.active=1 AND (i.upc=? OR CAST(i.item_no AS TEXT)=? OR i.alu=? COLLATE NOCASE)`, c, c, c);
    // Scanners sometimes drop or add a leading zero on UPC-A / EAN-13.
    if (!row && /^\d{11,13}$/.test(c)) row = db.get(`${ITEM_SELECT} WHERE i.active=1 AND (ltrim(i.upc,'0')=ltrim(?,'0'))`, c);
    return row || null;
  });

  r.get('/items/:id', (ctx) => {
    const item = db.get(`${ITEM_SELECT} WHERE i.id=?`, ctx.params.id);
    if (!item) throw new HttpError(404, 'Item not found');
    item.sales = db.get(`SELECT COALESCE(SUM(l.qty),0) AS qty, COALESCE(SUM(l.ext),0) AS amount FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id
      WHERE l.item_id=? AND r.status='completed' AND r.ts>=datetime('now','localtime','-365 days')`, item.id);
    item.on_order = db.val(`SELECT COALESCE(SUM(pl.qty-pl.qty_received),0) FROM po_lines pl JOIN purchase_orders po ON po.id=pl.po_id
      WHERE pl.item_id=? AND po.status IN ('open','partial')`, item.id);
    item.on_customer_order = db.val(`SELECT COALESCE(SUM(ol.qty-ol.qty_fulfilled),0) FROM order_lines ol JOIN orders o ON o.id=ol.order_id
      WHERE ol.item_id=? AND o.status='open' AND o.kind!='quote'`, item.id);
    if (!ctx.can('inventory.cost')) delete item.cost;
    return item;
  });

  r.get('/items/:id/history', (ctx) => db.all(`SELECT h.*, e.first_name AS employee FROM item_history h LEFT JOIN employees e ON e.id=h.employee_id
    WHERE h.item_id=? ORDER BY h.id DESC LIMIT 1000`, ctx.params.id));

  r.post('/items', { perm: 'inventory.edit' }, (ctx) => db.tx(() => saveItem(ctx, null)));
  r.put('/items/:id', { perm: 'inventory.edit' }, (ctx) => db.tx(() => saveItem(ctx, +ctx.params.id)));

  function saveItem(ctx, id) {
    const b = ctx.body;
    const data = pick(b, ITEM_FIELDS);
    if (!id && !data.name) throw new HttpError(400, 'Item name is required.');
    for (const f of ['cost', 'price', 'price2', 'price3', 'price4', 'msrp', 'qty', 'reorder_point', 'order_up_to']) {
      if (data[f] !== undefined && data[f] !== null) data[f] = parseFloat(data[f]) || 0;
    }
    if (data.upc) {
      const dup = db.get('SELECT item_no, name FROM items WHERE upc=? AND id<>?', data.upc, id || 0);
      if (dup) throw new HttpError(400, `UPC ${data.upc} is already used by item #${dup.item_no} ${dup.name}.`);
    }
    if (!ctx.can('inventory.cost')) delete data.cost;
    data.updated_at = new Date().toLocaleString('sv-SE').replace('T', ' ');
    if (id) {
      const old = db.get('SELECT * FROM items WHERE id=?', id);
      if (!old) throw new HttpError(404, 'Item not found');
      // Quantity changes on the item form are recorded as adjustments so history stays correct.
      if (data.qty !== undefined && data.qty !== null && data.qty !== old.qty) {
        if (!ctx.can('inventory.adjust')) throw new HttpError(403, 'You cannot change quantities.');
        history(id, 'adjust', 'Item edit', data.qty - old.qty, data.qty, ctx.user.id, b.qty_reason || 'Quantity edited');
      }
      if (data.price !== undefined && data.price !== old.price) history(id, 'price', '', 0, old.qty, ctx.user.id, `Price ${old.price} → ${data.price}`, data.price);
      db.update('items', id, data);
      ctx.audit('item_edit', `#${old.item_no} ${old.name}`);
    } else {
      data.item_no = b.item_no ? parseInt(b.item_no, 10) : db.nextNumber('next_item_no', 'items', 'item_no');
      if (db.get('SELECT id FROM items WHERE item_no=?', data.item_no)) throw new HttpError(400, `Item #${data.item_no} already exists.`);
      id = db.insert('items', data);
      if (data.qty) history(id, 'adjust', 'New item', data.qty, data.qty, ctx.user.id, 'Starting quantity');
      ctx.audit('item_new', `#${data.item_no} ${data.name}`);
    }
    return db.get(`${ITEM_SELECT} WHERE i.id=?`, id);
  }

  const history = (...a) => itemHistory(db, ...a);

  // Bulk price/field changes (e.g. raise all of one vendor's prices 5%).
  r.post('/items/bulk', { perm: 'inventory.edit' }, (ctx) => {
    const { ids, field, mode, value } = ctx.body;
    if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'No items selected');
    const allowed = ['price', 'price2', 'price3', 'price4', 'cost', 'department_id', 'vendor_id', 'taxable', 'active', 'reorder_point', 'order_up_to', 'location'];
    if (!allowed.includes(field)) throw new HttpError(400, 'Field not allowed');
    let n = 0;
    db.tx(() => {
      for (const id of ids) {
        const it = db.get('SELECT * FROM items WHERE id=?', id);
        if (!it) continue;
        let v = value;
        const base = parseFloat(it[field]) || 0;
        if (mode === 'pct') v = Math.round(base * (1 + parseFloat(value) / 100) * 100) / 100;
        else if (mode === 'add') v = Math.round((base + parseFloat(value)) * 100) / 100;
        else if (mode === 'markup') v = Math.round((parseFloat(it.cost) || 0) * (1 + parseFloat(value) / 100) * 100) / 100;
        db.run(`UPDATE items SET ${field}=?, updated_at=datetime('now','localtime') WHERE id=?`, v === '' ? null : v, id);
        if (field === 'price') history(id, 'price', 'Bulk change', 0, it.qty, ctx.user.id, `Price ${it.price} → ${v}`, v);
        n++;
      }
    });
    ctx.audit('item_bulk', `${field} ${mode} ${value} on ${n} items`);
    return { updated: n };
  });

  // ---- Inventory adjustments (quantity / cost / physical count) ----
  r.get('/adjustments', { perm: 'inventory' }, () => db.all(`SELECT a.*, e.first_name AS employee, (SELECT COUNT(*) FROM adjustment_lines WHERE adjustment_id=a.id) AS lines
    FROM adjustments a LEFT JOIN employees e ON e.id=a.employee_id ORDER BY a.id DESC LIMIT 500`));
  r.get('/adjustments/:id', { perm: 'inventory' }, (ctx) => {
    const a = db.get('SELECT * FROM adjustments WHERE id=?', ctx.params.id);
    if (!a) throw new HttpError(404, 'Not found');
    a.lines = db.all(`SELECT l.*, i.item_no, i.name FROM adjustment_lines l JOIN items i ON i.id=l.item_id WHERE l.adjustment_id=?`, a.id);
    return a;
  });
  r.post('/adjustments', { perm: 'inventory.adjust' }, (ctx) => {
    const { kind, reason, memo, lines } = ctx.body; // kind: qty | cost | count
    if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Add at least one item.');
    return db.tx(() => {
      const adj_no = db.nextNumber('next_adj_no', 'adjustments', 'adj_no');
      const aid = db.insert('adjustments', { adj_no, kind: kind || 'qty', reason, memo, employee_id: ctx.user.id });
      for (const l of lines) {
        const it = db.get('SELECT * FROM items WHERE id=?', l.item_id);
        if (!it) continue;
        const line = { adjustment_id: aid, item_id: it.id, old_qty: it.qty, new_qty: it.qty, old_cost: it.cost, new_cost: it.cost };
        if (l.new_qty !== undefined && l.new_qty !== null && l.new_qty !== '') line.new_qty = parseFloat(l.new_qty);
        else if (l.qty_change) line.new_qty = it.qty + parseFloat(l.qty_change);
        if (l.new_cost !== undefined && l.new_cost !== null && l.new_cost !== '') line.new_cost = parseFloat(l.new_cost);
        db.insert('adjustment_lines', line);
        db.run("UPDATE items SET qty=?, cost=?, updated_at=datetime('now','localtime') WHERE id=?", line.new_qty, line.new_cost, it.id);
        if (line.new_qty !== it.qty || line.new_cost !== it.cost) {
          history(it.id, kind === 'count' ? 'count' : 'adjust', `Adj #${adj_no}`, line.new_qty - it.qty, line.new_qty, ctx.user.id,
            [reason, line.new_cost !== it.cost ? `cost ${it.cost} → ${line.new_cost}` : ''].filter(Boolean).join('; '));
        }
      }
      ctx.audit('adjustment', `#${adj_no} ${reason || ''}`);
      return { id: aid, adj_no };
    });
  });

  // ---- Departments ----
  r.get('/departments', () => db.all(`SELECT d.*, (SELECT COUNT(*) FROM items i WHERE i.department_id=d.id AND i.active=1) AS items FROM departments d ORDER BY d.name`));
  r.post('/departments', { perm: 'inventory.edit' }, (ctx) => {
    if (!ctx.body.name) throw new HttpError(400, 'Name is required');
    const id = db.insert('departments', { code: ctx.body.code || ctx.body.name.slice(0, 6).toUpperCase(), name: ctx.body.name, default_margin: ctx.body.default_margin, taxable: ctx.body.taxable ?? 1, notes: ctx.body.notes });
    return db.get('SELECT * FROM departments WHERE id=?', id);
  });
  r.put('/departments/:id', { perm: 'inventory.edit' }, (ctx) => {
    db.update('departments', ctx.params.id, pick(ctx.body, ['code', 'name', 'default_margin', 'taxable', 'notes']));
    return db.get('SELECT * FROM departments WHERE id=?', ctx.params.id);
  });
  r.del('/departments/:id', { perm: 'inventory.edit' }, (ctx) => {
    const n = db.val('SELECT COUNT(*) FROM items WHERE department_id=?', ctx.params.id);
    if (n) throw new HttpError(400, `${n} items are in this department. Move them first.`);
    db.run('DELETE FROM departments WHERE id=?', ctx.params.id);
    return { ok: true };
  });

  // ---- Vendors ----
  const VENDOR_FIELDS = ['code', 'company', 'contact', 'phone', 'phone2', 'email', 'street', 'city', 'state', 'zip', 'account_no', 'terms', 'notes', 'active'];
  r.get('/vendors', (ctx) => db.all(`SELECT v.*, (SELECT COUNT(*) FROM items i WHERE i.vendor_id=v.id AND i.active=1) AS items
    FROM vendors v WHERE (? IS NULL OR v.company LIKE ? OR v.contact LIKE ? OR v.phone LIKE ?) ORDER BY v.company`,
  ctx.query.q || null, `%${ctx.query.q}%`, `%${ctx.query.q}%`, `%${ctx.query.q}%`));
  r.get('/vendors/:id', (ctx) => {
    const v = db.get('SELECT * FROM vendors WHERE id=?', ctx.params.id);
    if (!v) throw new HttpError(404, 'Vendor not found');
    v.pos = db.all('SELECT * FROM purchase_orders WHERE vendor_id=? ORDER BY id DESC LIMIT 50', v.id);
    v.vouchers = db.all('SELECT * FROM vouchers WHERE vendor_id=? ORDER BY id DESC LIMIT 50', v.id);
    return v;
  });
  r.post('/vendors', { perm: 'purchasing' }, (ctx) => {
    if (!ctx.body.company) throw new HttpError(400, 'Company name is required');
    const id = db.insert('vendors', pick(ctx.body, VENDOR_FIELDS));
    return db.get('SELECT * FROM vendors WHERE id=?', id);
  });
  r.put('/vendors/:id', { perm: 'purchasing' }, (ctx) => {
    db.update('vendors', ctx.params.id, pick(ctx.body, VENDOR_FIELDS));
    return db.get('SELECT * FROM vendors WHERE id=?', ctx.params.id);
  });
};
