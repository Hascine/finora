// Regresi guard Origin untuk reset admin. DB uji finora_test SAJA (helpers memaksa); tanpa DB nyata, tanpa kredensial nyata.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const bcrypt = require('bcryptjs');
const { pool, resetDb } = require('./helpers');

const LEGIT = 'https://finora.hscn.my.id'; // satu-satunya origin runtime publik yang sah (HTTPS, tanpa port)
const LEGIT_HOST = 'finora.hscn.my.id';
const OLD_TAILNET = 'http://100.64.140.57:8091'; // bukan origin sah lagi
const PW = 'Synthetic-Admin-Password-12';
let server, port, cookie;

// request mentah: Host/Origin bebas diatur (fetch tidak andal untuk itu)
const req = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, res => {
    let t = ''; res.on('data', d => t += d); res.on('end', () => { let json; try { json = JSON.parse(t); } catch { json = {}; } resolve({ status: res.statusCode, json, headers: res.headers }); });
  });
  r.on('error', reject); if (data) r.write(data); r.end();
});
const gen = (headers, username = 'resettestuser') => req('POST', '/api/admin/reset-links', { headers: { Cookie: cookie, ...headers }, body: { username, password: PW } });

before(async () => {
  await resetDb();
  await pool.query("INSERT INTO users(username,password_hash,display_name,role) VALUES('resetadmin',$1,'Reset Admin','admin'),('resettestuser',$2,'Reset Test','user')", [await bcrypt.hash(PW, 4), await bcrypt.hash('Synthetic-User-Password-12', 4)]);
  const app = require('../src/server');
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  port = server.address().port;
  const l = await req('POST', '/api/login', { body: { username: 'resetadmin', password: PW } });
  assert.equal(l.status, 200); cookie = l.headers['set-cookie'][0].split(';')[0];
});
after(async () => { await new Promise(r => server.close(r)); await pool.end(); });

describe('guard Origin: POST /api/admin/reset-links', () => {
  it('origin runtime sah https://finora.hscn.my.id diterima (Host sama persis)', async () => {
    const r = await gen({ Host: LEGIT_HOST, Origin: LEGIT });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  });
  it('origin sah diterima walau Host ditulis ulang proxy ke loopback (dan X-Forwarded-* dipalsukan/diabaikan)', async () => {
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: LEGIT })).status, 201, 'Host loopback');
    assert.equal((await gen({ Host: 'localhost:' + port, Origin: LEGIT })).status, 201, 'Host localhost');
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: LEGIT, 'X-Forwarded-Host': LEGIT_HOST, 'X-Forwarded-Proto': 'https' })).status, 201, 'X-Forwarded-Host sah');
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: LEGIT, 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' })).status, 201, 'X-Forwarded-Host palsu tidak memengaruhi hasil');
  });
  it('origin loopback pada port server sendiri tetap diterima (akses lokal)', async () => {
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: 'http://127.0.0.1:' + port })).status, 201);
    assert.equal((await gen({ Host: 'localhost:' + port, Origin: 'http://localhost:' + port })).status, 201);
  });
  it('tanpa header Origin ditolak 403 (proteksi CSRF, tidak ada pengecualian), apa pun Host/X-Forwarded-*', async () => {
    assert.equal((await gen({ Host: LEGIT_HOST })).status, 403, 'Host sah tanpa Origin');
    assert.equal((await gen({ Host: '127.0.0.1:' + port, 'X-Forwarded-Host': LEGIT_HOST, 'X-Forwarded-Proto': 'https' })).status, 403, 'X-Forwarded tanpa Origin');
    assert.equal((await gen({ Host: '127.0.0.1:' + port })).status, 403, 'loopback tanpa Origin');
  });
  it('origin asing / mirip ditolak 403', async () => {
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'http://evil.example' })).status, 403);
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'http://finora.hscn.my.id' })).status, 403, 'skema beda (http)');
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'https://finora.hscn.my.id:8443' })).status, 403, 'port beda');
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'https://finora.hscn.my.id.evil.example' })).status, 403, 'sufiks');
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'https://evil.finora.hscn.my.id' })).status, 403, 'subdomain (tanpa wildcard)');
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'https://hscn.my.id' })).status, 403, 'domain induk');
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'https://finora.hscn.my.id/' })).status, 403, 'trailing slash');
  });
  it('origin tailnet lama http://100.64.140.57:8091 tidak lagi sah', async () => {
    assert.equal((await gen({ Host: '100.64.140.57:8091', Origin: OLD_TAILNET })).status, 403);
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: OLD_TAILNET, 'X-Forwarded-Host': '100.64.140.57:8091' })).status, 403);
  });
  it('Origin "null" ditolak 403', async () => {
    assert.equal((await gen({ Host: LEGIT_HOST, Origin: 'null' })).status, 403);
  });
  it('Host/X-Forwarded-Host dipalsukan agar cocok dengan origin penyerang ditolak', async () => {
    assert.equal((await gen({ Host: 'evil.example', Origin: 'http://evil.example' })).status, 403, 'Host palsu = origin penyerang');
    assert.equal((await gen({ Host: 'evil.example', Origin: 'https://evil.example', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'https' })).status, 403, 'Host + forwarded palsu (https)');
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: 'http://evil.example', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' })).status, 403, 'X-Forwarded-Host');
    assert.equal((await gen({ Host: '127.0.0.1:' + port, Origin: 'https://evil.example', 'X-Forwarded-Host': LEGIT_HOST, 'X-Forwarded-Proto': 'https' })).status, 403, 'forwarded sah tapi origin penyerang');
  });
  it('/api/reset/consume: origin sah lolos guard, asing/null ditolak 403', async () => {
    const b = { token: 'A'.repeat(43), password: 'short', confirm: 'short' };
    const c = h => req('POST', '/api/reset/consume', { headers: h, body: b });
    assert.equal((await c({ Host: LEGIT_HOST, Origin: LEGIT })).status, 400, 'lolos guard, ditolak validasi password');
    assert.equal((await c({ Host: '127.0.0.1:' + port, Origin: LEGIT })).status, 400, 'Host loopback (proxy), lolos guard');
    assert.equal((await c({ Host: LEGIT_HOST, Origin: 'http://evil.example' })).status, 403);
    assert.equal((await c({ Host: LEGIT_HOST, Origin: 'null' })).status, 403);
    assert.equal((await c({ Host: LEGIT_HOST })).status, 403, 'tanpa Origin');
  });
});
