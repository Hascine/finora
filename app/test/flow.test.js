// Tes alur Finora tahap 1. Jalankan: npm test  (memakai DB finora_test; import data asli ke DB tes lalu uji API)
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { pool, resetDb, tmpPasswordFile, readPasswords, makeClient, IMPORT_DIR, c2 } = require('./helpers');
const { runImport } = require('../scripts/import-supabase');
const { check } = require('../scripts/check-import');
const { hashCode } = require('../src/invite');

let server, base, pwFile, pw;
const quiet = () => {};
const actor = {}; // username -> client
const A = n => actor[n];

async function login(name) {
  const cl = makeClient(base);
  const r = await cl.post('/api/login', { username: name, password: pw[name] });
  assert.equal(r.status, 200, `login ${name}: ${JSON.stringify(r.body)}`);
  actor[name] = cl;
  return cl;
}
const balOf = async (cl, accId) => (await cl.get(`/api/accounts/${accId}`)).body.balance;
const personalOf = async cl => (await cl.get('/api/spaces')).body.find(s => s.type === 'PERSONAL');
const dbCount = async (sql, vals) => (await pool.query(sql, vals)).rows[0].n;

before(async () => {
  await resetDb();
  pwFile = tmpPasswordFile();
  await runImport({ pool, dir: IMPORT_DIR, passwordFile: pwFile, log: quiet });
  pw = readPasswords(pwFile);
  const app = require('../src/server');
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await new Promise(r => server.close(r));
  await pool.end();
  if (pwFile) fs.rmSync(require('path').dirname(pwFile), { recursive: true, force: true });
});

describe('1. import & rekonsiliasi', () => {
  it('rekonsiliasi lolos: 25/25 akun dan semua space cocok persis', async () => {
    const r = await check(pool, IMPORT_DIR, quiet);
    assert.equal(r.ok, true);
    assert.deepEqual(r.accounts, [25, 25]);
    assert.equal(r.spaces[0], r.spaces[1]);
  });
  it('semua baris soft-deleted ikut terimport (deleted_at tetap terisi)', async () => {
    assert.equal(await dbCount('SELECT count(*) AS n FROM transactions WHERE deleted_at IS NOT NULL'), 39);
    assert.equal(await dbCount('SELECT count(*) AS n FROM accounts WHERE deleted_at IS NOT NULL'), 11);
    assert.equal(await dbCount('SELECT count(*) AS n FROM transfers WHERE deleted_at IS NOT NULL'), 12);
  });
  it('rekonsiliasi benar-benar mendeteksi selisih (exit != 0 lewat ok=false)', async () => {
    await pool.query("UPDATE accounts SET initial_balance = initial_balance + 1 WHERE id='023b5c90-0b35-4ace-9ee7-ad80312a13a4'");
    const r = await check(pool, IMPORT_DIR, quiet);
    await pool.query("UPDATE accounts SET initial_balance = initial_balance - 1 WHERE id='023b5c90-0b35-4ace-9ee7-ad80312a13a4'");
    assert.equal(r.ok, false);
    assert.equal((await check(pool, IMPORT_DIR, quiet)).ok, true);
  });
  it('idempoten: import ulang tidak menambah baris dan tidak menyentuh password', async () => {
    const before = fs.readFileSync(pwFile, 'utf8');
    const s = await runImport({ pool, dir: IMPORT_DIR, passwordFile: pwFile, log: quiet });
    assert.ok(Object.values(s.inserted).every(n => n === 0), JSON.stringify(s.inserted));
    assert.equal(fs.readFileSync(pwFile, 'utf8'), before);
  });
  it('username unik: dua profil "Invite Test" tidak bentrok, "Member1 " jadi "member1"', async () => {
    const u = (await pool.query('SELECT username FROM users ORDER BY username')).rows.map(r => r.username);
    assert.equal(new Set(u).size, u.length);
    assert.ok(u.includes('member1') && u.includes('invitetest') && u.includes('invitetest2'), u.join());
  });
  it('password tersimpan sebagai bcrypt dan tidak bocor ke baris users', async () => {
    const r = (await pool.query("SELECT password_hash FROM users WHERE username='member1'")).rows[0];
    assert.ok(r.password_hash.startsWith('$2') && await bcrypt.compare(pw.member1, r.password_hash));
  });
});

