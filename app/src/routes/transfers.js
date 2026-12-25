// Transfer lintas akun/space: dua leg transaksi + baris transfers, selalu dalam satu transaksi SQL
// (port create_transfer / update_transfer / delete_transfer: 016, 022, 024)
const express = require('express');
const pool = require('../db');
const { ROLES, getRole, requireRole, loadRow } = require('../access');
const { bad, wrap, isUuid, isDate, todayJkt, parseAmount, optStr } = require('../util');
const { tx } = require('./spaces');

const router = express.Router();

// Akun tujuan yang boleh dijangkau dari space sumber (port get_transfer_targets, 016): akun di space yang user ikuti,
// ATAU akun di space PERSONAL milik anggota aktif space sumber. Tidak membuka saldo / nomor akun.
// Syarat tambahan dibanding versi lama: space tujuan belum dihapus.
const TARGETS_SQL = `
SELECT DISTINCT a.id AS account_id, a.name AS account_name, a.type AS account_type,
       s.id AS space_id, s.name AS space_name, s.type AS space_type, u.display_name AS owner_display_name
FROM accounts a
JOIN spaces s ON s.id = a.space_id AND s.deleted_at IS NULL
LEFT JOIN space_members om ON om.space_id = s.id AND om.role = 'owner' AND om.deleted_at IS NULL
LEFT JOIN users u ON u.id = om.user_id
WHERE a.deleted_at IS NULL AND a.is_active
  AND (
    EXISTS (SELECT 1 FROM space_members me WHERE me.space_id = s.id AND me.user_id = $2 AND me.deleted_at IS NULL)
    OR (s.type = 'PERSONAL' AND EXISTS (
      SELECT 1 FROM space_members co WHERE co.space_id = $1 AND co.user_id = om.user_id AND co.deleted_at IS NULL))
  )`;

router.get('/spaces/:sid/transfer-targets', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query(TARGETS_SQL + ' ORDER BY s.type, s.name, a.name', [req.params.sid, req.user.id]);
  res.json(rows);
}));

const TRANSFER_SQL = `SELECT tr.id, tr.from_account_id, fa.name AS from_account_name, tr.to_account_id, ta.name AS to_account_name,
  tr.from_space_id, tr.to_space_id, tr.out_transaction_id, tr.in_transaction_id, tr.amount, tr.transfer_date, tr.note,
  tr.counted_as_expense, ot.pot_id, tr.created_by, tr.created_at, tr.updated_at
  FROM transfers tr JOIN accounts fa ON fa.id=tr.from_account_id JOIN accounts ta ON ta.id=tr.to_account_id
  JOIN transactions ot ON ot.id=tr.out_transaction_id`;

async function checkPot(db, potId, spaceId) {
  if (potId === null) return;
  const p = await db.query('SELECT space_id FROM pots WHERE id=$1 AND deleted_at IS NULL', [potId]);
  if (!p.rows[0] || p.rows[0].space_id !== spaceId) throw bad('Pot tidak ditemukan di space sumber');
}

