# Store POS

A point-of-sale system for your store, built to work the way QuickBooks Desktop POS does: the same
screens and workflow, with your data in a file you own. It runs on Windows, works without internet,
and lets several registers in the store share one set of data.

## What's included

| Area | Features |
|---|---|
| **Point of sale** | Sales receipt with barcode scanning, quantity shortcuts (`5*UPC`), customer lookup by name or phone, 4 price levels, line and receipt discounts, tax-exempt customers, split payments (Cash, Credit, Debit, Check, Gift card, House account, Reward points, Order deposits), change calculator, Put on Hold / Recall, Sell misc. item, Sell gift card, Ship/deliver, pickup locations |
| **Returns** | Return against the original receipt (limits qty to what was bought), no-receipt returns with manager approval, reversing (voiding) receipts that puts back stock, balances, gift cards and points |
| **Customer orders** | Special orders, layaways, work orders, **quotes/estimates**, deposits, deposit refunds, convert quote → order → sale |
| **Customers** | Customer list and history, items bought, house charge accounts with credit limits, payments on account, printed **statements with aging**, reward points, merge duplicates, pop-up alerts |
| **Inventory** | Item list (item #, UPC, ALU, size, attribute, unit, department, vendor, 4 prices, MSRP, average cost, reorder point), item history, quantity/cost adjustments, physical counts, bulk price changes, **barcode price tags** (Avery 5160 sheets, thermal labels, shelf tags) |
| **Purchasing** | Purchase orders, "add low-stock items" auto-reorder, receiving vouchers (from PO or direct), freight added into cost, held vouchers, returns to vendor, vendor list |
| **Employees** | Logins with PINs and roles (Owner / Manager / Sales Clerk / Stock), manager override on any restricted action, time clock, payroll hours, commissions |
| **End of Day** | Per-register Z-out with cash count by denomination, over/short, card batch check, paid-outs / paid-ins / no-sale, X report |
| **Reports** | 30 reports: sales by day/month/hour/item/department/associate/customer, tenders, sales tax, discounts & overrides, voids & returns, inventory value, reorder, slow movers, best sellers, receiving, A/R, open orders, gift card liability, time clock, activity log. All printable and exportable to Excel |
| **Printing** | 80 mm thermal receipts or full-page invoices, quotes, pick-up tickets **with warehouse directions**, delivery tickets, POs, statements |
| **Data** | Import from QuickBooks POS / Excel (.xlsx) / CSV with automatic column matching; export any list; automatic daily backups + after every End of Day; download/restore backups |
| **Extras** | Navigator home screen with today's numbers, Quick Find, shared sticky notes across all registers, inventory reminders, keyboard shortcuts (F2 sale, F3 items, F4 customers, F12 save & print) |

## Install (server computer: the main counter PC)

1. Download this folder to the computer, e.g. `C:\StorePOS`.
2. Double-click **`Install POS Server.bat`**. It downloads the Node.js runtime (one time, about 30 MB),
   creates desktop shortcuts, makes the server start automatically when the computer logs in,
   and asks Windows for permission to open the firewall port.
3. The POS opens. Fill in your business info and create your owner login and PIN.

Your data is saved in `C:\StorePOS\data\store.db`, and backups go to `C:\StorePOS\data\backups\`.

## Other registers

Copy `Set Up Register.bat` and the `scripts` folder to each extra computer and double-click
`Set Up Register.bat`. Enter the server's address, which the installer showed you (for example
`192.168.1.20`). It creates a **Store POS** desktop shortcut. Then use **File → Set This Register's Name**
(Register 2, Back Office, and so on) so End of Day is counted per cash drawer.

Tip: give the server PC a fixed IP address in your router so the address never changes.

## Moving your data from QuickBooks Desktop POS

QuickBooks POS stores data in a locked company file that other programs can't read, so move your
lists by exporting them:

1. In QuickBooks POS, open **Inventory → Item List**, show all items, and export the list to Excel.
   Include columns such as Item #, Item Name, Description, Department, Vendor, UPC, ALU, Size,
   Attribute, Avg Cost, Regular Price, Price 2–4, On-Hand Qty, Reorder Point and Tax Code.
2. Do the same for the **Customer List** (include phone, address, price level and account balance)
   and the **Vendor List**.
3. In Store POS, go to **File → Import Data**, choose each file, check the matched columns, and click Import.
   Import order: vendors and departments, then items, then customers. Running an import again updates
   existing records and never duplicates them.
4. Set **File → Preferences → Numbering → Next receipt #** to continue your old receipt numbers if you like.

## Card payments

Keep using your card terminal. Run the card there, then click Credit or Debit in the POS to record it
(card type and last 4 digits are optional). At End of Day, compare the totals to your terminal's batch report.

## Hardware

* **Barcode scanners**: any USB scanner that acts as a keyboard works in the "Scan or enter item" box.
* **Receipt printers**: set your thermal printer (for example an Epson TM-T20) as the browser's printer
  for receipts. To skip the print dialog, add `--kiosk-printing` to the "Store POS" shortcut.
* **Cash drawer**: plug it into the receipt printer and turn on "open drawer when printing" in the
  printer driver's settings.
* **Labels**: Avery 5160 sheets on any printer, or 2.25" × 1.25" thermal labels on a label printer.

## Running the tests (for developers)

```
node --no-warnings test/api.test.js   # backend: sales, returns, orders, purchasing, EOD, import
node --no-warnings test/ui.test.js    # browser click-through (needs Playwright)
```