describe('2. auth', () => {
  it('health 200 tanpa login', async () => {
    const r = await makeClient(base).get('/api/health');
    assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  });
  it('endpoint lain tanpa sesi -> 401', async () => {
    const cl = makeClient(base);
    for (const u of ['/api/spaces', '/api/spaces/20420ba1-5dd7-4b91-9f2a-bd8304d59921/transactions', '/api/accounts/x'])
      assert.equal((await cl.get(u)).status, 401, u);
  });
  it('password salah ditolak 401, benar sukses, /me menampilkan user', async () => {
    assert.equal((await makeClient(base).post('/api/login', { username: 'member1', password: 'salah-salah' })).status, 401);
    for (const n of ['badzlinmaladzi', 'member1', 'member2', 'test', 'member3']) await login(n);
    const me = await A('member1').get('/api/me');
    assert.equal(me.body.user.username, 'member1'); assert.equal(me.body.user.password_hash, undefined);
  });
  it('ganti password sendiri: password lama salah ditolak, benar berhasil, login ulang dengan baru', async () => {
    const cl = A('member3');
    assert.equal((await cl.post('/api/me/password', { old_password: 'bukan', new_password: 'passwordbaru123' })).status, 403);
    assert.equal((await cl.post('/api/me/password', { old_password: pw.member3, new_password: 'pendek' })).status, 400);
    assert.equal((await cl.post('/api/me/password', { old_password: pw.member3, new_password: 'passwordbaru123' })).status, 200);
    assert.equal((await makeClient(base).post('/api/login', { username: 'member3', password: pw.member3 })).status, 401);
    assert.equal((await makeClient(base).post('/api/login', { username: 'member3', password: 'passwordbaru123' })).status, 200);
  });
  it('logout mencabut sesi', async () => {
    const cl = makeClient(base);
    await cl.post('/api/login', { username: 'invitetest', password: pw.invitetest });
    assert.equal((await cl.get('/api/spaces')).status, 200);
    await cl.post('/api/logout');
    assert.equal((await cl.get('/api/spaces')).status, 401);
  });
  it('registrasi dengan kode undangan sekali pakai membuat user + space pribadi + kategori', async () => {
    await pool.query('INSERT INTO signup_invites(code_hash) VALUES($1)', [hashCode('ABCD-2345')]);
    const cl = makeClient(base);
    assert.equal((await cl.post('/api/register', { code: 'SALAH', username: 'baru1', password: 'passwordku123' })).status, 400);
    const ok = await cl.post('/api/register', { code: 'abcd2345', username: 'baru1', password: 'passwordku123', display_name: 'Baru Satu' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const sp = await personalOf(cl);
    assert.ok(sp && sp.role === 'owner');
    assert.ok((await cl.get(`/api/spaces/${sp.id}/categories`)).body.length >= 8);
    assert.equal((await makeClient(base).post('/api/register', { code: 'ABCD2345', username: 'baru2', password: 'passwordku123' })).status, 400); // sudah dipakai
  });
});

describe('3. transaksi -> saldo', () => {
  let sp, acc, cat, txId;
  it('buat transaksi mengubah saldo akun & space; ubah & hapus mengembalikannya', async () => {
    const cl = A('badzlinmaladzi');
    sp = await personalOf(cl);
    const accs = (await cl.get(`/api/spaces/${sp.id}/accounts`)).body;
    acc = accs.accounts.find(a => a.is_active && a.include_in_total_balance);
    cat = (await cl.get(`/api/spaces/${sp.id}/categories?type=expense`)).body[0];
    const b0 = c2(acc.balance), tot0 = c2(accs.total_balance);

    const r = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount: 12345.67, transaction_date: '2026-11-01', category_id: cat.id, note: 'tes kopi' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    txId = r.body.id;
    assert.equal(r.body.created_by_name, 'Badzlin Maladzi');
    assert.equal(c2(await balOf(cl, acc.id)), b0 - 1234567);
    assert.equal(c2((await cl.get(`/api/spaces/${sp.id}/accounts`)).body.total_balance), tot0 - 1234567);

    assert.equal((await cl.put(`/api/transactions/${txId}`, { amount: 20000 })).status, 200);
    assert.equal(c2(await balOf(cl, acc.id)), b0 - 2000000);
    const inc = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'income', amount: 50000.5, transaction_date: '2026-11-01' });
    assert.equal(c2(await balOf(cl, acc.id)), b0 - 2000000 + 5000050);
    await cl.del(`/api/transactions/${inc.body.id}`);
    await cl.del(`/api/transactions/${txId}`);
    assert.equal(c2(await balOf(cl, acc.id)), b0);
    assert.equal((await cl.get(`/api/transactions/${txId}`)).status, 404); // soft delete: tidak terlihat
    assert.equal(await dbCount('SELECT count(*) AS n FROM transactions WHERE id=$1 AND deleted_at IS NOT NULL', [txId]), 1);
  });
  it('validasi: jumlah 0/negatif/3 desimal/teks, tanggal salah, tipe transfer ditolak', async () => {
    const cl = A('badzlinmaladzi');
    const post = b => cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', transaction_date: '2026-11-01', ...b });
    for (const amount of [0, -5, 1.234, 'abc', null, 1e15]) assert.equal((await post({ amount })).status, 400, String(amount));
    assert.equal((await post({ amount: 10, transaction_date: '2026-13-45' })).status, 400);
    assert.equal((await post({ amount: 10, type: 'transfer_out' })).status, 400);
  });
  it('rujukan lintas space ditolak (kategori / akun / pot milik space lain)', async () => {
    const cl = A('badzlinmaladzi');
    const m1 = A('member1'); const nsp = await personalOf(m1);
    const m1Cat = (await m1.get(`/api/spaces/${nsp.id}/categories?type=expense`)).body[0];
    const m1Acc = (await m1.get(`/api/spaces/${nsp.id}/accounts`)).body.accounts[0];
    const r1 = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount: 1, category_id: m1Cat.id });
    assert.equal(r1.status, 400);
    const r2 = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: m1Acc.id, type: 'expense', amount: 1 });
    assert.equal(r2.status, 400);
    const incCat = (await cl.get(`/api/spaces/${sp.id}/categories?type=income`)).body[0];
    assert.equal((await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount: 1, category_id: incCat.id })).status, 400); // tipe tak cocok
  });
  it('filter: periode, akun, kategori, cari note (termasuk karakter %), paginasi', async () => {
    const cl = A('badzlinmaladzi');
    const mk = (amount, note, date, extra = {}) => cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount, note, transaction_date: date, ...extra });
    await mk(1000, 'Makan siang 100%', '2026-11-01', { category_id: cat.id });
    await mk(2000, 'Makan malam', '2026-10-15');
    await mk(3000, 'Bensin', '2025-03-03');
    const list = q => cl.get(`/api/spaces/${sp.id}/transactions?${q}`);
    const day = await list('period=day&date=2026-11-01&account_id=' + acc.id);
    assert.ok(day.body.items.every(t => t.transaction_date === '2026-11-01'));
    assert.equal(day.body.items.filter(t => t.note === 'Makan siang 100%').length, 1);
    const month = await list('period=month&date=2026-10-20&q=makan');
    assert.deepEqual(month.body.items.map(t => t.note), ['Makan malam']);
    assert.equal(month.body.range.start, '2026-10-01'); assert.equal(month.body.range.end, '2026-10-31');
    const pct = await list('q=' + encodeURIComponent('100%'));
    assert.equal(pct.body.total, 1);
    const wild = await list('q=' + encodeURIComponent('%'));
    assert.equal(wild.body.total, 1, '% harus dicari harfiah, bukan wildcard');
    const year = await list('period=year&date=2025-06-01&type=expense');
    assert.deepEqual(year.body.items.map(t => t.note), ['Bensin']);
    const byCat = await list('category_id=' + cat.id + '&period=month&date=2026-11-05');
    assert.ok(byCat.body.items.length >= 1 && byCat.body.items.every(t => t.category_id === cat.id));
    const unc = await list('category_id=uncategorized&q=bensin');
    assert.equal(unc.body.total, 1);
    const p1 = await list('per_page=2&page=1'), p2 = await list('per_page=2&page=2');
    assert.equal(p1.body.items.length, 2); assert.ok(p1.body.has_more);
    assert.notEqual(p1.body.items[0].id, p2.body.items[0].id);
    assert.equal((await list('period=century')).status, 400);
    assert.equal((await list('per_page=9999')).status, 400);
  });
});

