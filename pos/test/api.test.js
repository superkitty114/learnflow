// End-to-end API test. Run: node --no-warnings test/api.test.js
'use strict';
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-test-'));
process.env.POS_DATA_DIR = dir; process.env.POS_PORT = '8655';
const { server } = require('../server/server');
const base = 'http://127.0.0.1:8655/api';
let token = '';
async function call(method, p, body, expectFail) {
  const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Token': token, 'X-Workstation': 'Register 1' }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json();
  if (!expectFail && !res.ok) throw new Error(`${method} ${p} -> ${res.status} ${j.error}`);
  if (expectFail && res.ok) throw new Error(`${method} ${p} should have failed`);
  return j;
}
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await call('POST', '/setup', { company_name: 'Test Store', owner_login: 'owner', owner_pin: '1234', owner_first: 'Olive', tax_rate: '8', sample_data: true });
  token = (await call('POST', '/login', { login: 'owner', pin: '1234' })).token;
  const items = await call('GET', '/items?q=thinset');
  assert.equal(items.length, 1);
  const thinset = items[0];
  const byUpc = await call('GET', '/items/lookup/' + thinset.upc);
  assert.equal(byUpc.id, thinset.id);
  const custs = await call('GET', '/customers?q=555-0111');
  assert.equal(custs.length, 1);
  const contractor = custs[0];

  // Sale: 2 thinset at level-2 price, charge to account + cash
  const price2 = thinset.price2;
  const sub = Math.round(2 * price2 * 100) / 100; const tax = Math.round(sub * 0.08 * 100) / 100; const total = Math.round((sub + tax) * 100) / 100;
  const sale = await call('POST', '/sales', { customer_id: contractor.id, price_level: 2, lines: [{ item_id: thinset.id, qty: 2, price: price2 }],
    tenders: [{ tender: 'Account', amount: 20 }, { tender: 'Cash', amount: Math.round((total - 20) * 100) / 100, tendered: 100 }] });
  assert.equal(sale.total, total);
  assert.ok(sale.change_due > 0);
  let it = await call('GET', '/items/' + thinset.id);
  assert.equal(it.qty, 58);
  let c = await call('GET', '/customers/' + contractor.id);
  assert.equal(c.balance, 20);
  assert.ok(c.reward_points > 0);

  // Price override without permission? owner has all perms -> ok. Mismatched tenders fail:
  await call('POST', '/sales', { lines: [{ item_id: thinset.id, qty: 1, price: thinset.price }], tenders: [{ tender: 'Cash', amount: 1 }] }, true);

  // Return 1 from the receipt
  const ol = sale.lines[0];
  const retTotal = -Math.round(price2 * 1.08 * 100) / 100;
  const ret = await call('POST', '/sales', { customer_id: contractor.id, original_receipt_id: sale.id, lines: [{ item_id: thinset.id, qty: -1, price: price2, orig_line_id: ol.id }],
    tenders: [{ tender: 'Cash', amount: retTotal }] });
  assert.equal(ret.kind, 'return');
  it = await call('GET', '/items/' + thinset.id);
  assert.equal(it.qty, 59);
  // Over-return blocked
  await call('POST', '/sales', { lines: [{ item_id: thinset.id, qty: -5, price: price2, orig_line_id: ol.id }], tenders: [{ tender: 'Cash', amount: -5 * price2 * 1.08 }] }, true);
  // Void the original blocked (returned items)
  await call('POST', `/receipts/${sale.id}/void`, { reason: 'test' }, true);
  await call('POST', `/receipts/${ret.id}/void`, { reason: 'test' });
  await call('POST', `/receipts/${sale.id}/void`, { reason: 'test' });
  it = await call('GET', '/items/' + thinset.id);
  assert.equal(it.qty, 60);
  c = await call('GET', '/customers/' + contractor.id);
  assert.equal(c.balance, 0);

  // Gift card: sell then redeem
  const gc = await call('POST', '/sales', { lines: [{ name: 'Gift Card', qty: 1, price: 50, gift_card_no: 'GC1001', taxable: 0 }], tenders: [{ tender: 'Credit', amount: 50, card_type: 'Visa' }] });
  assert.equal(gc.total, 50);
  const blade = (await call('GET', '/items?q=Turbo'))[0];
  const bt = Math.round(blade.price * 1.08 * 100) / 100;
  await call('POST', '/sales', { lines: [{ item_id: blade.id, qty: 1, price: blade.price }], tenders: [{ tender: 'Gift', amount: bt, reference: 'GC1001' }] });
  const card = await call('GET', '/giftcards/GC1001');
  assert.equal(card.balance, Math.round((50 - bt) * 100) / 100);

  // Held receipt
  const h = await call('POST', '/held', { data: { lines: [{ item_id: blade.id, qty: 1, price: blade.price }] }, total: bt });
  assert.equal((await call('GET', '/held')).length, 1);
  await call('DELETE', '/held/' + h.id);

  // Customer order with deposit, then fulfil
  const ord = await call('POST', '/orders', { kind: 'special', customer_id: contractor.id, lines: [{ item_id: thinset.id, qty: 10 }] });
  assert.ok(ord.total > 0);
  const dep = await call('POST', `/orders/${ord.id}/deposit`, { amount: 100, tender: 'Cash' });
  assert.equal(dep.order.deposits, 100);
  const o2 = await call('GET', '/orders/' + ord.id);
  const fin = await call('POST', '/sales', { customer_id: contractor.id, price_level: 2, order_id: ord.id, lines: o2.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, price: l.price })),
    tenders: [{ tender: 'Deposit', amount: 100 }, { tender: 'Check', amount: Math.round((o2.total - 100) * 100) / 100, reference: '1234' }] });
  assert.equal((await call('GET', '/orders/' + ord.id)).status, 'closed');
  assert.equal(fin.total, o2.total);

  // Quote -> order
  const q = await call('POST', '/orders', { kind: 'quote', lines: [{ name: 'Custom jamb 5-1/4"', qty: 2, price: 65 }] });
  assert.equal(q.kind, 'quote');

  // PO + receive
  const vendors = await call('GET', '/vendors');
  const po = await call('POST', '/pos', { vendor_id: thinset.vendor_id, lines: [{ item_id: thinset.id, qty: 20, cost: 16 }] });
  const before = (await call('GET', '/items/' + thinset.id)).qty;
  await call('POST', '/vouchers', { vendor_id: thinset.vendor_id, po_id: po.id, lines: [{ item_id: thinset.id, po_line_id: po.lines[0].id, qty: 12, cost: 16 }], complete: true });
  it = await call('GET', '/items/' + thinset.id);
  assert.equal(it.qty, before + 12);
  assert.equal((await call('GET', '/pos/' + po.id)).status, 'partial');
  assert.ok(it.cost > 14.25 && it.cost < 16);

  // Adjustment
  await call('POST', '/adjustments', { kind: 'count', reason: 'Physical count', lines: [{ item_id: blade.id, new_qty: 33 }] });
  assert.equal((await call('GET', '/items/' + blade.id)).qty, 33);

  // Payment on account
  await call('POST', `/customers/${contractor.id}/adjust-balance`, { amount: 150, notes: 'opening' });
  await call('POST', `/customers/${contractor.id}/payment`, { amount: 50, tender: 'Check', reference: '99' });
  assert.equal((await call('GET', '/customers/' + contractor.id)).balance, 100);
  const st = await call('GET', `/customers/${contractor.id}/statement`);
  assert.equal(st.closing, 100);

  // Time clock, drawer, EOD
  const p1 = await call('POST', '/timeclock/punch', { login: 'owner', pin: '1234' });
  assert.equal(p1.action, 'in');
  await call('POST', '/drawer', { kind: 'payout', amount: 20, reason: 'Coffee' });
  const cur = await call('GET', '/eod/current');
  assert.ok(cur.tenders.length > 0);
  const e = await call('POST', '/eod', { counted: { Cash: cur.expected_cash } });
  assert.equal(e.over_short, 0);

  // Reports all run
  for (const rep of await call('GET', '/reports')) {
    const r = await call('GET', `/reports/${rep.id}?from=2000-01-01&to=2100-01-01`);
    assert.ok(Array.isArray(r.rows), rep.id);
  }
  // Employees
  const emp = await call('POST', '/employees', { first_name: 'Casey', login: 'casey', pin: '5555', role: 'cashier' });
  const ctok = token;
  token = (await call('POST', '/login', { login: 'casey', pin: '5555' })).token;
  // cashier can't override price without manager
  await call('POST', '/sales', { lines: [{ item_id: blade.id, qty: 1, price: 1 }], tenders: [{ tender: 'Cash', amount: 1.08 }] }, true);
  await call('POST', '/sales', { _override: { login: 'owner', pin: '1234' }, lines: [{ item_id: blade.id, qty: 1, price: 1 }], tenders: [{ tender: 'Cash', amount: 1.08 }] });
  await call('GET', '/reports/inventory_value', null, true);
  token = ctok;

  // Import CSV
  const csv = 'Item Number,Item Name,Department Name,Regular Price,Average Unit Cost,On Hand Qty,UPC,Tax Code\n5001,"Grout Sealer, 1 qt",Setting Materials,12.99,6.5,14,012345678905,Tax\n5002,Haze Remover,Cleaners,9.99,4,6,,Non\n';
  const parsed = await call('POST', '/import/parse', { filename: 'items.csv', data: Buffer.from(csv).toString('base64') });
  assert.equal(parsed.type, 'items');
  const imp = await call('POST', '/import/run', { type: 'items', mapping: parsed.mappings.items, rows: parsed.rows, update_existing: true });
  assert.equal(imp.added, 2, JSON.stringify(imp));
  const sealer = await call('GET', '/items/lookup/012345678905');
  assert.equal(sealer.name, 'Grout Sealer, 1 qt');
  assert.equal(sealer.qty, 14);
  const ccsv = 'Customer Name,Phone 1,EMail,Account Balance\n"Doe, Jane",215-555-0199,jane@example.com,45.50\n';
  const cp = await call('POST', '/import/parse', { filename: 'c.csv', data: Buffer.from(ccsv).toString('base64') });
  assert.equal(cp.type, 'customers');
  await call('POST', '/import/run', { type: 'customers', mapping: cp.mappings.customers, rows: cp.rows, update_existing: true });
  const jane = (await call('GET', '/customers?q=jane'))[0];
  assert.equal(jane.last_name, 'Doe'); assert.equal(jane.balance, 45.5);

  // Backup
  await call('POST', '/backups');
  assert.ok((await call('GET', '/backups')).list.length >= 2);
  console.log('ALL API TESTS PASSED');
  server.close(); process.exit(0);
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
