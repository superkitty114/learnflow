'use strict';
// End of Day (Z-out) per register, plus paid-outs / paid-ins / no-sale drawer openings.
const { HttpError } = require('../router');
const { r2, nowLocal } = require('../lib');

module.exports = function (r, db) {
  function summary(ws) {
    const last = db.get('SELECT * FROM eod WHERE workstation=? ORDER BY id DESC LIMIT 1', ws);
    const recWhere = `r.eod_id IS NULL AND r.workstation=? AND r.status='completed'`;
    const tenders = db.all(`SELECT t.tender, COUNT(*) AS count, ROUND(SUM(t.amount),2) AS amount FROM receipt_tenders t JOIN receipts r ON r.id=t.receipt_id
      WHERE ${recWhere} GROUP BY t.tender ORDER BY t.tender`, ws);
    const cards = db.all(`SELECT COALESCE(t.card_type,'(not entered)') AS card_type, t.tender, COUNT(*) AS count, ROUND(SUM(t.amount),2) AS amount FROM receipt_tenders t JOIN receipts r ON r.id=t.receipt_id
      WHERE ${recWhere} AND t.tender IN ('Credit','Debit') GROUP BY t.tender, t.card_type`, ws);
    const kinds = db.all(`SELECT r.kind, COUNT(*) AS count, ROUND(SUM(r.total),2) AS total, ROUND(SUM(r.tax_amt),2) AS tax, ROUND(SUM(r.discount_amt),2) AS discounts,
      ROUND(SUM(r.subtotal),2) AS subtotal, ROUND(SUM(r.shipping),2) AS shipping FROM receipts r WHERE ${recWhere} GROUP BY r.kind`, ws);
    const depts = db.all(`SELECT COALESCE(d.name,'(none)') AS department, ROUND(SUM(l.qty),2) AS qty, ROUND(SUM(l.ext),2) AS amount FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id
      LEFT JOIN departments d ON d.id=l.department_id WHERE ${recWhere} GROUP BY d.name ORDER BY amount DESC`, ws);
    const voids = db.val(`SELECT COUNT(*) FROM receipts r WHERE r.eod_id IS NULL AND r.workstation=? AND r.status='void'`, ws);
    const events = db.all(`SELECT d.*, e.first_name AS employee FROM drawer_events d LEFT JOIN employees e ON e.id=d.employee_id WHERE d.eod_id IS NULL AND d.workstation=? ORDER BY d.id`, ws);
    const range = db.get(`SELECT MIN(r.ts) AS first, MAX(r.ts) AS last, MIN(r.receipt_no) AS first_no, MAX(r.receipt_no) AS last_no, COUNT(*) AS count FROM receipts r WHERE ${recWhere}`, ws);
    const payouts = r2(events.filter((e) => e.kind === 'payout').reduce((s, e) => s + e.amount, 0));
    const payins = r2(events.filter((e) => e.kind === 'payin').reduce((s, e) => s + e.amount, 0));
    const cash = r2((tenders.find((t) => t.tender === 'Cash') || {}).amount || 0);
    const float = parseFloat(db.setting('default_opening_float') || '0');
    return {
      workstation: ws, since: last ? last.ts : null, opening_float: float, tenders, cards, kinds, departments: depts, voids, events, range,
      cash_sales: cash, payouts, payins, expected_cash: r2(float + cash + payins - payouts),
    };
  }

  r.get('/eod/current', { perm: 'eod' }, (ctx) => summary(ctx.query.ws || ctx.workstation));
  r.get('/eod/workstations', { perm: 'eod' }, () => db.all(`SELECT DISTINCT workstation FROM receipts WHERE workstation IS NOT NULL AND eod_id IS NULL ORDER BY workstation`).map((x) => x.workstation));

  r.post('/eod', { perm: 'eod' }, (ctx) => db.tx(() => {
    const ws = ctx.body.workstation || ctx.workstation;
    const s = summary(ws);
    const float = ctx.body.opening_float != null ? parseFloat(ctx.body.opening_float) : s.opening_float;
    s.opening_float = float;
    s.expected_cash = r2(float + s.cash_sales + s.payins - s.payouts);
    const counted = ctx.body.counted || {};
    const expected = { Cash: s.expected_cash };
    for (const t of s.tenders) if (t.tender !== 'Cash') expected[t.tender] = t.amount;
    let overShort = 0;
    for (const k of ['Cash', 'Check', 'Credit', 'Debit']) {
      if (counted[k] !== undefined && counted[k] !== '' && counted[k] !== null) overShort = r2(overShort + parseFloat(counted[k]) - (expected[k] || 0));
    }
    const id = db.insert('eod', {
      workstation: ws, ts: nowLocal(), period_start: s.since, employee_id: ctx.user.id, opening_float: float,
      expected: JSON.stringify(expected), counted: JSON.stringify(counted), over_short: overShort,
      deposit: parseFloat(ctx.body.deposit) || 0, notes: ctx.body.notes || null, summary: JSON.stringify(s),
    });
    db.run(`UPDATE receipts SET eod_id=? WHERE eod_id IS NULL AND workstation=?`, id, ws);
    db.run(`UPDATE drawer_events SET eod_id=? WHERE eod_id IS NULL AND workstation=?`, id, ws);
    ctx.audit('end_of_day', `${ws} over/short ${overShort}`);
    try { db.backup('eod'); } catch (e) { /* backup failure shouldn't block closing */ }
    return getEod(id);
  }));

  function getEod(id) {
    const e = db.get('SELECT eod.*, emp.first_name AS employee FROM eod LEFT JOIN employees emp ON emp.id=eod.employee_id WHERE eod.id=?', id);
    if (!e) throw new HttpError(404, 'Not found');
    for (const k of ['expected', 'counted', 'summary']) { try { e[k] = JSON.parse(e[k]); } catch (_) { /* keep */ } }
    return e;
  }
  r.get('/eod', { perm: 'eod' }, (ctx) => db.all(`SELECT eod.id, eod.workstation, eod.ts, eod.period_start, eod.over_short, eod.deposit, eod.opening_float, emp.first_name AS employee
    FROM eod LEFT JOIN employees emp ON emp.id=eod.employee_id WHERE date(eod.ts) BETWEEN COALESCE(?,'0000') AND COALESCE(?,'9999') ORDER BY eod.id DESC LIMIT 1000`,
  ctx.query.from || null, ctx.query.to || null));
  r.get('/eod/:id', { perm: 'eod' }, (ctx) => getEod(ctx.params.id));

  // ---- Drawer events ----
  r.post('/drawer', { perm: 'drawer' }, (ctx) => {
    const kind = ctx.body.kind;
    if (!['payout', 'payin', 'no_sale'].includes(kind)) throw new HttpError(400, 'Unknown drawer action');
    const amount = kind === 'no_sale' ? 0 : r2(ctx.body.amount);
    if (kind !== 'no_sale' && !(amount > 0)) throw new HttpError(400, 'Enter an amount.');
    if (kind === 'payout' && amount > 100) ctx.require('sales.discount'); // big paid-outs need a manager
    const id = db.insert('drawer_events', { kind, amount, reason: ctx.body.reason || null, workstation: ctx.workstation, employee_id: ctx.user.id, ts: nowLocal() });
    ctx.audit('drawer_' + kind, `${amount} ${ctx.body.reason || ''}`);
    return db.get('SELECT * FROM drawer_events WHERE id=?', id);
  });
};
