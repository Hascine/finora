// Auth sesi cookie (pola BIPHA): login / register (kode undangan) / logout / me / ganti password
const crypto = require('crypto');
const net = require('net');
const bcrypt = require('bcryptjs');
const path = require('path');
const express = require('express');
const pool = require('./db');
const { hashCode } = require('./invite');
const { createUserWithSpace } = require('./users');
const { bad, wrap, todayJkt, reqStr, optStr } = require('./util');

const COOKIE = 'finora_sid';
const SECRET = process.env.SESSION_SECRET || 'dev';
const SESSION_DAYS = 30;
const hashTok = t => crypto.createHmac('sha256', SECRET).update(t).digest('hex');
const RESET_MIN_LEN = 12, RESET_TTL_MIN = 30, RESET_INVALID = 'Tautan tidak valid atau sudah kedaluwarsa';
const hashReset = t => crypto.createHmac('sha256', SECRET + ':pwreset').update(t).digest('hex');
const resetRate = new Map();
const resetRateOk = (kind, key, max) => { const k = kind + '|' + key, now = Date.now(), old = resetRate.get(k); const v = old && old.until > now ? old : { n: 0, until: now + 600000 }; resetRate.set(k, v); return ++v.n <= max; };
const clientIp = req => { const ip = req.socket.remoteAddress || ''; const cf = req.headers['cf-connecting-ip']; return /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip) && typeof cf === 'string' && net.isIP(cf.trim()) ? cf.trim() : ip; };
const noStore = (req, res, next) => { res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer' }); next(); };
// Guard CSRF: Origin harus persis salah satu origin yang diizinkan. Tidak diturunkan dari Host/X-Forwarded-*
// (header itu bisa dipalsukan penyerang dan ditulis ulang oleh lapisan penerus). Tanpa wildcard; "null" selalu ditolak.
// Origin runtime publik sah satu-satunya: https://finora.hscn.my.id (persis) + loopback pada port server sendiri (akses lokal);
// tambahan lewat FINORA_ALLOWED_ORIGINS (koma, origin persis http(s)://host[:port]).
const RUNTIME_ORIGINS = ['https://finora.hscn.my.id'];
const extraOrigins = (process.env.FINORA_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(s => /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(s));
const originAllowed = (origin, port) => RUNTIME_ORIGINS.includes(origin) || extraOrigins.includes(origin) || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
const sameOrigin = req => { const origin = req.get('origin'); if (origin === undefined || !originAllowed(origin, req.socket.localPort)) throw bad('Origin tidak diizinkan', 403); };
const DUMMY_HASH = '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali';

function parseCookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) { try { o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* cookie rusak: abaikan */ } }
  });
  return o;
}

async function startSession(res, userId, expectHash) {
  const tok = crypto.randomBytes(32).toString('hex');
  const r = expectHash === undefined
    ? await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2, now() + ($3 || ' days')::interval)", [hashTok(tok), userId, String(SESSION_DAYS)])
    : await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) SELECT $1,u.id,now() + ($3 || ' days')::interval FROM users u WHERE u.id=$2 AND u.password_hash=$4 FOR SHARE OF u", [hashTok(tok), userId, String(SESSION_DAYS), expectHash]);
  if (!r.rowCount) return false;
  res.setHeader('Set-Cookie', `${COOKIE}=${tok}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
  return true;
}

async function sessionUser(req) {
  const tok = parseCookies(req)[COOKIE];
  if (!tok) return null;
  const { rows } = await pool.query(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.onboarding_completed_at, u.role FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=$1 AND s.expires_at > now()`, [hashTok(tok)]);
  return rows[0] ? { user: rows[0], tok } : null;
}

// middleware: wajib login
async function auth(req, res, next) {
  try {
    const s = await sessionUser(req);
    if (!s) return next(bad('Belum login', 401));
    req.user = s.user; req.tok = s.tok; next();
  } catch (e) { next(e); }
}

const fails = new Map(); // ip -> {n, until}  (rate limit login/register, in-memory)
const throttled = ip => { const f = fails.get(ip); return f && f.n >= 8 && f.until > Date.now(); };
const noteFail = ip => { const f = fails.get(ip); fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 10 * 60 * 1000 }); };