router.post('/transfers', wrap(async (req, res) => {
  const b = req.body || {};
  if (!isUuid(b.from_account_id) || !isUuid(b.to_account_id)) throw bad('from_account_id dan to_account_id wajib diisi');
  if (b.from_account_id === b.to_account_id) throw bad('Tidak bisa transfer ke akun yang sama');
  const amount = parseAmount(b.amount);
  if (amount === null) throw bad('amount harus angka > 0 dengan maksimal 2 desimal');
  const date = b.transfer_date === undefined ? todayJkt() : b.transfer_date;
  if (!isDate(date)) throw bad('transfer_date tidak valid (YYYY-MM-DD)');
  const note = optStr(b.note, 'Catatan', 500);
  const potId = b.pot_id === undefined || b.pot_id === null || b.pot_id === '' ? null : b.pot_id;
  if (potId !== null && !isUuid(potId)) throw bad('pot_id tidak valid');
  if (b.counted_as_expense !== undefined && typeof b.counted_as_expense !== 'boolean') throw bad('counted_as_expense harus boolean');
  const counted = b.counted_as_expense === true;

  const id = await tx(async c => {
    const accs = await c.query('SELECT id, space_id, is_active FROM accounts WHERE id = ANY($1) AND deleted_at IS NULL', [[b.from_account_id, b.to_account_id]]);
    const from = accs.rows.find(a => a.id === b.from_account_id), to = accs.rows.find(a => a.id === b.to_account_id);
    if (!from || !to) throw bad('Akun tidak valid');
    if (!from.is_active) throw bad('Akun sumber nonaktif');
    await requireRole(req, from.space_id, ROLES.WRITE, c);
    const targets = await c.query(`SELECT 1 FROM (${TARGETS_SQL}) t WHERE t.account_id=$3`, [from.space_id, req.user.id, to.id]);
    if (!targets.rowCount) throw bad('Akun tujuan tidak bisa dijangkau dari space sumber', 403);
    await checkPot(c, potId, from.space_id);
    const out = await c.query(
      `INSERT INTO transactions(account_id,type,amount,transaction_date,note,pot_id,created_by,space_id) VALUES($1,'transfer_out',$2,$3,$4,$5,$6,$7) RETURNING id`,
      [from.id, amount, date, note, potId, req.user.id, from.space_id]);
    const inn = await c.query(
      `INSERT INTO transactions(account_id,type,amount,transaction_date,note,created_by,space_id) VALUES($1,'transfer_in',$2,$3,$4,$5,$6) RETURNING id`,
      [to.id, amount, date, note, req.user.id, to.space_id]);
    const t = await c.query(
      `INSERT INTO transfers(from_account_id,to_account_id,from_space_id,to_space_id,out_transaction_id,in_transaction_id,amount,transfer_date,note,counted_as_expense,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [from.id, to.id, from.space_id, to.space_id, out.rows[0].id, inn.rows[0].id, amount, date, note, counted, req.user.id]);
    return t.rows[0].id;
  });
  const r = await pool.query(`${TRANSFER_SQL} WHERE tr.id=$1`, [id]);
  res.status(201).json(r.rows[0]);
}));

// anggota space pengirim ATAU penerima boleh melihat
async function loadTransfer(req, { manage = false } = {}) {
  const t = await loadRow('transfers', req.params.id);
  if (manage) await requireRole(req, t.from_space_id, ROLES.MANAGE);
  else if (!(await getRole(req.user.id, t.from_space_id)) && !(await getRole(req.user.id, t.to_space_id)))
    throw bad('Anda bukan anggota space ini', 403);
  return t;
}

router.get('/transfers/:id', wrap(async (req, res) => {
  const t = await loadTransfer(req);
  const r = await pool.query(`${TRANSFER_SQL} WHERE tr.id=$1`, [t.id]);
  res.json(r.rows[0]);
}));

router.get('/spaces/:sid/transfers', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query(`${TRANSFER_SQL} WHERE tr.deleted_at IS NULL AND (tr.from_space_id=$1 OR tr.to_space_id=$1)
    ORDER BY tr.transfer_date DESC, tr.created_at DESC`, [req.params.sid]);
  res.json(rows);
}));

// Hanya amount/tanggal/catatan/pot/counted_as_expense yang bisa berubah (pindah akun = hapus + buat baru).
// Field yang tidak dikirim dibiarkan; versi lama mereset counted_as_expense dan pot_id ke default saat tidak dikirim.
async function updateTransfer(req, res) {
  const t = await loadTransfer(req, { manage: true });
  const b = req.body || {};
  const out = (await pool.query('SELECT pot_id FROM transactions WHERE id=$1', [t.out_transaction_id])).rows[0];
  const amount = b.amount !== undefined ? parseAmount(b.amount) : t.amount;
  if (amount === null) throw bad('amount harus angka > 0 dengan maksimal 2 desimal');
  const date = b.transfer_date !== undefined ? b.transfer_date : t.transfer_date;
  if (!isDate(date)) throw bad('transfer_date tidak valid (YYYY-MM-DD)');
  const note = b.note !== undefined ? optStr(b.note, 'Catatan', 500) : t.note;
  let potId = b.pot_id !== undefined ? (b.pot_id === '' ? null : b.pot_id) : out.pot_id;
  if (potId !== null && !isUuid(potId)) throw bad('pot_id tidak valid');
  if (b.counted_as_expense !== undefined && typeof b.counted_as_expense !== 'boolean') throw bad('counted_as_expense harus boolean');
  const counted = b.counted_as_expense !== undefined ? b.counted_as_expense : t.counted_as_expense;
  await tx(async c => {
    await checkPot(c, potId, t.from_space_id);
    await c.query("SELECT set_config('finora.allow_transfer_leg_write','true',true)");
    await c.query('UPDATE transactions SET amount=$1, transaction_date=$2, note=$3, pot_id=$4, updated_at=now() WHERE id=$5', [amount, date, note, potId, t.out_transaction_id]);
    await c.query('UPDATE transactions SET amount=$1, transaction_date=$2, note=$3, updated_at=now() WHERE id=$4', [amount, date, note, t.in_transaction_id]);
    await c.query('UPDATE transfers SET amount=$1, transfer_date=$2, note=$3, counted_as_expense=$4, updated_at=now() WHERE id=$5', [amount, date, note, counted, t.id]);
  });
  const r = await pool.query(`${TRANSFER_SQL} WHERE tr.id=$1`, [t.id]);
  res.json(r.rows[0]);
}
router.put('/transfers/:id', wrap(updateTransfer));
router.patch('/transfers/:id', wrap(updateTransfer));

router.delete('/transfers/:id', wrap(async (req, res) => {
  const t = await loadTransfer(req, { manage: true });
  await tx(async c => {
    await c.query("SELECT set_config('finora.allow_transfer_leg_write','true',true)");
    await c.query('UPDATE transactions SET deleted_at=now(), updated_at=now() WHERE id IN ($1,$2)', [t.out_transaction_id, t.in_transaction_id]);
    await c.query('UPDATE transfers SET deleted_at=now(), updated_at=now() WHERE id=$1', [t.id]);
  });
  res.json({ ok: true });
}));

module.exports = { router };
