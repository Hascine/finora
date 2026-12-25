// Akun & kategori
const express = require('express');
const pool = require('../db');
const { ROLES, requireRole, loadRow } = require('../access');
const { bad, wrap, isUuid, reqStr, optStr, parseAmount } = require('../util');

const router = express.Router();
const ACCOUNT_TYPES = ['cash', 'bank', 'ewallet', 'saving', 'other'];
const ACC_SQL = `SELECT a.id, a.space_id, a.name, a.type, a.provider, a.account_number, a.initial_balance, a.is_active,
  a.include_in_total_balance, a.created_by, a.created_at, a.updated_at, b.balance
  FROM accounts a JOIN account_balances b ON b.account_id = a.id`;

// ---------- akun ----------
router.get('/spaces/:sid/accounts', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query(`${ACC_SQL} WHERE a.space_id=$1 AND a.deleted_at IS NULL ORDER BY a.created_at, a.name`, [req.params.sid]);
  const total = rows.filter(a => a.include_in_total_balance).reduce((s, a) => s + Math.round(a.balance * 100), 0) / 100;
  res.json({ accounts: rows, total_balance: total });
}));

function accountFields(b, cur = {}) {
  const o = {};
  o.name = b.name !== undefined ? reqStr(b.name, 'Nama akun') : cur.name;
  if (o.name === undefined) throw bad('Nama akun wajib diisi');
  o.type = b.type !== undefined ? b.type : cur.type;
  if (!ACCOUNT_TYPES.includes(o.type)) throw bad('type harus salah satu dari: ' + ACCOUNT_TYPES.join(', '));
  o.provider = b.provider !== undefined ? optStr(b.provider, 'Provider', 100) : (cur.provider ?? null);
  o.account_number = b.account_number !== undefined ? optStr(b.account_number, 'Nomor akun', 100) : (cur.account_number ?? null);
  if (b.initial_balance !== undefined) {
    o.initial_balance = parseAmount(b.initial_balance, { allowZero: true, allowNegative: true });
    if (o.initial_balance === null) throw bad('initial_balance harus angka dengan maksimal 2 desimal');
  } else o.initial_balance = cur.initial_balance ?? 0;
  for (const k of ['is_active', 'include_in_total_balance']) {
    if (b[k] !== undefined && typeof b[k] !== 'boolean') throw bad(`${k} harus boolean`);
    o[k] = b[k] !== undefined ? b[k] : (cur[k] ?? true);
  }
  return o;
}

router.post('/spaces/:sid/accounts', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.MANAGE);
  const f = accountFields(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO accounts(space_id,name,type,provider,account_number,initial_balance,is_active,include_in_total_balance,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [req.params.sid, f.name, f.type, f.provider, f.account_number, f.initial_balance, f.is_active, f.include_in_total_balance, req.user.id]);
  const r = await pool.query(`${ACC_SQL} WHERE a.id=$1`, [rows[0].id]);
  res.status(201).json(r.rows[0]);
}));

router.get('/accounts/:id', wrap(async (req, res) => {
  const a = await loadRow('accounts', req.params.id);
  await requireRole(req, a.space_id);
  const r = await pool.query(`${ACC_SQL} WHERE a.id=$1`, [a.id]);
  res.json(r.rows[0]);
}));

async function updateAccount(req, res) {
  const a = await loadRow('accounts', req.params.id);
  await requireRole(req, a.space_id, ROLES.MANAGE);
  const f = accountFields(req.body || {}, a);
  await pool.query(
    `UPDATE accounts SET name=$1,type=$2,provider=$3,account_number=$4,initial_balance=$5,is_active=$6,include_in_total_balance=$7,updated_at=now() WHERE id=$8`,
    [f.name, f.type, f.provider, f.account_number, f.initial_balance, f.is_active, f.include_in_total_balance, a.id]);
  const r = await pool.query(`${ACC_SQL} WHERE a.id=$1`, [a.id]);
  res.json(r.rows[0]);
}
router.put('/accounts/:id', wrap(updateAccount));
router.patch('/accounts/:id', wrap(updateAccount));