const publicRouter = express.Router();
publicRouter.post('/login', wrap(async (req, res) => {
  const ip = req.ip;
  if (throttled(ip)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') throw bad('Username/password wajib');
  const { rows } = await pool.query('SELECT * FROM users WHERE username=$1', [username.trim().toLowerCase()]);
  const u = rows[0];
  const ok = u ? await bcrypt.compare(password, u.password_hash) : (await bcrypt.compare(password, DUMMY_HASH), false);
  if (!ok || !(await startSession(res, u.id, u.password_hash))) { noteFail(ip); throw bad('Username atau password salah', 401); }
  fails.delete(ip);
  res.json({ ok: true, username: u.username, display_name: u.display_name, role: u.role || 'user' });
}));

// registrasi dengan kode undangan pendaftaran sekali pakai; membuat user + space PERSONAL + kategori bawaan
publicRouter.post('/register', wrap(async (req, res) => {
  const ip = req.ip;
  if (throttled(ip)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const { code, username, password, display_name } = req.body || {};
  if (typeof code !== 'string' || typeof username !== 'string' || typeof password !== 'string') throw bad('Kode, username, dan password wajib diisi');
  const uname = username.trim();
  if (!/^[a-z0-9]{3,20}$/.test(uname)) throw bad('Username 3-20 karakter, hanya huruf kecil dan angka');
  if (password.length < 8) throw bad('Password minimal 8 karakter');
  if (password.length > 72) throw bad('Password maksimal 72 karakter');
  const dname = optStr(display_name, 'Nama tampilan', 60) || uname;
  const pwHash = await bcrypt.hash(password, 10);
  const c = await pool.connect();
  let user, err;
  try {
    await c.query('BEGIN');
    // klaim kode secara atomik: hanya satu request yang lolos untuk kode yang sama
    const claim = await c.query('UPDATE signup_invites SET used_at=now() WHERE code_hash=$1 AND used_at IS NULL AND expires_at > now() RETURNING id', [hashCode(code)]);
    if (!claim.rows[0]) { err = bad('Kode undangan salah, sudah dipakai, atau kedaluwarsa'); await c.query('ROLLBACK'); }
    else if ((await c.query('SELECT 1 FROM users WHERE username=$1', [uname])).rowCount) { err = bad('Username sudah dipakai', 409); await c.query('ROLLBACK'); } // kode tidak hangus
    else {
      user = await createUserWithSpace(c, { username: uname, passwordHash: pwHash, displayName: dname });
      await c.query('UPDATE signup_invites SET used_by=$1 WHERE id=$2', [user.id, claim.rows[0].id]);
      await c.query('COMMIT');
    }
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  if (err) { if (err.status === 400) noteFail(ip); throw err; }
  fails.delete(ip);
  await startSession(res, user.id);
  res.status(201).json({ ok: true, username: user.username });
}));

// tanpa sesi -> 200 {user:null} (bukan 401) supaya UI tidak memunculkan error di konsol saat belum login
publicRouter.get('/me', wrap(async (req, res) => {
  const s = await sessionUser(req);
  res.json({ user: s ? s.user : null, username: s ? s.user.username : null, today: todayJkt() });
}));

publicRouter.get('/health', wrap(async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, db: 'up', time: new Date().toISOString() }); }
  catch (e) { res.status(503).json({ ok: false, db: 'down' }); }
}));

