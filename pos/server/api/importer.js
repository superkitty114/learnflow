'use strict';
// Import your lists from QuickBooks POS (or any other system) and export them back out.
// Accepts .csv, .txt (tab separated) and .xlsx files. Column names are matched automatically
// against the names QuickBooks POS uses in its exports; any column can be re-mapped on screen.
const zlib = require('node:zlib');
const { HttpError } = require('../router');
const { r2, itemHistory, ledger, nowLocal } = require('../lib');

// ---------- File parsing ----------
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', '\t', ';', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = ''; rows.push(row); row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new HttpError(400, 'This file is not a valid .xlsx workbook. Try saving it as CSV.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28); const elen = buf.readUInt16LE(p + 30); const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26); const lelen = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
    files[name] = () => (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');

function parseXLSX(buf) {
  const files = unzip(buf);
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const xml = files['xl/sharedStrings.xml']();
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      shared.push(ent((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
    }
  }
  let sheetPath = 'xl/worksheets/sheet1.xml';
  if (!files[sheetPath]) sheetPath = Object.keys(files).filter((f) => f.startsWith('xl/worksheets/') && f.endsWith('.xml')).sort()[0];
  if (!sheetPath) throw new HttpError(400, 'No worksheet found in this workbook.');
  const xml = files[sheetPath]();
  const rows = [];
  for (const rowXml of xml.match(/<row[^>]*>[\s\S]*?<\/row>|<row[^>]*\/>/g) || []) {
    const row = [];
    for (const m of rowXml.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1]; const inner = m[2] || '';
      const ref = (attrs.match(/r="([A-Z]+)\d+"/) || [])[1];
      const type = (attrs.match(/t="(\w+)"/) || [])[1];
      let v = '';
      if (type === 's') v = shared[parseInt((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1], 10)] || '';
      else if (type === 'inlineStr') v = ent((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
      else v = ent((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || '');
      let idx = row.length;
      if (ref) { idx = 0; for (const ch of ref) idx = idx * 26 + (ch.charCodeAt(0) - 64); idx -= 1; }
      while (row.length < idx) row.push('');
      row[idx] = v;
    }
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

// ---------- Field definitions & auto-matching ----------
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const FIELDS = {
  items: {
    item_no: ['itemnumber', 'itemno', 'item', 'itemnum', 'itemid'], name: ['itemname', 'name', 'productname', 'title'],
    description: ['itemdescription', 'description', 'desc', 'briefdescription', 'extendeddescription'],
    department: ['departmentname', 'department', 'dept', 'deptname', 'category'], department_code: ['departmentcode', 'deptcode', 'dcs'],
    vendor: ['vendorname', 'vendor', 'primaryvendor', 'supplier', 'manufacturer'], vendor_code: ['vendorcode', 'orderno', 'mfgpart', 'partnumber', 'vendorpart', 'mfrpart'],
    cost: ['averageunitcost', 'avgunitcost', 'avgcost', 'averagecost', 'cost', 'unitcost', 'ordercost', 'defaultordercost'],
    price: ['regularprice', 'price', 'price1', 'retailprice', 'sellprice', 'baseprice'], price2: ['price2', 'pricelevel2', 'contractorprice'],
    price3: ['price3', 'pricelevel3', 'wholesaleprice'], price4: ['price4', 'pricelevel4'], msrp: ['msrp', 'listprice'],
    qty: ['onhandqty', 'qtyonhand', 'onhand', 'qty', 'quantity', 'qty1', 'onhandstore', 'onhandstore1', 'storeqty', 'companyohqty', 'stock'],
    upc: ['upc', 'barcode', 'upccode', 'ean'], alu: ['alu', 'alternatelookup', 'altlookup', 'sku'], size: ['size'], attribute: ['attribute', 'attr', 'color'],
    unit: ['unitofmeasure', 'uom', 'unit', 'um'], reorder_point: ['reorderpoint', 'reorderpt', 'reorderpoint1', 'minqty', 'minimum'],
    order_up_to: ['orderupto', 'maxqty', 'maximum', 'reorderqty'], taxable: ['taxcode', 'tax', 'taxable'], item_type: ['itemtype', 'type'],
    location: ['location', 'bin', 'binlocation'], notes: ['notes', 'memo'],
  },
  customers: {
    customer_no: ['customerid', 'customerno', 'customernumber', 'customer', 'acctno', 'accountnumber'], full_name: ['fullname', 'customername', 'name', 'lastfirst'],
    first_name: ['firstname', 'first', 'fname'], last_name: ['lastname', 'last', 'lname', 'surname'], company: ['companyname', 'company', 'business', 'businessname'],
    phone: ['phone', 'phone1', 'phonenumber', 'mainphone', 'telephone', 'homephone'], phone2: ['phone2', 'mobile', 'cell', 'cellphone', 'altphone', 'phone3', 'workphone'],
    email: ['email', 'emailaddress', 'email1'], street: ['street', 'address', 'street1', 'address1', 'billstreet', 'billingaddress', 'billtostreet'],
    street2: ['street2', 'address2', 'billstreet2'], city: ['city', 'billcity', 'billtocity'], state: ['state', 'billstate', 'province', 'billtostate'],
    zip: ['zip', 'zipcode', 'postalcode', 'postal', 'billzip', 'billtozip'], customer_type: ['customertype', 'type'],
    price_level: ['pricelevel', 'pricelevelnumber'], discount_pct: ['discount', 'discountpct', 'customerdiscount', 'discountpercent'],
    tax_exempt: ['taxexempt', 'istaxexempt'], tax_id: ['taxid', 'resalenumber', 'taxexemptid'],
    balance: ['accountbalance', 'balance', 'openbalance', 'arbalance'], credit_limit: ['accountlimit', 'creditlimit'],
    reward_points: ['rewardpoints', 'points', 'rewardbalance'], notes: ['notes', 'memo', 'comments'],
  },
  vendors: {
    company: ['companyname', 'company', 'vendorname', 'vendor', 'name'], code: ['vendorcode', 'vendorid', 'code', 'vendorno'], contact: ['contact', 'contactname', 'firstname'],
    phone: ['phone', 'phone1', 'phonenumber', 'mainphone'], phone2: ['phone2', 'fax', 'mobile'], email: ['email', 'emailaddress'],
    street: ['street', 'address', 'street1', 'address1'], city: ['city'], state: ['state'], zip: ['zip', 'zipcode', 'postalcode'],
    account_no: ['accountnumber', 'account', 'accountno', 'ouraccount'], terms: ['terms', 'paymentterms'], notes: ['notes', 'memo'],
  },
  departments: { code: ['departmentcode', 'code', 'deptcode'], name: ['departmentname', 'name', 'department'], default_margin: ['margin', 'defaultmargin', 'markup'] },
};
const FIELD_LABELS = {
  item_no: 'Item #', name: 'Item Name', description: 'Description', department: 'Department Name', department_code: 'Department Code', vendor: 'Vendor Name',
  vendor_code: 'Vendor Part #', cost: 'Average Cost', price: 'Regular Price', price2: 'Price 2', price3: 'Price 3', price4: 'Price 4', msrp: 'MSRP',
  qty: 'Qty On Hand', upc: 'UPC', alu: 'ALU', size: 'Size', attribute: 'Attribute', unit: 'Unit of Measure', reorder_point: 'Reorder Point',
  order_up_to: 'Order Up To', taxable: 'Tax Code', item_type: 'Item Type', location: 'Location', notes: 'Notes', customer_no: 'Customer #',
  full_name: 'Full Name (Last, First)', first_name: 'First Name', last_name: 'Last Name', company: 'Company', phone: 'Phone', phone2: 'Phone 2', email: 'Email',
  street: 'Street', street2: 'Street 2', city: 'City', state: 'State', zip: 'ZIP', customer_type: 'Customer Type', price_level: 'Price Level',
  discount_pct: 'Discount %', tax_exempt: 'Tax Exempt', tax_id: 'Tax ID', balance: 'Account Balance', credit_limit: 'Credit Limit',
  reward_points: 'Reward Points', code: 'Code', contact: 'Contact', account_no: 'Account #', terms: 'Terms', default_margin: 'Margin %',
};

function guessMapping(type, headers) {
  const map = {}; const used = new Set();
  const H = headers.map(norm);
  for (const [field, aliases] of Object.entries(FIELDS[type])) {
    for (const a of aliases) {
      const i = H.findIndex((h, idx) => !used.has(idx) && h === a);
      if (i >= 0) { map[field] = i; used.add(i); break; }
    }
  }
  return map;
}
function guessType(headers) {
  let best = 'items'; let score = -1;
  for (const t of Object.keys(FIELDS)) {
    const s = Object.keys(guessMapping(t, headers)).length;
    if (s > score) { score = s; best = t; }
  }
  return best;
}

const money = (v) => { if (v === undefined || v === null || String(v).trim() === '') return null; const n = parseFloat(String(v).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); return Number.isFinite(n) ? n : null; };
const yes = (v) => /^(y|yes|true|1|t|tax|taxable|x)$/i.test(String(v || '').trim());

// ---------- Routes ----------
module.exports = function (r, db) {
  r.post('/import/parse', { perm: 'import' }, (ctx) => {
    const { filename, data } = ctx.body;
    if (!data) throw new HttpError(400, 'No file received.');
    const buf = Buffer.from(data, 'base64');
    let rows;
    if (/\.xlsx$/i.test(filename || '') || (buf[0] === 0x50 && buf[1] === 0x4b)) rows = parseXLSX(buf);
    else if (/\.xls$/i.test(filename || '')) throw new HttpError(400, 'Old .xls files cannot be read. In Excel, choose File → Save As → "CSV" or ".xlsx" and import that.');
    else rows = parseCSV(buf.toString('utf8'));
    if (rows.length < 2) throw new HttpError(400, 'The file has no data rows.');
    // Find the header row (first row with mostly text) — some exports have title lines on top.
    let h = 0;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const textCells = rows[i].filter((c) => String(c).trim() && isNaN(String(c).replace(/[$,]/g, ''))).length;
      if (textCells >= Math.max(2, rows[i].length * 0.5)) { h = i; break; }
    }
    const headers = rows[h].map((x) => String(x).trim());
    const body = rows.slice(h + 1);
    const type = ctx.query.type || guessType(headers);
    const mappings = {}; for (const t of Object.keys(FIELDS)) mappings[t] = guessMapping(t, headers);
    return { headers, rows: body, type, mappings, fields: Object.fromEntries(Object.entries(FIELDS).map(([t, f]) => [t, Object.keys(f).map((k) => ({ key: k, label: FIELD_LABELS[k] || k }))])) };
  });

  r.post('/import/run', { perm: 'import' }, (ctx) => {
    const { type, mapping, rows, update_existing } = ctx.body;
    if (!FIELDS[type]) throw new HttpError(400, 'Choose what kind of list this is.');
    if (!Array.isArray(rows)) throw new HttpError(400, 'No rows to import.');
    const get = (row, f) => (mapping[f] === undefined || mapping[f] === null || mapping[f] === '' ? undefined : String(row[mapping[f]] ?? '').trim());
    const res = { added: 0, updated: 0, skipped: 0, errors: [] };
    const deptCache = new Map(db.all('SELECT id, code, name FROM departments').flatMap((d) => [[norm(d.name), d.id], [norm(d.code), d.id]]));
    const vendCache = new Map(db.all('SELECT id, company FROM vendors').map((v) => [norm(v.company), v.id]));
    const dept = (name, code) => {
      const key = norm(name || code); if (!key) return null;
      if (deptCache.has(key) || deptCache.has(norm(code))) return deptCache.get(key) || deptCache.get(norm(code));
      const id = db.insert('departments', { name: name || code, code: (code || name).slice(0, 12).toUpperCase() + (db.get('SELECT 1 FROM departments WHERE code=?', (code || name).slice(0, 12)) ? '-' + Date.now() % 1000 : '') });
      deptCache.set(key, id); return id;
    };
    const vend = (name) => {
      const key = norm(name); if (!key) return null;
      if (vendCache.has(key)) return vendCache.get(key);
      const id = db.insert('vendors', { company: name }); vendCache.set(key, id); return id;
    };

    db.tx(() => {
      rows.forEach((row, i) => {
        try {
          if (type === 'items') importItem(row, get, dept, vend, update_existing, res, ctx);
          else if (type === 'customers') importCustomer(row, get, update_existing, res, ctx);
          else if (type === 'vendors') importVendor(row, get, update_existing, res);
          else if (type === 'departments') {
            const name = get(row, 'name'); if (!name) { res.skipped++; return; }
            const ex = db.get('SELECT id FROM departments WHERE name=? OR code=?', name, get(row, 'code') || '');
            if (ex) { if (update_existing) { db.update('departments', ex.id, { default_margin: money(get(row, 'default_margin')) }); res.updated++; } else res.skipped++; }
            else { db.insert('departments', { name, code: get(row, 'code') || name.slice(0, 12).toUpperCase(), default_margin: money(get(row, 'default_margin')) }); res.added++; }
          }
        } catch (e) {
          if (res.errors.length < 200) res.errors.push(`Row ${i + 2}: ${e.message}`);
          res.skipped++;
        }
      });
    });
    ctx.audit('import', `${type}: ${res.added} added, ${res.updated} updated, ${res.skipped} skipped`);
    return res;
  });

  function importItem(row, get, dept, vend, update, res, ctx) {
    const name = get(row, 'name') || get(row, 'description');
    const itemNo = parseInt(get(row, 'item_no'), 10);
    const upc = get(row, 'upc') || null; const alu = get(row, 'alu') || null;
    if (!name && !itemNo) { res.skipped++; return; }
    const d = {
      name: name || undefined, description: get(row, 'description') && get(row, 'description') !== name ? get(row, 'description') : undefined,
      upc: upc || undefined, alu: alu || undefined, size: get(row, 'size') || undefined, attribute: get(row, 'attribute') || undefined,
      unit: get(row, 'unit') || undefined, vendor_code: get(row, 'vendor_code') || undefined, location: get(row, 'location') || undefined, notes: get(row, 'notes') || undefined,
    };
    for (const f of ['cost', 'price', 'price2', 'price3', 'price4', 'msrp', 'reorder_point', 'order_up_to']) { const v = money(get(row, f)); if (v !== null) d[f] = v; }
    if (mappingHas(get, row, 'department') || mappingHas(get, row, 'department_code')) d.department_id = dept(get(row, 'department'), get(row, 'department_code'));
    if (mappingHas(get, row, 'vendor')) d.vendor_id = vend(get(row, 'vendor'));
    const tx = get(row, 'taxable'); if (tx !== undefined && tx !== '') d.taxable = /^(non|n|no|0|false|exempt|nontax)/i.test(tx) ? 0 : 1;
    const ty = get(row, 'item_type');
    if (ty) d.item_type = /service|labor/i.test(ty) ? 'service' : /non/i.test(ty) ? 'non_inventory' : 'inventory';
    const qty = money(get(row, 'qty'));
    let ex = null;
    if (itemNo) ex = db.get('SELECT * FROM items WHERE item_no=?', itemNo);
    if (!ex && upc) ex = db.get('SELECT * FROM items WHERE upc=?', upc);
    if (!ex && alu) ex = db.get('SELECT * FROM items WHERE alu=?', alu);
    if (ex) {
      if (!update) { res.skipped++; return; }
      if (d.upc && db.get('SELECT 1 FROM items WHERE upc=? AND id<>?', d.upc, ex.id)) delete d.upc;
      db.update('items', ex.id, { ...d, updated_at: nowLocal() });
      if (qty !== null && qty !== ex.qty) {
        db.run('UPDATE items SET qty=? WHERE id=?', qty, ex.id);
        itemHistory(db, ex.id, 'import', 'Import', r2(qty - ex.qty), qty, ctx.user.id, 'Quantity from import');
      }
      res.updated++;
    } else {
      if (d.upc && db.get('SELECT 1 FROM items WHERE upc=?', d.upc)) delete d.upc;
      d.item_no = itemNo || db.nextNumber('next_item_no', 'items', 'item_no');
      d.name = d.name || `Item ${d.item_no}`;
      d.qty = qty || 0;
      const id = db.insert('items', d);
      if (d.qty) itemHistory(db, id, 'import', 'Import', d.qty, d.qty, ctx.user.id, 'Starting quantity from import');
      res.added++;
    }
  }
  function mappingHas(get, row, f) { return get(row, f) !== undefined; }

  function importCustomer(row, get, update, res, ctx) {
    let first = get(row, 'first_name'); let last = get(row, 'last_name');
    const full = get(row, 'full_name');
    if (!first && !last && full) {
      if (full.includes(',')) { [last, first] = full.split(',').map((s) => s.trim()); } else { const p = full.split(/\s+/); first = p.shift(); last = p.join(' '); }
    }
    const company = get(row, 'company');
    if (!first && !last && !company) { res.skipped++; return; }
    const d = { first_name: first || null, last_name: last || null, company: company || undefined };
    for (const f of ['phone', 'phone2', 'email', 'street', 'street2', 'city', 'state', 'zip', 'customer_type', 'tax_id', 'notes']) { const v = get(row, f); if (v) d[f] = v; }
    const pl = parseInt(get(row, 'price_level'), 10); if (pl >= 1 && pl <= 4) d.price_level = pl;
    const disc = money(get(row, 'discount_pct')); if (disc !== null) d.discount_pct = disc;
    if (get(row, 'tax_exempt') !== undefined && get(row, 'tax_exempt') !== '') d.tax_exempt = yes(get(row, 'tax_exempt')) ? 1 : 0;
    const lim = money(get(row, 'credit_limit')); if (lim !== null) { d.credit_limit = lim; if (lim > 0) d.account_enabled = 1; }
    const pts = money(get(row, 'reward_points')); if (pts !== null) d.reward_points = pts;
    const bal = money(get(row, 'balance'));
    const no = parseInt(get(row, 'customer_no'), 10);
    let ex = null;
    if (no) ex = db.get('SELECT * FROM customers WHERE customer_no=?', no);
    const digits = String(d.phone || '').replace(/\D/g, '');
    if (!ex && digits.length >= 7) ex = db.get(`SELECT * FROM customers WHERE replace(replace(replace(replace(phone,'-',''),' ',''),'(',''),')','')=? AND COALESCE(last_name,'')=COALESCE(?, '')`, digits, d.last_name);
    if (!ex && d.email) ex = db.get('SELECT * FROM customers WHERE email=? COLLATE NOCASE', d.email);
    let id;
    if (ex) {
      if (!update) { res.skipped++; return; }
      db.update('customers', ex.id, d); id = ex.id; res.updated++;
    } else {
      d.customer_no = no || db.nextNumber('next_customer_no', 'customers', 'customer_no');
      if (no && db.get('SELECT 1 FROM customers WHERE customer_no=?', no)) d.customer_no = db.nextNumber('next_customer_no', 'customers', 'customer_no');
      id = db.insert('customers', d); res.added++;
    }
    if (bal !== null) {
      const cur = db.val('SELECT balance FROM customers WHERE id=?', id) || 0;
      if (Math.abs(bal - cur) > 0.004) { ledger(db, id, 'opening', 'Imported balance', r2(bal - cur), null, ctx.user.id, 'Balance from previous system'); db.run('UPDATE customers SET account_enabled=1 WHERE id=?', id); }
    }
  }

  function importVendor(row, get, update, res) {
    const company = get(row, 'company'); if (!company) { res.skipped++; return; }
    const d = { company };
    for (const f of ['code', 'contact', 'phone', 'phone2', 'email', 'street', 'city', 'state', 'zip', 'account_no', 'terms', 'notes']) { const v = get(row, f); if (v) d[f] = v; }
    const ex = db.get('SELECT * FROM vendors WHERE company=? COLLATE NOCASE', company);
    if (ex) { if (!update) { res.skipped++; return; } db.update('vendors', ex.id, d); res.updated++; } else { db.insert('vendors', d); res.added++; }
  }

  // ---------- Export (CSV opens straight in Excel) ----------
  const EXPORTS = {
    items: { perm: 'inventory', sql: `SELECT i.item_no AS "Item #", i.name AS "Item Name", i.description AS "Item Description", i.attribute AS "Attribute", i.size AS "Size",
      d.name AS "Department Name", d.code AS "Department Code", v.company AS "Vendor Name", i.vendor_code AS "Vendor Code", i.upc AS "UPC", i.alu AS "ALU",
      i.cost AS "Average Unit Cost", i.price AS "Regular Price", i.price2 AS "Price 2", i.price3 AS "Price 3", i.price4 AS "Price 4", i.msrp AS "MSRP",
      i.qty AS "Qty On Hand", i.reorder_point AS "Reorder Point", i.order_up_to AS "Order Up To", CASE i.taxable WHEN 1 THEN 'Tax' ELSE 'Non' END AS "Tax Code",
      i.item_type AS "Item Type", i.unit AS "Unit of Measure", i.location AS "Location", CASE i.active WHEN 1 THEN 'Active' ELSE 'Inactive' END AS "Status"
      FROM items i LEFT JOIN departments d ON d.id=i.department_id LEFT JOIN vendors v ON v.id=i.vendor_id ORDER BY i.item_no` },
    customers: { perm: 'customers', sql: `SELECT customer_no AS "Customer #", first_name AS "First Name", last_name AS "Last Name", company AS "Company", phone AS "Phone", phone2 AS "Phone 2",
      email AS "Email", street AS "Street", street2 AS "Street 2", city AS "City", state AS "State", zip AS "ZIP", customer_type AS "Customer Type", price_level AS "Price Level",
      discount_pct AS "Discount %", CASE tax_exempt WHEN 1 THEN 'Yes' ELSE 'No' END AS "Tax Exempt", tax_id AS "Tax ID", credit_limit AS "Credit Limit", balance AS "Account Balance",
      reward_points AS "Reward Points", notes AS "Notes" FROM customers ORDER BY customer_no` },
    vendors: { perm: 'purchasing', sql: `SELECT company AS "Company", code AS "Code", contact AS "Contact", phone AS "Phone", phone2 AS "Phone 2", email AS "Email", street AS "Street",
      city AS "City", state AS "State", zip AS "ZIP", account_no AS "Account #", terms AS "Terms", notes AS "Notes" FROM vendors ORDER BY company` },
    departments: { perm: 'inventory', sql: `SELECT code AS "Department Code", name AS "Department Name", default_margin AS "Margin" FROM departments ORDER BY name` },
    receipts: { perm: 'reports', dates: true, sql: `SELECT r.receipt_no AS "Receipt #", r.ts AS "Date", r.kind AS "Type", r.status AS "Status", r.workstation AS "Register",
      e.first_name AS "Associate", TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS "Customer", c.company AS "Company", r.subtotal AS "Subtotal",
      r.discount_amt AS "Discount", r.tax_amt AS "Tax", r.shipping AS "Shipping", r.total AS "Total",
      (SELECT group_concat(tender||' '||amount, '; ') FROM receipt_tenders WHERE receipt_id=r.id) AS "Payments"
      FROM receipts r LEFT JOIN customers c ON c.id=r.customer_id LEFT JOIN employees e ON e.id=r.employee_id WHERE date(r.ts) BETWEEN ? AND ? ORDER BY r.receipt_no` },
    receipt_lines: { perm: 'reports', dates: true, sql: `SELECT r.receipt_no AS "Receipt #", r.ts AS "Date", r.status AS "Status", l.item_no AS "Item #", l.name AS "Item Name",
      l.qty AS "Qty", l.price AS "Price", l.discount_pct AS "Disc %", l.ext AS "Ext Price", l.cost AS "Cost" FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id
      WHERE date(r.ts) BETWEEN ? AND ? ORDER BY r.receipt_no, l.line_no` },
  };
  r.get('/export/:type', (ctx) => {
    const ex = EXPORTS[ctx.params.type];
    if (!ex) throw new HttpError(404, 'Unknown export');
    ctx.require(ex.perm);
    const rows = ex.dates ? db.all(ex.sql, ctx.query.from || '0000-00-00', ctx.query.to || '9999-12-31') : db.all(ex.sql);
    return { __file: true, type: 'text/csv; charset=utf-8', filename: `${ctx.params.type}-${nowLocal().slice(0, 10)}.csv`, data: Buffer.from('﻿' + toCSV(rows), 'utf8') };
  });
};

function toCSV(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.map(esc).join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
}
module.exports.parseCSV = parseCSV;
module.exports.parseXLSX = parseXLSX;
