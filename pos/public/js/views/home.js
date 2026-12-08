// Home: Navigator with workflow icons + today's numbers.
'use strict';

Views.home = {
  title: 'Home',
  sideButtons() {
    return [
      { label: 'Make a Sale', key: 'F2', action: () => Views.sale.newSale(), perm: 'sales' },
      { label: 'End Of Day', action: () => WM.open('eod'), perm: 'eod' },
      { label: 'Sales History', action: () => WM.open('history'), perm: 'sales' },
      { label: 'Held Receipts', action: () => WM.open('held'), perm: 'sales' },
      { label: 'Accept Return', action: () => Views.sale.newSale({ returnMode: true }), perm: 'sales' },
      { label: 'Clock In / Out', action: () => clockInOut() },
    ];
  },
  async render(win) {
    const ico = (id, icon, label, perm, badge) => `<div class="nav-ico ${perm && !App.can(perm) ? 'disabled' : ''}" data-go="${id}"><div class="ic">${icon}${badge ? `<span class="badge">${badge}</span>` : ''}</div><div>${label}</div></div>`;
    const draw = (d) => {
      d = d || {};
      win.el.innerHTML = `<div class="home">
        <div class="home-head"><h2>Navigator</h2><div class="kpis">
          <div class="kpi"><span>Today's sales</span><b>${money(d.today ? d.today.total : 0)}</b><small>${d.today ? d.today.receipts : 0} receipts</small></div>
          <div class="kpi"><span>Last 7 days</span><b>${money(d.week || 0)}</b></div>
          <div class="kpi"><span>This month</span><b>${money(d.month || 0)}</b></div>
          <div class="kpi"><span>Open accounts (A/R)</span><b>${money(d.ar || 0)}</b></div>
        </div></div>
        <div class="nav-panels">
          <div class="nav-main">
            <div class="nav-band"><div class="band-label">Point of Sale</div><div class="nav-grid">
              ${ico('orders', '📋', 'Customer Orders', 'sales', d.openOrders)}<div class="arrow">→</div>${ico('sale', '🛒', 'Make a Sale', 'sales')}<div class="arrow">→</div>${ico('history', '🧾', 'Sales History', 'sales')}<div class="arrow"></div>${ico('customers', '👥', 'Customer List', 'customers')}
              ${ico('quotes', '📝', 'Quotes', 'sales', d.openQuotes)}<div class="arrow"></div>${ico('held', '⏸', 'Held Receipts', 'sales', d.held)}<div class="arrow"></div>${ico('eod', '🏁', 'End of Day', 'eod')}<div class="arrow"></div>${ico('rewards', '⭐', 'Reward Manager', 'customers')}
            </div></div>
            <div class="nav-band"><div class="band-label">Purchasing</div><div class="nav-grid">
              ${ico('newpo', '📦', 'Purchase Orders', 'purchasing', d.openPOs)}<div class="arrow">→</div>${ico('receive', '🚚', 'Receiving Vouchers', 'purchasing')}<div class="arrow">→</div>${ico('vouchers', '📥', 'Receiving History', 'purchasing', d.heldVouchers)}<div class="arrow"></div>${ico('items', '🏷', 'Item List', 'inventory')}
              ${ico('pos', '🗂', 'PO List', 'purchasing')}<div class="arrow"></div>${ico('adjust', '⚖', 'Adjust Inventory', 'inventory.adjust')}<div class="arrow"></div>${ico('vendors', '🏭', 'Vendor List', 'purchasing')}<div class="arrow"></div>${ico('departments', '🗃', 'Department List', 'inventory')}
            </div></div>
            <div class="nav-band"><div class="band-label">Employees</div><div class="nav-grid">
              ${ico('clock', '⏰', 'Clock In/Out')}<div class="arrow"></div>${ico('timeclock', '🕒', 'Time Clock History')}<div class="arrow"></div>${ico('employees', '🧑‍💼', 'Employee List', 'employees.view')}<div class="arrow"></div>${ico('labels', '🏷', 'Print Price Tags', 'inventory')}
            </div></div>
          </div>
          <div class="nav-ops"><div class="band-label">Operations</div>
            ${ico('reports', '📊', 'Reports', 'reports')}${ico('importer', '📂', 'Import Data', 'import')}${ico('backups', '💾', 'Backup', 'settings')}
            ${ico('preferences', '⚙', 'Preferences', 'settings')}${ico('giftcards', '🎁', 'Gift Cards', 'giftcards')}${ico('help', '❓', 'Help')}
          </div>
        </div>
        <div class="home-foot">${d.clockedIn && d.clockedIn.length ? `<b>On the clock:</b> ${d.clockedIn.map((c) => `${esc(c.first_name)} (since ${fmtDateTime(c.clock_in)})`).join(', ')}` : 'Nobody is clocked in.'}
          ${d.dueOrders ? ` · <b class="warn">${d.dueOrders} customer order(s) due</b>` : ''}</div>
      </div>`;
      $$('.nav-ico', win.el).forEach((n) => {
        if (n.classList.contains('disabled')) return;
        n.onclick = () => {
          const g = n.dataset.go;
          const map = {
            sale: () => Views.sale.newSale(), orders: () => WM.open('orders', { kind: 'orders' }, 'orders'), quotes: () => WM.open('orders', { kind: 'quote' }, 'quotes'),
            newpo: () => WM.open('pos'), receive: () => Views.purchasing.editVoucher(null), adjust: () => Views.items.adjust('qty'), clock: () => clockInOut(),
            labels: () => Views.labels.open([]),
          };
          (map[g] || (() => WM.open(g)))();
        };
      });
    };
    draw();
    const load = async () => { try { draw(await API.get('/dashboard')); } catch (_) { /* ignore */ } };
    win.onActivate = load;
    load();
  },
};

