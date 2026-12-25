// Helper tes: pakai DB finora_test SAJA, HTTP client dengan cookie jar.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');

// Ambil TEST_DATABASE_URL dari .env, lalu paksa DATABASE_URL ke sana SEBELUM modul db dimuat.
const envText = fs.existsSync(path.join(__dirname, '..', '.env')) ? fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8') : '';
const envGet = k => (envText.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1]?.trim();
const TEST_URL = process.env.TEST_DATABASE_URL || envGet('TEST_DATABASE_URL');
if (!TEST_URL || !/\/finora_test$/.test(TEST_URL)) throw new Error('TEST_DATABASE_URL harus berakhir /finora_test (pengaman: tes tidak boleh menyentuh DB nyata)');
process.env.DATABASE_URL = TEST_URL;
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
const IMPORT_DIR = process.env.FINORA_IMPORT_DIR || envGet('FINORA_IMPORT_DIR');

const pool = require('../src/db');

async function resetDb() {
  const { rows } = await pool.query('SELECT current_database() AS db');
  if (rows[0].db !== 'finora_test') throw new Error('DB aktif bukan finora_test: ' + rows[0].db);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'migrate.js')], { env: process.env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('migrate gagal: ' + r.stdout + r.stderr);
}

function tmpPasswordFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'finora-test-')), 'password_awal.txt');
}
function readPasswords(file) {
  const m = {};
  for (const l of fs.readFileSync(file, 'utf8').split('\n').slice(1)) { const [u, p] = l.split('\t'); if (u) m[u] = p; }
  return m;
}

// client HTTP sederhana dengan cookie jar
function makeClient(base) {
  let cookie = '';
  async function call(method, url, body, raw = false) {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch (e) { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  }
  return {
    get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b),
    patch: (u, b = {}) => call('PATCH', u, b), del: (u) => call('DELETE', u), raw: (u) => call('GET', u, undefined, true),
    clear: () => { cookie = ''; }
  };
}

const c2 = n => Math.round(n * 100); // number -> sen
module.exports = { pool, resetDb, tmpPasswordFile, readPasswords, makeClient, IMPORT_DIR, c2 };
