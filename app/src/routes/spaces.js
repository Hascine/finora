// Space, anggota & role, undangan (port create_collaborative_space / redeem_invite, 017; RLS 012; guard 013/020)
const express = require('express');
const pool = require('../db');
const { ROLES, getRole, requireRole } = require('../access');
const { bad, wrap, isUuid, reqStr, parseAmount } = require('../util');
const { seedDefaultCategories } = require('../seed');

const router = express.Router();
const MEMBER_ROLES = ['owner', 'admin', 'member', 'viewer'];

async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

const SPACE_SQL = `SELECT s.id, s.type, s.name, s.monthly_pot_budget, s.created_by, s.created_at, s.updated_at, m.role,
  COALESCE(sb.total_balance, 0) AS total_balance
  FROM space_members m JOIN spaces s ON s.id = m.space_id
  LEFT JOIN space_balances sb ON sb.space_id = s.id`;

router.get('/spaces', wrap(async (req, res) => {
  const { rows } = await pool.query(`${SPACE_SQL} WHERE m.user_id=$1 AND m.deleted_at IS NULL AND s.deleted_at IS NULL
    ORDER BY (s.type='PERSONAL') DESC, s.created_at`, [req.user.id]);
  res.json(rows);
}));

router.post('/spaces', wrap(async (req, res) => {
  const name = reqStr((req.body || {}).name, 'Nama space');
  const id = await tx(async c => {
    const s = await c.query("INSERT INTO spaces(type,name,created_by) VALUES('COLLABORATIVE',$1,$2) RETURNING id", [name, req.user.id]);
    await c.query("INSERT INTO space_members(space_id,user_id,role) VALUES($1,$2,'owner')", [s.rows[0].id, req.user.id]);
    await seedDefaultCategories(c, s.rows[0].id);
    return s.rows[0].id;
  });
  const { rows } = await pool.query(`${SPACE_SQL} WHERE s.id=$1 AND m.user_id=$2 AND m.deleted_at IS NULL`, [id, req.user.id]);
  res.status(201).json(rows[0]);
}));

router.get('/spaces/:sid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query(`${SPACE_SQL} WHERE s.id=$1 AND m.user_id=$2 AND m.deleted_at IS NULL`, [req.params.sid, req.user.id]);
  res.json(rows[0]);
}));

router.patch('/spaces/:sid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.MANAGE);
  const b = req.body || {};
  const sets = [], vals = [];
  if (b.name !== undefined) { vals.push(reqStr(b.name, 'Nama space')); sets.push(`name=$${vals.length}`); }
  if (b.monthly_pot_budget !== undefined) {
    let v = null;
    if (b.monthly_pot_budget !== null && b.monthly_pot_budget !== '') {
      v = parseAmount(b.monthly_pot_budget, { allowZero: true });
      if (v === null) throw bad('monthly_pot_budget harus angka >= 0 dengan maksimal 2 desimal');
    }
    vals.push(v); sets.push(`monthly_pot_budget=$${vals.length}`);
  }
  if (!sets.length) throw bad('Tidak ada yang diubah');
  vals.push(req.params.sid);
  await pool.query(`UPDATE spaces SET ${sets.join(',')}, updated_at=now() WHERE id=$${vals.length}`, vals);
  const { rows } = await pool.query(`${SPACE_SQL} WHERE s.id=$1 AND m.user_id=$2 AND m.deleted_at IS NULL`, [req.params.sid, req.user.id]);
  res.json(rows[0]);
}));

// hapus space (soft): hanya owner; space PERSONAL ditolak trigger. (Supabase lama: admin pun bisa lewat policy spaces_update.)
router.delete('/spaces/:sid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.OWNER);
  const { rows } = await pool.query('SELECT type FROM spaces WHERE id=$1', [req.params.sid]);
  if (rows[0].type === 'PERSONAL') throw bad('Space pribadi tidak bisa dihapus', 409);
  await pool.query('UPDATE spaces SET deleted_at=now(), updated_at=now() WHERE id=$1', [req.params.sid]);
  res.json({ ok: true });
}));

