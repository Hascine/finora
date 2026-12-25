// Transaksi income/expense (leg transfer hanya lewat /api/transfers)
const express = require('express');
const pool = require('../db');
const { ROLES, requireRole, loadRow } = require('../access');
const { bad, wrap, isUuid, isDate, todayJkt, parseAmount, optStr, likeEscape } = require('../util');
const { rangeFromQuery } = require('../period');

const router = express.Router();
const TX_TYPES = ['income', 'expense', 'transfer_in', 'transfer_out'];

// Bangun klausa WHERE dari query string; dipakai juga oleh export. `t` = alias tabel transactions.
function txFilter(spaceId, query) {
  const vals = [spaceId];
  const where = ['t.space_id=$1', 't.deleted_at IS NULL'];
  const add = (sql, v) => { vals.push(v); where.push(sql.replace('?', '$' + vals.length)); };
  const range = rangeFromQuery(query);
  if (range) {
    if (range.start) add('t.transaction_date >= ?', range.start);
    if (range.end) add('t.transaction_date <= ?', range.end);
  }
  if (query.type !== undefined) {
    if (query.type === 'transfer') where.push("t.type IN ('transfer_in','transfer_out')");
    else if (TX_TYPES.includes(query.type)) add('t.type = ?', query.type);
    else throw bad('type harus salah satu dari: ' + TX_TYPES.join(', ') + ', transfer');
  }
  if (query.account_id !== undefined) { if (!isUuid(query.account_id)) throw bad('account_id tidak valid'); add('t.account_id = ?', query.account_id); }
  if (query.pot_id !== undefined) { if (!isUuid(query.pot_id)) throw bad('pot_id tidak valid'); add('t.pot_id = ?', query.pot_id); }
  if (query.category_id !== undefined) {
    if (query.category_id === 'uncategorized') where.push('t.category_id IS NULL');
    else if (isUuid(query.category_id)) add('t.category_id = ?', query.category_id);
    else throw bad('category_id tidak valid');
  }
  if (query.q !== undefined && String(query.q).trim()) add("t.note ILIKE ? ESCAPE '\\'", '%' + likeEscape(String(query.q).trim()) + '%');
  return { where: where.join(' AND '), vals, range };
}

const TX_SELECT = `SELECT t.id, t.space_id, t.account_id, a.name AS account_name, t.category_id, c.name AS category_name,
  t.pot_id, p.name AS pot_name, t.type, t.amount, t.transaction_date, t.note, t.created_by, u.display_name AS created_by_name,
  t.created_at, t.updated_at,
  (SELECT tr.id FROM transfers tr WHERE tr.deleted_at IS NULL AND (tr.out_transaction_id=t.id OR tr.in_transaction_id=t.id) LIMIT 1) AS transfer_id
  FROM transactions t JOIN accounts a ON a.id=t.account_id
  LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN pots p ON p.id=t.pot_id JOIN users u ON u.id=t.created_by`;
const ORDER = 'ORDER BY t.transaction_date DESC, t.created_at DESC, t.id';

router.get('/spaces/:sid/transactions', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const f = txFilter(req.params.sid, req.query);
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const per = req.query.per_page === undefined ? 50 : Number(req.query.per_page);
  if (!Number.isInteger(page) || page < 1) throw bad('page harus bilangan bulat >= 1');
  if (!Number.isInteger(per) || per < 1 || per > 200) throw bad('per_page harus 1-200');
  const [items, agg] = await Promise.all([
    pool.query(`${TX_SELECT} WHERE ${f.where} ${ORDER} LIMIT ${per} OFFSET ${(page - 1) * per}`, f.vals),
    pool.query(`SELECT count(*) AS total,
      COALESCE(SUM(t.amount) FILTER (WHERE t.type='income'),0) AS income,
      COALESCE(SUM(t.amount) FILTER (WHERE t.type='expense'),0) AS expense
      FROM transactions t WHERE ${f.where}`, f.vals)
  ]);
  const a = agg.rows[0];
  res.json({
    items: items.rows, page, per_page: per, total: a.total, has_more: page * per < a.total,
    totals: { income: a.income, expense: a.expense, net: Math.round((a.income - a.expense) * 100) / 100 },
    range: f.range ? { period: f.range.period, start: f.range.start, end: f.range.end, prevDate: f.range.prevDate, nextDate: f.range.nextDate } : null
  });
}));

