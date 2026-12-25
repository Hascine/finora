// Import data export Supabase (CSV) ke database Finora.
//   node scripts/import-supabase.js
// Membaca CSV dari FINORA_IMPORT_DIR (.env). Idempoten: baris yang id-nya sudah ada dilewati (ON CONFLICT DO NOTHING),
// jadi aman dijalankan ulang; ke DB kosong menghasilkan salinan utuh termasuk baris soft-deleted.
// Password awal user baru dicetak SEKALI ke FINORA_PASSWORD_FILE (di luar repo), tidak ke stdout.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { readCsv } = require('./lib/csv');

const TABLES = {
  spaces: ['id', 'type', 'name', 'created_by', 'created_at', 'updated_at', 'deleted_at', 'monthly_pot_budget'],
  space_members: ['id', 'space_id', 'user_id', 'role', 'invited_by', 'joined_at', 'created_at', 'updated_at', 'deleted_at'],
  accounts: ['id', 'space_id', 'name', 'type', 'provider', 'account_number', 'initial_balance', 'is_active', 'created_by', 'created_at', 'updated_at', 'deleted_at', 'include_in_total_balance'],
  categories: ['id', 'space_id', 'name', 'type', 'parent_id', 'is_active', 'created_at', 'updated_at', 'deleted_at'],
  pots: ['id', 'space_id', 'name', 'created_by', 'created_at', 'updated_at', 'deleted_at'],
  transactions: ['id', 'space_id', 'account_id', 'category_id', 'created_by', 'type', 'amount', 'transaction_date', 'note', 'created_at', 'updated_at', 'deleted_at', 'pot_id'],
  transfers: ['id', 'from_account_id', 'to_account_id', 'from_space_id', 'to_space_id', 'out_transaction_id', 'in_transaction_id', 'amount', 'transfer_date', 'note', 'created_by', 'created_at', 'updated_at', 'deleted_at', 'counted_as_expense'],
  pot_entries: ['id', 'pot_id', 'space_id', 'type', 'amount', 'note', 'entry_date', 'created_by', 'created_at', 'deleted_at']
};
const CSV_RENAME = { space_members: { user_id: 'profile_id' } }; // kolom DB baru -> kolom CSV lama
const TEST_NAMES = new Set(['invite test', 'test']);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const genPassword = () => Array.from(crypto.randomBytes(14), b => ALPHA[b % ALPHA.length]).join('');

function makeUsername(displayName, id, taken) {
  let base = String(displayName).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18);
  if (base.length < 3) base = ('user' + id.replace(/-/g, '')).slice(0, 12);
  let u = base, n = 2;
  while (taken.has(u)) u = base.slice(0, 18) + n++;
  taken.add(u);
  return u;
}

async function insertRows(c, table, cols, rows) {
  const sql = `INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING`;
  let inserted = 0;
  for (const r of rows) {
    const rename = CSV_RENAME[table] || {};
    const vals = cols.map(k => { const v = r[rename[k] || k]; return v === '' || v === undefined ? null : v; });
    inserted += (await c.query(sql, vals)).rowCount;
  }
  return inserted;
}

async function runImport({ pool, dir, passwordFile, log = console.log }) {
  const t = {};
  for (const n of ['profiles', ...Object.keys(TABLES)]) t[n] = readCsv(dir, n);
  const c = await pool.connect();
  let pwUndo = 0; // 0 = file tidak disentuh, -1 = file baru dibuat, >0 = ukuran semula
  const summary = { inserted: {}, newUsers: [], flags: { testProfiles: [], emptySpaces: [] } };
  try {
    await c.query('BEGIN');
    // ---- users (dari profiles) ----
    const taken = new Set((await c.query('SELECT username FROM users')).rows.map(r => r.username));
    const existing = new Set((await c.query('SELECT id FROM users')).rows.map(r => r.id));
    const creds = [];
    let usersInserted = 0;
    for (const p of t.profiles) {
      if (existing.has(p.id)) continue;
      const username = makeUsername(p.display_name, p.id, taken);
      const password = genPassword();
      const hash = await bcrypt.hash(password, 10);
      usersInserted += (await c.query(
        `INSERT INTO users(id,username,password_hash,display_name,avatar_url,onboarding_completed_at,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [p.id, username, hash, p.display_name.trim() || username, p.avatar_url || null, p.onboarding_completed_at || null, p.created_at, p.updated_at])).rowCount;
      creds.push({ username, password, display_name: p.display_name.trim() });
    }
    summary.inserted.users = usersInserted;
    summary.newUsers = creds.map(x => x.username);
    // ---- tabel lain, urut sesuai FK ----
    t.categories.sort((a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0));
    for (const table of ['spaces', 'space_members', 'accounts', 'categories', 'pots', 'transactions', 'transfers', 'pot_entries'])
      summary.inserted[table] = await insertRows(c, table, TABLES[table], t[table]);
    // ---- password awal (file di luar repo): ditulis SEBELUM commit; bila commit gagal, tulisan dibatalkan ----
    if (creds.length) {
      if (!passwordFile) throw new Error('passwordFile wajib diisi untuk user baru');
      fs.mkdirSync(path.dirname(passwordFile), { recursive: true });
      pwUndo = fs.existsSync(passwordFile) ? fs.statSync(passwordFile).size : -1;
      const body = creds.map(x => [x.username, x.password, x.display_name].join('\t')).join('\n') + '\n';
      fs.appendFileSync(passwordFile, (pwUndo < 0 ? 'username\tpassword_sementara\tnama_tampilan\n' : '') + body, { mode: 0o600 });
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if (pwUndo === -1) fs.rmSync(passwordFile, { force: true }); else if (pwUndo > 0) fs.truncateSync(passwordFile, pwUndo);
    throw e;
  } finally { c.release(); }

  // ---- penandaan untuk laporan (tidak ada yang dihapus) ----
  for (const p of t.profiles) if (TEST_NAMES.has(p.display_name.trim().toLowerCase())) summary.flags.testProfiles.push(`${p.display_name.trim()} (${p.id})`);
  const has = (tbl, col, id) => t[tbl].some(r => r[col] === id);
  for (const s of t.spaces)
    if (!has('accounts', 'space_id', s.id) && !has('transactions', 'space_id', s.id) && !has('pots', 'space_id', s.id) && !has('pot_entries', 'space_id', s.id))
      summary.flags.emptySpaces.push(`${s.name} [${s.type}${s.deleted_at ? ', soft-deleted' : ''}] (${s.id})`);

  log('Import selesai. Baris baru per tabel:');
  for (const [k, v] of Object.entries(summary.inserted)) log(`  ${k.padEnd(14)} ${v}`);
  log(`User login baru: ${summary.newUsers.length}${summary.newUsers.length ? ' -> password sementara ditulis ke ' + passwordFile : ' (tidak ada; password tidak diubah)'}`);
  if (summary.flags.testProfiles.length) log('Profil uji coba (tetap diimport, tidak dihapus):\n  ' + summary.flags.testProfiles.join('\n  '));
  if (summary.flags.emptySpaces.length) log('Space tanpa data apa pun (tetap diimport, tidak dihapus):\n  ' + summary.flags.emptySpaces.join('\n  '));
  return summary;
}

module.exports = { runImport, makeUsername };

if (require.main === module) {
  const pool = require('../src/db');
  const dir = process.env.FINORA_IMPORT_DIR;
  if (!dir) { console.error('FINORA_IMPORT_DIR belum diisi di .env'); process.exit(1); }
  runImport({ pool, dir, passwordFile: process.env.FINORA_PASSWORD_FILE })
    .then(() => pool.end()).catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
}
