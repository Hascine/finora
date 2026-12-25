// Pengganti RLS Supabase: is_space_member / has_space_role (011) dipindah ke sini.
const pool = require('./db');
const { bad, isUuid } = require('./util');

const ROLES = {
  READ: ['owner', 'admin', 'member', 'viewer'],
  WRITE: ['owner', 'admin', 'member'],   // catat transaksi, kategori, pot, entri pot, transfer keluar
  MANAGE: ['owner', 'admin'],            // akun, ubah/hapus transaksi, ubah/hapus transfer, undangan, pengaturan space
  OWNER: ['owner']
};

// Role aktif user di sebuah space, atau null (bukan anggota / keanggotaan dihapus / space dihapus).
async function getRole(userId, spaceId, db = pool) {
  if (!isUuid(spaceId)) return null;
  const { rows } = await db.query(
    `SELECT m.role FROM space_members m JOIN spaces s ON s.id=m.space_id
     WHERE m.space_id=$1 AND m.user_id=$2 AND m.deleted_at IS NULL AND s.deleted_at IS NULL`, [spaceId, userId]);
  return rows[0] ? rows[0].role : null;
}

// Lempar 403 bila bukan anggota / role tidak cukup. Mengembalikan role.
async function requireRole(req, spaceId, allowed = ROLES.READ, db = pool) {
  const role = await getRole(req.user.id, spaceId, db);
  if (!role) throw bad('Anda bukan anggota space ini', 403);
  if (!allowed.includes(role)) throw bad(`Role ${role} tidak boleh melakukan aksi ini`, 403);
  return role;
}

// Muat satu baris berdasarkan id (dengan space_id), 404 bila tidak ada / sudah dihapus.
async function loadRow(table, id, { includeDeleted = false, db = pool } = {}) {
  if (!isUuid(id)) throw bad('Data tidak ditemukan', 404);
  const { rows } = await db.query(`SELECT * FROM ${table} WHERE id=$1${includeDeleted ? '' : ' AND deleted_at IS NULL'}`, [id]);
  if (!rows[0]) throw bad('Data tidak ditemukan', 404);
  return rows[0];
}

module.exports = { ROLES, getRole, requireRole, loadRow };