// ---------- anggota ----------
router.get('/spaces/:sid/members', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query(
    `SELECT m.id, m.user_id, u.username, u.display_name, m.role, m.joined_at, m.invited_by
     FROM space_members m JOIN users u ON u.id=m.user_id
     WHERE m.space_id=$1 AND m.deleted_at IS NULL ORDER BY m.joined_at, m.created_at`, [req.params.sid]);
  res.json(rows);
}));

async function loadMember(sid, mid) {
  if (!isUuid(mid)) throw bad('Anggota tidak ditemukan', 404);
  const { rows } = await pool.query('SELECT m.*, s.type AS space_type FROM space_members m JOIN spaces s ON s.id=m.space_id WHERE m.id=$1 AND m.space_id=$2 AND m.deleted_at IS NULL', [mid, sid]);
  if (!rows[0]) throw bad('Anggota tidak ditemukan', 404);
  return rows[0];
}
const guardMsg = e => {
  if (e.code === 'P0001') throw bad(e.message, 409); // pesan dari trigger guard_membership_changes
  throw e;
};

router.patch('/spaces/:sid/members/:mid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.OWNER); // hanya owner yang boleh mengubah role (guard 020)
  const m = await loadMember(req.params.sid, req.params.mid);
  if (m.space_type === 'PERSONAL') throw bad('Keanggotaan space pribadi tidak bisa diubah', 409);
  const role = (req.body || {}).role;
  if (!MEMBER_ROLES.includes(role)) throw bad('role harus salah satu dari: ' + MEMBER_ROLES.join(', '));
  try { await pool.query('UPDATE space_members SET role=$1, updated_at=now() WHERE id=$2', [role, m.id]); } catch (e) { guardMsg(e); }
  res.json({ ok: true, id: m.id, role });
}));

router.delete('/spaces/:sid/members/:mid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.OWNER);
  const m = await loadMember(req.params.sid, req.params.mid);
  if (m.space_type === 'PERSONAL') throw bad('Keanggotaan space pribadi tidak bisa diubah', 409);
  try { await pool.query('UPDATE space_members SET deleted_at=now(), updated_at=now() WHERE id=$1', [m.id]); } catch (e) { guardMsg(e); }
  res.json({ ok: true });
}));

// keluar dari space sendiri
router.post('/spaces/:sid/leave', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const { rows } = await pool.query('SELECT id FROM space_members WHERE space_id=$1 AND user_id=$2 AND deleted_at IS NULL', [req.params.sid, req.user.id]);
  try { await pool.query('UPDATE space_members SET deleted_at=now(), updated_at=now() WHERE id=$1', [rows[0].id]); } catch (e) { guardMsg(e); }
  res.json({ ok: true });
}));

// ---------- undangan space ----------
router.get('/spaces/:sid/invites', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.MANAGE);
  const { rows } = await pool.query(
    `SELECT id, code, role, max_uses, uses_count, expires_at, revoked_at, created_by, created_at,
       (revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR uses_count < max_uses)) AS active
     FROM space_invites WHERE space_id=$1 ORDER BY created_at DESC`, [req.params.sid]);
  res.json(rows);
}));

