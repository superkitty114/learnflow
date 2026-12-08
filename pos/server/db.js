'use strict';
// Database layer: SQLite via Node's built-in node:sqlite module (no add-ons to install).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY, number INTEGER UNIQUE, first_name TEXT, last_name TEXT,
  login TEXT UNIQUE COLLATE NOCASE, pin_hash TEXT, role TEXT DEFAULT 'cashier',
  phone TEXT, email TEXT, hourly_rate REAL DEFAULT 0, commission_pct REAL DEFAULT 0,
  active INTEGER DEFAULT 1, notes TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, employee_id INTEGER, workstation TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')), last_seen TEXT
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE COLLATE NOCASE, name TEXT, default_margin REAL,
  taxable INTEGER DEFAULT 1, notes TEXT
);

CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY, code TEXT, company TEXT, contact TEXT, phone TEXT, phone2 TEXT,
  email TEXT, street TEXT, city TEXT, state TEXT, zip TEXT, account_no TEXT, terms TEXT,
  notes TEXT, active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, item_no INTEGER UNIQUE, upc TEXT, alu TEXT,
  name TEXT NOT NULL, description TEXT, attribute TEXT, size TEXT, unit TEXT,
  department_id INTEGER, vendor_id INTEGER, vendor_code TEXT,
  item_type TEXT DEFAULT 'inventory',
  cost REAL DEFAULT 0, price REAL DEFAULT 0, price2 REAL, price3 REAL, price4 REAL, msrp REAL,
  qty REAL DEFAULT 0, reorder_point REAL, order_up_to REAL,
  taxable INTEGER DEFAULT 1, active INTEGER DEFAULT 1, location TEXT, notes TEXT,
  last_sold TEXT, last_received TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_items_upc ON items(upc);
CREATE INDEX IF NOT EXISTS ix_items_alu ON items(alu);
CREATE INDEX IF NOT EXISTS ix_items_name ON items(name);

CREATE TABLE IF NOT EXISTS item_history (
  id INTEGER PRIMARY KEY, item_id INTEGER, ts TEXT DEFAULT (datetime('now','localtime')),
  kind TEXT, ref TEXT, qty_change REAL, qty_after REAL, cost REAL, price REAL, employee_id INTEGER, notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_item_history ON item_history(item_id, ts);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, customer_no INTEGER UNIQUE, first_name TEXT, last_name TEXT, company TEXT,
  phone TEXT, phone2 TEXT, email TEXT, street TEXT, street2 TEXT, city TEXT, state TEXT, zip TEXT,
  ship_street TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT,
  customer_type TEXT, price_level INTEGER DEFAULT 1, discount_pct REAL DEFAULT 0,
  tax_exempt INTEGER DEFAULT 0, tax_id TEXT,
  account_enabled INTEGER DEFAULT 0, credit_limit REAL DEFAULT 0, balance REAL DEFAULT 0,
  rewards_member INTEGER DEFAULT 1, reward_points REAL DEFAULT 0,
  notes TEXT, alert TEXT, active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now','localtime')), last_purchase TEXT
);
CREATE INDEX IF NOT EXISTS ix_cust_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id INTEGER PRIMARY KEY, customer_id INTEGER, ts TEXT DEFAULT (datetime('now','localtime')),
  kind TEXT, ref TEXT, amount REAL, balance_after REAL, receipt_id INTEGER, employee_id INTEGER, notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_ledger ON customer_ledger(customer_id, ts);

CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY, receipt_no INTEGER UNIQUE, kind TEXT DEFAULT 'sale',
  status TEXT DEFAULT 'completed', ts TEXT DEFAULT (datetime('now','localtime')),
  customer_id INTEGER, employee_id INTEGER, cashier_id INTEGER, workstation TEXT,
  price_level INTEGER DEFAULT 1, tax_rate REAL, tax_exempt INTEGER DEFAULT 0,
  subtotal REAL, discount_pct REAL DEFAULT 0, discount_amt REAL DEFAULT 0,
  taxable_amt REAL, tax_amt REAL, shipping REAL DEFAULT 0, total REAL,
  change_due REAL DEFAULT 0, ship_to TEXT, pickup_location TEXT, notes TEXT, po_number TEXT,
  order_id INTEGER, original_receipt_id INTEGER, eod_id INTEGER,
  points_earned REAL DEFAULT 0, points_used REAL DEFAULT 0,
  voided_at TEXT, voided_by INTEGER, void_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_receipts_ts ON receipts(ts);