describe('4. transfer lintas space (dua leg konsisten, edit, hapus)', () => {
  let cl, fz, badzSp, fzSp, shared, badzAcc, sharedAcc, fzAcc, tr, hold;
  const legs = async id => (await pool.query(
    `SELECT o.amount AS oa, o.deleted_at AS od, o.account_id AS oacc, o.space_id AS osp, o.pot_id AS opot, i.amount AS ia, i.deleted_at AS idl, i.account_id AS iacc, i.space_id AS isp, t.deleted_at AS td, t.amount AS ta, t.counted_as_expense AS ce
     FROM transfers t JOIN transactions o ON o.id=t.out_transaction_id JOIN transactions i ON i.id=t.in_transaction_id WHERE t.id=$1`, [id])).rows[0];

  before(async () => {
    cl = A('badzlinmaladzi'); fz = A('member2');
    badzSp = await personalOf(cl); fzSp = await personalOf(fz);
    // space kolaboratif baru: Badz owner, Member2 anggota
    shared = (await cl.post('/api/spaces', { name: 'Keluarga Tes' })).body;
    const inv = (await cl.post(`/api/spaces/${shared.id}/invites`, { role: 'member' })).body;
    assert.equal((await fz.post('/api/invites/redeem', { code: inv.code })).status, 200);
    sharedAcc = (await cl.post(`/api/spaces/${shared.id}/accounts`, { name: 'Kas Keluarga', type: 'cash', initial_balance: 1000000 })).body;
    badzAcc = (await cl.get(`/api/spaces/${badzSp.id}/accounts`)).body.accounts.find(a => a.is_active);
    fzAcc = (await fz.get(`/api/spaces/${fzSp.id}/accounts`)).body.accounts.find(a => a.is_active);
    hold = { shared: sharedAcc.balance, badz: badzAcc.balance, fz: fzAcc.balance };
  });

  it('transfer dari space bersama ke dompet pribadi anggota lain (counted_as_expense): dua leg, saldo bergerak', async () => {
    const targets = (await cl.get(`/api/spaces/${shared.id}/transfer-targets`)).body;
    assert.ok(targets.some(t => t.account_id === fzAcc.id), 'akun pribadi Member2 harus terjangkau dari space bersama');
    const r = await cl.post('/api/transfers', { from_account_id: sharedAcc.id, to_account_id: fzAcc.id, amount: 150000, transfer_date: '2026-11-01', note: 'uang saku', counted_as_expense: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    tr = r.body;
    const l = await legs(tr.id);
    assert.equal(l.oa, 150000); assert.equal(l.ia, 150000);
    assert.equal(l.oacc, sharedAcc.id); assert.equal(l.iacc, fzAcc.id);
    assert.equal(l.osp, shared.id); assert.equal(l.isp, fzSp.id);
    assert.equal(c2(await balOf(cl, sharedAcc.id)), c2(hold.shared) - 15000000);
    assert.equal(c2(await balOf(fz, fzAcc.id)), c2(hold.fz) + 15000000);
    // dihitung sebagai pengeluaran space pengirim di laporan
    const rep = await cl.get(`/api/spaces/${shared.id}/reports/summary?period=month&date=2026-11-10`);
    assert.equal(rep.body.transfers_as_expense, 150000); assert.equal(rep.body.total_expense, 150000);
    assert.ok(rep.body.expense_by_category.some(c => c.is_transfer && c.amount === 150000));
    // tampil di daftar transaksi kedua space dengan transfer_id
    const l1 = await cl.get(`/api/spaces/${shared.id}/transactions?type=transfer`);
    assert.ok(l1.body.items.some(t => t.type === 'transfer_out' && t.transfer_id === tr.id));
    const l2 = await fz.get(`/api/spaces/${fzSp.id}/transactions?type=transfer_in`);
    assert.ok(l2.body.items.some(t => t.transfer_id === tr.id));
  });
  it('edit transfer mengubah kedua leg bersama; field yang tak dikirim tidak direset', async () => {
    const r = await cl.put(`/api/transfers/${tr.id}`, { amount: 90000.5, note: 'revisi' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.counted_as_expense, true, 'counted_as_expense tidak boleh reset ke false');
    const l = await legs(tr.id);
    assert.equal(l.oa, 90000.5); assert.equal(l.ia, 90000.5);
    assert.equal(c2(await balOf(cl, sharedAcc.id)), c2(hold.shared) - 9000050);
    assert.equal(c2(await balOf(fz, fzAcc.id)), c2(hold.fz) + 9000050);
    assert.equal((await cl.put(`/api/transfers/${tr.id}`, { counted_as_expense: false })).body.counted_as_expense, false);
    assert.equal((await cl.put(`/api/transfers/${tr.id}`, { amount: 0 })).status, 400);
  });
  it('leg transfer tak bisa diubah/dihapus langsung (API 409, trigger DB menolak)', async () => {
    const o = (await pool.query('SELECT out_transaction_id AS id FROM transfers WHERE id=$1', [tr.id])).rows[0].id;
    assert.equal((await cl.put(`/api/transactions/${o}`, { amount: 1 })).status, 409);
    assert.equal((await cl.del(`/api/transactions/${o}`)).status, 409);
    await assert.rejects(pool.query('UPDATE transactions SET amount=1 WHERE id=$1', [o]), /transfer functions/);
  });
  it('penerima (bukan admin sisi pengirim) tidak bisa edit/hapus; anggota pengirim boleh melihat', async () => {
    assert.equal((await fz.put(`/api/transfers/${tr.id}`, { amount: 5 })).status, 403);
    assert.equal((await fz.del(`/api/transfers/${tr.id}`)).status, 403);
    assert.equal((await fz.get(`/api/transfers/${tr.id}`)).status, 200);
    assert.equal((await A('member1').get(`/api/transfers/${tr.id}`)).status, 403);
  });
  it('hapus transfer: kedua leg ter-soft-delete, saldo kembali', async () => {
    assert.equal((await cl.del(`/api/transfers/${tr.id}`)).status, 200);
    const l = await legs(tr.id);
    assert.ok(l.od && l.idl && l.td);
    assert.equal(c2(await balOf(cl, sharedAcc.id)), c2(hold.shared));
    assert.equal(c2(await balOf(fz, fzAcc.id)), c2(hold.fz));
    assert.equal((await cl.get(`/api/transfers/${tr.id}`)).status, 404);
  });
  it('tujuan tidak terjangkau -> 403; sumber bukan milik -> 403; akun sama / pot space lain -> 400', async () => {
    const m1 = A('member1'); const nsp = await personalOf(m1);
    const m1Acc = (await m1.get(`/api/spaces/${nsp.id}/accounts`)).body.accounts.find(a => a.is_active);
    assert.equal((await cl.post('/api/transfers', { from_account_id: badzAcc.id, to_account_id: m1Acc.id, amount: 10 })).status, 403);
    assert.equal((await fz.post('/api/transfers', { from_account_id: badzAcc.id, to_account_id: fzAcc.id, amount: 10 })).status, 403);
    assert.equal((await cl.post('/api/transfers', { from_account_id: badzAcc.id, to_account_id: badzAcc.id, amount: 10 })).status, 400);
    const otherPot = (await m1.post(`/api/spaces/${nsp.id}/pots`, { name: 'Pot Member1' })).body;
    assert.equal((await cl.post('/api/transfers', { from_account_id: sharedAcc.id, to_account_id: fzAcc.id, amount: 10, pot_id: otherPot.id })).status, 400);
  });
  it('atomik: bila insert terakhir gagal, kedua leg ikut dibatalkan (rollback)', async () => {
    const n0 = await dbCount('SELECT count(*) AS n FROM transactions'), t0 = await dbCount('SELECT count(*) AS n FROM transfers');
    await pool.query(`CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$;
      CREATE TRIGGER trg_boom BEFORE INSERT ON transfers FOR EACH ROW EXECUTE FUNCTION boom()`);
    try {
      const r = await cl.post('/api/transfers', { from_account_id: sharedAcc.id, to_account_id: fzAcc.id, amount: 777 });
      assert.ok(r.status >= 400, 'harus gagal');
    } finally { await pool.query('DROP TRIGGER trg_boom ON transfers; DROP FUNCTION boom()'); }
    assert.equal(await dbCount('SELECT count(*) AS n FROM transactions'), n0, 'leg yatim tersisa');
    assert.equal(await dbCount('SELECT count(*) AS n FROM transfers'), t0);
    assert.equal(c2(await balOf(cl, sharedAcc.id)), c2(hold.shared));
  });
  it('transfer antar akun sendiri di satu space (tanpa counted_as_expense) tidak masuk pengeluaran laporan', async () => {
    const a2 = (await cl.post(`/api/spaces/${shared.id}/accounts`, { name: 'Bank', type: 'bank' })).body;
    const r = await cl.post('/api/transfers', { from_account_id: sharedAcc.id, to_account_id: a2.id, amount: 5000, transfer_date: '2026-11-02' });
    assert.equal(r.status, 201);
    const rep = await cl.get(`/api/spaces/${shared.id}/reports/summary?period=month&date=2026-11-02`);
    assert.equal(rep.body.total_expense, 0);
    assert.equal((await cl.get(`/api/spaces/${shared.id}/accounts`)).body.total_balance, 1000000); // internal: total tetap
    await cl.del(`/api/transfers/${r.body.id}`);
  });
});

describe('5. pot', () => {
  let cl, sp, a, b, acc;
  it('buat pot, alokasi, saldo, anggaran bulanan', async () => {
    cl = A('badzlinmaladzi'); sp = await personalOf(cl);
    acc = (await cl.get(`/api/spaces/${sp.id}/accounts`)).body.accounts.find(x => x.is_active);
    a = (await cl.post(`/api/spaces/${sp.id}/pots`, { name: 'Pot A' })).body;
    b = (await cl.post(`/api/spaces/${sp.id}/pots`, { name: 'Pot B' })).body;
    assert.equal(a.balance, 0);
    assert.equal((await cl.patch(`/api/spaces/${sp.id}`, { monthly_pot_budget: 1000000 })).status, 200);
    const today = (await cl.get('/api/me')).body.today;
    const r = await cl.post(`/api/spaces/${sp.id}/pots/allocate`, { allocations: [{ pot_id: a.id, amount: 300000 }, { pot_id: b.id, amount: 200000 }], entry_date: today, note: 'gaji' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.budget.allocated_this_month >= 500000, true);
    const list = (await cl.get(`/api/spaces/${sp.id}/pots`)).body;
    assert.equal(list.pots.find(p => p.id === a.id).balance, 300000);
    assert.equal(list.pots.find(p => p.id === b.id).balance, 200000);
    assert.equal(list.budget.monthly_pot_budget, 1000000);
    assert.equal(list.budget.remaining, 1000000 - list.budget.allocated_this_month);
  });
  it('transfer antar pot: saldo bergerak, dua entri berpasangan; hapus entri membatalkan keduanya', async () => {
    const r = await cl.post(`/api/spaces/${sp.id}/pots/transfer`, { from_pot_id: a.id, to_pot_id: b.id, amount: 50000 });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let p = (await cl.get(`/api/spaces/${sp.id}/pots`)).body.pots;
    assert.equal(p.find(x => x.id === a.id).balance, 250000); assert.equal(p.find(x => x.id === b.id).balance, 250000);
    const entries = (await cl.get(`/api/pots/${a.id}`)).body.entries;
    const out = entries.find(e => e.type === 'transfer_out');
    assert.equal((await cl.del(`/api/pot-entries/${out.id}`)).status, 200);
    p = (await cl.get(`/api/spaces/${sp.id}/pots`)).body.pots;
    assert.equal(p.find(x => x.id === a.id).balance, 300000); assert.equal(p.find(x => x.id === b.id).balance, 200000);
    assert.equal((await cl.post(`/api/spaces/${sp.id}/pots/transfer`, { from_pot_id: a.id, to_pot_id: a.id, amount: 1 })).status, 400);
  });
  it('pengeluaran & pemasukan bertag pot mengubah saldo pot; transfer bertag pot juga (perbaikan 023)', async () => {
    const pot = id => cl.get(`/api/spaces/${sp.id}/pots`).then(r => r.body.pots.find(x => x.id === id).balance);
    const e = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount: 70000, pot_id: a.id, transaction_date: '2026-11-01' });
    assert.equal(await pot(a.id), 230000);
    const i = await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'income', amount: 10000, pot_id: a.id, transaction_date: '2026-11-01' });
    assert.equal(await pot(a.id), 240000);
    // transfer keluar dari akun ini ke akun lain di space yang sama, menarik dari pot A
    const acc2 = (await cl.post(`/api/spaces/${sp.id}/accounts`, { name: 'Dompet Tes', type: 'cash' })).body;
    const t = await cl.post('/api/transfers', { from_account_id: acc.id, to_account_id: acc2.id, amount: 40000, pot_id: a.id });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    assert.equal(await pot(a.id), 200000);
    assert.equal((await cl.put(`/api/transfers/${t.body.id}`, { amount: 60000 })).status, 200);
    assert.equal(await pot(a.id), 180000);
    await cl.del(`/api/transfers/${t.body.id}`);
    assert.equal(await pot(a.id), 240000);
    await cl.del(`/api/transactions/${e.body.id}`); await cl.del(`/api/transactions/${i.body.id}`);
    assert.equal(await pot(a.id), 300000);
  });
  it('pot space lain ditolak untuk alokasi / transfer pot / transaksi; pot yang dihapus tak dihitung ke anggaran', async () => {
    const m1 = A('member1'); const nsp = await personalOf(m1);
    const np = (await m1.post(`/api/spaces/${nsp.id}/pots`, { name: 'Pot Member1 2' })).body;
    assert.equal((await cl.post(`/api/spaces/${sp.id}/pots/allocate`, { allocations: [{ pot_id: np.id, amount: 1 }] })).status, 400);
    assert.equal((await cl.post(`/api/spaces/${sp.id}/pots/transfer`, { from_pot_id: a.id, to_pot_id: np.id, amount: 1 })).status, 400);
    assert.equal((await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: acc.id, type: 'expense', amount: 1, pot_id: np.id })).status, 400);
    const before = (await cl.get(`/api/spaces/${sp.id}/pots`)).body.budget.allocated_this_month;
    assert.equal((await cl.del(`/api/pots/${b.id}`)).status, 200);
    const after = (await cl.get(`/api/spaces/${sp.id}/pots`)).body.budget.allocated_this_month;
    assert.equal(after, before - 200000);
  });
  it('trigger DB menurunkan space_id entri pot dari pot-nya (tak bisa disusupkan)', async () => {
    const m1 = A('member1'); const nsp = await personalOf(m1);
    const r = await pool.query(`INSERT INTO pot_entries(pot_id,space_id,type,amount,created_by) VALUES($1,$2,'allocation',1,$3) RETURNING space_id`, [a.id, nsp.id, (await pool.query("SELECT id FROM users WHERE username='member1'")).rows[0].id]);
    assert.equal(r.rows[0].space_id, sp.id);
    await pool.query('DELETE FROM pot_entries WHERE pot_id=$1 AND amount=1', [a.id]);
  });
});

