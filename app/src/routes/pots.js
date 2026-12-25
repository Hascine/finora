// Pot (amplop anggaran): CRUD, alokasi, transfer antar pot, saldo, monthly_pot_budget (021, 022, 023)
const crypto = require('crypto');
const express = require('express');
const pool = require('../db');
const { ROLES, requireRole, loadRow } = require('../access');
const { bad, wrap, isUuid, isDate, todayJkt, parseAmount, reqStr, optStr } = require('../util');
const { getPeriodRange } = require('../period');
const { tx } = require('./spaces');

const router = express.Router();
const POT_SQL = `SELECT p.id, p.space_id, p.name, p.default_allocation, p.created_by, p.created_at, p.updated_at, b.balance
  FROM pots p JOIN pot_balances b ON b.pot_id = p.id`;

// Awal periode budget = tanggal pemasukan kategori "Gaji" terakhir (<= hari ini) di space itu; belum ada -> bulan kalender.
// Pemasukan kategori lain (mis. Reimburs) tidak memulai periode baru.
async function budgetPeriod(spaceId, today) {
  const { rows } = await pool.query(`SELECT max(t.transaction_date) AS d FROM transactions t
    JOIN categories c ON c.id=t.category_id AND c.deleted_at IS NULL
    WHERE t.space_id=$1 AND t.type='income' AND t.deleted_at IS NULL AND lower(btrim(c.name))='gaji' AND t.transaction_date <= $2`, [spaceId, today]);
  if (rows[0].d) return { start: rows[0].d, end: today, basis: 'gaji' };
  const m = getPeriodRange('month', today);
  return { start: m.start, end: m.end, basis: 'bulan' };
}

async function budgetSummary(spaceId, today = todayJkt()) {
  const period = await budgetPeriod(spaceId, today);
  const [s, a] = await Promise.all([
    pool.query('SELECT monthly_pot_budget FROM spaces WHERE id=$1', [spaceId]),
    // pot yang sudah dihapus tidak ikut dihitung, kalau tidak "sisa" negatif selamanya untuk uang yang tak lagi punya pot
    pool.query(`SELECT COALESCE(SUM(e.amount),0) AS allocated FROM pot_entries e JOIN pots p ON p.id=e.pot_id AND p.deleted_at IS NULL
      WHERE e.space_id=$1 AND e.type='allocation' AND e.deleted_at IS NULL AND e.entry_date BETWEEN $2 AND $3`, [spaceId, period.start, period.end])
  ]);
  const budget = s.rows[0].monthly_pot_budget;
  const allocated = a.rows[0].allocated;
  return {
    monthly_pot_budget: budget, allocated, allocated_this_month: allocated, // allocated_this_month: nama lama, dipertahankan
    remaining: budget === null ? null : Math.round((budget - allocated) * 100) / 100,
    pct: budget && budget > 0 ? Math.max(0, Math.min(100, Math.round(allocated / budget * 100))) : 0,
    period, month: { start: period.start, end: period.end } // month: nama lama, kini sama dengan period
  };
}

router.get('/spaces/:sid/pots', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const [pots, budget] = await Promise.all([
    pool.query(`${POT_SQL} WHERE p.space_id=$1 ORDER BY p.created_at, p.name`, [req.params.sid]),
    budgetSummary(req.params.sid)
  ]);
  res.json({ pots: pots.rows, budget });
}));

router.post('/spaces/:sid/pots', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.WRITE);
  const name = reqStr((req.body || {}).name, 'Nama pot');
  const { rows } = await pool.query('INSERT INTO pots(space_id,name,created_by) VALUES($1,$2,$3) RETURNING id', [req.params.sid, name, req.user.id]);
  const r = await pool.query(`${POT_SQL} WHERE p.id=$1`, [rows[0].id]);
  res.status(201).json(r.rows[0]);
}));

router.get('/pots/:id', wrap(async (req, res) => {
  const p = await loadRow('pots', req.params.id);
  await requireRole(req, p.space_id);
  const [r, e] = await Promise.all([
    pool.query(`${POT_SQL} WHERE p.id=$1`, [p.id]),
    pool.query(`SELECT id, type, amount, note, entry_date, pair_id, created_by, created_at FROM pot_entries
      WHERE pot_id=$1 AND deleted_at IS NULL ORDER BY entry_date DESC, created_at DESC`, [p.id])
  ]);
  res.json({ ...r.rows[0], entries: e.rows });
}));

async function updatePot(req, res) {
  const p = await loadRow('pots', req.params.id);
  await requireRole(req, p.space_id, ROLES.MANAGE);
  const name = reqStr((req.body || {}).name, 'Nama pot');
  await pool.query('UPDATE pots SET name=$1, updated_at=now() WHERE id=$2', [name, p.id]);
  const r = await pool.query(`${POT_SQL} WHERE p.id=$1`, [p.id]);
  res.json(r.rows[0]);
}
router.put('/pots/:id', wrap(updatePot));
router.patch('/pots/:id', wrap(updatePot));

