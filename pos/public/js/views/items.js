// Inventory: item list, item form, departments, adjustments, price tags.
'use strict';

Views.items = {
  title: 'Item List', perm: 'inventory',
  depts: [], vendors: [],
  async loadLookups() {
    [Views.items.depts, Views.items.vendors] = await Promise.all([API.get('/departments'), App.can('purchasing') || App.can('inventory') ? API.get('/vendors') : []]);
  },
  async render(win) {
    await Views.items.loadLookups();
    const canCost = App.can('inventory.cost');
    win.el.innerHTML = `<div class="list-view"><div class="filters">
      <input class="q" placeholder="Search item #, UPC, ALU, name, size, vendor code…" style="width:300px">
      <label>Department <select class="dept"><option value="">All</option>${Views.items.depts.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label>
      <label>Vendor <select class="vendor"><option value="">All</option>${Views.items.vendors.map((v) => `<option value="${v.id}">${esc(v.company)}</option>`).join('')}</select></label>
      <label>Show <select class="status"><option value="">Active</option><option value="inactive">Inactive</option><option value="all">All</option></select></label>
      <label><input type="checkbox" class="low"> Low stock only</label>
      <button class="btn primary new">New Item</button></div><div class="g"></div><div class="list-foot"></div></div>`;
    const cols = [{ key: 'item_no', label: 'Item #', type: 'number', width: 65 }, { key: 'name', label: 'Item Name' }, { key: 'description', label: 'Description' }, { key: 'size', label: 'Size', width: 70 },
      { key: 'department', label: 'Department' }, { key: 'vendor', label: 'Vendor' }, { key: 'upc', label: 'UPC' }, { key: 'alu', label: 'ALU', width: 80 },
      { key: 'qty', label: 'On Hand', type: 'number', width: 70 }, ...(canCost ? [{ key: 'cost', label: 'Avg Cost', type: 'money', width: 80 }] : []),
      { key: 'price', label: 'Price', type: 'money', width: 80 }, { key: 'price2', label: App.levelName(2), type: 'money', width: 80 }, { key: 'taxable', label: 'Tax', type: 'bool', width: 35 }];
    const grid = UI.grid($('.g', win.el), { columns: cols, multi: true, onOpen: async (r) => { if (await Views.items.edit(r.id)) load(); },
      rowClass: (r) => (r.item_type === 'inventory' && r.reorder_point != null && r.qty <= r.reorder_point ? 'low' : '') + (r.qty < 0 ? ' neg' : '') });
    const load = debounce(async () => {
      const rows = await API.get('/items' + API.qs({ q: $('.q', win.el).value, dept: $('.dept', win.el).value, vendor: $('.vendor', win.el).value, status: $('.status', win.el).value, low: $('.low', win.el).checked ? 1 : '' }));
      grid.setRows(rows);
      $('.list-foot', win.el).textContent = `${rows.length} items · ${num(rows.reduce((a, r) => a + (r.item_type === 'inventory' ? r.qty : 0), 0))} units${canCost ? ' · cost value ' + money(rows.reduce((a, r) => a + (r.item_type === 'inventory' && r.qty > 0 ? r.qty * (r.cost || 0) : 0), 0)) : ''} · tick boxes to work on several items`;
    }, 200);
    $$('.q,.dept,.vendor,.status,.low', win.el).forEach((x) => { x.oninput = load; x.onchange = load; });
    $('.new', win.el).onclick = async () => { if (await Views.items.edit(null)) load(); };
    win.setSide([
      { label: 'New Item', action: async () => { if (await Views.items.edit(null)) load(); }, perm: 'inventory.edit' },
      { label: 'Edit Item', action: async () => { const r = grid.current(); if (r && await Views.items.edit(r.id)) load(); } },
      { label: 'Item History', action: () => { const r = grid.current(); if (r) Views.items.history(r); } },
      { label: 'Adjust Quantity', action: () => Views.items.adjust('qty', grid.selected()).then(load), perm: 'inventory.adjust' },
      { label: 'Change Prices…', action: () => Views.items.bulk(grid.selected()).then(load), perm: 'inventory.edit' },
      { label: 'Print Price Tags', action: () => Views.labels.open(grid.selected()) },
      { label: 'Add to Purchase Order', action: () => Views.purchasing.editPO(null, { items: grid.selected() }), perm: 'purchasing' },
      { label: 'Export to Excel', action: () => API.download('/export/items') },
    ]);
    win.onActivate = load;
    load();
    setTimeout(() => $('.q', win.el).focus(), 50);
  },

  async edit(id, preset) {
    if (!Views.items.depts.length) await Views.items.loadLookups();
    const it = id ? await API.get('/items/' + id) : Object.assign({ item_type: 'inventory', taxable: 1, active: 1, qty: 0 }, preset || {});
    const canCost = App.can('inventory.cost');
    const fields = [
      { type: 'section', label: 'Basic information' },
      { key: 'item_no', label: 'Item #', readonly: !!id, hint: id ? '' : 'Leave blank for next number' }, { key: 'name', label: 'Item name', required: true },
      { key: 'description', label: 'Description', wide: true }, { key: 'attribute', label: 'Attribute (color/style)' }, { key: 'size', label: 'Size' }, { key: 'unit', label: 'Unit (ea, sq ft, box…)' },
      { key: 'item_type', label: 'Item type', type: 'select', options: [{ value: 'inventory', label: 'Inventory (track quantity)' }, { value: 'non_inventory', label: 'Non-inventory' }, { value: 'service', label: 'Service / labor' }] },
      { key: 'department_id', label: 'Department', type: 'select', options: [{ value: '', label: '(none)' }, ...Views.items.depts.map((d) => ({ value: d.id, label: d.name }))] },
      { key: 'taxable', label: 'Tax', type: 'checkbox', text: 'Taxable' },
      { type: 'section', label: 'Lookup codes' },
      { key: 'upc', label: 'UPC / barcode', hint: 'Scan the barcode into this box' }, { key: 'alu', label: 'ALU (alternate lookup)' },
      { type: 'section', label: 'Pricing' },
      ...(canCost ? [{ key: 'cost', label: 'Average cost', type: 'money' }] : []),
      { key: 'price', label: `Price 1 – ${App.levelName(1)}`, type: 'money', required: true }, { key: 'price2', label: `Price 2 – ${App.levelName(2)}`, type: 'money' },
      { key: 'price3', label: `Price 3 – ${App.levelName(3)}`, type: 'money' }, { key: 'price4', label: `Price 4 – ${App.levelName(4)}`, type: 'money' }, { key: 'msrp', label: 'MSRP', type: 'money' },
      { type: 'section', label: 'Stock & ordering' },
      { key: 'qty', label: 'Quantity on hand', type: 'number', readonly: !!id && !App.can('inventory.adjust'), hint: id ? 'Changing this records an adjustment' : '' },
      { key: 'reorder_point', label: 'Reorder point', type: 'number', hint: 'Reminder when stock falls to this' }, { key: 'order_up_to', label: 'Order up to', type: 'number' },
      { key: 'vendor_id', label: 'Vendor', type: 'select', options: [{ value: '', label: '(none)' }, ...Views.items.vendors.map((v) => ({ value: v.id, label: v.company }))] },
      { key: 'vendor_code', label: 'Vendor part #' }, { key: 'location', label: 'Bin / location' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true }, { key: 'active', label: 'Status', type: 'checkbox', text: 'Active (inactive items can\'t be sold)' },
    ];
    const extra = id ? `<div class="callout small">On customer orders: ${num(it.on_customer_order)} · On purchase orders: ${num(it.on_order)} · Sold last 12 months: ${num(it.sales.qty)} (${money(it.sales.amount)})${canCost && it.cost && it.price ? ` · Margin ${Math.round((1 - it.cost / it.price) * 1000) / 10}%` : ''}</div>` : '';
    return UI.form(id ? `Item #${it.item_no} — ${it.name}` : 'New Item', fields, it, {
      width: 800, intro: extra,
      extraButtons: id ? [{ label: 'History', action: () => { Views.items.history(it); return false; } }, { label: 'Print Tag', action: () => { Views.labels.open([it]); return false; } }] : [],
      onOpen: (body) => {
        // Suggest price from department margin when cost is typed on a new item.
        const cost = $('[name=cost]', body); const price = $('[name=price]', body); const dept = $('[name=department_id]', body);
        if (cost && !id) cost.addEventListener('change', () => {
          const d = Views.items.depts.find((x) => x.id === +dept.value);
          if (d && d.default_margin && !price.value) price.value = (parseFloat(cost.value) / (1 - d.default_margin / 100)).toFixed(2);
        });
      },
      save: async (v) => {
        for (const k of ['department_id', 'vendor_id']) v[k] = v[k] ? +v[k] : null;
        if (id) delete v.item_no;
        if (id && v.qty !== it.qty && App.can('inventory.adjust')) { const reason = await UI.prompt('Reason for the quantity change', 'Count correction'); if (reason === null) return false; v.qty_reason = reason; }
        return id ? API.put('/items/' + id, v) : API.post('/items', v);
      },
    });
  },

  async history(it) {
    const rows = await API.get(`/items/${it.id}/history`);
    const body = el('<div><div class="g"></div></div>');
    const p = UI.dialog({ title: `History — #${it.item_no} ${it.name}`, width: 900, body });
    UI.grid($('.g', body), { height: 420, columns: [{ key: 'ts', label: 'Date', type: 'datetime' }, { key: 'kind', label: 'Type' }, { key: 'ref', label: 'Reference' }, { key: 'qty_change', label: 'Change', type: 'number' },
      { key: 'qty_after', label: 'On Hand After', type: 'number' }, { key: 'employee', label: 'By' }, { key: 'notes', label: 'Notes' }] }).setRows(rows);
    return p;
  },

  async bulk(items) {
    if (!items.length) throw new Error('Tick the items to change first.');
    const v = await UI.form(`Change ${items.length} item(s)`, [
      { key: 'field', label: 'Field', type: 'select', options: [{ value: 'price', label: 'Price 1 (regular)' }, { value: 'price2', label: 'Price 2' }, { value: 'price3', label: 'Price 3' }, { value: 'price4', label: 'Price 4' },
        ...(App.can('inventory.cost') ? [{ value: 'cost', label: 'Average cost' }] : []), { value: 'department_id', label: 'Department' }, { value: 'vendor_id', label: 'Vendor' }, { value: 'taxable', label: 'Taxable (1/0)' },
        { value: 'reorder_point', label: 'Reorder point' }, { value: 'order_up_to', label: 'Order up to' }, { value: 'active', label: 'Active (1/0)' }, { value: 'location', label: 'Location' }] },
      { key: 'mode', label: 'How', type: 'select', options: [{ value: 'set', label: 'Set to value' }, { value: 'pct', label: 'Change by percent (e.g. 5 or -10)' }, { value: 'add', label: 'Add amount (e.g. 1.50)' }, { value: 'markup', label: 'Cost plus markup %' }] },
      { key: 'value', label: 'Value', required: true, hint: 'For department/vendor, use "Set" and the ID shown in the Department/Vendor lists' },
    ], { field: 'price', mode: 'pct' }, { ok: 'Apply' });
    if (!v) return;
    const r = await API.post('/items/bulk', { ids: items.map((i) => i.id), field: v.field, mode: v.mode, value: v.value });
    UI.toast(`${r.updated} items updated`);
  },

  // Quantity/cost adjustments and physical counts.
  async adjust(kind, preset) {
    const lines = (preset || []).map((i) => ({ item: i, new_qty: i.qty, new_cost: i.cost }));
    const body = el(`<div><div class="adj-top">${UI.formHTML([{ key: 'reason', label: 'Reason', type: 'select', options: kind === 'count' ? ['Physical count'] : ['Count correction', 'Damaged', 'Breakage', 'Theft / shrink', 'Used in store', 'Returned to stock', 'Cost correction', 'Other'] }, { key: 'memo', label: 'Memo' }], {})}</div>
      <div class="scan-wrap"><input class="scan" placeholder="Scan or type item to add"><button class="mini find">🔍</button></div>
      <table class="simple edit"><thead><tr><th>Item #</th><th>Item</th><th>On Hand</th><th>New Qty</th><th>Change</th>${App.can('inventory.cost') && kind !== 'count' ? '<th>New Cost</th>' : ''}<th></th></tr></thead><tbody></tbody></table></div>`);
    const draw = () => {
      $('tbody', body).innerHTML = lines.map((l, i) => `<tr data-i="${i}"><td>${l.item.item_no}</td><td>${esc(l.item.name)}</td><td>${num(l.item.qty)}</td>
        <td><input type="number" step="any" class="nq" value="${l.new_qty ?? ''}"></td><td>${num((l.new_qty ?? l.item.qty) - l.item.qty)}</td>
        ${App.can('inventory.cost') && kind !== 'count' ? `<td><input type="number" step="0.01" class="nc" value="${l.new_cost ?? ''}"></td>` : ''}<td><b class="del">✕</b></td></tr>`).join('');
    };
    const add = async (code) => {
      let it = code ? await API.get('/items/lookup/' + encodeURIComponent(code)) : null;
      if (!it) it = await UI.pick('item', code);
      if (!it) return;
      const ex = lines.find((l) => l.item.id === it.id);
      if (ex) { if (kind === 'count') ex.new_qty = (parseFloat(ex.new_qty) || 0) + 1; } else lines.push({ item: it, new_qty: kind === 'count' ? 1 : it.qty, new_cost: it.cost });
      draw();
      const last = $$('.nq', body).pop(); if (last) last.focus();
    };
    body.addEventListener('change', (e) => {
      const tr = e.target.closest('tr'); if (!tr) return; const l = lines[+tr.dataset.i];
      if (e.target.classList.contains('nq')) l.new_qty = e.target.value === '' ? null : parseFloat(e.target.value);
      if (e.target.classList.contains('nc')) l.new_cost = e.target.value === '' ? null : parseFloat(e.target.value);
      draw();
    });
    body.addEventListener('click', (e) => { if (e.target.classList.contains('del')) { lines.splice(+e.target.closest('tr').dataset.i, 1); draw(); } });
    $('.scan', body).addEventListener('keydown', async (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const v = e.target.value; e.target.value = ''; await add(v.trim()); } });
    $('.find', body).onclick = () => add('');
    $('.scan', body).closest('.scan-wrap').classList.add('no-enter');
    draw();
    return UI.dialog({
      title: kind === 'count' ? 'Physical Inventory Count' : 'Inventory Adjustment', width: 860, body,
      onOpen: () => setTimeout(() => $('.scan', body).focus(), 50),
      buttons: [{ label: 'Cancel', value: null }, { label: 'Save Adjustment', primary: true, action: async () => {
        if (!lines.length) throw new Error('Add at least one item.');
        const h = UI.readForm(body, [{ key: 'reason' }, { key: 'memo' }]);
        const r = await API.post('/adjustments', { kind, reason: h.reason, memo: h.memo, lines: lines.map((l) => ({ item_id: l.item.id, new_qty: l.new_qty, new_cost: l.new_cost })) });
        UI.toast(`Adjustment #${r.adj_no} saved`);
        return r;
      } }],
    });
  },
};

