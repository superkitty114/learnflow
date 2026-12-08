// Employees, time clock, End of Day, drawer events.
'use strict';

Views.employees = {
  title: 'Employee List', perm: 'employees.view',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="callout small">Roles: <b>Owner</b> = everything · <b>Manager</b> = everything except preferences/employees · <b>Sales Clerk</b> = sales, returns with receipt, customers · <b>Stock</b> = inventory & receiving.</div><div class="g"></div></div>';
    const roleOpts = Object.entries(App.roles).map(([value, label]) => ({ value, label }));
    const fields = (isNew) => [{ key: 'first_name', label: 'First name', required: true }, { key: 'last_name', label: 'Last name' }, { key: 'login', label: 'Login name', required: true },
      { key: 'pin', label: isNew ? 'PIN (4+ digits)' : 'New PIN (blank = keep)', type: 'password', required: isNew }, { key: 'role', label: 'Role', type: 'select', options: roleOpts },
      { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'hourly_rate', label: 'Hourly rate', type: 'money' }, { key: 'commission_pct', label: 'Commission %', type: 'number' },
      { key: 'notes', label: 'Notes', type: 'textarea' }, ...(isNew ? [] : [{ key: 'active', label: 'Status', type: 'checkbox', text: 'Active (can log in)' }])];
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'number', label: '#', type: 'number', width: 40 }, { key: 'first_name', label: 'First' }, { key: 'last_name', label: 'Last' }, { key: 'login', label: 'Login' },
      { key: 'role', label: 'Role', render: (r) => esc(App.roles[r.role] || r.role) }, { key: 'phone', label: 'Phone' }, { key: 'hourly_rate', label: 'Rate', type: 'money' }, { key: 'commission_pct', label: 'Comm %', type: 'number' },
      { key: 'clocked_in', label: 'Clocked In', type: 'datetime' }, { key: 'active', label: 'Active', type: 'bool' }],
    onOpen: (r) => edit(r), rowClass: (r) => (r.active ? '' : 'voided') });
    const load = async () => grid.setRows(await API.get('/employees'));
    const edit = async (r) => {
      if (!App.can('employees.manage')) return;
      if (await UI.form(r ? `Employee — ${r.first_name}` : 'New Employee', fields(!r), r || { role: 'cashier', active: 1 }, { save: (v) => { if (!v.pin) delete v.pin; return r ? API.put('/employees/' + r.id, v) : API.post('/employees', v); } })) load();
    };
    win.setSide([{ label: 'New Employee', action: () => edit(null), perm: 'employees.manage' }, { label: 'Edit Employee', action: () => grid.current() && edit(grid.current()), perm: 'employees.manage' },
      { label: 'Time Clock History', action: () => WM.open('timeclock') }, { label: 'Clock In / Out', action: () => clockInOut() }]);
    win.onActivate = load; load();
  },
};