Views.help = {
  title: 'Help',
  render(win, args) {
    win.el.innerHTML = `<div class="doc-view">
      ${args.topic === 'welcome' ? '<div class="callout"><b>Setup is done.</b> Next steps: 1) File → Preferences to check tax, receipt text and pickup locations; 2) File → Import Data to bring in your items and customers from QuickBooks POS; 3) Employees → Employee List to add your staff.</div>' : ''}
      <h2>Getting started</h2>
      <ol><li><b>Make a sale</b> (F2): scan a barcode or type an item #, UPC, or part of the name and press Enter. Type <code>5*</code> before a code to add 5.</li>
      <li><b>Customer</b> (F5): type a name or phone in "Enter customer name or phone" and press Enter. Their price level, tax exemption and discount apply automatically.</li>
      <li><b>Payment</b>: click Cash, Credit, Debit, Check, Gift or Account. You can split payments. Card payments are run on your card terminal, then recorded here.</li>
      <li><b>Save &amp; Print</b> (F12) prints the receipt. If a pickup location is chosen, a pick ticket with directions prints too.</li>
      <li><b>Put on Hold</b> parks a sale; recall it later from Held Receipts on any register.</li>
      <li><b>Returns</b>: Accept Return → type the original receipt #, choose items. No-receipt returns need a manager.</li>
      <li><b>Quotes &amp; customer orders</b>: build a sale then "Save as Quote" / "Save as Customer Order" / "Save as Layaway". Take deposits from the order screen; when the customer picks up, click "Ring Up / Complete".</li>
      <li><b>End of Day</b> on each register: count the drawer, print the Z-out. A backup is saved automatically.</li></ol>
      <h2>Keyboard shortcuts</h2>
      <table class="simple"><tr><td>F2</td><td>Make a sale</td></tr><tr><td>F3</td><td>Item list / find item</td></tr><tr><td>F4</td><td>Customer list</td></tr><tr><td>F5</td><td>Choose customer (in a sale)</td></tr><tr><td>F6</td><td>Give discount</td></tr><tr><td>F8 / F9</td><td>Cash / Credit payment</td></tr><tr><td>F12</td><td>Save &amp; Print</td></tr><tr><td>Esc</td><td>Close a dialog</td></tr></table>
      <h2 id="import">Moving from QuickBooks Desktop POS</h2>
      <p>QuickBooks POS keeps its data in a locked company file that other programs cannot open, so you move your lists over by exporting them to Excel first:</p>
      <ol><li>In QuickBooks POS, open the <b>Item List</b> (Inventory → Item List). Show all items (set the filter to include all), then right-click the list or use <b>File → Print / Export → Excel</b> (some versions call it "Export to Excel" in the list's toolbar). Save the file.</li>
      <li>Repeat for the <b>Customer List</b> (include columns like phone, address, price level and account balance) and the <b>Vendor List</b>.</li>
      <li>Here, go to <b>File → Import Data</b>, pick the file, check that the columns are matched (they are matched automatically), and click Import. You can re-import any time — existing items/customers are updated, not duplicated.</li>
      <li>Customer account balances come over as an "opening balance" entry so statements are correct.</li>
      <li>Keep your old QuickBooks POS computer for looking up old receipts; new sales history starts here.</li></ol>
      <h2>Several registers</h2>
      <p>The server computer runs <b>Start POS Server</b>. On every other register, open the "Store POS" shortcut (or Chrome/Edge) at the address shown in the server window, for example <code>http://192.168.1.20:8642</code>. All registers share the same items, customers and receipts instantly. Give each register its own name (File → Set This Register's Name) so End of Day is per drawer.</p>
      <h2>Backups</h2><p>A backup is made automatically every day and after every End of Day, in the <code>data\\backups</code> folder. Use File → Back Up Data → Download to copy one to a USB stick or cloud drive regularly.</p>
    </div>`;
    if (args.topic === 'import') setTimeout(() => { const t = $('#import', win.el); if (t) t.scrollIntoView(); }, 50);
  },
};