Views.adjustments = {
  title: 'Adjustment History', perm: 'inventory',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="g"></div></div>';
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'adj_no', label: 'Adj #', type: 'number' }, { key: 'ts', label: 'Date', type: 'datetime' }, { key: 'kind', label: 'Type' }, { key: 'reason', label: 'Reason' }, { key: 'memo', label: 'Memo' }, { key: 'lines', label: 'Items', type: 'number' }, { key: 'employee', label: 'By' }],
      onOpen: async (r) => {
        const a = await API.get('/adjustments/' + r.id);
        UI.dialog({ title: `Adjustment #${a.adj_no}`, width: 760, body: `<table class="simple"><thead><tr><th>Item #</th><th>Item</th><th>Old Qty</th><th>New Qty</th><th>Old Cost</th><th>New Cost</th></tr></thead><tbody>${a.lines.map((l) => `<tr><td>${l.item_no}</td><td>${esc(l.name)}</td><td>${num(l.old_qty)}</td><td>${num(l.new_qty)}</td><td>${money(l.old_cost)}</td><td>${money(l.new_cost)}</td></tr>`).join('')}</tbody></table>` });
      } });
    const load = async () => grid.setRows(await API.get('/adjustments'));
    win.setSide([{ label: 'New Adjustment', action: () => Views.items.adjust('qty').then(load), perm: 'inventory.adjust' }, { label: 'Physical Count', action: () => Views.items.adjust('count').then(load), perm: 'inventory.adjust' }]);
    win.onActivate = load; load();
  },
};