describe('5b. budget pot: periode gajian, alokasi rutin, top-up manual', () => {
  const iso = d => d.toISOString().slice(0, 10);
  let cl, sid, acc, cat, pots, today, lastMonthEnd, tomorrow;
  const potsOf = async () => (await cl.get(`/api/spaces/${sid}/pots`)).body;
  const alloc = body => cl.post(`/api/spaces/${sid}/pots/allocate`, body);
  const income = (category, amount, date) => cl.post(`/api/spaces/${sid}/transactions`, { account_id: acc.id, type: 'income', category_id: cat[category], amount, transaction_date: date });
  before(async () => {
    cl = A('badzlinmaladzi');
    sid = (await cl.post('/api/spaces', { name: 'Periode Gaji' })).body.id;
    acc = (await cl.post(`/api/spaces/${sid}/accounts`, { name: 'Bank', type: 'bank' })).body;
    cat = (await cl.get(`/api/spaces/${sid}/categories`)).body.reduce((m, c) => { m[c.name] = c.id; return m; }, {});
    cat.Reimburs = (await cl.post(`/api/spaces/${sid}/categories`, { name: 'Reimburs', type: 'income' })).body.id;
    pots = {};
    for (const n of ['Belanja', 'Darurat', 'Liburan']) pots[n] = (await cl.post(`/api/spaces/${sid}/pots`, { name: n })).body.id;
    assert.equal((await cl.patch(`/api/spaces/${sid}`, { monthly_pot_budget: 7000000 })).status, 200);
    today = (await cl.get('/api/me')).body.today;
    const t = new Date(today + 'T00:00:00Z');
    lastMonthEnd = iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0))); // gajian "akhir bulan" = hari terakhir bulan lalu, selalu sebelum bulan kalender ini
    tomorrow = iso(new Date(+t + 86400000));
  });
  it('tanpa Gaji: pakai bulan kalender (perilaku lama), basis "bulan"', async () => {
    const b = (await potsOf()).budget;
    assert.equal(b.period.basis, 'bulan');
    assert.equal(b.period.start, today.slice(0, 8) + '01');
    assert.equal(b.remaining, 7000000);
  });
  it('Reimburs (income kategori lain) tidak memulai periode baru', async () => {
    await income('Reimburs', 100000, today);
    assert.equal((await potsOf()).budget.period.basis, 'bulan');
  });
  it('Gaji akhir bulan: periode mulai dari tanggal Gaji, sisa tidak reset saat bulan kalender berganti', async () => {
    const g = await income('Gaji', 7000000, lastMonthEnd);
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const r = await alloc({ allocations: [{ pot_id: pots.Belanja, amount: 2500000 }, { pot_id: pots.Darurat, amount: 1000000 }, { pot_id: pots.Liburan, amount: 500000 }], entry_date: lastMonthEnd, routine: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const b = (await potsOf()).budget;
    assert.equal(b.period.basis, 'gaji');
    assert.equal(b.period.start, lastMonthEnd);
    assert.equal(b.allocated, 4000000);
    assert.equal(b.remaining, 3000000, 'sisa tidak reset ke 7.000.000');
    assert.equal(b.allocated_this_month, 4000000);
  });
  it('Reimburs setelah Gaji tidak menggeser awal periode', async () => {
    await income('Reimburs', 50000, today);
    assert.equal((await potsOf()).budget.period.start, lastMonthEnd);
  });
  it('Gaji bertanggal masa depan atau terhapus diabaikan; nama kategori case-insensitive; Gaji baru memulai periode baru', async () => {
    const fut = await income('Gaji', 1, tomorrow);
    assert.equal((await potsOf()).budget.period.start, lastMonthEnd);
    await cl.del(`/api/transactions/${fut.body.id}`);
    const g2 = await income('Gaji', 1, today);
    assert.equal((await potsOf()).budget.period.start, today);
    assert.equal((await potsOf()).budget.remaining, 7000000);
    await cl.del(`/api/transactions/${g2.body.id}`);
    assert.equal((await potsOf()).budget.period.start, lastMonthEnd);
    await pool.query("UPDATE categories SET name='  gAJi ' WHERE id=$1", [cat.Gaji]);
    assert.equal((await potsOf()).budget.period.basis, 'gaji');
    await pool.query("UPDATE categories SET name='Reimburs' WHERE id=$1", [cat.Gaji]);
    assert.equal((await potsOf()).budget.period.basis, 'bulan', 'kategori yang bukan Gaji lagi tidak memulai periode');
    await pool.query("UPDATE categories SET name='Gaji' WHERE id=$1", [cat.Gaji]);
    assert.equal((await potsOf()).budget.period.start, lastMonthEnd);
  });
  it('saldo pot akumulatif lintas periode (alokasi periode lama tetap di saldo, tidak di sisa budget)', async () => {
    await alloc({ allocations: [{ pot_id: pots.Belanja, amount: 1000000 }], entry_date: iso(new Date(Date.parse(lastMonthEnd) - 40 * 86400000)) });
    const d = await potsOf();
    assert.equal(d.pots.find(p => p.id === pots.Belanja).balance, 3500000);
    assert.equal(d.budget.allocated, 4000000);
    assert.equal(d.budget.remaining, 3000000);
  });
  it('alokasi rutin menyimpan default_allocation hanya untuk pot yang diisi; alokasi non-rutin tidak', async () => {
    let d = await potsOf();
    assert.equal(d.pots.find(p => p.id === pots.Belanja).default_allocation, 2500000, 'alokasi lama non-rutin (1.000.000) tidak menimpa');
    assert.equal(d.pots.find(p => p.id === pots.Darurat).default_allocation, 1000000);
    assert.equal(d.pots.find(p => p.id === pots.Liburan).default_allocation, 500000);
    assert.equal((await cl.get(`/api/pots/${pots.Liburan}`)).body.default_allocation, 500000);
    const e = await alloc({ allocations: [{ pot_id: pots.Darurat, amount: 1200000 }], entry_date: today, routine: true });
    d = await potsOf();
    assert.equal(d.pots.find(p => p.id === pots.Darurat).default_allocation, 1200000);
    assert.equal(d.pots.find(p => p.id === pots.Belanja).default_allocation, 2500000);
    await cl.del(`/api/pot-entries/${e.body.entry_ids[0]}`);
    await pool.query('UPDATE pots SET default_allocation=1000000 WHERE id=$1', [pots.Darurat]);
  });
  it('top-up manual (routine kosong/false): mengurangi sisa budget periode, default_allocation tak berubah', async () => {
    const before = (await potsOf()).budget;
    const r = await alloc({ pot_id: pots.Liburan, amount: 750000, entry_date: today, note: 'top-up' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.budget.remaining, before.remaining - 750000);
    const r2 = await alloc({ allocations: [{ pot_id: pots.Belanja, amount: 250000 }], routine: false });
    assert.equal(r2.status, 201);
    const d = await potsOf();
    assert.equal(d.budget.remaining, before.remaining - 1000000);
    assert.equal(d.pots.find(p => p.id === pots.Liburan).default_allocation, 500000);
    assert.equal(d.pots.find(p => p.id === pots.Belanja).default_allocation, 2500000);
    assert.equal(d.pots.find(p => p.id === pots.Liburan).balance, 1250000);
    assert.equal((await alloc({ pot_id: pots.Liburan, amount: 1, routine: 'ya' })).status, 400);
  });
  it('entri top-up dibatalkan -> sisa budget kembali', async () => {
    const before = (await potsOf()).budget.remaining;
    const e = (await cl.get(`/api/pots/${pots.Liburan}`)).body.entries.find(x => x.note === 'top-up');
    await cl.del(`/api/pot-entries/${e.id}`);
    assert.equal((await potsOf()).budget.remaining, before + 750000);
  });
  it('migrasi 002 (backfill) mengisi default_allocation dari entri alokasi terakhir yang tidak terhapus', async () => {
    const sql = fs.readFileSync(require('path').join(__dirname, '..', 'migrations', '002_pot_default_allocation.sql'), 'utf8').split('\n').filter(l => !/^ALTER TABLE/.test(l)).join('\n');
    await pool.query('UPDATE pots SET default_allocation=NULL WHERE id=ANY($1)', [Object.values(pots)]);
    await pool.query(sql);
    const d = await potsOf();
    assert.equal(d.pots.find(p => p.id === pots.Belanja).default_allocation, 250000, 'alokasi terakhir Belanja = top-up 250.000');
    assert.equal(d.pots.find(p => p.id === pots.Liburan).default_allocation, 500000, 'top-up 750.000 sudah dibatalkan, jadi 500.000');
    assert.equal(d.pots.find(p => p.id === pots.Darurat).default_allocation, 1000000);
  });
});

describe('6. akses: non-anggota 403, role viewer/member', () => {
  let owner, sp, accId, accId2, viewerCl, memberCl, adminCl;
  it('non-anggota ditolak 403 di semua endpoint space', async () => {
    owner = A('badzlinmaladzi'); sp = await personalOf(owner);
    accId = (await owner.get(`/api/spaces/${sp.id}/accounts`)).body.accounts[0].id;
    const potId = (await owner.get(`/api/spaces/${sp.id}/pots`)).body.pots[0].id;
    const out = A('member1'); // bukan anggota ruang pribadi Badz
    const outSp = await personalOf(out);
    const outAcc = (await out.get(`/api/spaces/${outSp.id}/accounts`)).body.accounts.find(a => a.is_active).id;
    const r = [
      await out.get(`/api/spaces/${sp.id}`), await out.get(`/api/spaces/${sp.id}/accounts`), await out.get(`/api/spaces/${sp.id}/transactions`),
      await out.post(`/api/spaces/${sp.id}/transactions`, { account_id: accId, type: 'expense', amount: 1 }),
      await out.get(`/api/spaces/${sp.id}/categories`), await out.get(`/api/spaces/${sp.id}/pots`), await out.get(`/api/spaces/${sp.id}/members`),
      await out.get(`/api/spaces/${sp.id}/reports/summary`), await out.get(`/api/spaces/${sp.id}/reports/trend`), await out.get(`/api/spaces/${sp.id}/export`),
      await out.get(`/api/spaces/${sp.id}/transfers`), await out.get(`/api/spaces/${sp.id}/invites`), await out.get(`/api/spaces/${sp.id}/transfer-targets`),
      await out.patch(`/api/spaces/${sp.id}`, { name: 'x' }), await out.del(`/api/spaces/${sp.id}`),
      await out.get(`/api/accounts/${accId}`), await out.put(`/api/accounts/${accId}`, { name: 'x' }), await out.del(`/api/accounts/${accId}`),
      await out.get(`/api/pots/${potId}`), await out.del(`/api/pots/${potId}`),
      await out.post(`/api/spaces/${sp.id}/pots/allocate`, { pot_id: potId, amount: 1 }),
      await out.post('/api/transfers', { from_account_id: accId, to_account_id: outAcc, amount: 1 })
    ];
    r.forEach((x, i) => assert.equal(x.status, 403, `endpoint #${i} -> ${x.status} ${JSON.stringify(x.body)}`));
    const anyTx = (await owner.get(`/api/spaces/${sp.id}/transactions`)).body.items[0];
    if (anyTx) { assert.equal((await out.get(`/api/transactions/${anyTx.id}`)).status, 403); assert.equal((await out.del(`/api/transactions/${anyTx.id}`)).status, 403); }
    assert.equal((await out.get('/api/spaces')).body.some(s => s.id === sp.id), false);
  });
  it('siapkan space dengan owner/admin/member/viewer via undangan', async () => {
    const s = (await owner.post('/api/spaces', { name: 'Uji Role' })).body;
    sp = s;
    accId = (await owner.post(`/api/spaces/${s.id}/accounts`, { name: 'Kas', type: 'cash', initial_balance: 100000 })).body.id;
    accId2 = (await owner.post(`/api/spaces/${s.id}/accounts`, { name: 'Kas 2', type: 'cash' })).body.id;
    const join = async (name, role) => {
      const inv = await owner.post(`/api/spaces/${s.id}/invites`, { role });
      assert.equal(inv.status, 201, JSON.stringify(inv.body));
      assert.equal((await A(name).post('/api/invites/redeem', { code: inv.body.code })).status, 200);
      return A(name);
    };
    viewerCl = await join('member1', 'viewer'); memberCl = await join('member2', 'member'); adminCl = await join('test', 'admin');
    const roles = Object.fromEntries((await owner.get(`/api/spaces/${s.id}/members`)).body.map(m => [m.username, m.role]));
    assert.deepEqual(roles, { badzlinmaladzi: 'owner', member1: 'viewer', member2: 'member', test: 'admin' });
  });
  it('viewer hanya membaca: semua penulisan 403', async () => {
    assert.equal((await viewerCl.get(`/api/spaces/${sp.id}/transactions`)).status, 200);
    assert.equal((await viewerCl.get(`/api/spaces/${sp.id}/accounts`)).status, 200);
    assert.equal((await viewerCl.get(`/api/spaces/${sp.id}/export?format=csv`)).status, 200);
    const w = [
      await viewerCl.post(`/api/spaces/${sp.id}/transactions`, { account_id: accId, type: 'expense', amount: 5 }),
      await viewerCl.post(`/api/spaces/${sp.id}/accounts`, { name: 'x', type: 'cash' }),
      await viewerCl.post(`/api/spaces/${sp.id}/categories`, { name: 'x', type: 'expense' }),
      await viewerCl.post(`/api/spaces/${sp.id}/pots`, { name: 'x' }),
      await viewerCl.patch(`/api/spaces/${sp.id}`, { name: 'x' }),
      await viewerCl.post(`/api/spaces/${sp.id}/invites`, {}),
      await viewerCl.post('/api/transfers', { from_account_id: accId, to_account_id: accId2, amount: 1 })
    ];
    w.forEach((x, i) => assert.equal(x.status, 403, `tulis #${i} -> ${x.status}`));
    assert.equal(await dbCount('SELECT count(*) AS n FROM transactions WHERE space_id=$1', [sp.id]), 0);
  });
  it('member boleh mencatat & membuat kategori/pot, tapi tak boleh ubah/hapus transaksi, akun, undangan', async () => {
    const t = await memberCl.post(`/api/spaces/${sp.id}/transactions`, { account_id: accId, type: 'expense', amount: 5000 });
    assert.equal(t.status, 201);
    assert.equal(t.body.created_by_name, 'Member2', 'created_by dari sesi, bukan dari klien');
    assert.equal((await memberCl.post(`/api/spaces/${sp.id}/transactions`, { account_id: accId, type: 'expense', amount: 1, created_by: '00000000-0000-0000-0000-000000000000' })).status, 201);
    assert.equal((await memberCl.post(`/api/spaces/${sp.id}/categories`, { name: 'Baru', type: 'expense' })).status, 201);
    assert.equal((await memberCl.post(`/api/spaces/${sp.id}/pots`, { name: 'Pot M' })).status, 201);
    assert.equal((await memberCl.put(`/api/transactions/${t.body.id}`, { amount: 1 })).status, 403);
    assert.equal((await memberCl.del(`/api/transactions/${t.body.id}`)).status, 403);
    assert.equal((await memberCl.put(`/api/accounts/${accId}`, { name: 'x' })).status, 403);
    assert.equal((await memberCl.post(`/api/spaces/${sp.id}/accounts`, { name: 'x', type: 'cash' })).status, 403);
    assert.equal((await memberCl.get(`/api/spaces/${sp.id}/invites`)).status, 403);
    assert.equal((await memberCl.patch(`/api/spaces/${sp.id}`, { name: 'x' })).status, 403);
  });
  it('admin boleh mengelola, tapi tak boleh ubah role, buat undangan admin, atau hapus space', async () => {
    assert.equal((await adminCl.post(`/api/spaces/${sp.id}/accounts`, { name: 'Bank Admin', type: 'bank' })).status, 201);
    assert.equal((await adminCl.patch(`/api/spaces/${sp.id}`, { name: 'Uji Role 2' })).status, 200);
    const mem = (await owner.get(`/api/spaces/${sp.id}/members`)).body.find(m => m.username === 'member2');
    assert.equal((await adminCl.patch(`/api/spaces/${sp.id}/members/${mem.id}`, { role: 'owner' })).status, 403);
    assert.equal((await adminCl.post(`/api/spaces/${sp.id}/invites`, { role: 'admin' })).status, 403);
    assert.equal((await adminCl.post(`/api/spaces/${sp.id}/invites`, { role: 'owner' })).status, 400); // role owner tak bisa diundang
    assert.equal((await adminCl.post(`/api/spaces/${sp.id}/invites`, { role: 'viewer' })).status, 201);
    assert.equal((await adminCl.del(`/api/spaces/${sp.id}`)).status, 403);
    assert.equal((await adminCl.del(`/api/spaces/${sp.id}/members/${mem.id}`)).status, 403);
  });
  it('anggota yang dikeluarkan kehilangan akses dan tak bisa mengaktifkan keanggotaan lagi', async () => {
    const mem = (await owner.get(`/api/spaces/${sp.id}/members`)).body.find(m => m.username === 'member2');
    assert.equal((await owner.del(`/api/spaces/${sp.id}/members/${mem.id}`)).status, 200);
    assert.equal((await memberCl.get(`/api/spaces/${sp.id}/transactions`)).status, 403);
    await assert.rejects(pool.query('UPDATE space_members SET deleted_at=NULL WHERE id=$1', [mem.id]), /reactivated/);
  });
  it('owner terakhir tak bisa keluar / turun role; role bisa diubah owner; ruang pribadi tak bisa dihapus', async () => {
    const me = (await owner.get(`/api/spaces/${sp.id}/members`)).body.find(m => m.username === 'badzlinmaladzi');
    assert.equal((await owner.post(`/api/spaces/${sp.id}/leave`)).status, 409);
    assert.equal((await owner.patch(`/api/spaces/${sp.id}/members/${me.id}`, { role: 'member' })).status, 409);
    const adm = (await owner.get(`/api/spaces/${sp.id}/members`)).body.find(m => m.username === 'test');
    assert.equal((await owner.patch(`/api/spaces/${sp.id}/members/${adm.id}`, { role: 'owner' })).status, 200);
    assert.equal((await owner.post(`/api/spaces/${sp.id}/leave`)).status, 200); // sekarang ada owner lain
    const personal = await personalOf(owner);
    assert.equal((await owner.del(`/api/spaces/${personal.id}`)).status, 409);
  });
  it('undangan: batas pemakaian atomik, dicabut, kedaluwarsa, sudah anggota', async () => {
    const bagus = A('member3');
    const test = A('test');
    await login('invitetest');
    const inv1 = (await test.post(`/api/spaces/${sp.id}/invites`, { role: 'viewer', max_uses: 1 })).body;
    const [r1, r2] = await Promise.all([bagus.post('/api/invites/redeem', { code: inv1.code }), A('member2').post('/api/invites/redeem', { code: inv1.code })]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 410], `${r1.status},${r2.status}`);
    assert.equal(await dbCount('SELECT uses_count AS n FROM space_invites WHERE id=$1', [inv1.id]), 1);
    assert.equal((await bagus.post('/api/invites/redeem', { code: inv1.code })).status, 409);
    const inv2 = (await test.post(`/api/spaces/${sp.id}/invites`, { role: 'viewer' })).body;
    assert.equal((await test.del(`/api/spaces/${sp.id}/invites/${inv2.id}`)).status, 200);
    assert.equal((await A('invitetest').post('/api/invites/redeem', { code: inv2.code })).status, 410);
    const inv3 = (await test.post(`/api/spaces/${sp.id}/invites`, { role: 'viewer' })).body;
    await pool.query("UPDATE space_invites SET expires_at = now() - interval '1 day' WHERE id=$1", [inv3.id]);
    assert.equal((await A('invitetest').post('/api/invites/redeem', { code: inv3.code })).status, 410);
    assert.equal((await A('invitetest').post('/api/invites/redeem', { code: 'tidakada' })).status, 404);
  });
});