router.post('/spaces/:sid/invites', wrap(async (req, res) => {
  const myRole = await requireRole(req, req.params.sid, ROLES.MANAGE);
  const { rows: sp } = await pool.query('SELECT type FROM spaces WHERE id=$1', [req.params.sid]);
  if (sp[0].type !== 'COLLABORATIVE') throw bad('Undangan hanya untuk space kolaboratif', 409);
  const b = req.body || {};
  const role = b.role === undefined ? 'member' : b.role;
  if (!['admin', 'member', 'viewer'].includes(role)) throw bad('role undangan harus admin, member, atau viewer');
  // admin tak boleh mengundang admin lain / menaikkan hak (Supabase lama membolehkan role apa pun termasuk owner)
  if (role === 'admin' && myRole !== 'owner') throw bad('Hanya owner yang boleh membuat undangan role admin', 403);
  let maxUses = null;
  if (b.max_uses !== undefined && b.max_uses !== null) {
    if (!Number.isInteger(b.max_uses) || b.max_uses < 1 || b.max_uses > 1000) throw bad('max_uses harus bilangan bulat 1-1000');
    maxUses = b.max_uses;
  }
  let days = 7;
  if (b.expires_in_days !== undefined && b.expires_in_days !== null) {
    if (!Number.isInteger(b.expires_in_days) || b.expires_in_days < 1 || b.expires_in_days > 365) throw bad('expires_in_days harus bilangan bulat 1-365');
    days = b.expires_in_days;
  }
  const { rows } = await pool.query(
    `INSERT INTO space_invites(space_id,role,created_by,max_uses,expires_at) VALUES($1,$2,$3,$4, now() + ($5 || ' days')::interval)
     RETURNING id, code, role, max_uses, uses_count, expires_at, created_at`, [req.params.sid, role, req.user.id, maxUses, String(days)]);
  res.status(201).json({ ...rows[0], link: `/invite/${rows[0].code}` });
}));

router.delete('/spaces/:sid/invites/:iid', wrap(async (req, res) => {
  await requireRole(req, req.params.sid, ROLES.MANAGE);
  if (!isUuid(req.params.iid)) throw bad('Undangan tidak ditemukan', 404);
  const r = await pool.query('UPDATE space_invites SET revoked_at=COALESCE(revoked_at, now()), updated_at=now() WHERE id=$1 AND space_id=$2', [req.params.iid, req.params.sid]);
  if (!r.rowCount) throw bad('Undangan tidak ditemukan', 404);
  res.json({ ok: true });
}));

// pratinjau undangan (untuk halaman /invite/:code): hanya nama space & role, bukan data keuangan
router.get('/invites/:code', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.role, s.name AS space_name, s.type, i.expires_at,
       (i.revoked_at IS NULL AND (i.expires_at IS NULL OR i.expires_at > now()) AND (i.max_uses IS NULL OR i.uses_count < i.max_uses) AND s.deleted_at IS NULL) AS valid
     FROM space_invites i JOIN spaces s ON s.id=i.space_id WHERE i.code=$1`, [req.params.code]);
  if (!rows[0]) throw bad('Kode undangan tidak ditemukan', 404);
  res.json(rows[0]);
}));

router.post('/invites/redeem', wrap(async (req, res) => {
  const code = (req.body || {}).code;
  if (typeof code !== 'string' || !code.trim()) throw bad('Kode undangan wajib diisi');
  const spaceId = await tx(async c => {
    const { rows: pre } = await c.query('SELECT i.*, s.deleted_at AS space_deleted FROM space_invites i JOIN spaces s ON s.id=i.space_id WHERE i.code=$1', [code.trim()]);
    const inv = pre[0];
    if (!inv || inv.space_deleted) throw bad('Kode undangan tidak valid', 404);
    if (inv.revoked_at) throw bad('Undangan sudah dicabut', 410);
    if (inv.expires_at && new Date(inv.expires_at) < new Date()) throw bad('Undangan sudah kedaluwarsa', 410);
    if (await getRole(req.user.id, inv.space_id, c)) throw bad('Anda sudah menjadi anggota space ini', 409);
    // klaim satu pemakaian secara atomik (Supabase lama: baca-lalu-tulis uses_count, bisa melebihi max_uses saat balapan)
    const claim = await c.query(
      `UPDATE space_invites SET uses_count=uses_count+1, updated_at=now()
       WHERE id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR uses_count < max_uses) RETURNING id`, [inv.id]);
    if (!claim.rows[0]) throw bad('Undangan sudah mencapai batas pemakaian', 410);
    await c.query('INSERT INTO space_members(space_id,user_id,role,invited_by) VALUES($1,$2,$3,$4)', [inv.space_id, req.user.id, inv.role, inv.created_by]);
    return inv.space_id;
  });
  res.json({ ok: true, space_id: spaceId });
}));

module.exports = { router, tx };
