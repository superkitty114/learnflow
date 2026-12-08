// Report Center and report viewer (print / Excel export for every report).
'use strict';

Views.reports = {
  title: 'Report Center', perm: 'reports',
  run(id) { return WM.open('report', { id }, 'report:' + id); },
  async render(win) {
    const list = await API.get('/reports');
    const groups = {};
    for (const r of list) (groups[r.group] = groups[r.group] || []).push(r);
    win.el.innerHTML = `<div class="report-center">${Object.entries(groups).map(([g, rs]) => `<div class="rc-group"><h3>${esc(g)}</h3>${rs.map((r) => `<div class="rc-item" data-id="${r.id}">📄 ${esc(r.title)}</div>`).join('')}</div>`).join('')}
      <div class="rc-group"><h3>Export raw data</h3><div class="rc-item" data-x="receipts">⬇ All receipts (CSV)</div><div class="rc-item" data-x="receipt_lines">⬇ All receipt lines (CSV)</div><div class="rc-item" data-x="items">⬇ Item list (CSV)</div><div class="rc-item" data-x="customers">⬇ Customer list (CSV)</div></div></div>`;
    $$('.rc-item[data-id]', win.el).forEach((x) => { x.onclick = () => Views.reports.run(x.dataset.id); });
    $$('.rc-item[data-x]', win.el).forEach((x) => { x.onclick = async () => {
      if (['receipts', 'receipt_lines'].includes(x.dataset.x)) {
        const v = await UI.form('Export date range', [{ key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }], { from: daysAgo(30), to: today() }, { ok: 'Export' });
        if (v) API.download(`/export/${x.dataset.x}` + API.qs(v));
      } else API.download('/export/' + x.dataset.x);
    }; });
  },
};

Views.report = {
  title: 'Report',
  async render(win, args) {
    const presets = { Today: [today(), today()], Yesterday: [daysAgo(1), daysAgo(1)], 'Last 7 days': [daysAgo(6), today()], 'This month': [today().slice(0, 8) + '01', today()],
      'Last month': (() => { const d = new Date(); const s = new Date(d.getFullYear(), d.getMonth() - 1, 1); const e = new Date(d.getFullYear(), d.getMonth(), 0); return [s.toLocaleString('sv-SE').slice(0, 10), e.toLocaleString('sv-SE').slice(0, 10)]; })(),
      'This year': [today().slice(0, 4) + '-01-01', today()], 'Last 12 months': [daysAgo(365), today()] };
    let from = today(); let to = today(); let rep = null;
    const load = async () => {
      rep = await API.get(`/reports/${args.id}` + API.qs({ from, to }));
      win.setTitle(rep.title);
      win.el.innerHTML = `<div class="list-view"><div class="filters">${rep.from ? `<select class="preset">${Object.keys(presets).map((p) => `<option>${p}</option>`).join('')}<option value="custom">Custom…</option></select>
        <label>From <input type="date" class="from" value="${from}"></label><label>To <input type="date" class="to" value="${to}"></label><button class="btn primary go">Run</button>` : ''}
        <button class="btn print">🖨 Print</button><button class="btn csv">⬇ Excel (CSV)</button></div><div class="g"></div><div class="list-foot">${rep.rows.length} rows</div></div>`;
      const totals = rep.totals;
      UI.grid($('.g', win.el), {
        columns: rep.columns, onOpen: (r) => { if (r.receipt_no) API.get('/receipts/by-no/' + r.receipt_no).then((x) => Views.history.show(x.id)); else if (r.item_no) API.get('/items/lookup/' + r.item_no).then((x) => x && Views.items.edit(x.id)); },
        footer: totals ? () => `<tr>${rep.columns.map((c, i) => `<td class="${c.type || ''}">${i === 0 ? '<b>Total</b>' : totals[c.key] !== undefined ? `<b>${c.type === 'money' ? money(totals[c.key]) : num(totals[c.key])}</b>` : ''}</td>`).join('')}</tr>` : null,
      }).setRows(rep.rows);
      if (rep.from) {
        const ps = $('.preset', win.el);
        const match = Object.entries(presets).find(([, v]) => v[0] === from && v[1] === to);
        ps.value = match ? match[0] : 'custom';
        ps.onchange = () => { if (presets[ps.value]) { [from, to] = presets[ps.value]; load(); } };
        $('.go', win.el).onclick = () => { from = $('.from', win.el).value; to = $('.to', win.el).value; load(); };
      }
      $('.print', win.el).onclick = () => Printer.print(Views.report.html(rep), { title: rep.title });
      $('.csv', win.el).onclick = () => downloadCSV(`${args.id}-${from}-${to}.csv`, rep.columns, rep.rows);
    };
    const def = ['sales_by_month', 'sales_tax', 'tenders', 'sales_by_hour', 'best_sellers', 'sales_by_customer', 'sales_by_employee', 'timeclock'].includes(args.id) ? presets['This month'] : [today(), today()];
    [from, to] = def;
    win.onReopen = () => load();
    await load();
  },
  html(rep) {
    const fmt = (c, v) => (c.type === 'money' ? money(v) : c.type === 'number' ? num(v) : c.type === 'pct' ? (v == null ? '' : num(v) + '%') : c.type === 'date' ? fmtDate(v) : esc(v ?? ''));
    return `${Prints.header(rep.title, rep.from ? `<div>${fmtDate(rep.from)} – ${fmtDate(rep.to)}</div>` : `<div>As of ${fmtDate(today())}</div>`)}
      <table class="lines report"><thead><tr>${rep.columns.map((c) => `<th class="${['money', 'number', 'pct'].includes(c.type) ? 'r' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${rep.rows.map((r) => `<tr>${rep.columns.map((c) => `<td class="${['money', 'number', 'pct'].includes(c.type) ? 'r' : ''}">${fmt(c, r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody>
      ${rep.totals ? `<tfoot><tr>${rep.columns.map((c, i) => `<td class="r"><b>${i === 0 ? 'Total' : rep.totals[c.key] !== undefined ? fmt(c, rep.totals[c.key]) : ''}</b></td>`).join('')}</tr></tfoot>` : ''}</table>
      <div class="foot">Printed ${fmtDateTime(new Date().toISOString())} by ${esc(App.user.first_name)}</div>`;
  },
};