router.delete('/pots/:id', wrap(async (req, res) => {
  const p = await loadRow('pots', req.params.id);
  await requireRole(req, p.space_id, ROLES.MANAGE);
  await pool.query('UPDATE pots SET deleted_at=now(), updated_at=now() WHERE id=$1', [p.id]);
  res.json({ ok: true });
}));

async function activePots(db, spaceId, ids) {
  const { rows } = await db.query('SELECT id FROM pots WHERE id = ANY($1) AND space_id=$2 AND deleted_at IS NULL', [ids, spaceId]);
  if (rows.length !== new Set(ids).size) throw bad('Pot tidak ditemukan di space ini');
}

// Alokasi ke beberapa pot sekaligus: { allocations: [{pot_id, amount}], entry_date?, note?, routine? } (atau satu {pot_id, amount})
// routine: true = alokasi rutin bulanan, nominal tiap pot disimpan sebagai default_allocation; false (default) = top-up manual, default tak berubah
router.post('/spaces/:sid/pots/allocate', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.WRITE);
  const b = req.body || {};
  const list = Array.isArray(b.allocations) ? b.allocations : (b.pot_id !== undefined ? [{ pot_id: b.pot_id, amount: b.amount }] : []);
  if (!list.length || list.length > 100) throw bad('allocations wajib diisi (1-100 pot)');
  const rows = list.map(a => {
    if (!a || !isUuid(a.pot_id)) throw bad('pot_id tidak valid');
    const amount = parseAmount(a.amount);
    if (amount === null) throw bad('amount alokasi harus angka > 0 dengan maksimal 2 desimal');
    return { pot_id: a.pot_id, amount };
  });
  const date = b.entry_date === undefined ? todayJkt() : b.entry_date;
  if (!isDate(date)) throw bad('entry_date tidak valid (YYYY-MM-DD)');
  const note = optStr(b.note, 'Catatan', 500);
  if (b.routine !== undefined && typeof b.routine !== 'boolean') throw bad('routine harus true/false');
  const ids = await tx(async c => {
    await activePots(c, req.params.sid, rows.map(r => r.pot_id));
    const out = [];
    for (const r of rows) {
      const e = await c.query(
        `INSERT INTO pot_entries(pot_id,space_id,type,amount,note,entry_date,created_by) VALUES($1,$2,'allocation',$3,$4,$5,$6) RETURNING id`,
        [r.pot_id, req.params.sid, r.amount, note, date, req.user.id]);
      out.push(e.rows[0].id);
      if (b.routine) await c.query('UPDATE pots SET default_allocation=$1 WHERE id=$2', [r.amount, r.pot_id]);
    }
    return out;
  });
  res.status(201).json({ ok: true, entry_ids: ids, budget: await budgetSummary(req.params.sid) });
}));

// Pindah saldo antar pot: dua entri (transfer_out + transfer_in) dalam satu transaksi SQL, diikat pair_id
router.post('/spaces/:sid/pots/transfer', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.WRITE);
  const b = req.body || {};
  if (!isUuid(b.from_pot_id) || !isUuid(b.to_pot_id)) throw bad('from_pot_id dan to_pot_id wajib diisi');
  if (b.from_pot_id === b.to_pot_id) throw bad('Pot asal dan tujuan tidak boleh sama');
  const amount = parseAmount(b.amount);
  if (amount === null) throw bad('amount harus angka > 0 dengan maksimal 2 desimal');
  const date = b.entry_date === undefined ? todayJkt() : b.entry_date;
  if (!isDate(date)) throw bad('entry_date tidak valid (YYYY-MM-DD)');
  const note = optStr(b.note, 'Catatan', 500);
  const pair = crypto.randomUUID();
  await tx(async c => {
    await activePots(c, req.params.sid, [b.from_pot_id, b.to_pot_id]);
    await c.query(`INSERT INTO pot_entries(pot_id,space_id,type,amount,note,entry_date,pair_id,created_by) VALUES($1,$2,'transfer_out',$3,$4,$5,$6,$7)`,
      [b.from_pot_id, req.params.sid, amount, note, date, pair, req.user.id]);
    await c.query(`INSERT INTO pot_entries(pot_id,space_id,type,amount,note,entry_date,pair_id,created_by) VALUES($1,$2,'transfer_in',$3,$4,$5,$6,$7)`,
      [b.to_pot_id, req.params.sid, amount, note, date, pair, req.user.id]);
  });
  const r = await pool.query(`${POT_SQL} WHERE p.id = ANY($1)`, [[b.from_pot_id, b.to_pot_id]]);
  res.status(201).json({ ok: true, pair_id: pair, pots: r.rows });
}));

// batalkan entri pot (alokasi, atau kedua sisi transfer pot sekaligus bila punya pair_id)
router.delete('/pot-entries/:id', wrap(async (req, res) => {
  const e = await loadRow('pot_entries', req.params.id);
  await requireRole(req, e.space_id, ROLES.MANAGE);
  if (e.pair_id) await pool.query('UPDATE pot_entries SET deleted_at=now() WHERE pair_id=$1 AND deleted_at IS NULL', [e.pair_id]);
  else await pool.query('UPDATE pot_entries SET deleted_at=now() WHERE id=$1', [e.id]);
  res.json({ ok: true });
}));

module.exports = { router };