CREATE INDEX IF NOT EXISTS ix_receipts_cust ON receipts(customer_id);

CREATE TABLE IF NOT EXISTS receipt_lines (
  id INTEGER PRIMARY KEY, receipt_id INTEGER, line_no INTEGER, item_id INTEGER, item_no INTEGER,
  name TEXT, description TEXT, size TEXT, department_id INTEGER,
  qty REAL, price REAL, orig_price REAL, cost REAL, discount_pct REAL DEFAULT 0,
  taxable INTEGER DEFAULT 1, ext REAL, qty_returned REAL DEFAULT 0, orig_line_id INTEGER,
  gift_card_no TEXT, notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_lines_receipt ON receipt_lines(receipt_id);
CREATE INDEX IF NOT EXISTS ix_lines_item ON receipt_lines(item_id);

CREATE TABLE IF NOT EXISTS receipt_tenders (
  id INTEGER PRIMARY KEY, receipt_id INTEGER, tender TEXT, amount REAL, tendered REAL,
  reference TEXT, card_type TEXT
);
CREATE INDEX IF NOT EXISTS ix_tenders ON receipt_tenders(receipt_id);

CREATE TABLE IF NOT EXISTS held_receipts (
  id INTEGER PRIMARY KEY, label TEXT, data TEXT, customer_name TEXT, total REAL,
  employee_id INTEGER, workstation TEXT, ts TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, order_no INTEGER UNIQUE, kind TEXT DEFAULT 'special',
  status TEXT DEFAULT 'open', customer_id INTEGER, employee_id INTEGER,
  ts TEXT DEFAULT (datetime('now','localtime')), due_date TEXT, expires TEXT,
  price_level INTEGER DEFAULT 1, tax_exempt INTEGER DEFAULT 0,
  subtotal REAL, discount_pct REAL DEFAULT 0, discount_amt REAL DEFAULT 0, tax_amt REAL, shipping REAL DEFAULT 0,
  total REAL, deposits REAL DEFAULT 0, ship_to TEXT, pickup_location TEXT, notes TEXT, po_number TEXT,
  closed_receipt_id INTEGER
);
CREATE TABLE IF NOT EXISTS order_lines (
  id INTEGER PRIMARY KEY, order_id INTEGER, line_no INTEGER, item_id INTEGER, item_no INTEGER,
  name TEXT, description TEXT, size TEXT, qty REAL, qty_fulfilled REAL DEFAULT 0,
  price REAL, discount_pct REAL DEFAULT 0, taxable INTEGER DEFAULT 1, ext REAL, notes TEXT
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY, po_no INTEGER UNIQUE, vendor_id INTEGER, status TEXT DEFAULT 'open',
  ts TEXT DEFAULT (datetime('now','localtime')), expected TEXT, cancel_date TEXT, terms TEXT,
  ship_via TEXT, notes TEXT, employee_id INTEGER, total REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS po_lines (
  id INTEGER PRIMARY KEY, po_id INTEGER, item_id INTEGER, qty REAL, qty_received REAL DEFAULT 0, cost REAL
);

CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY, voucher_no INTEGER UNIQUE, kind TEXT DEFAULT 'receive', status TEXT DEFAULT 'held',
  vendor_id INTEGER, po_id INTEGER, ts TEXT DEFAULT (datetime('now','localtime')),
  invoice_no TEXT, invoice_date TEXT, freight REAL DEFAULT 0, fees REAL DEFAULT 0, total REAL DEFAULT 0,
  notes TEXT, employee_id INTEGER, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS voucher_lines (
  id INTEGER PRIMARY KEY, voucher_id INTEGER, item_id INTEGER, po_line_id INTEGER, qty REAL, cost REAL
);

CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY, adj_no INTEGER UNIQUE, kind TEXT, reason TEXT, memo TEXT,
  ts TEXT DEFAULT (datetime('now','localtime')), employee_id INTEGER
);
CREATE TABLE IF NOT EXISTS adjustment_lines (
  id INTEGER PRIMARY KEY, adjustment_id INTEGER, item_id INTEGER,
  old_qty REAL, new_qty REAL, old_cost REAL, new_cost REAL, old_price REAL, new_price REAL
);

CREATE TABLE IF NOT EXISTS gift_cards (
  id INTEGER PRIMARY KEY, number TEXT UNIQUE, balance REAL DEFAULT 0, customer_id INTEGER,
  issued_at TEXT DEFAULT (datetime('now','localtime')), active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gift_card_tx (
  id INTEGER PRIMARY KEY, card_id INTEGER, ts TEXT DEFAULT (datetime('now','localtime')),
  amount REAL, balance_after REAL, receipt_id INTEGER, notes TEXT
);

CREATE TABLE IF NOT EXISTS time_clock (
  id INTEGER PRIMARY KEY, employee_id INTEGER, clock_in TEXT, clock_out TEXT, notes TEXT, edited_by INTEGER
);

CREATE TABLE IF NOT EXISTS drawer_events (
  id INTEGER PRIMARY KEY, kind TEXT, amount REAL, reason TEXT, workstation TEXT,
  employee_id INTEGER, ts TEXT DEFAULT (datetime('now','localtime')), eod_id INTEGER
);

CREATE TABLE IF NOT EXISTS eod (
  id INTEGER PRIMARY KEY, workstation TEXT, ts TEXT DEFAULT (datetime('now','localtime')),
  period_start TEXT, employee_id INTEGER, opening_float REAL, expected TEXT, counted TEXT,
  over_short REAL, deposit REAL, notes TEXT, summary TEXT
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY, text TEXT, color TEXT DEFAULT 'yellow', author_id INTEGER,
  ts TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, ts TEXT DEFAULT (datetime('now','localtime')), employee_id INTEGER,
  workstation TEXT, action TEXT, details TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_ts ON audit_log(ts);
`;

const DEFAULT_SETTINGS = {
  company_name: 'My Store',
  company_street: '', company_city: '', company_state: '', company_zip: '',
  company_phone: '', company_email: '', company_website: '',
  tax_name: 'Sales Tax', tax_rate: '8',
  tax_shipping: '0',
  price_level_names: JSON.stringify(['Regular', 'Contractor', 'Wholesale', 'Price 4']),
  receipt_footer: 'Thank you for your business!',
  return_policy: 'Returns accepted within 30 days with receipt. Special orders and cut items are not returnable.',
  quote_terms: 'Quote valid for 30 days. Prices subject to change. Custom orders require a 50% deposit.',
  receipt_format: '80mm',
  rewards_enabled: '1', points_per_dollar: '1', reward_points_needed: '500', reward_value: '10',
  cashier_max_discount: '10',
  require_customer_for_account: '1',
  allow_negative_stock: '1',
  default_opening_float: '200',
  pickup_locations: JSON.stringify([
    { name: 'Main Store (counter pickup)', address: '', directions: '' },
  ]),
  card_types: JSON.stringify(['Visa', 'MasterCard', 'Amex', 'Discover']),
  layaway_min_deposit_pct: '20',
  backup_keep: '30',
  next_receipt_no: '1', next_order_no: '1', next_po_no: '1', next_voucher_no: '1',
  next_adj_no: '1', next_item_no: '1', next_customer_no: '1', next_employee_no: '1',
  setup_complete: '0',
};

function clean(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && !Number.isFinite(v)) return null;
  if (v !== null && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array)) return JSON.stringify(v);
  return v;
}

class DB {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
    this.file = path.join(dataDir, 'store.db');
    this.openFile();
  }

  openFile() {
    this.raw = new DatabaseSync(this.file);
    this.stmts = new Map();
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000;');
    this.raw.exec(SCHEMA);
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      this.run('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)', k, v);
    }
    this.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', 'schema_version', String(SCHEMA_VERSION));
  }

  close() { try { this.raw.close(); } catch (e) { /* ignore */ } this.stmts.clear(); }

  stmt(sql) {
    let s = this.stmts.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.stmts.set(sql, s); }
    return s;
  }
  all(sql, ...p) { return this.stmt(sql).all(...p.map(clean)).map(plain); }
  get(sql, ...p) { const r = this.stmt(sql).get(...p.map(clean)); return r ? plain(r) : null; }
  run(sql, ...p) { const r = this.stmt(sql).run(...p.map(clean)); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; }
  val(sql, ...p) { const r = this.stmt(sql).get(...p.map(clean)); if (!r) return null; return Object.values(r)[0]; }

  tx(fn) {
    if (this.inTx) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.inTx = true;
    try { const r = fn(); this.raw.exec('COMMIT'); return r; }
    catch (e) { try { this.raw.exec('ROLLBACK'); } catch (_) { /* ignore */ } throw e; }
    finally { this.inTx = false; }
  }

  // Insert an object into a table, using only the columns the table has.
  insert(table, obj) {
    const cols = this.columns(table).filter((c) => c !== 'id' && obj[c] !== undefined);
    const sql = `INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`;
    return this.run(sql, ...cols.map((c) => obj[c])).id;
  }
  update(table, id, obj) {
    const cols = this.columns(table).filter((c) => c !== 'id' && obj[c] !== undefined);
    if (!cols.length) return 0;
    const sql = `UPDATE ${table} SET ${cols.map((c) => c + '=?').join(',')} WHERE id=?`;
    return this.run(sql, ...cols.map((c) => obj[c]), id).changes;
  }
  columns(table) {
    if (!this._cols) this._cols = {};
    if (!this._cols[table]) this._cols[table] = this.all(`PRAGMA table_info(${table})`).map((r) => r.name);
    return this._cols[table];
  }

  setting(key) { return this.val('SELECT value FROM settings WHERE key=?', key); }
  settings() {
    const out = {};
    for (const r of this.all('SELECT key,value FROM settings')) out[r.key] = r.value;
    return out;
  }
  setSetting(key, value) { this.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', key, value == null ? '' : String(value)); }

  // Hand out the next document number (receipt, order, PO...). Never reuses a number.
  nextNumber(key, table, col) {
    return this.tx(() => {
      const stored = parseInt(this.setting(key) || '1', 10);
      const maxUsed = this.val(`SELECT COALESCE(MAX(${col}),0) FROM ${table}`) || 0;
      const n = Math.max(stored, maxUsed + 1);
      this.setSetting(key, n + 1);
      return n;
    });
  }

  backup(label) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const dest = path.join(this.dataDir, 'backups', `store-${stamp}${label ? '-' + label : ''}.db`);
    this.raw.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    this.pruneBackups();
    return dest;
  }
  pruneBackups() {
    const keep = parseInt(this.setting('backup_keep') || '30', 10);
    const dir = path.join(this.dataDir, 'backups');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
    while (files.length > keep) fs.unlinkSync(path.join(dir, files.shift()));
  }
  listBackups() {
    const dir = path.join(this.dataDir, 'backups');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse()
      .map((f) => ({ name: f, size: fs.statSync(path.join(dir, f)).size, ts: fs.statSync(path.join(dir, f)).mtime }));
  }
  restoreFrom(filePath) {
    // Validate before replacing.
    const test = new DatabaseSync(filePath);
    try { test.prepare('SELECT count(*) FROM settings').get(); } finally { test.close(); }
    this.backup('before-restore');
    this.close();
    for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(this.file + ext); } catch (_) { /* none */ } }
    fs.copyFileSync(filePath, this.file);
    this._cols = null;
    this.openFile();
  }
}

function plain(row) { return Object.assign({}, row); }

module.exports = { DB, DEFAULT_SETTINGS };
