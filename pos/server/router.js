'use strict';
const crypto = require('node:crypto');

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

// What each role may do. Owners can do everything.
const ROLE_PERMS = {
  owner: ['*'],
  manager: ['sales', 'sales.discount', 'sales.price', 'sales.return', 'sales.void', 'sales.noreceipt_return',
    'customers', 'customers.edit', 'customers.account', 'inventory', 'inventory.edit', 'inventory.cost', 'inventory.adjust',
    'purchasing', 'reports', 'eod', 'drawer', 'employees.view', 'timeclock.edit', 'notes', 'giftcards', 'import'],
  cashier: ['sales', 'sales.return', 'customers', 'customers.edit', 'inventory', 'notes', 'eod', 'drawer', 'giftcards'],
  stock: ['inventory', 'inventory.edit', 'inventory.cost', 'inventory.adjust', 'purchasing', 'notes'],
};
const ROLE_NAMES = { owner: 'Owner', manager: 'Manager', cashier: 'Sales Clerk', stock: 'Stock / Receiving' };

function can(role, perm) {
  const list = ROLE_PERMS[role] || [];
  return list.includes('*') || list.includes(perm);
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return salt + ':' + h;
}
function checkPin(pin, stored) {
  if (!stored) return false;
  const [salt, h] = stored.split(':');
  const test = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(test, 'hex'));
}

class Router {
  constructor(db) { this.db = db; this.routes = []; }

  add(method, pattern, opts, handler) {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, opts, handler });
  }
  get(p, o, h) { this.add('GET', p, o, h); }
  post(p, o, h) { this.add('POST', p, o, h); }
  put(p, o, h) { this.add('PUT', p, o, h); }
  del(p, o, h) { this.add('DELETE', p, o, h); }

  async handle(req, url, body) {
    const pathname = url.pathname.replace(/^\/api/, '');
    for (const r of this.routes) {
      if (r.method !== req.method) continue;
      const m = pathname.match(r.re);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      const query = Object.fromEntries(url.searchParams.entries());
      const ctx = {
        params, query, body: body || {}, req,
        workstation: String(req.headers['x-workstation'] || query.ws || 'Register 1').slice(0, 60),
      };
      if (!r.opts.public) {
        const token = req.headers['x-token'] || query.token;
        const sess = token && this.db.get(
          `SELECT s.token, s.workstation, e.* FROM sessions s JOIN employees e ON e.id=s.employee_id
           WHERE s.token=? AND e.active=1`, token);
        if (!sess) throw new HttpError(401, 'Please log in.', 'auth');
        this.db.run("UPDATE sessions SET last_seen=datetime('now','localtime') WHERE token=?", token);
        delete sess.pin_hash;
        ctx.user = sess;
        ctx.token = token;
      }
      ctx.can = (perm) => ctx.user && can(ctx.user.role, perm);
      ctx.require = (perm) => requirePerm(this.db, ctx, perm);
      ctx.audit = (action, details) => this.db.run(
        'INSERT INTO audit_log(employee_id, workstation, action, details) VALUES(?,?,?,?)',
        ctx.user ? ctx.user.id : null, ctx.workstation, action, typeof details === 'string' ? details : JSON.stringify(details || ''));
      if (r.opts.perm) ctx.require(r.opts.perm);
      return r.handler(ctx);
    }
    throw new HttpError(404, 'Unknown request: ' + req.method + ' ' + pathname);
  }
}

// A cashier without a permission can get a manager to type their login + PIN on the
// same screen ("manager override"). The override is sent along with the request.
function requirePerm(db, ctx, perm) {
  if (ctx.user && can(ctx.user.role, perm)) return ctx.user;
  const ov = ctx.body && ctx.body._override;
  if (ov && ov.login && ov.pin) {
    const emp = db.get('SELECT * FROM employees WHERE login=? AND active=1', ov.login);
    if (emp && checkPin(ov.pin, emp.pin_hash) && can(emp.role, perm)) {
      ctx.overrideBy = emp.id;
      db.run('INSERT INTO audit_log(employee_id, workstation, action, details) VALUES(?,?,?,?)',
        emp.id, ctx.workstation, 'override', `${perm} approved for ${ctx.user ? ctx.user.login : '?'}`);
      return emp;
    }
    throw new HttpError(403, 'Override login or PIN is not valid for this action.', 'override');
  }
  throw new HttpError(403, `You need permission for "${perm}". Ask a manager to approve.`, 'override');
}

module.exports = { Router, HttpError, ROLE_PERMS, ROLE_NAMES, can, hashPin, checkPin };
