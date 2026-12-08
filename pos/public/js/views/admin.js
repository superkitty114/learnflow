// Preferences, data import/export, backups, system info.
'use strict';

Views.preferences = {
  title: 'Preferences', perm: 'settings',
  async render(win) {
    const s = await API.get('/settings');
    const levels = s.price_level_names || [];
    const sections = {
      company: { title: 'Company', fields: [{ key: 'company_name', label: 'Business name', required: true }, { key: 'company_street', label: 'Street' }, { key: 'company_city', label: 'City' }, { key: 'company_state', label: 'State' },
        { key: 'company_zip', label: 'ZIP' }, { key: 'company_phone', label: 'Phone' }, { key: 'company_email', label: 'Email' }, { key: 'company_website', label: 'Website' }] },
      tax: { title: 'Sales Tax', fields: [{ key: 'tax_name', label: 'Tax name on receipts' }, { key: 'tax_rate', label: 'Tax rate %', type: 'number', hint: 'Philadelphia: 8%. Other PA counties: 6%.' }, { key: 'tax_shipping', label: 'Delivery charges', type: 'checkbox', text: 'Charge tax on delivery' }] },
      receipts: { title: 'Receipts & Documents', fields: [{ key: 'receipt_format', label: 'Receipt printer', type: 'select', options: [{ value: '80mm', label: 'Thermal receipt printer (80mm / 3")' }, { value: 'letter', label: 'Regular printer (full page invoice)' }] },
        { key: 'receipt_footer', label: 'Receipt footer', type: 'textarea' }, { key: 'return_policy', label: 'Return policy', type: 'textarea' }, { key: 'quote_terms', label: 'Quote / order terms', type: 'textarea' }] },
      pricing: { title: 'Pricing & Discounts', fields: [{ key: 'lvl1', label: 'Price level 1 name' }, { key: 'lvl2', label: 'Price level 2 name' }, { key: 'lvl3', label: 'Price level 3 name' }, { key: 'lvl4', label: 'Price level 4 name' },
        { key: 'cashier_max_discount', label: 'Max discount % without manager', type: 'number' }, { key: 'allow_negative_stock', label: 'Stock', type: 'checkbox', text: 'Allow selling items with no stock on hand' }] },
      payments: { title: 'Payments & Drawer', fields: [{ key: 'card_types', label: 'Card types (one per line)', type: 'textarea' }, { key: 'default_opening_float', label: 'Opening cash float', type: 'money' }, { key: 'layaway_min_deposit_pct', label: 'Layaway minimum deposit %', type: 'number' }] },
      rewards: { title: 'Rewards', fields: [{ key: 'rewards_enabled', label: 'Rewards program', type: 'checkbox', text: 'Turn on' }, { key: 'points_per_dollar', label: 'Points per $1', type: 'number' }, { key: 'reward_points_needed', label: 'Points needed for a reward', type: 'number' }, { key: 'reward_value', label: 'Reward value $', type: 'money' }] },
      numbers: { title: 'Numbering & Backups', fields: [{ key: 'next_receipt_no', label: 'Next receipt #', type: 'number', hint: 'Set higher to continue from QuickBooks POS numbering' }, { key: 'next_item_no', label: 'Next item #', type: 'number' }, { key: 'backup_keep', label: 'Backups to keep', type: 'number' }] },
    };
    const values = { ...s, lvl1: levels[0], lvl2: levels[1], lvl3: levels[2], lvl4: levels[3], card_types: (s.card_types || []).join('\n'), rewards_enabled: s.rewards_enabled === '1' ? 1 : 0, tax_shipping: s.tax_shipping === '1' ? 1 : 0, allow_negative_stock: s.allow_negative_stock === '1' ? 1 : 0 };
    win.el.innerHTML = `<div class="prefs"><div class="pref-nav">${Object.entries(sections).map(([k, v], i) => `<div data-k="${k}" class="${i ? '' : 'on'}">${v.title}</div>`).join('')}<div data-k="pickup">Pickup Locations</div></div><div class="pref-body"></div></div>`;
    const body = $('.pref-body', win.el);
    const show = (k) => {
      $$('.pref-nav div', win.el).forEach((d) => d.classList.toggle('on', d.dataset.k === k));
      if (k === 'pickup') return showPickup();
      const sec = sections[k];
      body.innerHTML = `<h2>${sec.title}</h2>${UI.formHTML(sec.fields, values)}<div class="action-row"><button class="btn green save">Save</button></div>`;
      $('.save', body).onclick = async () => {
        try {
          const v = UI.readForm(body, sec.fields);
          Object.assign(values, v);
          const out = { ...v };
          if (k === 'pricing') { out.price_level_names = [v.lvl1, v.lvl2, v.lvl3, v.lvl4].map((x, i) => x || `Price ${i + 1}`); ['lvl1', 'lvl2', 'lvl3', 'lvl4'].forEach((x) => delete out[x]); }
          if (k === 'payments') out.card_types = String(v.card_types || '').split('\n').map((x) => x.trim()).filter(Boolean);
          for (const b of ['rewards_enabled', 'tax_shipping', 'allow_negative_stock']) if (out[b] !== undefined) out[b] = out[b] ? '1' : '0';
          await API.put('/settings', out);
          await refreshSettings();
          UI.toast('Saved');
        } catch (e) { UI.error(e.message); }
      };
    };
    const showPickup = () => {
      const locs = JSON.parse(JSON.stringify(App.settings.pickup_locations || []));
      const draw = () => {
        body.innerHTML = `<h2>Pickup Locations</h2><p class="small">These print on pick tickets with directions — e.g. your main counter and each warehouse. Put each direction step on its own line.</p>
          ${locs.map((l, i) => `<div class="loc" data-i="${i}">${UI.formHTML([{ key: 'name' + i, label: 'Name' }, { key: 'address' + i, label: 'Address' }, { key: 'directions' + i, label: 'Directions (one step per line)', type: 'textarea', rows: 4 }], { ['name' + i]: l.name, ['address' + i]: l.address, ['directions' + i]: l.directions })}<button class="btn rm" data-i="${i}">Remove</button></div>`).join('')}
          <div class="action-row"><button class="btn add">+ Add Location</button><button class="btn green save">Save</button></div>`;
        const read = () => locs.forEach((l, i) => { l.name = $(`[name=name${i}]`, body).value; l.address = $(`[name=address${i}]`, body).value; l.directions = $(`[name=directions${i}]`, body).value; });
        $('.add', body).onclick = () => { read(); locs.push({ name: 'New location', address: '', directions: '' }); draw(); };
        $$('.rm', body).forEach((b) => { b.onclick = () => { read(); locs.splice(+b.dataset.i, 1); draw(); }; });
        $('.save', body).onclick = async () => { read(); await API.put('/settings', { pickup_locations: locs.filter((l) => l.name) }); await refreshSettings(); UI.toast('Saved'); };
      };
      draw();
    };
    $$('.pref-nav div', win.el).forEach((d) => { d.onclick = () => show(d.dataset.k); });
    show('company');
  },
};