Views.timeclock = {
  title: 'Time Clock History',
  async render(win) {
    const canEdit = App.can('timeclock.edit');
    const emps = canEdit ? await API.get('/employees') : [];
    win.el.innerHTML = `<div class="list-view"><div class="filters"><label>From <input type="date" class="from" value="${daysAgo(13)}"></label><label>To <input type="date" class="to" value="${today()}"></label>
      ${canEdit ? `<label>Employee <select class="emp"><option value="">All</option>${emps.map((e) => `<option value="${e.id}">${esc(e.first_name)} ${esc(e.last_name || '')}</option>`).join('')}</select></label>` : ''}
      <button class="btn primary go">Show</button></div><div class="g"></div><div class="list-foot"></div></div>`;
    const fields = [{ key: 'employee_id', label: 'Employee', type: 'select', options: emps.map((e) => ({ value: e.id, label: e.first_name + ' ' + (e.last_name || '') })) }, { key: 'clock_in', label: 'Clock in', type: 'datetime', required: true }, { key: 'clock_out', label: 'Clock out', type: 'datetime' }, { key: 'notes', label: 'Notes' }];
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'first_name', label: 'Employee', render: (r) => esc(`${r.first_name} ${r.last_name || ''}`) }, { key: 'clock_in', label: 'In', type: 'datetime' }, { key: 'clock_out', label: 'Out', type: 'datetime', render: (r) => (r.clock_out ? fmtDateTime(r.clock_out) : '<b>on the clock</b>') },
      { key: 'hours', label: 'Hours', type: 'number' }, { key: 'notes', label: 'Notes' }],
    onOpen: async (r) => { if (canEdit && await UI.form('Edit Time Entry', fields.slice(1), r, { save: (v) => API.put('/timeclock/' + r.id, v), extraButtons: [{ label: 'Delete', danger: true, action: async () => { await API.del('/timeclock/' + r.id); return true; } }] })) load(); } });
    const load = async () => {
      const rows = await API.get('/timeclock' + API.qs({ from: $('.from', win.el).value, to: $('.to', win.el).value, employee_id: $('.emp', win.el) ? $('.emp', win.el).value : '' }));
      grid.setRows(rows); $('.list-foot', win.el).textContent = `${rows.length} shifts · ${num(rows.reduce((a, r) => a + (r.hours || 0), 0))} hours`;
    };
    $('.go', win.el).onclick = load;
    win.setSide([{ label: 'Clock In / Out', action: async () => { await clockInOut(); load(); } }, ...(canEdit ? [{ label: 'Add Missed Punch', action: async () => { if (await UI.form('Add Time Entry', fields, {}, { save: (v) => API.post('/timeclock', v) })) load(); } }, { label: 'Payroll Hours Report', action: () => Views.reports.run('timeclock') }] : [])]);
    win.onActivate = load; load();
  },
};

