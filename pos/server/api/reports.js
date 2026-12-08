'use strict';
// Reports. Each returns { title, columns, rows, totals } so the screen can show, print or export any of them.
const { HttpError } = require('../router');
const { r2 } = require('../lib');

const M = 'money'; const N = 'number'; const P = 'pct'; const T = 'text'; const D = 'date';
const col = (key, label, type) => ({ key, label, type: type || T });

const DONE = `r.status='completed' AND r.kind IN ('sale','return')`;

const REPORTS = {
  sales_summary: {
    title: 'Sales Summary by Day', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('day', 'Date', D), col('receipts', 'Receipts', N), col('returns', 'Returns', N), col('subtotal', 'Sales', M), col('discounts', 'Discounts', M),
      col('tax', 'Tax', M), col('shipping', 'Shipping', M), col('total', 'Total', M), col('cost', 'Cost', M), col('profit', 'Profit', M), col('avg', 'Avg Sale', M)],
    sum: ['receipts', 'returns', 'subtotal', 'discounts', 'tax', 'shipping', 'total', 'cost', 'profit'],
    sql: `SELECT date(r.ts) AS day, SUM(r.kind='sale') AS receipts, SUM(r.kind='return') AS returns, ROUND(SUM(r.subtotal),2) AS subtotal,
      ROUND(SUM(r.discount_amt),2) AS discounts, ROUND(SUM(r.tax_amt),2) AS tax, ROUND(SUM(r.shipping),2) AS shipping, ROUND(SUM(r.total),2) AS total,
      ROUND(SUM((SELECT COALESCE(SUM(l.qty*l.cost),0) FROM receipt_lines l WHERE l.receipt_id=r.id)),2) AS cost,
      ROUND(SUM(r.subtotal-r.discount_amt) - SUM((SELECT COALESCE(SUM(l.qty*l.cost),0) FROM receipt_lines l WHERE l.receipt_id=r.id)),2) AS profit,
      ROUND(SUM(r.total)/MAX(SUM(r.kind='sale'),1),2) AS avg
      FROM receipts r WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY day ORDER BY day`,
  },
  sales_by_month: {
    title: 'Sales by Month', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('month', 'Month'), col('receipts', 'Receipts', N), col('subtotal', 'Sales', M), col('discounts', 'Discounts', M), col('tax', 'Tax', M), col('total', 'Total', M)],
    sum: ['receipts', 'subtotal', 'discounts', 'tax', 'total'],
    sql: `SELECT strftime('%Y-%m', r.ts) AS month, COUNT(*) AS receipts, ROUND(SUM(r.subtotal),2) AS subtotal, ROUND(SUM(r.discount_amt),2) AS discounts,
      ROUND(SUM(r.tax_amt),2) AS tax, ROUND(SUM(r.total),2) AS total FROM receipts r WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY month ORDER BY month`,
  },
  sales_by_hour: {
    title: 'Sales by Hour of Day', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('hour', 'Hour'), col('receipts', 'Receipts', N), col('total', 'Total', M), col('avg', 'Avg Sale', M)], sum: ['receipts', 'total'],
    sql: `SELECT strftime('%H:00', r.ts) AS hour, COUNT(*) AS receipts, ROUND(SUM(r.total),2) AS total, ROUND(AVG(r.total),2) AS avg
      FROM receipts r WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY hour ORDER BY hour`,
  },
  sales_by_item: {
    title: 'Sales by Item', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('item_no', 'Item #', N), col('name', 'Item Name'), col('department', 'Department'), col('qty', 'Qty Sold', N), col('sales', 'Sales', M),
      col('cost', 'Cost', M), col('profit', 'Profit', M), col('margin', 'Margin', P), col('on_hand', 'On Hand', N)],
    sum: ['qty', 'sales', 'cost', 'profit'],
    sql: `SELECT l.item_no, l.name, d.name AS department, ROUND(SUM(l.qty),2) AS qty, ROUND(SUM(l.ext),2) AS sales, ROUND(SUM(l.qty*l.cost),2) AS cost,
      ROUND(SUM(l.ext)-SUM(l.qty*l.cost),2) AS profit, CASE WHEN SUM(l.ext)<>0 THEN ROUND((SUM(l.ext)-SUM(l.qty*l.cost))*100.0/SUM(l.ext),1) END AS margin,
      i.qty AS on_hand
      FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id LEFT JOIN items i ON i.id=l.item_id LEFT JOIN departments d ON d.id=l.department_id
      WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY COALESCE(l.item_id, l.name) ORDER BY sales DESC`,
  },
  sales_by_department: {
    title: 'Sales by Department', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('department', 'Department'), col('qty', 'Qty Sold', N), col('sales', 'Sales', M), col('cost', 'Cost', M), col('profit', 'Profit', M), col('margin', 'Margin', P), col('share', '% of Sales', P)],
    sum: ['qty', 'sales', 'cost', 'profit'],
    sql: `SELECT COALESCE(d.name,'(no department)') AS department, ROUND(SUM(l.qty),2) AS qty, ROUND(SUM(l.ext),2) AS sales, ROUND(SUM(l.qty*l.cost),2) AS cost,
      ROUND(SUM(l.ext)-SUM(l.qty*l.cost),2) AS profit, CASE WHEN SUM(l.ext)<>0 THEN ROUND((SUM(l.ext)-SUM(l.qty*l.cost))*100.0/SUM(l.ext),1) END AS margin,
      ROUND(SUM(l.ext)*100.0/(SELECT SUM(l2.ext) FROM receipt_lines l2 JOIN receipts r ON r.id=l2.receipt_id WHERE ${DONE} AND date(r.ts) BETWEEN ?1 AND ?2),1) AS share
      FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id LEFT JOIN departments d ON d.id=l.department_id
      WHERE ${DONE} AND date(r.ts) BETWEEN ?1 AND ?2 GROUP BY d.name ORDER BY sales DESC`,
  },
  sales_by_employee: {
    title: 'Sales by Associate', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('employee', 'Associate'), col('receipts', 'Receipts', N), col('sales', 'Sales (before tax)', M), col('avg', 'Avg Sale', M), col('profit', 'Profit', M), col('commission', 'Commission', M)],
    sum: ['receipts', 'sales', 'profit', 'commission'],
    sql: `SELECT TRIM(COALESCE(e.first_name,'')||' '||COALESCE(e.last_name,'')) AS employee, COUNT(*) AS receipts, ROUND(SUM(r.subtotal-r.discount_amt),2) AS sales,
      ROUND(AVG(r.subtotal-r.discount_amt),2) AS avg,
      ROUND(SUM(r.subtotal-r.discount_amt) - SUM((SELECT COALESCE(SUM(l.qty*l.cost),0) FROM receipt_lines l WHERE l.receipt_id=r.id)),2) AS profit,
      ROUND(SUM(r.subtotal-r.discount_amt)*COALESCE(e.commission_pct,0)/100,2) AS commission
      FROM receipts r LEFT JOIN employees e ON e.id=r.employee_id WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY r.employee_id ORDER BY sales DESC`,
  },
  sales_by_customer: {
    title: 'Sales by Customer', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('customer', 'Customer'), col('company', 'Company'), col('phone', 'Phone'), col('receipts', 'Receipts', N), col('sales', 'Total', M), col('last', 'Last Purchase', D)],
    sum: ['receipts', 'sales'],
    sql: `SELECT TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS customer, c.company, c.phone, COUNT(*) AS receipts, ROUND(SUM(r.total),2) AS sales, MAX(date(r.ts)) AS last
      FROM receipts r JOIN customers c ON c.id=r.customer_id WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY r.customer_id ORDER BY sales DESC`,
  },
  tenders: {
    title: 'Payments by Tender Type', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('tender', 'Tender'), col('card_type', 'Card Type'), col('count', 'Count', N), col('amount', 'Amount', M)], sum: ['count', 'amount'],
    sql: `SELECT t.tender, COALESCE(t.card_type,'') AS card_type, COUNT(*) AS count, ROUND(SUM(t.amount),2) AS amount FROM receipt_tenders t JOIN receipts r ON r.id=t.receipt_id
      WHERE r.status='completed' AND date(r.ts) BETWEEN ? AND ? GROUP BY t.tender, t.card_type ORDER BY t.tender`,
  },
  sales_tax: {
    title: 'Sales Tax', group: 'Sales', perm: 'reports', dates: true,
    columns: [col('month', 'Month'), col('gross', 'Gross Sales', M), col('taxable', 'Taxable Sales', M), col('nontaxable', 'Non-Taxable Sales', M), col('exempt', 'Exempt-Customer Sales', M), col('tax', 'Tax Collected', M)],
    sum: ['gross', 'taxable', 'nontaxable', 'exempt', 'tax'],
    sql: `SELECT strftime('%Y-%m', r.ts) AS month, ROUND(SUM(r.subtotal-r.discount_amt+r.shipping),2) AS gross, ROUND(SUM(r.taxable_amt),2) AS taxable,
      ROUND(SUM(CASE WHEN r.tax_exempt=0 THEN r.subtotal-r.discount_amt+r.shipping-r.taxable_amt ELSE 0 END),2) AS nontaxable,
      ROUND(SUM(CASE WHEN r.tax_exempt=1 THEN r.subtotal-r.discount_amt+r.shipping ELSE 0 END),2) AS exempt, ROUND(SUM(r.tax_amt),2) AS tax
      FROM receipts r WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? GROUP BY month ORDER BY month`,
  },
  discounts: {
    title: 'Discounts & Price Overrides', group: 'Loss Prevention', perm: 'reports', dates: true,
    columns: [col('ts', 'Date'), col('receipt_no', 'Receipt', N), col('employee', 'Associate'), col('name', 'Item'), col('qty', 'Qty', N), col('orig_price', 'Std Price', M), col('price', 'Sold At', M), col('discount_pct', 'Line Disc %', P), col('lost', 'Amount Off', M)],
    sum: ['lost'],
    sql: `SELECT r.ts, r.receipt_no, e.first_name AS employee, l.name, l.qty, l.orig_price, l.price, l.discount_pct,
      ROUND(l.qty*l.orig_price - l.ext,2) AS lost
      FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id LEFT JOIN employees e ON e.id=r.employee_id
      WHERE ${DONE} AND date(r.ts) BETWEEN ? AND ? AND l.qty>0 AND ABS(l.qty*l.orig_price - l.ext)>0.009 ORDER BY r.ts`,
  },
  voids_returns: {
    title: 'Voids & Returns', group: 'Loss Prevention', perm: 'reports', dates: true,
    columns: [col('ts', 'Date'), col('receipt_no', 'Receipt', N), col('kind', 'Type'), col('status', 'Status'), col('employee', 'Associate'), col('customer', 'Customer'), col('total', 'Total', M), col('reason', 'Reason / Notes')],
    sum: ['total'],
    sql: `SELECT r.ts, r.receipt_no, r.kind, r.status, e.first_name AS employee, TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS customer, r.total,
      COALESCE(r.void_reason, r.notes) AS reason FROM receipts r LEFT JOIN employees e ON e.id=r.employee_id LEFT JOIN customers c ON c.id=r.customer_id
      WHERE date(r.ts) BETWEEN ? AND ? AND (r.status='void' OR r.kind='return' OR EXISTS (SELECT 1 FROM receipt_lines l WHERE l.receipt_id=r.id AND l.qty<0)) ORDER BY r.ts`,
  },
  drawer: {
    title: 'Paid Outs, Paid Ins & No Sales', group: 'Loss Prevention', perm: 'reports', dates: true,
    columns: [col('ts', 'Date'), col('workstation', 'Register'), col('kind', 'Type'), col('employee', 'Employee'), col('amount', 'Amount', M), col('reason', 'Reason')],
    sum: ['amount'],
    sql: `SELECT d.ts, d.workstation, d.kind, e.first_name AS employee, d.amount, d.reason FROM drawer_events d LEFT JOIN employees e ON e.id=d.employee_id
      WHERE date(d.ts) BETWEEN ? AND ? ORDER BY d.ts`,
  },
  eod_history: {
    title: 'End of Day History', group: 'Loss Prevention', perm: 'reports', dates: true,
    columns: [col('ts', 'Closed'), col('workstation', 'Register'), col('employee', 'Closed By'), col('opening_float', 'Float', M), col('deposit', 'Deposit', M), col('over_short', 'Over / Short', M)],
    sum: ['deposit', 'over_short'],
    sql: `SELECT eod.ts, eod.workstation, e.first_name AS employee, eod.opening_float, eod.deposit, eod.over_short FROM eod LEFT JOIN employees e ON e.id=eod.employee_id
      WHERE date(eod.ts) BETWEEN ? AND ? ORDER BY eod.ts`,
  },
  inventory_value: {
    title: 'Inventory Valuation', group: 'Inventory', perm: 'inventory.cost',
    columns: [col('item_no', 'Item #', N), col('name', 'Item Name'), col('department', 'Department'), col('vendor', 'Vendor'), col('qty', 'On Hand', N), col('cost', 'Avg Cost', M), col('value', 'Cost Value', M), col('price', 'Price', M), col('retail', 'Retail Value', M)],
    sum: ['qty', 'value', 'retail'],
    sql: `SELECT i.item_no, i.name, d.name AS department, v.company AS vendor, i.qty, i.cost, ROUND(i.qty*i.cost,2) AS value, i.price, ROUND(i.qty*i.price,2) AS retail
      FROM items i LEFT JOIN departments d ON d.id=i.department_id LEFT JOIN vendors v ON v.id=i.vendor_id WHERE i.active=1 AND i.item_type='inventory' ORDER BY d.name, i.name`,
  },
  inventory_by_department: {
    title: 'Inventory Value by Department', group: 'Inventory', perm: 'inventory.cost',
    columns: [col('department', 'Department'), col('items', 'Items', N), col('qty', 'On Hand', N), col('value', 'Cost Value', M), col('retail', 'Retail Value', M)], sum: ['items', 'qty', 'value', 'retail'],
    sql: `SELECT COALESCE(d.name,'(none)') AS department, COUNT(*) AS items, ROUND(SUM(i.qty),2) AS qty, ROUND(SUM(i.qty*i.cost),2) AS value, ROUND(SUM(i.qty*i.price),2) AS retail
      FROM items i LEFT JOIN departments d ON d.id=i.department_id WHERE i.active=1 AND i.item_type='inventory' GROUP BY d.name ORDER BY value DESC`,
  },
  reorder: {
    title: 'Reorder / Low Stock', group: 'Inventory', perm: 'inventory',
    columns: [col('item_no', 'Item #', N), col('name', 'Item Name'), col('vendor', 'Vendor'), col('vendor_code', 'Vendor Code'), col('qty', 'On Hand', N), col('reorder_point', 'Reorder Pt', N), col('order_up_to', 'Order Up To', N), col('on_order', 'On PO', N), col('suggest', 'Suggested Qty', N)],
    sql: `SELECT i.item_no, i.name, v.company AS vendor, i.vendor_code, i.qty, i.reorder_point, i.order_up_to,
      (SELECT COALESCE(SUM(pl.qty-pl.qty_received),0) FROM po_lines pl JOIN purchase_orders po ON po.id=pl.po_id WHERE pl.item_id=i.id AND po.status IN ('open','partial')) AS on_order,
      MAX(0, COALESCE(i.order_up_to, i.reorder_point*2) - i.qty - (SELECT COALESCE(SUM(pl.qty-pl.qty_received),0) FROM po_lines pl JOIN purchase_orders po ON po.id=pl.po_id WHERE pl.item_id=i.id AND po.status IN ('open','partial'))) AS suggest
      FROM items i LEFT JOIN vendors v ON v.id=i.vendor_id WHERE i.active=1 AND i.item_type='inventory' AND i.reorder_point IS NOT NULL AND i.qty<=i.reorder_point ORDER BY v.company, i.name`,
  },
  negative_stock: {
    title: 'Negative / Zero Stock', group: 'Inventory', perm: 'inventory',
    columns: [col('item_no', 'Item #', N), col('name', 'Item Name'), col('department', 'Department'), col('qty', 'On Hand', N), col('last_sold', 'Last Sold', D), col('last_received', 'Last Received', D)],
    sql: `SELECT i.item_no, i.name, d.name AS department, i.qty, date(i.last_sold) AS last_sold, date(i.last_received) AS last_received FROM items i LEFT JOIN departments d ON d.id=i.department_id
      WHERE i.active=1 AND i.item_type='inventory' AND i.qty<=0 ORDER BY i.qty, i.name`,
  },
  best_sellers: {
    title: 'Best Sellers', group: 'Inventory', perm: 'reports', dates: true,
    columns: [col('rank', '#', N), col('item_no', 'Item #', N), col('name', 'Item Name'), col('qty', 'Qty Sold', N), col('sales', 'Sales', M), col('profit', 'Profit', M), col('on_hand', 'On Hand', N)],
    sql: `SELECT ROW_NUMBER() OVER (ORDER BY SUM(l.ext) DESC) AS rank, l.item_no, l.name, ROUND(SUM(l.qty),2) AS qty, ROUND(SUM(l.ext),2) AS sales, ROUND(SUM(l.ext-l.qty*l.cost),2) AS profit, i.qty AS on_hand
      FROM receipt_lines l JOIN receipts r ON r.id=l.receipt_id LEFT JOIN items i ON i.id=l.item_id WHERE ${DONE} AND l.item_id IS NOT NULL AND date(r.ts) BETWEEN ? AND ?
      GROUP BY l.item_id ORDER BY sales DESC LIMIT 100`,
  },
  slow_movers: {
    title: 'Slow Movers (in stock, not sold in 90+ days)', group: 'Inventory', perm: 'inventory.cost',
    columns: [col('item_no', 'Item #', N), col('name', 'Item Name'), col('department', 'Department'), col('qty', 'On Hand', N), col('value', 'Cost Value', M), col('last_sold', 'Last Sold', D), col('days', 'Days', N)],
    sum: ['value'],
    sql: `SELECT i.item_no, i.name, d.name AS department, i.qty, ROUND(i.qty*i.cost,2) AS value, date(i.last_sold) AS last_sold,
      CAST(julianday('now','localtime') - julianday(COALESCE(i.last_sold, i.created_at)) AS INTEGER) AS days
      FROM items i LEFT JOIN departments d ON d.id=i.department_id WHERE i.active=1 AND i.item_type='inventory' AND i.qty>0
      AND COALESCE(i.last_sold, i.created_at) < datetime('now','localtime','-90 days') ORDER BY value DESC`,
  },
  item_movement: {
    title: 'Inventory Movement (all stock changes)', group: 'Inventory', perm: 'inventory', dates: true,
    columns: [col('ts', 'Date'), col('item_no', 'Item #', N), col('name', 'Item'), col('kind', 'Type'), col('ref', 'Reference'), col('qty_change', 'Change', N), col('qty_after', 'After', N), col('employee', 'By'), col('notes', 'Notes')],
    sql: `SELECT h.ts, i.item_no, i.name, h.kind, h.ref, h.qty_change, h.qty_after, e.first_name AS employee, h.notes FROM item_history h JOIN items i ON i.id=h.item_id
      LEFT JOIN employees e ON e.id=h.employee_id WHERE date(h.ts) BETWEEN ? AND ? ORDER BY h.id DESC LIMIT 10000`,
  },
  receiving: {
    title: 'Receiving History', group: 'Purchasing', perm: 'purchasing', dates: true,
    columns: [col('completed_at', 'Received'), col('voucher_no', 'Voucher', N), col('kind', 'Type'), col('vendor', 'Vendor'), col('po_no', 'PO #', N), col('invoice_no', 'Invoice'), col('qty', 'Qty', N), col('total', 'Total', M)],
    sum: ['qty', 'total'],
    sql: `SELECT vo.completed_at, vo.voucher_no, vo.kind, v.company AS vendor, po.po_no, vo.invoice_no, (SELECT SUM(qty) FROM voucher_lines WHERE voucher_id=vo.id) AS qty, vo.total
      FROM vouchers vo LEFT JOIN vendors v ON v.id=vo.vendor_id LEFT JOIN purchase_orders po ON po.id=vo.po_id WHERE vo.status='completed' AND date(vo.completed_at) BETWEEN ? AND ? ORDER BY vo.completed_at`,
  },
  purchases_by_vendor: {
    title: 'Purchases by Vendor', group: 'Purchasing', perm: 'purchasing', dates: true,
    columns: [col('vendor', 'Vendor'), col('vouchers', 'Vouchers', N), col('qty', 'Units', N), col('total', 'Total', M)], sum: ['vouchers', 'qty', 'total'],
    sql: `SELECT v.company AS vendor, COUNT(*) AS vouchers, SUM((SELECT SUM(qty) FROM voucher_lines WHERE voucher_id=vo.id)) AS qty, ROUND(SUM(CASE WHEN vo.kind='return' THEN -vo.total ELSE vo.total END),2) AS total
      FROM vouchers vo LEFT JOIN vendors v ON v.id=vo.vendor_id WHERE vo.status='completed' AND date(vo.completed_at) BETWEEN ? AND ? GROUP BY vo.vendor_id ORDER BY total DESC`,
  },
  open_pos: {
    title: 'Open Purchase Orders', group: 'Purchasing', perm: 'purchasing',
    columns: [col('po_no', 'PO #', N), col('ts', 'Date'), col('vendor', 'Vendor'), col('expected', 'Expected', D), col('status', 'Status'), col('ordered', 'Ordered', N), col('received', 'Received', N), col('total', 'Total', M)],
    sum: ['total'],
    sql: `SELECT po.po_no, date(po.ts) AS ts, v.company AS vendor, po.expected, po.status, (SELECT SUM(qty) FROM po_lines WHERE po_id=po.id) AS ordered,
      (SELECT SUM(qty_received) FROM po_lines WHERE po_id=po.id) AS received, po.total FROM purchase_orders po LEFT JOIN vendors v ON v.id=po.vendor_id
      WHERE po.status IN ('open','partial') ORDER BY po.expected`,
  },
  ar: {
    title: 'Customer Account Balances (A/R)', group: 'Customers', perm: 'reports',
    columns: [col('customer_no', 'Cust #', N), col('customer', 'Customer'), col('company', 'Company'), col('phone', 'Phone'), col('credit_limit', 'Credit Limit', M), col('balance', 'Balance', M), col('last_payment', 'Last Payment', D)],
    sum: ['balance'],
    sql: `SELECT c.customer_no, TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS customer, c.company, c.phone, c.credit_limit, c.balance,
      (SELECT date(MAX(ts)) FROM customer_ledger WHERE customer_id=c.id AND kind='payment') AS last_payment
      FROM customers c WHERE ABS(c.balance)>0.004 ORDER BY c.balance DESC`,
  },
  open_orders: {
    title: 'Open Customer Orders, Layaways & Quotes', group: 'Customers', perm: 'reports',
    columns: [col('order_no', 'Order #', N), col('kind', 'Type'), col('ts', 'Date'), col('due_date', 'Due', D), col('customer', 'Customer'), col('phone', 'Phone'), col('total', 'Total', M), col('deposits', 'Deposits', M), col('balance', 'Balance Due', M)],
    sum: ['total', 'deposits', 'balance'],
    sql: `SELECT o.order_no, o.kind, date(o.ts) AS ts, o.due_date, TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')||' '||COALESCE(c.company,'')) AS customer, c.phone,
      o.total, o.deposits, ROUND(o.total-o.deposits,2) AS balance FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.status='open' ORDER BY o.kind, o.due_date`,
  },
  rewards: {
    title: 'Rewards Members', group: 'Customers', perm: 'reports',
    columns: [col('customer', 'Customer'), col('phone', 'Phone'), col('reward_points', 'Points', N), col('spent', 'Spent (12 mo)', M)],
    sql: `SELECT TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS customer, c.phone, c.reward_points,
      (SELECT ROUND(SUM(total),2) FROM receipts WHERE customer_id=c.id AND status='completed' AND ts>=datetime('now','localtime','-365 days')) AS spent
      FROM customers c WHERE c.rewards_member=1 AND c.reward_points>0 ORDER BY c.reward_points DESC`,
  },
  gift_cards: {
    title: 'Gift Card Balances (liability)', group: 'Customers', perm: 'reports',
    columns: [col('number', 'Card #'), col('issued_at', 'Issued', D), col('customer', 'Customer'), col('balance', 'Balance', M)], sum: ['balance'],
    sql: `SELECT g.number, date(g.issued_at) AS issued_at, TRIM(COALESCE(c.first_name,'')||' '||COALESCE(c.last_name,'')) AS customer, g.balance
      FROM gift_cards g LEFT JOIN customers c ON c.id=g.customer_id WHERE g.balance>0.004 ORDER BY g.issued_at`,
  },
  timeclock: {
    title: 'Time Clock / Payroll Hours', group: 'Employees', perm: 'timeclock.edit', dates: true,
    columns: [col('employee', 'Employee'), col('shifts', 'Shifts', N), col('hours', 'Hours', N), col('rate', 'Rate', M), col('pay', 'Gross Pay', M), col('open', 'Still Clocked In', N)],
    sum: ['shifts', 'hours', 'pay'],
    sql: `SELECT TRIM(COALESCE(e.first_name,'')||' '||COALESCE(e.last_name,'')) AS employee, COUNT(*) AS shifts,
      ROUND(SUM((julianday(COALESCE(t.clock_out, datetime('now','localtime'))) - julianday(t.clock_in))*24),2) AS hours, e.hourly_rate AS rate,
      ROUND(SUM((julianday(COALESCE(t.clock_out, datetime('now','localtime'))) - julianday(t.clock_in))*24)*COALESCE(e.hourly_rate,0),2) AS pay,
      SUM(t.clock_out IS NULL) AS open
      FROM time_clock t JOIN employees e ON e.id=t.employee_id WHERE date(t.clock_in) BETWEEN ? AND ? GROUP BY e.id ORDER BY employee`,
  },
  audit: {
    title: 'Activity Log', group: 'Employees', perm: 'settings', dates: true,
    columns: [col('ts', 'Time'), col('employee', 'Employee'), col('workstation', 'Register'), col('action', 'Action'), col('details', 'Details')],
    sql: `SELECT a.ts, e.first_name AS employee, a.workstation, a.action, a.details FROM audit_log a LEFT JOIN employees e ON e.id=a.employee_id
      WHERE date(a.ts) BETWEEN ? AND ? ORDER BY a.id DESC LIMIT 10000`,
  },
};

module.exports = function (r, db) {
  r.get('/reports', (ctx) => Object.entries(REPORTS).filter(([, d]) => ctx.can(d.perm))
    .map(([id, d]) => ({ id, title: d.title, group: d.group, dates: !!d.dates })));

  r.get('/reports/:id', (ctx) => {
    const def = REPORTS[ctx.params.id];
    if (!def) throw new HttpError(404, 'Unknown report');
    ctx.require(def.perm);
    const today = new Date().toLocaleString('sv-SE').slice(0, 10);
    const from = ctx.query.from || today; const to = ctx.query.to || today;
    const rows = def.dates ? db.all(def.sql, from, to) : db.all(def.sql);
    let totals = null;
    if (def.sum) {
      totals = {};
      for (const k of def.sum) totals[k] = r2(rows.reduce((s, x) => s + (Number(x[k]) || 0), 0));
    }
    return { id: ctx.params.id, title: def.title, from: def.dates ? from : null, to: def.dates ? to : null, columns: def.columns, rows, totals };
  });
};
