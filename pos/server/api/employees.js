'use strict';
const { HttpError, hashPin, checkPin, ROLE_NAMES } = require('../router');
const { nowLocal } = require('../lib');

const FIELDS = ['first_name', 'last_name', 'login', 'role', 'phone', 'email', 'hourly_rate', 'commission_pct', 'active', 'notes'];

module.exports = function (r, db) {
  const pub = (e) => { if (e) delete e.pin_hash; return e; };

  r.get('/employees', (ctx) => {
    const rows = db.all(`SELECT e.*, (SELECT clock_in FROM time_clock WHERE employee_id=e.id AND clock_out IS NULL ORDER BY id DESC LIMIT 1) AS clocked_in
      FROM employees e ORDER BY e.active DESC, e.number`).map(pub);
    if (!ctx.can('employees.view')) return rows.filter((e) => e.active).map((e) => ({ id: e.id, number: e.number, first_name: e.first_name, last_name: e.last_name, login: e.login, clocked_in: e.clocked_in }));
    return rows;
  });

  r.post('/employees', { perm: 'employees.manage' }, (ctx) => {
    const b = ctx.body;
    if (!b.first_name || !b.login) throw new HttpError(400, 'First name and login name are required.');
    if (!b.pin || String(b.pin).length < 4) throw new HttpError(400, 'Set a PIN of at least 4 digits.');
    if (!ROLE_NAMES[b.role]) b.role = 'cashier';
    if (db.get('SELECT id FROM employees WHERE login=?', b.login)) throw new HttpError(400, 'That login name is taken.');
    const data = {}; for (const f of FIELDS) if (b[f] !== undefined) data[f] = b[f];
    data.number = db.nextNumber('next_employee_no', 'employees', 'number');
    data.pin_hash = hashPin(b.pin);
    const id = db.insert('employees', data);
    ctx.audit('employee_new', `${b.first_name} (${b.role})`);
    return pub(db.get('SELECT * FROM employees WHERE id=?', id));
  });

  r.put('/employees/:id', { perm: 'employees.manage' }, (ctx) => {
    const b = ctx.body;
    const e = db.get('SELECT * FROM employees WHERE id=?', ctx.params.id);
    if (!e) throw new HttpError(404, 'Employee not found');
    if (b.role && !ROLE_NAMES[b.role]) throw new HttpError(400, 'Unknown role');
    if (e.role === 'owner' && ((b.role && b.role !== 'owner') || b.active === 0 || b.active === false)) {
      const owners = db.val(`SELECT COUNT(*) FROM employees WHERE role='owner' AND active=1`);
      if (owners <= 1) throw new HttpError(400, 'There must be at least one active owner.');
    }
    if (b.login && db.get('SELECT id FROM employees WHERE login=? AND id<>?', b.login, e.id)) throw new HttpError(400, 'That login name is taken.');
    const data = {}; for (const f of FIELDS) if (b[f] !== undefined) data[f] = b[f];
    if (b.pin) { if (String(b.pin).length < 4) throw new HttpError(400, 'PIN must be at least 4 digits.'); data.pin_hash = hashPin(b.pin); }
    db.update('employees', e.id, data);
    if (data.active === 0 || data.active === false || data.pin_hash) db.run('DELETE FROM sessions WHERE employee_id=? AND token<>?', e.id, ctx.token);
    ctx.audit('employee_edit', `${e.first_name}${b.pin ? ' (PIN reset)' : ''}`);
    return pub(db.get('SELECT * FROM employees WHERE id=?', e.id));
  });

  // ---- Time clock. Clock in/out by login + PIN, so anyone can use any register. ----
  r.post('/timeclock/punch', { public: true }, (ctx) => {
    const { login, pin, notes } = ctx.body;
    const e = db.get('SELECT * FROM employees WHERE login=? AND active=1', login || '');
    if (!e || !checkPin(pin || '', e.pin_hash)) throw new HttpError(401, 'Login name or PIN is incorrect.');
    const open = db.get('SELECT * FROM time_clock WHERE employee_id=? AND clock_out IS NULL ORDER BY id DESC LIMIT 1', e.id);
    const now = nowLocal();
    if (open) {
      db.run('UPDATE time_clock SET clock_out=?, notes=COALESCE(?, notes) WHERE id=?', now, notes || null, open.id);
      const hrs = (new Date(now.replace(' ', 'T')) - new Date(open.clock_in.replace(' ', 'T'))) / 36e5;
      return { action: 'out', name: e.first_name, time: now, hours: Math.round(hrs * 100) / 100 };
    }
    db.insert('time_clock', { employee_id: e.id, clock_in: now, notes: notes || null });
    return { action: 'in', name: e.first_name, time: now };
  });

  r.get('/timeclock', (ctx) => {
    const { from, to, employee_id } = ctx.query;
    const mine = !ctx.can('timeclock.edit');
    return db.all(`SELECT t.*, e.first_name, e.last_name, e.hourly_rate,
        ROUND((julianday(COALESCE(t.clock_out, datetime('now','localtime'))) - julianday(t.clock_in)) * 24, 2) AS hours
      FROM time_clock t JOIN employees e ON e.id=t.employee_id
      WHERE date(t.clock_in) BETWEEN COALESCE(?,'0000') AND COALESCE(?,'9999') AND (? IS NULL OR t.employee_id=?)
      ORDER BY t.clock_in DESC LIMIT 3000`, from || null, to || null,
    mine ? ctx.user.id : (employee_id || null), mine ? ctx.user.id : (employee_id || null));
  });

  r.post('/timeclock', { perm: 'timeclock.edit' }, (ctx) => {
    const { employee_id, clock_in, clock_out, notes } = ctx.body;
    if (!employee_id || !clock_in) throw new HttpError(400, 'Employee and clock-in time are required.');
    const id = db.insert('time_clock', { employee_id, clock_in: clock_in.replace('T', ' '), clock_out: clock_out ? clock_out.replace('T', ' ') : null, notes, edited_by: ctx.user.id });
    ctx.audit('timeclock_add', `#${id}`);
    return { id };
  });
  r.put('/timeclock/:id', { perm: 'timeclock.edit' }, (ctx) => {
    const { clock_in, clock_out, notes } = ctx.body;
    db.run('UPDATE time_clock SET clock_in=?, clock_out=?, notes=?, edited_by=? WHERE id=?',
      clock_in.replace('T', ' '), clock_out ? clock_out.replace('T', ' ') : null, notes || null, ctx.user.id, ctx.params.id);
    ctx.audit('timeclock_edit', `#${ctx.params.id}`);
    return { ok: true };
  });
  r.del('/timeclock/:id', { perm: 'timeclock.edit' }, (ctx) => {
    db.run('DELETE FROM time_clock WHERE id=?', ctx.params.id);
    ctx.audit('timeclock_delete', `#${ctx.params.id}`);
    return { ok: true };
  });
};
