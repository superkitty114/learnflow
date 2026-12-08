'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { HttpError } = require('../router');
const { publicSettings } = require('./auth');

const EDITABLE = ['company_name', 'company_street', 'company_city', 'company_state', 'company_zip', 'company_phone',
  'company_email', 'company_website', 'tax_name', 'tax_rate', 'tax_shipping', 'price_level_names', 'receipt_footer',
  'return_policy', 'quote_terms', 'receipt_format', 'rewards_enabled', 'points_per_dollar', 'reward_points_needed',
  'reward_value', 'cashier_max_discount', 'allow_negative_stock', 'default_opening_float', 'pickup_locations',
  'card_types', 'layaway_min_deposit_pct', 'backup_keep', 'next_receipt_no', 'next_item_no'];

module.exports = function (r, db) {
  r.get('/settings', (ctx) => publicSettings(db));

  r.put('/settings', { perm: 'settings' }, (ctx) => {
    db.tx(() => {
      for (const k of EDITABLE) {
        if (ctx.body[k] === undefined) continue;
        const v = typeof ctx.body[k] === 'object' ? JSON.stringify(ctx.body[k]) : ctx.body[k];
        db.setSetting(k, v);
      }
    });
    ctx.audit('settings', Object.keys(ctx.body).join(', '));
    return publicSettings(db);
  });

  // ---- Sticky notes (shared by every register) ----
  r.get('/notes', () => db.all(`SELECT n.*, e.first_name AS author FROM notes n LEFT JOIN employees e ON e.id=n.author_id ORDER BY n.id DESC`));
  r.post('/notes', (ctx) => {
    const id = db.insert('notes', { text: ctx.body.text || '', color: ctx.body.color || 'yellow', author_id: ctx.user.id });
    return db.get('SELECT * FROM notes WHERE id=?', id);
  });
  r.put('/notes/:id', (ctx) => {
    db.run("UPDATE notes SET text=?, color=COALESCE(?,color), updated_at=datetime('now','localtime') WHERE id=?", ctx.body.text, ctx.body.color, ctx.params.id);
    return db.get('SELECT * FROM notes WHERE id=?', ctx.params.id);
  });
  r.del('/notes/:id', (ctx) => { db.run('DELETE FROM notes WHERE id=?', ctx.params.id); return { ok: true }; });

  // ---- Home screen numbers and reminders ----
  r.get('/dashboard', (ctx) => {
    const today = db.get(`SELECT COUNT(*) AS receipts, COALESCE(SUM(total),0) AS total, COALESCE(SUM(tax_amt),0) AS tax
      FROM receipts WHERE status='completed' AND kind IN ('sale','return') AND date(ts)=date('now','localtime')`);
    const week = db.val(`SELECT COALESCE(SUM(total),0) FROM receipts WHERE status='completed' AND kind IN ('sale','return') AND date(ts)>=date('now','localtime','-6 days')`);
    const month = db.val(`SELECT COALESCE(SUM(total),0) FROM receipts WHERE status='completed' AND kind IN ('sale','return') AND strftime('%Y-%m',ts)=strftime('%Y-%m','now','localtime')`);
    const lowStock = db.val(`SELECT COUNT(*) FROM items WHERE active=1 AND item_type='inventory' AND reorder_point IS NOT NULL AND qty<=reorder_point`);
    const negative = db.val(`SELECT COUNT(*) FROM items WHERE active=1 AND item_type='inventory' AND qty<0`);
    const held = db.val('SELECT COUNT(*) FROM held_receipts');
    const openOrders = db.val(`SELECT COUNT(*) FROM orders WHERE status='open' AND kind!='quote'`);
    const openQuotes = db.val(`SELECT COUNT(*) FROM orders WHERE status='open' AND kind='quote'`);
    const openPOs = db.val(`SELECT COUNT(*) FROM purchase_orders WHERE status IN ('open','partial')`);
    const heldVouchers = db.val(`SELECT COUNT(*) FROM vouchers WHERE status='held'`);
    const ar = db.val('SELECT COALESCE(SUM(balance),0) FROM customers WHERE balance<>0');
    const dueOrders = db.val(`SELECT COUNT(*) FROM orders WHERE status='open' AND kind!='quote' AND due_date IS NOT NULL AND due_date<=date('now','localtime')`);
    const clockedIn = db.all(`SELECT e.first_name, e.last_name, t.clock_in FROM time_clock t JOIN employees e ON e.id=t.employee_id WHERE t.clock_out IS NULL ORDER BY t.clock_in`);
    const hourly = db.all(`SELECT strftime('%H',ts) AS hour, SUM(total) AS total FROM receipts WHERE status='completed' AND kind IN ('sale','return') AND date(ts)=date('now','localtime') GROUP BY hour`);
    return { today, week, month, lowStock, negative, held, openOrders, openQuotes, openPOs, heldVouchers, ar, dueOrders, clockedIn, hourly };
  });

  r.get('/audit', { perm: 'reports' }, (ctx) => {
    const { from, to, q } = ctx.query;
    return db.all(`SELECT a.*, e.first_name || ' ' || COALESCE(e.last_name,'') AS employee FROM audit_log a
      LEFT JOIN employees e ON e.id=a.employee_id
      WHERE date(a.ts) BETWEEN COALESCE(?, '0000') AND COALESCE(?, '9999')
        AND (? IS NULL OR a.action LIKE ? OR a.details LIKE ?)
      ORDER BY a.id DESC LIMIT 2000`, from || null, to || null, q || null, `%${q}%`, `%${q}%`);
  });

  // ---- Backups ----
  r.get('/backups', { perm: 'settings' }, () => ({ dir: path.join(db.dataDir, 'backups'), file: db.file, list: db.listBackups() }));
  r.post('/backups', { perm: 'settings' }, (ctx) => { const f = db.backup('manual'); ctx.audit('backup', f); return { file: path.basename(f) }; });
  r.get('/backups/download', { perm: 'settings' }, (ctx) => {
    const tmp = path.join(os.tmpdir(), `pos-download-${Date.now()}.db`);
    db.raw.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const data = fs.readFileSync(tmp); fs.unlinkSync(tmp);
    const stamp = new Date().toISOString().slice(0, 10);
    return { __file: true, data, filename: `store-backup-${stamp}.db`, type: 'application/octet-stream' };
  });
  r.post('/backups/restore', { perm: 'settings' }, (ctx) => {
    let src;
    if (ctx.body.name) {
      src = path.join(db.dataDir, 'backups', path.basename(ctx.body.name));
      if (!fs.existsSync(src)) throw new HttpError(404, 'Backup not found');
    } else if (ctx.body.data) {
      src = path.join(os.tmpdir(), `pos-restore-${Date.now()}.db`);
      fs.writeFileSync(src, Buffer.from(ctx.body.data, 'base64'));
    } else throw new HttpError(400, 'No backup given');
    try { db.restoreFrom(src); } catch (e) { throw new HttpError(400, 'That file is not a valid backup: ' + e.message); }
    return { ok: true };
  });

  r.get('/system', { perm: 'settings' }, () => {
    const addrs = [];
    for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
    return {
      hostname: os.hostname(), addresses: addrs, port: process.env.POS_PORT || 8642, data_file: db.file,
      node: process.version, uptime: Math.round(process.uptime()),
      sessions: db.all(`SELECT s.workstation, s.last_seen, e.first_name, e.last_name FROM sessions s JOIN employees e ON e.id=s.employee_id WHERE s.last_seen > datetime('now','localtime','-1 day') ORDER BY s.last_seen DESC`),
    };
  });
};