Views.importer = {
  title: 'Import Data', perm: 'import',
  exportMenu() {
    return UI.dialog({ title: 'Export Lists', body: '<p class="msg">Download a list as a CSV file that opens in Excel.</p>', buttons: [
      { label: 'Items', action: () => { API.download('/export/items'); return false; } }, { label: 'Customers', action: () => { API.download('/export/customers'); return false; } },
      { label: 'Vendors', action: () => { API.download('/export/vendors'); return false; } }, { label: 'Departments', action: () => { API.download('/export/departments'); return false; } }, { label: 'Close', primary: true }] });
  },
  async render(win) {
    win.el.innerHTML = `<div class="doc-view importer">
      <h2>Import from QuickBooks POS, Excel or CSV</h2>
      <ol class="steps"><li>In QuickBooks POS, open the list (Item List, Customer List or Vendor List), and export it to Excel. In Excel you can keep it as <b>.xlsx</b> or save as <b>CSV</b>.</li>
      <li>Click <b>Choose File</b> below. Columns are matched automatically — check the matches, then click <b>Import</b>.</li>
      <li>Import <b>Vendors</b> and <b>Departments</b> first if you have them, then <b>Items</b>, then <b>Customers</b>. Re-importing updates records instead of duplicating them.</li></ol>
      <div class="imp-pick"><button class="btn primary choose">📂 Choose File…</button><span class="fname muted">No file chosen</span></div>
      <div class="imp-map"></div></div>`;
    $('.choose', win.el).onclick = async () => {
      const f = await chooseFile('.csv,.txt,.xlsx,.tsv');
      if (!f) return;
      $('.fname', win.el).textContent = `${f.name} — reading…`;
      try {
        const parsed = await API.post('/import/parse', { filename: f.name, data: await readFileBase64(f) });
        $('.fname', win.el).textContent = `${f.name} — ${parsed.rows.length} rows, ${parsed.headers.length} columns`;
        Views.importer.mapping(win, parsed);
      } catch (e) { $('.fname', win.el).textContent = f.name; UI.error(e.message); }
    };
  },
  mapping(win, parsed) {
    const box = $('.imp-map', win.el);
    let type = parsed.type;
    const draw = () => {
      const map = parsed.mappings[type];
      const fields = parsed.fields[type];
      box.innerHTML = `<div class="filters"><label>This file contains <select class="type">${Object.keys(parsed.fields).map((t) => `<option value="${t}" ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label><input type="checkbox" class="upd" checked> Update records that already exist</label></div>
        <table class="simple map"><thead><tr><th>Field here</th><th>Column in your file</th><th>First rows</th></tr></thead><tbody>
        ${fields.map((f) => `<tr><td>${esc(f.label)}</td><td><select data-f="${f.key}"><option value="">— skip —</option>${parsed.headers.map((h, i) => `<option value="${i}" ${map[f.key] === i ? 'selected' : ''}>${esc(h || `(column ${i + 1})`)}</option>`).join('')}</select></td>
          <td class="sample">${map[f.key] !== undefined ? parsed.rows.slice(0, 3).map((r) => esc(r[map[f.key]] ?? '')).join(' · ') : ''}</td></tr>`).join('')}</tbody></table>
        <div class="action-row"><button class="btn green go">Import ${parsed.rows.length} rows</button></div><div class="imp-result"></div>`;
      $('.type', box).onchange = (e) => { type = e.target.value; draw(); };
      $$('select[data-f]', box).forEach((sel) => { sel.onchange = () => { if (sel.value === '') delete map[sel.dataset.f]; else map[sel.dataset.f] = +sel.value; draw(); }; });
      $('.go', box).onclick = async () => {
        const btn = $('.go', box); btn.disabled = true; btn.textContent = 'Importing…';
        try {
          const r = await API.post('/import/run', { type, mapping: map, rows: parsed.rows, update_existing: $('.upd', box).checked });
          $('.imp-result', box).innerHTML = `<div class="callout good">Done: <b>${r.added}</b> added, <b>${r.updated}</b> updated, <b>${r.skipped}</b> skipped.</div>${r.errors.length ? `<div class="callout bad">${r.errors.map(esc).join('<br>')}</div>` : ''}`;
          Notes.load();
        } catch (e) { UI.error(e.message); }
        btn.disabled = false; btn.textContent = `Import ${parsed.rows.length} rows`;
      };
    };
    draw();
  },
};

Views.backups = {
  title: 'Backup & Restore', perm: 'settings',
  async render(win) {
    const load = async () => {
      const b = await API.get('/backups');
      win.el.innerHTML = `<div class="doc-view"><h2>Backup & Restore</h2>
        <p>Your data file: <code>${esc(b.file)}</code><br>Automatic backups (daily, and after every End of Day) are kept in <code>${esc(b.dir)}</code>.</p>
        <div class="action-row left"><button class="btn primary now">Back Up Now</button><button class="btn dl">⬇ Download a Backup Copy (for USB / cloud)</button><button class="btn up">⬆ Restore from a File…</button></div>
        <h3>Backups on the server</h3><div class="g"></div></div>`;
      const grid = UI.grid($('.g', win.el), { columns: [{ key: 'name', label: 'File' }, { key: 'ts', label: 'Saved', type: 'datetime' }, { key: 'size', label: 'Size', render: (r) => `${Math.round(r.size / 1024)} KB` }] });
      grid.setRows(b.list);
      $('.now', win.el).onclick = async () => { await API.post('/backups'); UI.toast('Backup saved'); load(); };
      $('.dl', win.el).onclick = () => API.download('/backups/download');
      $('.up', win.el).onclick = async () => {
        const f = await chooseFile('.db'); if (!f) return;
        if (!(await UI.confirm(`Replace ALL current data with "${f.name}"? A safety backup of the current data is made first. Every register will need to log in again.`, 'Restore', 'Restore'))) return;
        await API.post('/backups/restore', { data: await readFileBase64(f) });
        await UI.alert('Restore complete. Please log in again.'); logout();
      };
      win.setSide([{ label: 'Restore Selected Backup', action: async () => {
        const r = grid.current(); if (!r) return;
        if (!(await UI.confirm(`Restore "${r.name}"? Everything after that backup will be replaced. A safety backup is made first.`, 'Restore', 'Restore'))) return;
        await API.post('/backups/restore', { name: r.name });
        await UI.alert('Restore complete. Please log in again.'); logout();
      } }]);
    };
    await load();
  },
};

Views.system = {
  title: 'System Information', perm: 'settings',
  async render(win) {
    const s = await API.get('/system');
    win.el.innerHTML = `<div class="doc-view"><h2>System Information</h2>
      <table class="simple"><tr><td>Server computer</td><td>${esc(s.hostname)}</td></tr><tr><td>Address for other registers</td><td>${s.addresses.map((a) => `<code>http://${esc(a)}:${esc(s.port)}</code>`).join('<br>')}</td></tr>
      <tr><td>Data file</td><td><code>${esc(s.data_file)}</code></td></tr><tr><td>This register</td><td>${esc(API.ws)}</td></tr><tr><td>Server running for</td><td>${Math.round(s.uptime / 60)} minutes</td></tr><tr><td>Runtime</td><td>Node ${esc(s.node)}</td></tr></table>
      <h3>Registers active in the last day</h3><table class="simple"><tr><th>Register</th><th>User</th><th>Last activity</th></tr>${s.sessions.map((x) => `<tr><td>${esc(x.workstation)}</td><td>${esc(x.first_name)} ${esc(x.last_name || '')}</td><td>${fmtDateTime(x.last_seen)}</td></tr>`).join('')}</table></div>`;
  },
};
