// Rekonsiliasi hasil import: saldo dari view baru HARUS sama persis (sen demi sen) dengan
// account_balances_rows.csv (per akun) dan space_balances_rows.csv (per space). Exit code 1 bila ada selisih.
//   node scripts/check-import.js
const { readCsv } = require('./lib/csv');

const cents = v => { // "540000.00" / 540000 -> 54000000 (bilangan bulat, tanpa float)
  const s = String(v).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  const [i, f = ''] = s.replace('-', '').split('.');
  const n = Number(i) * 100 + Number((f + '00').slice(0, 2));
  return s.startsWith('-') ? -n : n;
};
// --redact: sembunyikan nama & nominal (untuk laporan yang di-commit); status tetap ditampilkan
const REDACT = process.argv.includes('--redact');
const fmt = c => (REDACT ? '***' : Number.isNaN(c) ? 'n/a' : (c / 100).toFixed(2));
const label = (name, i, kind) => (REDACT ? `${kind} #${String(i + 1).padStart(2, '0')}` : (name || '?'));
const short = id => id.slice(0, 8);

async function check(pool, dir, log = console.log) {
  let diffs = 0;
  const fail = msg => { diffs++; log('  !! ' + msg); };

  const expAcc = readCsv(dir, 'account_balances'), expSp = readCsv(dir, 'space_balances');
  const accounts = readCsv(dir, 'accounts'), txs = readCsv(dir, 'transactions');

  // hitung ulang dari CSV mentah (cara hitung Lead): initial_balance + transaksi aktif, akun belum dihapus
  const calc = new Map();
  for (const a of accounts) if (!a.deleted_at) calc.set(a.id, cents(a.initial_balance));
  for (const t of txs) {
    if (t.deleted_at || !calc.has(t.account_id)) continue;
    const sign = (t.type === 'income' || t.type === 'transfer_in') ? 1 : -1;
    calc.set(t.account_id, calc.get(t.account_id) + sign * cents(t.amount));
  }

  const act = (await pool.query('SELECT account_id, space_id, balance::text AS balance, include_in_total_balance FROM account_balances')).rows;
  const actMap = new Map(act.map(r => [r.account_id, r]));
  const nameOf = new Map(accounts.map(a => [a.id, a.name]));

  log('\n== Saldo per akun: view baru vs account_balances_rows.csv ==');
  log(['akun'.padEnd(24), 'id'.padEnd(9), 'CSV Supabase'.padStart(16), 'view baru'.padStart(16), 'hitung CSV'.padStart(16), 'status'].join(' '));
  let okAcc = 0;
  for (const [i, e] of expAcc.entries()) {
    const a = actMap.get(e.account_id);
    const ec = cents(e.balance), ac = a ? cents(a.balance) : NaN, cc = calc.get(e.account_id);
    const problems = [];
    if (!a) problems.push('akun tidak ada di view baru');
    else {
      if (ac !== ec) problems.push('saldo beda');
      if (cc !== ec) problems.push('hitung-CSV beda');
      if (a.space_id !== e.space_id) problems.push('space_id beda');
      if (String(a.include_in_total_balance) !== e.include_in_total_balance) problems.push('include_in_total beda');
    }
    if (!problems.length) okAcc++;
    log([label(nameOf.get(e.account_id), i, 'akun').slice(0, 24).padEnd(24), short(e.account_id).padEnd(9), fmt(ec).padStart(16), fmt(ac).padStart(16), fmt(cc).padStart(16), problems.length ? 'BEDA: ' + problems.join(', ') : 'OK'].join(' '));
    if (problems.length) diffs++;
  }
  for (const a of act) if (!expAcc.some(e => e.account_id === a.account_id)) fail(`akun ${short(a.account_id)} ada di view baru tapi tidak di CSV`);
  log(`Akun cocok: ${okAcc}/${expAcc.length}  (view baru memuat ${act.length} akun)`);

  log('\n== Saldo per space: view baru vs space_balances_rows.csv ==');
  const spNames = new Map(readCsv(dir, 'spaces').map(s => [s.id, s.name]));
  const actSp = new Map((await pool.query('SELECT space_id, total_balance::text AS total_balance FROM space_balances')).rows.map(r => [r.space_id, r]));
  log(['space'.padEnd(28), 'id'.padEnd(9), 'CSV Supabase'.padStart(16), 'view baru'.padStart(16), 'status'].join(' '));
  let okSp = 0;
  for (const [i, e] of expSp.entries()) {
    const a = actSp.get(e.space_id);
    const ec = cents(e.total_balance), ac = a ? cents(a.total_balance) : NaN;
    const ok = a && ac === ec;
    if (ok) okSp++; else diffs++;
    log([label(spNames.get(e.space_id), i, 'space').slice(0, 28).padEnd(28), short(e.space_id).padEnd(9), fmt(ec).padStart(16), fmt(ac).padStart(16), ok ? 'OK' : 'BEDA'].join(' '));
  }
  for (const id of actSp.keys()) if (!expSp.some(e => e.space_id === id)) fail(`space ${short(id)} ada di view baru tapi tidak di CSV`);
  log(`Space cocok: ${okSp}/${expSp.length}  (view baru memuat ${actSp.size} space)`);

  log('\n== Jumlah baris per tabel (semua baris termasuk soft-deleted) ==');
  const pairs = [['users', 'profiles'], ['spaces', 'spaces'], ['space_members', 'space_members'], ['accounts', 'accounts'], ['categories', 'categories'],
    ['pots', 'pots'], ['transactions', 'transactions'], ['transfers', 'transfers'], ['pot_entries', 'pot_entries']];
  for (const [tbl, csv] of pairs) {
    const exp = readCsv(dir, csv).length;
    // DB boleh punya lebih banyak (user/space yang dibuat sesudah import); kurang = ada yang hilang
    const n = (await pool.query(`SELECT count(*) AS n FROM ${tbl} WHERE id = ANY($1)`, [readCsv(dir, csv).map(r => r.id)])).rows[0].n;
    log(`  ${tbl.padEnd(14)} CSV ${String(exp).padStart(4)}  DB ${String(n).padStart(4)}  ${n === exp ? 'OK' : 'BEDA'}`);
    if (n !== exp) diffs++;
  }

  log('\n== Konsistensi dua leg transfer ==');
  const bad = (await pool.query(`
    SELECT tr.id FROM transfers tr
    JOIN transactions o ON o.id = tr.out_transaction_id JOIN transactions i ON i.id = tr.in_transaction_id
    WHERE o.type <> 'transfer_out' OR i.type <> 'transfer_in' OR o.amount <> tr.amount OR i.amount <> tr.amount
       OR o.transaction_date <> tr.transfer_date OR i.transaction_date <> tr.transfer_date
       OR (o.deleted_at IS NULL) <> (tr.deleted_at IS NULL) OR (i.deleted_at IS NULL) <> (tr.deleted_at IS NULL)
       OR o.account_id <> tr.from_account_id OR i.account_id <> tr.to_account_id`)).rows;
  const nTr = (await pool.query('SELECT count(*) AS n FROM transfers')).rows[0].n;
  log(`  transfer tidak konsisten: ${bad.length} dari ${nTr}`);
  if (bad.length) diffs++;

  log(diffs ? `\nHASIL: ${diffs} SELISIH — rekonsiliasi GAGAL` : '\nHASIL: LOLOS — semua saldo akun & space cocok persis dengan export Supabase');
  return { ok: diffs === 0, diffs, accounts: [okAcc, expAcc.length], spaces: [okSp, expSp.length] };
}

module.exports = { check, cents };

if (require.main === module) {
  const pool = require('../src/db');
  const dir = process.env.FINORA_IMPORT_DIR;
  if (!dir) { console.error('FINORA_IMPORT_DIR belum diisi di .env'); process.exit(1); }
  check(pool, dir).then(r => pool.end().then(() => process.exit(r.ok ? 0 : 1)))
    .catch(e => { console.error('ERR', e.message); process.exit(2); });
}