describe('7. laporan & export', () => {
  let cl, sp;
  it('ringkasan periode sama dengan hitungan SQL independen; tren bulanan', async () => {
    cl = A('badzlinmaladzi'); sp = await personalOf(cl);
    const rep = (await cl.get(`/api/spaces/${sp.id}/reports/summary?period=month&date=2026-10-15`)).body;
    const q = await pool.query(`SELECT type, COALESCE(SUM(amount),0)::float8 AS s FROM transactions WHERE space_id=$1 AND deleted_at IS NULL AND type IN ('income','expense') AND transaction_date BETWEEN '2026-10-01' AND '2026-10-31' GROUP BY type`, [sp.id]);
    const m = Object.fromEntries(q.rows.map(r => [r.type, r.s]));
    assert.equal(rep.total_income, m.income || 0);
    assert.equal(rep.total_expense, (m.expense || 0) + rep.transfers_as_expense);
    assert.equal(rep.net, Math.round((rep.total_income - rep.total_expense) * 100) / 100);
    assert.equal(rep.start, '2026-10-01'); assert.equal(rep.end, '2026-10-31');
    assert.equal(Math.round(rep.expense_by_category.reduce((s, c) => s + c.amount, 0) * 100) / 100, rep.total_expense);
    const tr = (await cl.get(`/api/spaces/${sp.id}/reports/trend?months=4&date=2026-11-01`)).body.months;
    assert.deepEqual(tr.map(x => x.month), ['2026-08', '2026-09', '2026-10', '2026-11']);
    const oct = tr.find(x => x.month === '2026-10');
    assert.equal(oct.expense, rep.total_expense);
    assert.equal((await cl.get(`/api/spaces/${sp.id}/reports/trend?months=99`)).status, 400);
  });
  it('periode minggu dimulai Senin; minggu 2026-11-01 (Minggu) = 2026-10-26..2026-11-01', async () => {
    const r = (await cl.get(`/api/spaces/${sp.id}/reports/summary?period=week&date=2026-11-01`)).body;
    assert.equal(r.start, '2026-10-26'); assert.equal(r.end, '2026-11-01');
  });
  it('export xlsx & csv; csv menetralkan formula injection', async () => {
    await cl.post(`/api/spaces/${sp.id}/transactions`, { account_id: (await cl.get(`/api/spaces/${sp.id}/accounts`)).body.accounts.find(a => a.is_active).id, type: 'expense', amount: 1, note: '=HYPERLINK("http://x")', transaction_date: '2026-11-01' });
    const x = await cl.raw(`/api/spaces/${sp.id}/export?format=xlsx`);
    assert.equal(x.status, 200);
    assert.match(x.headers.get('content-type'), /spreadsheetml/);
    assert.equal(x.buf.slice(0, 2).toString(), 'PK'); // zip
    const c = await cl.raw(`/api/spaces/${sp.id}/export?format=csv&scope=filtered&period=month&date=2026-11-01`);
    assert.equal(c.status, 200);
    const text = c.buf.toString('utf8');
    assert.match(text, /^﻿Date,Type,Account/);
    assert.ok(text.includes("'=HYPERLINK"), text);
    assert.ok(!/(^|,)=HYPERLINK/m.test(text));
    assert.equal((await cl.get(`/api/spaces/${sp.id}/export?format=pdf`)).status, 400);
  });
});