// Reset publik: token hanya lewat header/body, tidak pernah query string.
async function activeReset(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await pool.query("SELECT u.username FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=$1 AND r.used_at IS NULL AND r.revoked_at IS NULL AND r.expires_at>now() AND u.role='user'", [hashReset(token)]);
  return rows[0] || null;
}
publicRouter.get('/reset/preview', noStore, wrap(async (req, res) => {
  if (!resetRateOk('preview', clientIp(req), 30)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const r = await activeReset(req.get('x-reset-token')); if (!r) throw bad(RESET_INVALID); res.json({ ok: true, username: r.username, min_length: RESET_MIN_LEN });
}));
publicRouter.post('/reset/consume', noStore, wrap(async (req, res) => {
  sameOrigin(req); if (!resetRateOk('consume', clientIp(req), 30)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const { token, password, confirm } = req.body || {};
  if (typeof password !== 'string' || typeof confirm !== 'string') throw bad('Password dan konfirmasi wajib diisi');
  if (password.length < RESET_MIN_LEN) throw bad(`Password minimal ${RESET_MIN_LEN} karakter`);
  if (Buffer.byteLength(password) > 72) throw bad('Password terlalu panjang (maksimal 72 byte)');
  if (password !== confirm) throw bad('Konfirmasi password tidak sama');
  if (!(await activeReset(token))) throw bad(RESET_INVALID);
  const c = await pool.connect(), pwHash = await bcrypt.hash(password, 10); let done;
  try { await c.query('BEGIN'); const q = await c.query("UPDATE password_resets r SET used_at=now() FROM users u WHERE u.id=r.user_id AND r.token_hash=$1 AND r.used_at IS NULL AND r.revoked_at IS NULL AND r.expires_at>now() AND u.role='user' RETURNING r.user_id", [hashReset(token)]); done = q.rows[0]; if (!done) await c.query('ROLLBACK'); else { await c.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2', [pwHash, done.user_id]); await c.query('DELETE FROM sessions WHERE user_id=$1', [done.user_id]); await c.query('COMMIT'); } } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  if (!done) throw bad(RESET_INVALID); res.json({ ok: true });
}));

const router = express.Router();
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : next(bad('Hanya admin', 403));
router.get('/admin/users', adminOnly, noStore, wrap(async (req, res) => { const { rows } = await pool.query('SELECT username,role FROM users ORDER BY username'); res.json(rows); }));
router.post('/admin/reset-links', adminOnly, noStore, wrap(async (req, res) => {
  sameOrigin(req); if (!resetRateOk('generate-user', req.user.id, 10) || !resetRateOk('generate-ip', clientIp(req), 30)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const { username, password } = req.body || {}; if (typeof username !== 'string' || !username) throw bad('Pilih akun yang akan direset'); if (typeof password !== 'string' || !password) throw bad('Masukkan password Anda untuk konfirmasi');
  const me = (await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).rows[0]; if (!me || !(await bcrypt.compare(password, me.password_hash))) throw bad('Password Anda salah', 403);
  const c = await pool.connect(); let target, token, expires, err;
  try { await c.query('BEGIN'); target = (await c.query('SELECT id,username,role FROM users WHERE username=$1 FOR UPDATE', [username])).rows[0]; if (!target) err = bad('Akun tidak ditemukan', 404); else if (target.id === req.user.id || target.role !== 'user') err = bad('Akun admin atau akun sendiri tidak bisa direset lewat tautan', 403); if (err) await c.query('ROLLBACK'); else { await c.query('UPDATE password_resets SET revoked_at=now() WHERE user_id=$1 AND used_at IS NULL AND revoked_at IS NULL', [target.id]); token = crypto.randomBytes(32).toString('base64url'); expires = (await c.query("INSERT INTO password_resets(user_id,token_hash,created_by,expires_at) VALUES($1,$2,$3,now() + '30 minutes'::interval) RETURNING expires_at", [target.id, hashReset(token), req.user.id])).rows[0].expires_at; await c.query('COMMIT'); } } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  if (err) throw err; res.status(201).json({ token, expires_at: expires, ttl_minutes: RESET_TTL_MIN });
}));

router.post('/logout', wrap(async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash=$1', [hashTok(req.tok)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0`);
  res.json({ ok: true });
}));

router.put('/me', wrap(async (req, res) => {
  const b = req.body || {};
  const dn = b.display_name === undefined ? req.user.display_name : reqStr(b.display_name, 'Nama tampilan', 60);
  const done = b.onboarding_completed === true ? 'COALESCE(onboarding_completed_at, now())' : 'onboarding_completed_at';
  const { rows } = await pool.query(`UPDATE users SET display_name=$1, onboarding_completed_at=${done}, updated_at=now() WHERE id=$2
    RETURNING id,username,display_name,avatar_url,onboarding_completed_at`, [dn, req.user.id]);
  res.json(rows[0]);
}));

router.post('/me/password', wrap(async (req, res) => {
  const ip = req.ip;
  if (throttled(ip)) throw bad('Terlalu banyak percobaan, coba lagi nanti', 429);
  const { old_password, new_password } = req.body || {};
  if (typeof old_password !== 'string' || typeof new_password !== 'string') throw bad('Password lama dan baru wajib diisi');
  if (new_password.length < 8) throw bad('Password baru minimal 8 karakter');
  if (new_password.length > 72) throw bad('Password baru maksimal 72 karakter');
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(old_password, rows[0].password_hash))) { noteFail(ip); throw bad('Password lama salah', 403); }
  fails.delete(ip);
  const hash = await bcrypt.hash(new_password, 10);
  await pool.query('UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$2', [hash, req.user.id]);
  // sesi lain ikut dicabut; sesi ini tetap hidup
  await pool.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.user.id, hashTok(req.tok)]);
  res.json({ ok: true });
}));

module.exports = { auth, publicRouter, router };
