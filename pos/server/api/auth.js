'use strict';
const crypto = require('node:crypto');
const { HttpError, ROLE_PERMS, ROLE_NAMES, can, hashPin, checkPin } = require('../router');

module.exports = function (r, db) {
  r.get('/status', { public: true }, () => ({
    setup_complete: db.setting('setup_complete') === '1',
    company_name: db.setting('company_name'),
    employees: db.all('SELECT login, first_name, last_name FROM employees WHERE active=1 ORDER BY number'),
  }));

  // First run: company info + owner account.
  r.post('/setup', { public: true }, (ctx) => {
    if (db.setting('setup_complete') === '1') throw new HttpError(400, 'Setup has already been done.');
    const b = ctx.body;
    if (!b.owner_login || !b.owner_pin || String(b.owner_pin).length < 4) throw new HttpError(400, 'Owner login and a PIN of at least 4 digits are required.');
    db.tx(() => {
      for (const k of ['company_name', 'company_street', 'company_city', 'company_state', 'company_zip', 'company_phone', 'company_email', 'tax_rate']) {
        if (b[k] !== undefined && b[k] !== '') db.setSetting(k, b[k]);
      }
      db.insert('employees', {
        number: 1, first_name: b.owner_first || 'Owner', last_name: b.owner_last || '',
        login: b.owner_login, pin_hash: hashPin(b.owner_pin), role: 'owner',
      });
      db.setSetting('next_employee_no', 2);
      if (b.sample_data) require('../sample').load(db);
      db.setSetting('setup_complete', '1');
    });
    return { ok: true };
  });

  r.post('/login', { public: true }, (ctx) => {
    const { login, pin } = ctx.body;
    const emp = db.get('SELECT * FROM employees WHERE login=? AND active=1', login || '');
    if (!emp || !checkPin(pin || '', emp.pin_hash)) {
      db.run('INSERT INTO audit_log(workstation, action, details) VALUES(?,?,?)', ctx.workstation, 'login_failed', String(login || ''));
      throw new HttpError(401, 'Login name or PIN is incorrect.');
    }
    const token = crypto.randomBytes(24).toString('hex');
    db.run("INSERT INTO sessions(token, employee_id, workstation, last_seen) VALUES(?,?,?,datetime('now','localtime'))", token, emp.id, ctx.workstation);
    db.run("DELETE FROM sessions WHERE last_seen < datetime('now','localtime','-14 days')");
    db.run('INSERT INTO audit_log(employee_id, workstation, action) VALUES(?,?,?)', emp.id, ctx.workstation, 'login');
    return { token, user: publicUser(emp) };
  });

  r.post('/logout', (ctx) => { db.run('DELETE FROM sessions WHERE token=?', ctx.token); return { ok: true }; });

  r.get('/me', (ctx) => ({ user: publicUser(ctx.user), settings: publicSettings(db), roles: ROLE_NAMES }));

  // Check a manager override without doing anything else (used by the register before e.g. a price change).
  r.post('/override', (ctx) => {
    const { login, pin, perm } = ctx.body;
    const emp = db.get('SELECT * FROM employees WHERE login=? AND active=1', login || '');
    if (!emp || !checkPin(pin || '', emp.pin_hash)) throw new HttpError(403, 'Login or PIN is incorrect.');
    if (!can(emp.role, perm)) throw new HttpError(403, `${emp.first_name} does not have permission for this.`);
    return { ok: true, name: emp.first_name };
  });

  r.post('/change-pin', (ctx) => {
    const { old_pin, new_pin } = ctx.body;
    const emp = db.get('SELECT * FROM employees WHERE id=?', ctx.user.id);
    if (!checkPin(old_pin || '', emp.pin_hash)) throw new HttpError(400, 'Current PIN is incorrect.');
    if (!new_pin || String(new_pin).length < 4) throw new HttpError(400, 'New PIN must be at least 4 digits.');
    db.run('UPDATE employees SET pin_hash=? WHERE id=?', hashPin(new_pin), emp.id);
    ctx.audit('change_pin', '');
    return { ok: true };
  });

  function publicUser(e) {
    return {
      id: e.id, number: e.number, first_name: e.first_name, last_name: e.last_name, login: e.login, role: e.role,
      role_name: ROLE_NAMES[e.role] || e.role, perms: ROLE_PERMS[e.role] || [],
    };
  }
};

function publicSettings(db) {
  const s = db.settings();
  for (const k of ['price_level_names', 'pickup_locations', 'card_types']) {
    try { s[k] = JSON.parse(s[k]); } catch (_) { s[k] = []; }
  }
  return s;
}
module.exports.publicSettings = publicSettings;