// Pastikan akun/kategori/pot yang dirujuk milik space yang sama, belum dihapus, dan (kategori) cocok tipenya.
// Supabase lama hanya mengecek space_id baris transaksi, sehingga id kategori/pot dari space lain bisa disusupkan.
async function checkRefs(db, spaceId, { account_id, category_id, pot_id, type }, allowInactive = false) {
  const a = await db.query('SELECT space_id,is_active FROM accounts WHERE id=$1 AND deleted_at IS NULL', [account_id]);
  if (!a.rows[0] || a.rows[0].space_id !== spaceId) throw bad('Akun tidak ditemukan di space ini');
  if (!a.rows[0].is_active && !allowInactive) throw bad('Akun nonaktif tidak bisa dipakai transaksi baru');
  if (category_id) {
    const c = await db.query('SELECT space_id,type,is_active FROM categories WHERE id=$1 AND deleted_at IS NULL', [category_id]);
    if (!c.rows[0] || c.rows[0].space_id !== spaceId) throw bad('Kategori tidak ditemukan di space ini');
    if (c.rows[0].type !== type) throw bad(`Kategori bertipe ${c.rows[0].type}, tidak cocok untuk transaksi ${type}`);
  }
  if (pot_id) {
    const p = await db.query('SELECT space_id FROM pots WHERE id=$1 AND deleted_at IS NULL', [pot_id]);
    if (!p.rows[0] || p.rows[0].space_id !== spaceId) throw bad('Pot tidak ditemukan di space ini');
  }
}

function readTx(b, cur) {
  const o = {};
  o.account_id = b.account_id !== undefined ? b.account_id : cur && cur.account_id;
  if (!isUuid(o.account_id)) throw bad('account_id wajib diisi');
  o.type = b.type !== undefined ? b.type : cur && cur.type;
  if (!['income', 'expense'].includes(o.type)) throw bad('type harus income atau expense (transfer lewat /api/transfers)');
  o.amount = b.amount !== undefined ? parseAmount(b.amount) : cur && cur.amount;
  if (o.amount === null || o.amount === undefined) throw bad('amount harus angka > 0 dengan maksimal 2 desimal');
  o.transaction_date = b.transaction_date !== undefined ? b.transaction_date : (cur ? cur.transaction_date : todayJkt());
  if (!isDate(o.transaction_date)) throw bad('transaction_date tidak valid (YYYY-MM-DD)');
  o.note = b.note !== undefined ? optStr(b.note, 'Catatan', 500) : (cur ? cur.note : null);
  for (const k of ['category_id', 'pot_id']) {
    o[k] = b[k] !== undefined ? b[k] : (cur ? cur[k] : null);
    if (o[k] === '') o[k] = null;
    if (o[k] !== null && !isUuid(o[k])) throw bad(`${k} tidak valid`);
  }
  return o;
}

router.post('/spaces/:sid/transactions', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.WRITE);
  const o = readTx(req.body || {}, null);
  await checkRefs(pool, req.params.sid, o);
  const { rows } = await pool.query(
    `INSERT INTO transactions(account_id,category_id,pot_id,type,amount,transaction_date,note,created_by,space_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [o.account_id, o.category_id, o.pot_id, o.type, o.amount, o.transaction_date, o.note, req.user.id, req.params.sid]); // created_by selalu dari sesi
  const r = await pool.query(`${TX_SELECT} WHERE t.id=$1`, [rows[0].id]);
  res.status(201).json(r.rows[0]);
}));

router.get('/transactions/:id', wrap(async (req, res) => {
  const t = await loadRow('transactions', req.params.id);
  await requireRole(req, t.space_id);
  const r = await pool.query(`${TX_SELECT} WHERE t.id=$1`, [t.id]);
  res.json(r.rows[0]);
}));

async function updateTx(req, res) {
  const t = await loadRow('transactions', req.params.id);
  await requireRole(req, t.space_id, ROLES.MANAGE);
  if (t.type === 'transfer_in' || t.type === 'transfer_out') throw bad('Leg transfer hanya bisa diubah lewat /api/transfers/:id', 409);
  const o = readTx(req.body || {}, t);
  await checkRefs(pool, t.space_id, o, o.account_id === t.account_id); // akun tujuan harus tetap di space yang sama
  await pool.query(
    `UPDATE transactions SET account_id=$1,category_id=$2,pot_id=$3,type=$4,amount=$5,transaction_date=$6,note=$7,updated_at=now() WHERE id=$8`,
    [o.account_id, o.category_id, o.pot_id, o.type, o.amount, o.transaction_date, o.note, t.id]);
  const r = await pool.query(`${TX_SELECT} WHERE t.id=$1`, [t.id]);
  res.json(r.rows[0]);
}
router.put('/transactions/:id', wrap(updateTx));
router.patch('/transactions/:id', wrap(updateTx));

router.delete('/transactions/:id', wrap(async (req, res) => {
  const t = await loadRow('transactions', req.params.id);
  await requireRole(req, t.space_id, ROLES.MANAGE);
  if (t.type === 'transfer_in' || t.type === 'transfer_out') throw bad('Leg transfer hanya bisa dihapus lewat /api/transfers/:id', 409);
  await pool.query('UPDATE transactions SET deleted_at=now(), updated_at=now() WHERE id=$1', [t.id]);
  res.json({ ok: true });
}));

module.exports = { router, txFilter, TX_SELECT, ORDER };
