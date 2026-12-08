'use strict';
// Store POS server. Run this on ONE computer (the "server workstation").
// Every register in the store opens http://<that computer>:8642 to use the system.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DB } = require('./db');
const { Router, HttpError } = require('./router');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = process.env.POS_DATA_DIR || path.join(ROOT, 'data');
const PORT = parseInt(process.env.POS_PORT || '8642', 10);

const db = new DB(DATA_DIR);
const router = new Router(db);

for (const mod of ['auth', 'admin', 'items', 'customers', 'sales', 'orders', 'purchasing', 'employees', 'eod', 'reports', 'importer']) {
  require('./api/' + mod)(router, db);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
  try {
    const body = await readBody(req);
    const out = await router.handle(req, url, body);
    if (out && out.__file) {
      res.writeHead(200, {
        'Content-Type': out.type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${out.filename}"`,
      });
      return res.end(out.data);
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out === undefined ? { ok: true } : out));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(new Date().toLocaleString(), req.method, url.pathname, e);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message || 'Server error', code: e.code }));
  }
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.method === 'GET' || req.method === 'HEAD') return resolve(null);
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 200 * 1024 * 1024) { reject(new HttpError(413, 'Upload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new HttpError(400, 'Bad JSON')); }
    });
    req.on('error', reject);
  });
}

// Automatic backup once a day (on start and every hour check).
function dailyBackup() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (db.setting('last_auto_backup') !== today) {
      const f = db.backup('auto');
      db.setSetting('last_auto_backup', today);
      console.log('Automatic backup saved:', f);
    }
  } catch (e) { console.error('Backup failed:', e.message); }
}
dailyBackup();
setInterval(dailyBackup, 60 * 60 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => {
  const addrs = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
  }
  console.log('');
  console.log('  Store POS server is running.');
  console.log(`  On this computer:   http://localhost:${PORT}`);
  for (const a of addrs) console.log(`  Other registers:    http://${a}:${PORT}`);
  console.log(`  Data file:          ${db.file}`);
  console.log('  Keep this window open while the store is using the POS.');
  console.log('');
});

function shutdown() { try { db.close(); } catch (_) { /* ignore */ } process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server, db };