// Hapus (soft). Ditolak bila masih ada transaksi aktif: di versi lama saldo akun "hilang" begitu saja dan leg transfer
// di sisi lain jadi yatim (satu leg aktif, satu leg tak terhitung).
router.delete('/accounts/:id', wrap(async (req, res) => {
  const a = await loadRow('accounts', req.params.id);
  await requireRole(req, a.space_id, ROLES.MANAGE);
  const n = await pool.query('SELECT count(*) AS n FROM transactions WHERE account_id=$1 AND deleted_at IS NULL', [a.id]);
  if (n.rows[0].n > 0) throw bad(`Akun masih punya ${n.rows[0].n} transaksi aktif; hapus atau nonaktifkan akun saja`, 409);
  await pool.query('UPDATE accounts SET is_active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [a.id]);
  res.json({ ok: true });
}));

// ---------- kategori ----------
const CAT_SQL = 'SELECT id, space_id, name, type, parent_id, is_active, created_at, updated_at FROM categories';

router.get('/spaces/:sid/categories', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const q = req.query, vals = [req.params.sid];
  let where = 'space_id=$1 AND deleted_at IS NULL';
  if (q.type !== undefined) {
    if (!['income', 'expense'].includes(q.type)) throw bad('type harus income atau expense');
    vals.push(q.type); where += ` AND type=$${vals.length}`;
  }
  if (q.active === 'true') where += ' AND is_active';
  const { rows } = await pool.query(`${CAT_SQL} WHERE ${where} ORDER BY type DESC, name`, vals);
  res.json(rows);
}));

async function checkParent(parentId, spaceId, type, selfId) {
  if (parentId === null) return;
  if (!isUuid(parentId)) throw bad('parent_id tidak valid');
  if (parentId === selfId) throw bad('Kategori tidak boleh jadi induk dirinya sendiri');
  const { rows } = await pool.query('SELECT space_id,type,parent_id FROM categories WHERE id=$1 AND deleted_at IS NULL', [parentId]);
  const p = rows[0];
  if (!p || p.space_id !== spaceId) throw bad('Kategori induk tidak ditemukan di space ini');
  if (p.type !== type) throw bad('Kategori induk harus bertipe sama');
  if (p.parent_id) throw bad('Kategori induk tidak boleh punya induk (maksimal 2 tingkat)');
  if (selfId) {
    const kids = await pool.query('SELECT 1 FROM categories WHERE parent_id=$1 AND deleted_at IS NULL LIMIT 1', [selfId]);
    if (kids.rowCount) throw bad('Kategori yang punya anak tidak bisa diberi induk');
  }
}

router.post('/spaces/:sid/categories', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.WRITE);
  const b = req.body || {};
  const name = reqStr(b.name, 'Nama kategori');
  if (!['income', 'expense'].includes(b.type)) throw bad('type harus income atau expense');
  const parent = b.parent_id === undefined || b.parent_id === null ? null : b.parent_id;
  await checkParent(parent, req.params.sid, b.type, null);
  const { rows } = await pool.query('INSERT INTO categories(space_id,name,type,parent_id) VALUES($1,$2,$3,$4) RETURNING id', [req.params.sid, name, b.type, parent]);
  const r = await pool.query(`${CAT_SQL} WHERE id=$1`, [rows[0].id]);
  res.status(201).json(r.rows[0]);
}));

async function updateCategory(req, res) {
  const c = await loadRow('categories', req.params.id);
  await requireRole(req, c.space_id, ROLES.MANAGE);
  const b = req.body || {};
  const name = b.name !== undefined ? reqStr(b.name, 'Nama kategori') : c.name;
  const type = b.type !== undefined ? b.type : c.type;
  if (!['income', 'expense'].includes(type)) throw bad('type harus income atau expense');
  if (type !== c.type) {
    const used = await pool.query('SELECT 1 FROM transactions WHERE category_id=$1 AND deleted_at IS NULL LIMIT 1', [c.id]);
    if (used.rowCount) throw bad('Tipe kategori tidak bisa diubah karena sudah dipakai transaksi', 409);
  }
  const parent = b.parent_id !== undefined ? b.parent_id : c.parent_id;
  await checkParent(parent, c.space_id, type, c.id);
  if (b.is_active !== undefined && typeof b.is_active !== 'boolean') throw bad('is_active harus boolean');
  await pool.query('UPDATE categories SET name=$1,type=$2,parent_id=$3,is_active=$4,updated_at=now() WHERE id=$5',
    [name, type, parent, b.is_active !== undefined ? b.is_active : c.is_active, c.id]);
  const r = await pool.query(`${CAT_SQL} WHERE id=$1`, [c.id]);
  res.json(r.rows[0]);
}
router.put('/categories/:id', wrap(updateCategory));
router.patch('/categories/:id', wrap(updateCategory));

router.delete('/categories/:id', wrap(async (req, res) => {
  const c = await loadRow('categories', req.params.id);
  await requireRole(req, c.space_id, ROLES.MANAGE);
  const kids = await pool.query('SELECT 1 FROM categories WHERE parent_id=$1 AND deleted_at IS NULL LIMIT 1', [c.id]);
  if (kids.rowCount) throw bad('Hapus dulu sub-kategorinya', 409);
  await pool.query('UPDATE categories SET is_active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [c.id]);
  res.json({ ok: true });
}));

module.exports = { router };
