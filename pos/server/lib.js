'use strict';
// Shared bookkeeping helpers used by sales, returns, orders, receiving and voids.
const { HttpError } = require('./router');
const Calc = require('../public/js/calc');

const r2 = Calc.r2;

function itemHistory(db, itemId, kind, ref, change, after, empId, notes, price) {
  db.run('INSERT INTO item_history(item_id, kind, ref, qty_change, qty_after, employee_id, notes, price) VALUES(?,?,?,?,?,?,?,?)',
    itemId, kind, ref, change, after, empId, notes || null, price ?? null);
}

// Change on-hand quantity and log it.
function moveStock(db, itemId, change, kind, ref, empId, notes, extra) {
  const it = db.get('SELECT id, qty, item_type FROM items WHERE id=?', itemId);
  if (!it || it.item_type !== 'inventory' || !change) return;
  const after = r2((it.qty || 0) + change);
  db.run(`UPDATE items SET qty=?${extra || ''} WHERE id=?`, after, itemId);
  itemHistory(db, itemId, kind, ref, change, after, empId, notes);
}

function ledger(db, customerId, kind, ref, amount, receiptId, empId, notes) {
  const c = db.get('SELECT balance FROM customers WHERE id=?', customerId);
  if (!c) throw new HttpError(400, 'Customer not found for account entry');
  const after = r2((c.balance || 0) + amount);
  db.run('UPDATE customers SET balance=? WHERE id=?', after, customerId);
  db.run('INSERT INTO customer_ledger(customer_id, kind, ref, amount, balance_after, receipt_id, employee_id, notes) VALUES(?,?,?,?,?,?,?,?)',
    customerId, kind, ref, amount, after, receiptId, empId, notes || null);
  return after;
}

function giftCard(db, number, amount, receiptId, notes, customerId) {
  number = String(number || '').trim();
  if (!number) throw new HttpError(400, 'Gift card number is required.');
  let card = db.get('SELECT * FROM gift_cards WHERE number=?', number);
  if (!card) {
    if (amount < 0) throw new HttpError(400, `Gift card ${number} was not found.`);
    const id = db.insert('gift_cards', { number, balance: 0, customer_id: customerId || null });
    card = db.get('SELECT * FROM gift_cards WHERE id=?', id);
  }
  if (!card.active && amount < 0) throw new HttpError(400, `Gift card ${number} is inactive.`);
  const after = r2(card.balance + amount);
  if (after < -0.001) throw new HttpError(400, `Gift card ${number} only has ${Calc.money(card.balance)}.`);
  db.run('UPDATE gift_cards SET balance=? WHERE id=?', after, card.id);
  db.run('INSERT INTO gift_card_tx(card_id, amount, balance_after, receipt_id, notes) VALUES(?,?,?,?,?)', card.id, amount, after, receiptId, notes || null);
  return after;
}

function taxOpts(db) {
  return { tax_rate: parseFloat(db.setting('tax_rate') || '0'), tax_shipping: db.setting('tax_shipping') === '1' };
}

function nowLocal() { return new Date().toLocaleString('sv-SE').replace('T', ' '); }

module.exports = { r2, Calc, itemHistory, moveStock, ledger, giftCard, taxOpts, nowLocal };