Views.departments = {
  title: 'Department List', perm: 'inventory',
  async render(win) {
    win.el.innerHTML = '<div class="list-view"><div class="g"></div></div>';
    const fields = [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name', required: true }, { key: 'default_margin', label: 'Target margin %', type: 'number', hint: 'Used to suggest prices for new items' }, { key: 'notes', label: 'Notes' }];
    const grid = UI.grid($('.g', win.el), { columns: [{ key: 'id', label: 'ID', type: 'number', width: 40 }, { key: 'code', label: 'Code' }, { key: 'name', label: 'Department' }, { key: 'default_margin', label: 'Margin %', type: 'number' }, { key: 'items', label: 'Items', type: 'number' }],
      onOpen: (r) => editDept(r) });
    const load = async () => grid.setRows(await API.get('/departments'));
    const editDept = async (r) => { if (r && await UI.form('Edit Department', fields, r, { save: (v) => API.put('/departments/' + r.id, v) })) load(); };
    win.setSide([
      { label: 'New Department', perm: 'inventory.edit', action: async () => { if (await UI.form('New Department', fields, {}, { save: (v) => API.post('/departments', v) })) load(); } },
      { label: 'Edit Department', perm: 'inventory.edit', action: () => editDept(grid.current()) },
      { label: 'Delete Department', perm: 'inventory.edit', action: async () => { const r = grid.current(); if (r && await UI.confirm(`Delete ${r.name}?`)) { await API.del('/departments/' + r.id); load(); } } },
      { label: 'Show Items', action: () => { const r = grid.current(); if (r) { const w = WM.open('items'); setTimeout(() => { const s = $('.dept', w.el); if (s) { s.value = r.id; s.dispatchEvent(new Event('change')); } }, 300); } } },
    ]);
    win.onActivate = load; load();
  },
};

// Price tags & barcode labels
Views.labels = {
  async open(items) {
    const list = (items || []).map((i) => ({ ...i, copies: 1 }));
    const body = el(`<div>${UI.formHTML([{ key: 'format', label: 'Label type', type: 'select', options: [{ value: 'avery5160', label: 'Sheet labels — Avery 5160 / 30 per page (1" x 2-5/8")' }, { value: 'thermal', label: 'Thermal label printer — 2.25" x 1.25"' }, { value: 'shelf', label: 'Shelf tag — 3.5" x 1.5" (on letter paper)' }] }], { format: localStorage.getItem('pos.labelFormat') || 'avery5160' })}
      <div class="scan-wrap no-enter"><input class="scan" placeholder="Scan or type item to add"><button class="mini find">🔍</button></div>
      <table class="simple edit"><thead><tr><th>Item #</th><th>Item</th><th>Price</th><th>Copies</th><th></th></tr></thead><tbody></tbody></table></div>`);
    const draw = () => { $('tbody', body).innerHTML = list.map((l, i) => `<tr data-i="${i}"><td>${l.item_no}</td><td>${esc(l.name)}</td><td>${money(l.price)}</td><td><input type="number" class="cp" min="0" value="${l.copies}" style="width:60px"></td><td><b class="del">✕</b></td></tr>`).join(''); };
    const add = async (code) => { let it = code ? await API.get('/items/lookup/' + encodeURIComponent(code)) : null; if (!it) it = await UI.pick('item', code); if (it) { list.push({ ...it, copies: 1 }); draw(); } };
    body.addEventListener('change', (e) => { if (e.target.classList.contains('cp')) list[+e.target.closest('tr').dataset.i].copies = parseInt(e.target.value, 10) || 0; });
    body.addEventListener('click', (e) => { if (e.target.classList.contains('del')) { list.splice(+e.target.closest('tr').dataset.i, 1); draw(); } });
    $('.scan', body).addEventListener('keydown', async (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const v = e.target.value; e.target.value = ''; await add(v.trim()); } });
    $('.find', body).onclick = () => add('');
    draw();
    await UI.dialog({ title: 'Print Price Tags & Labels', width: 720, body, buttons: [{ label: 'Close', value: null }, { label: 'Preview & Print', primary: true, action: () => {
      const fmt = $('[name=format]', body).value; localStorage.setItem('pos.labelFormat', fmt);
      const all = list.flatMap((l) => Array(l.copies).fill(l));
      if (!all.length) throw new Error('Add items to print.');
      Printer.preview(Prints.labels(all, fmt), { title: 'Labels' });
      return false;
    } }] });
  },
};
