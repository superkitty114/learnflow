// Browser test: setup → login → sale → hold → reports. Run: node --no-warnings test/ui.test.js [screenshotDir]
'use strict';
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-ui-'));
process.env.POS_DATA_DIR = dir; process.env.POS_PORT = '8656';
const shots = process.argv[2];
const { server } = require('../server/server');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.dismiss());
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  await page.goto('http://127.0.0.1:8656/');
  await page.fill('[name=company_name]', 'Test Supply Co');
  await page.fill('[name=owner_first]', 'Pat'); await page.fill('[name=owner_login]', 'pat'); await page.fill('[name=owner_pin]', '1234');
  await page.check('[name=sample_data]');
  await page.click('#su-go');
  await page.waitForSelector('.home');
  await page.waitForTimeout(500);
  // close help window
  await shot('01-home');
  // Make a sale
  await page.keyboard.press('F2');
  await page.waitForSelector('.window.active .scan');
  await page.fill('.window.active .scan', '1004'); await page.press('.window.active .scan', 'Enter');
  await page.waitForTimeout(300);
  await page.fill('.window.active .scan', '3*1008'); await page.press('.window.active .scan', 'Enter');
  await page.waitForTimeout(300);
  await page.fill('.window.active .cust-in', 'Contractor'); await page.press('.window.active .cust-in', 'Enter');
  await page.waitForSelector('.picker .grid tbody tr');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await shot('02-sale');
  const rows = await page.$$eval('.window.active .sale-grid tbody tr', (r) => r.length);
  if (rows !== 2) throw new Error('expected 2 lines, got ' + rows);
  // Pay: part account, rest cash
  await page.click('.window.active .tbtn-pay[data-t=Account]');
  await page.waitForSelector('.modal [name=amount]');
  await page.fill('.modal [name=amount]', '50'); await page.click('.modal .btn.primary');
  await page.waitForTimeout(300);
  await page.click('.window.active .tbtn-pay[data-t=Cash]');
  await page.waitForSelector('.modal [name=tendered]');
  await page.fill('.modal [name=tendered]', '500'); await page.click('.modal .btn.primary');
  await page.waitForTimeout(300);
  await shot('03-tendered');
  await page.click('.window.active .save');
  await page.waitForSelector('.change-big');
  await shot('04-saved');
  await page.click('.modal .btn.primary');
  // Sales history
  await page.click('.side-btn:has-text("Recall Held Receipt")');
  await page.waitForTimeout(300);
  await page.click('#tb-home'); await page.waitForTimeout(300);
  await page.click('.nav-ico[data-go=history]'); await page.waitForSelector('.window.active .grid tbody tr');
  await shot('05-history');
  await page.dblclick('.window.active .grid tbody tr');
  await page.waitForSelector('.receipt-view'); await shot('06-receipt'); await page.keyboard.press('Escape');
  // Item list
  await page.keyboard.press('F3'); await page.waitForSelector('.window.active .grid tbody tr'); await page.waitForTimeout(300); await shot('07-items');
  await page.dblclick('.window.active .grid tbody tr'); await page.waitForSelector('.modal [name=name]'); await shot('08-item-edit'); await page.keyboard.press('Escape');
  // Customers
  await page.keyboard.press('F4'); await page.waitForSelector('.window.active .grid tbody tr'); await page.waitForTimeout(200);
  await page.dblclick('.window.active .grid tbody tr:nth-child(2)'); await page.waitForSelector('.detail'); await page.waitForTimeout(300); await shot('09-customer');
  // Quote
  await page.click('.side-btn:has-text("New Quote")'); await page.waitForSelector('.window.active .le-scan');
  await page.fill('.window.active .le-scan', '1017'); await page.press('.window.active .le-scan', 'Enter'); await page.waitForTimeout(300);
  await page.click('.window.active .save'); await page.waitForTimeout(800); await shot('10-quote');
  // EOD
  for (const v of ['eod', 'reports', 'preferences', 'importer', 'backups', 'employees', 'timeclock', 'pos', 'vouchers', 'vendors', 'departments', 'orders', 'held', 'rewards', 'giftcards', 'adjustments', 'help', 'system']) {
    await page.evaluate((x) => WM.open(x), v); await page.waitForTimeout(250);
    if (v === 'eod' || v === 'reports') await shot('11-' + v);
  }
  await page.evaluate(() => Views.reports.run('sales_summary')); await page.waitForTimeout(400); await shot('12-report');
  await page.evaluate(() => Views.purchasing.editPO(null)); await page.waitForTimeout(300);
  await page.evaluate(() => Views.purchasing.editVoucher(null)); await page.waitForTimeout(300);
  await page.evaluate(() => { Views.labels.open([]); }); await page.waitForTimeout(300); await page.keyboard.press('Escape');
  await page.evaluate(() => { Views.items.adjust('count'); }); await page.waitForTimeout(300); await page.keyboard.press('Escape');
  // Print previews render without errors
  await page.evaluate(async () => { const r = await API.get('/receipts/by-no/1'); document.body.insertAdjacentHTML('beforeend', '<div id="pv">' + Prints.receipt(r) + Prints.invoice(r) + Prints.pickTicket(r) + Prints.labels([{ name: 'x', price: 1, upc: '123' }], 'avery5160') + '</div>'); });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close(); server.close(); process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('UI TEST FAILED:', e.message); process.exit(1); });