describe('8. data & kategori', () => {
  it('akun: hapus ditolak bila masih ada transaksi aktif; kategori CRUD & validasi induk', async () => {
    const cl = A('member2'); const sp = await personalOf(cl);
    const acc = (await cl.get(`/api/spaces/${sp.id}/accounts`)).body.accounts.find(a => a.is_active && a.balance !== a.initial_balance) ||
                (await cl.get(`/api/spaces/${sp.id}/accounts`)).body.accounts[0];
    const n = await dbCount('SELECT count(*) AS n FROM transactions WHERE account_id=$1 AND deleted_at IS NULL', [acc.id]);
    const del = await cl.del(`/api/accounts/${acc.id}`);
    assert.equal(del.status, n > 0 ? 409 : 200);
    const parent = (await cl.post(`/api/spaces/${sp.id}/categories`, { name: 'Induk', type: 'expense' })).body;
    const child = (await cl.post(`/api/spaces/${sp.id}/categories`, { name: 'Anak', type: 'expense', parent_id: parent.id })).body;
    assert.equal(child.parent_id, parent.id);
    assert.equal((await cl.post(`/api/spaces/${sp.id}/categories`, { name: 'Cucu', type: 'expense', parent_id: child.id })).status, 400);
    assert.equal((await cl.post(`/api/spaces/${sp.id}/categories`, { name: 'Salah', type: 'income', parent_id: parent.id })).status, 400);
    assert.equal((await cl.del(`/api/categories/${parent.id}`)).status, 409);
    assert.equal((await cl.del(`/api/categories/${child.id}`)).status, 200);
    assert.equal((await cl.del(`/api/categories/${parent.id}`)).status, 200);
  });
  it('input aneh tidak membuat 500: uuid rusak, JSON rusak, id tak ada', async () => {
    const cl = A('member2');
    assert.equal((await cl.get('/api/accounts/bukan-uuid')).status, 404);
    assert.equal((await cl.get('/api/spaces/bukan-uuid/transactions')).status, 403);
    assert.equal((await cl.get('/api/transactions/00000000-0000-0000-0000-000000000000')).status, 404);
    const res = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{rusak' });
    assert.equal(res.status, 400);
    assert.equal((await cl.get('/api/tidak-ada')).status, 404);
  });
});

describe('9. frontend statis (tahap 2)', () => {
  const get = async p => { const r = await fetch(base + p); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };
  it('index.html: PWA meta, judul Finora, semua aset yang dirujuk bisa diambil (200)', async () => {
    const h = await get('/');
    assert.equal(h.status, 200);
    assert.match(h.text, /apple-mobile-web-app-title" content="Finora"/);
    assert.match(h.text, /rel="manifest"/);
    assert.match(h.text, /viewport-fit=cover/);
    assert.doesNotMatch(h.text, /https?:\/\/(?!localhost)/, 'tanpa sumber eksternal (CDN/font)');
    const refs = [...h.text.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(refs.length >= 10);
    for (const r of refs) assert.equal((await get(r)).status, 200, r);
  });
  it('/invite/<kode> dilayani SPA yang sama; path asing tetap 404', async () => {
    const a = await get('/invite/ABC123'), b = await get('/');
    assert.equal(a.status, 200);
    assert.equal(a.text, b.text);
    assert.equal((await get('/tidak-ada.js')).status, 404);
  });
  it('manifest + ikon PNG 192/512/apple-touch valid; service worker tidak menyentuh /api', async () => {
    const m = JSON.parse((await get('/manifest.webmanifest')).text);
    assert.equal(m.short_name, 'Finora');
    assert.equal(m.display, 'standalone');
    for (const i of m.icons.filter(i => i.type === 'image/png')) {
      const r = await fetch(base + i.src); const buf = Buffer.from(await r.arrayBuffer());
      assert.equal(buf.readUInt32BE(16), parseInt(i.sizes), i.src); // lebar PNG dari header IHDR
    }
    const ap = Buffer.from(await (await fetch(base + '/apple-touch-icon.png')).arrayBuffer());
    assert.equal(ap.readUInt32BE(16), 180);
    const sw = (await get('/sw.js')).text;
    assert.match(sw, /pathname\.startsWith\('\/api'\)/);
    assert.doesNotMatch(sw, /cache\.(add|put)\([^)]*api/i);
  });
  it('kamus i18n ID/EN lengkap (scripts/i18n-check.js exit 0)', () => {
    const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, '..', 'scripts', 'i18n-check.js')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout);
  });
});