Views.eod = {
  title: 'End of Day', perm: 'eod',
  async drawer(kind) {
    const titles = { payout: 'Pay Out from Drawer', payin: 'Pay In to Drawer', no_sale: 'No Sale — Open Drawer' };
    const v = await UI.form(titles[kind], kind === 'no_sale' ? [{ key: 'reason', label: 'Reason' }] : [{ key: 'amount', label: 'Amount', type: 'money', required: true }, { key: 'reason', label: kind === 'payout' ? 'Paid to / for' : 'Reason', required: true }], {}, { ok: 'Save' });
    if (!v) return;
    await API.post('/drawer', { kind, ...v });
    if (kind !== 'no_sale') Printer.print(`<div class="r-head"><div class="r-co">${esc(App.settings.company_name)}</div><div class="r-title">${titles[kind].toUpperCase()}</div><div>${fmtDateTime(new Date().toISOString())} · ${esc(API.ws)}</div></div><div class="r-tot"><div class="big"><span>Amount</span><span>${money(v.amount)}</span></div></div><div>${esc(v.reason)}</div><div class="r-sign">Signature: ____________________</div>`, { receipt: true });
    UI.toast('Saved');
  },
  async render(win) {
    const draw = async () => {
      const wsList = await API.get('/eod/workstations');
      const s = await API.get('/eod/current' + API.qs({ ws: win.ws || API.ws }));
      win.ws = s.workstation;
      const denoms = [[100, '$100'], [50, '$50'], [20, '$20'], [10, '$10'], [5, '$5'], [1, '$1'], [0.25, 'Quarters'], [0.1, 'Dimes'], [0.05, 'Nickels'], [0.01, 'Pennies']];
      const tender = (t) => (s.tenders.find((x) => x.tender === t) || { amount: 0, count: 0 });
      win.el.innerHTML = `<div class="eod">
        <div class="filters"><label>Register <select class="ws">${[...new Set([API.ws, ...wsList, s.workstation])].map((w) => `<option ${w === s.workstation ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
          <span>Since ${s.since ? fmtDateTime(s.since) : 'the first sale'} · ${s.range.count || 0} receipts ${s.range.count ? `(#${s.range.first_no}–#${s.range.last_no})` : ''}</span></div>
        <div class="eod-cols">
          <div class="eod-box"><h3>1. Count the cash drawer</h3><table class="simple denom">${denoms.map(([v, l]) => `<tr><td>${l}</td><td><input type="number" min="0" class="dn" data-v="${v}" style="width:80px"></td><td class="dt" data-v="${v}"></td></tr>`).join('')}
            <tr><td><b>Counted cash</b></td><td colspan="2"><input type="number" step="0.01" class="cash-total" style="width:120px"></td></tr></table></div>
          <div class="eod-box"><h3>2. Other payments</h3><table class="simple">
            <tr><th></th><th>System</th><th>Counted / batch total</th></tr>
            <tr><td>Checks (${tender('Check').count})</td><td>${money(tender('Check').amount)}</td><td><input type="number" step="0.01" class="c-check" value="${tender('Check').amount}"></td></tr>
            <tr><td>Credit (${tender('Credit').count})</td><td>${money(tender('Credit').amount)}</td><td><input type="number" step="0.01" class="c-credit" value="${tender('Credit').amount}"></td></tr>
            <tr><td>Debit (${tender('Debit').count})</td><td>${money(tender('Debit').amount)}</td><td><input type="number" step="0.01" class="c-debit" value="${tender('Debit').amount}"></td></tr>
            ${s.tenders.filter((t) => !['Cash', 'Check', 'Credit', 'Debit'].includes(t.tender)).map((t) => `<tr><td>${esc(t.tender)} (${t.count})</td><td>${money(t.amount)}</td><td class="muted">no count needed</td></tr>`).join('')}
            </table>
            ${s.cards.length ? `<div class="small">Cards: ${s.cards.map((c) => `${esc(c.card_type)} ${money(c.amount)}`).join(' · ')}</div>` : ''}
            <p class="small">Compare credit/debit to your card terminal's batch report.</p></div>
          <div class="eod-box"><h3>3. Drawer summary</h3><table class="simple">
            <tr><td>Opening float</td><td><input type="number" step="0.01" class="float" value="${s.opening_float}" style="width:90px"></td></tr>
            <tr><td>Cash taken in</td><td>${money(s.cash_sales)}</td></tr><tr><td>Paid in</td><td>${money(s.payins)}</td></tr><tr><td>Paid out</td><td>-${money(s.payouts)}</td></tr>
            <tr><td><b>Expected cash</b></td><td><b class="exp">${money(s.expected_cash)}</b></td></tr><tr><td><b>Over / short</b></td><td><b class="os">—</b></td></tr>
            <tr><td>Bank deposit</td><td><input type="number" step="0.01" class="deposit" style="width:90px"></td></tr><tr><td>Leave in drawer</td><td class="leave"></td></tr></table>
            <textarea class="notes" placeholder="Notes" rows="2" style="width:100%"></textarea>
            <div class="eod-btns"><button class="btn xprint">Print X Report (no close)</button><button class="btn green close-day">Close Day (Z-Out)</button></div></div>
        </div>
        <div class="eod-cols"><div class="eod-box"><h3>Sales by type</h3><table class="simple">${s.kinds.map((k) => `<tr><td>${esc(k.kind)} (${k.count})</td><td>${money(k.total)}</td></tr>`).join('') || '<tr><td>No sales yet</td></tr>'}
          <tr><td>Tax collected</td><td>${money(s.kinds.reduce((a, k) => a + (k.tax || 0), 0))}</td></tr><tr><td>Discounts given</td><td>${money(s.kinds.reduce((a, k) => a + (k.discounts || 0), 0))}</td></tr><tr><td>Reversed receipts</td><td>${s.voids}</td></tr></table></div>
          <div class="eod-box"><h3>By department</h3><table class="simple">${s.departments.map((d) => `<tr><td>${esc(d.department)}</td><td>${money(d.amount)}</td></tr>`).join('')}</table></div>
          <div class="eod-box"><h3>Drawer activity</h3><table class="simple">${s.events.map((e) => `<tr><td>${fmtDateTime(e.ts)}</td><td>${esc(e.kind)}</td><td>${money(e.amount)}</td><td>${esc(e.reason || '')}</td></tr>`).join('') || '<tr><td>None</td></tr>'}</table></div></div>
      </div>`;
      const E = (q) => $(q, win.el);
      const recalc = () => {
        let tot = 0;
        $$('.dn', win.el).forEach((i) => { const v = (parseFloat(i.value) || 0) * parseFloat(i.dataset.v); tot += v; $(`.dt[data-v="${i.dataset.v}"]`, win.el).textContent = v ? money(v) : ''; });
        if ($$('.dn', win.el).some((i) => i.value !== '')) E('.cash-total').value = tot.toFixed(2);
        const exp = Calc.r2((parseFloat(E('.float').value) || 0) + s.cash_sales + s.payins - s.payouts);
        E('.exp').textContent = money(exp);
        const counted = E('.cash-total').value === '' ? null : parseFloat(E('.cash-total').value);
        const other = ['check', 'credit', 'debit'].reduce((a, k) => a + (parseFloat(E('.c-' + k).value) || 0) - tender(k[0].toUpperCase() + k.slice(1)).amount, 0);
        if (counted !== null) {
          const os = Calc.r2(counted - exp + other);
          E('.os').textContent = money(os); E('.os').className = 'os ' + (Math.abs(os) < 0.01 ? 'good' : 'bad');
          if (!E('.deposit').dataset.touched) E('.deposit').value = Math.max(0, counted - (parseFloat(E('.float').value) || 0)).toFixed(2);
          E('.leave').textContent = money(counted - (parseFloat(E('.deposit').value) || 0));
        }
      };
      win.el.addEventListener('input', (e) => { if (e.target.classList.contains('deposit')) e.target.dataset.touched = 1; recalc(); });
      E('.ws').onchange = () => { win.ws = E('.ws').value; draw(); };
      const counted = () => ({ Cash: E('.cash-total').value, Check: E('.c-check').value, Credit: E('.c-credit').value, Debit: E('.c-debit').value });
      E('.xprint').onclick = () => Printer.print(Prints.eod({ workstation: s.workstation, ts: new Date().toISOString(), summary: { ...s, opening_float: parseFloat(E('.float').value) || 0 }, counted: counted() }), { receipt: true, title: 'X Report' });
      E('.close-day').onclick = async () => {
        if (E('.cash-total').value === '') return UI.error('Count the cash drawer first (enter the counted cash total).');
        if (!(await UI.confirm(`Close the day for ${s.workstation}? All receipts so far will be locked into this End of Day.`, 'Close Day', 'Close Day'))) return;
        const r = await API.post('/eod', { workstation: s.workstation, opening_float: E('.float').value, counted: counted(), deposit: E('.deposit').value, notes: E('.notes').value });
        Printer.print(Prints.eod(r), { receipt: true, title: 'Z Report' });
        await UI.alert(`Day closed for ${s.workstation}. Over/short: ${money(r.over_short)}. A backup was saved.`);
        draw();
      };
      recalc();
    };
    win.setSide([{ label: 'Pay Out', action: () => Views.eod.drawer('payout').then(() => win.onActivate()) }, { label: 'Pay In', action: () => Views.eod.drawer('payin').then(() => win.onActivate()) },
      { label: 'No Sale', action: () => Views.eod.drawer('no_sale') }, { label: 'End of Day History', action: () => Views.reports.run('eod_history'), perm: 'reports' }]);
    win.onActivate = () => draw().catch((e) => UI.error(e.message));
    await draw();
  },
};
