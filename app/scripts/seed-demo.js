// Mengisi DB `finora_test` dengan DATA DEMO REKAAN (bukan salinan data nyata) untuk screenshot/uji UI.
// MENIMPA seluruh isi finora_test. Menolak jalan bila DB bukan finora_test. Jalankan: node scripts/seed-demo.js
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');

const envText = fs.existsSync(path.join(__dirname, '..', '.env')) ? fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8') : '';
const TEST_URL = process.env.TEST_DATABASE_URL || (envText.match(/^TEST_DATABASE_URL=(.*)$/m) || [])[1];
if (!TEST_URL || !/\/finora_test$/.test(TEST_URL.trim())) throw new Error('TEST_DATABASE_URL harus berakhir /finora_test (pengaman: seed demo tidak boleh menyentuh DB nyata)');
process.env.DATABASE_URL = TEST_URL.trim();
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'demo-secret';
const pool = require('../src/db');
const bcrypt = require('bcryptjs');
const { createUserWithSpace } = require('../src/users');

const DEMO_PASSWORD = 'demodemo1'; // hanya untuk DB uji berisi data rekaan
const iso = d => d.toISOString().slice(0, 10);
const todayJkt = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const addDays = (s, n) => iso(new Date(+new Date(s + 'T00:00:00Z') + n * 86400000));
const monthStart = (s, back) => { const [y, m] = s.split('-').map(Number); return iso(new Date(Date.UTC(y, m - 1 - back, 1))); };
let seed = 20261101; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)];
const round = (n, to) => Math.round(n / to) * to;

function makeClient(base) {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${j.error || ''}`);
    return j;
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b) };
}

async function seedDemo({ log = console.log } = {}) {
  const { rows } = await pool.query('SELECT current_database() AS db');
  if (rows[0].db !== 'finora_test') throw new Error('DB aktif bukan finora_test: ' + rows[0].db);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'migrate.js')], { env: process.env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('migrate gagal: ' + r.stdout + r.stderr);

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const [u, n] of [['demo', 'Rani Demo'], ['andi', 'Andi Demo'], ['tamu', 'Tamu Demo']]) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); await createUserWithSpace(c, { username: u, passwordHash: hash, displayName: n }); await c.query('COMMIT'); } finally { c.release(); }
  }
  const app = require('../src/server');
  const server = await new Promise(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const today = todayJkt();
    const mk = async name => { const c = makeClient(base); await c.post('/api/login', { username: name, password: DEMO_PASSWORD }); return c; };
    const rani = await mk('demo'), andi = await mk('andi'), tamu = await mk('tamu');
    const personal = async c => (await c.get('/api/spaces')).find(s => s.type === 'PERSONAL');
    const sp = await personal(rani), S = sp.id;
    const acc = async (c, sid, body) => c.post(`/api/spaces/${sid}/accounts`, body);
    const dompet = await acc(rani, S, { name: 'Dompet', type: 'cash', initial_balance: 500000 });
    const bca = await acc(rani, S, { name: 'BCA Utama', type: 'bank', provider: 'BCA', account_number: '8801234567', initial_balance: 12000000 });
    const gopay = await acc(rani, S, { name: 'GoPay', type: 'ewallet', provider: 'GoPay', initial_balance: 250000 });
    const darurat = await acc(rani, S, { name: 'Tabungan Darurat', type: 'saving', provider: 'Jago', initial_balance: 25000000, include_in_total_balance: false });
    await acc(rani, S, { name: 'Kartu Lama', type: 'bank', provider: 'Mandiri', initial_balance: 0, is_active: false });
    const cats = (await rani.get(`/api/spaces/${S}/categories`)).reduce((m, c) => { m[c.name] = c.id; return m; }, {});
    for (const [name, type] of [['Hiburan', 'expense'], ['Belanja', 'expense'], ['Pendidikan', 'expense'], ['Bonus', 'income'], ['Investasi', 'income']]) cats[name] = (await rani.post(`/api/spaces/${S}/categories`, { name, type })).id;
    const pots = {};
    for (const n of ['Belanja Bulanan', 'Dana Darurat', 'Liburan']) pots[n] = (await rani.post(`/api/spaces/${S}/pots`, { name: n })).id;
    await rani.patch(`/api/spaces/${S}`, { monthly_pot_budget: 5000000 });
    for (let b = 1; b <= 3; b++) await rani.post(`/api/spaces/${S}/pots/allocate`, { allocations: [{ pot_id: pots['Belanja Bulanan'], amount: 2500000 }, { pot_id: pots['Liburan'], amount: 500000 }], entry_date: monthStart(today, b) });
    await rani.post(`/api/spaces/${S}/pots/allocate`, { allocations: [{ pot_id: pots['Belanja Bulanan'], amount: 2000000 }, { pot_id: pots['Dana Darurat'], amount: 1000000 }, { pot_id: pots['Liburan'], amount: 500000 }], entry_date: today, note: 'Gaji November', routine: true });
    await rani.post(`/api/spaces/${S}/pots/transfer`, { from_pot_id: pots['Belanja Bulanan'], to_pot_id: pots['Liburan'], amount: 150000, entry_date: today, note: 'Sisa pasar' });

    const tx = (type, accId, cat, amount, date, note, pot) => rani.post(`/api/spaces/${S}/transactions`, { type, account_id: accId, category_id: cats[cat] || null, amount, transaction_date: date, note, pot_id: pot ? pots[pot] : null });
    const FOOD = [['Nasi padang', 28000], ['Sate ayam', 35000], ['Kopi susu', 22000], ['Bakso', 25000], ['Makan siang kantor', 32000], ['Ayam geprek', 27000], ['Sarapan bubur', 15000], ['Martabak', 55000]];
    const MOVE = [['Ojek online', 18000], ['Bensin', 50000], ['Parkir', 5000], ['KRL', 12000]];
    for (let b = 6; b >= 0; b--) {
      const ms = monthStart(today, b), last = b === 0 ? today : addDays(monthStart(today, b - 1), -1);
      const maxDay = Math.min(28, Number(last.slice(8)));
      await tx('income', bca.id, 'Gaji', 8500000 + (b % 3) * 250000, ms, 'Gaji bulanan');
      if (b === 2) await tx('income', bca.id, 'Bonus', 1500000, addDays(ms, 14), 'Bonus proyek');
      if (b > 0) {
        await tx('expense', bca.id, 'Rumah Tangga', 1200000, addDays(ms, 2), 'Sewa kontrakan');
        await tx('expense', bca.id, 'Internet / PLN / WiFi', 350000 + (b % 2) * 40000, addDays(ms, 4), 'WiFi & listrik');
        await tx('expense', bca.id, 'Kesehatan', round(150000 + rnd() * 250000, 5000), addDays(ms, 9), 'Dokter & obat');
        await tx('expense', bca.id, 'Pendidikan', 450000, addDays(ms, 6), 'SPP anak');
        await tx('expense', gopay.id, 'Hiburan', round(80000 + rnd() * 200000, 5000), addDays(ms, 11), pick(['Nonton bioskop', 'Langganan streaming', 'Main bareng']));
        await rani.post('/api/transfers', { from_account_id: bca.id, to_account_id: darurat.id, amount: 1500000, transfer_date: addDays(ms, 1), note: 'Nabung bulanan' });
        await rani.post('/api/transfers', { from_account_id: bca.id, to_account_id: gopay.id, amount: 400000, transfer_date: addDays(ms, 3), note: 'Isi saldo GoPay' });
        for (let i = 0; i < 9; i++) {
          const [n, a] = pick(FOOD); await tx('expense', pick([dompet.id, gopay.id, bca.id]), 'Makan', a + round(rnd() * 8000, 1000), addDays(ms, Math.floor(rnd() * maxDay)), n);
        }
        for (let i = 0; i < 5; i++) { const [n, a] = pick(MOVE); await tx('expense', pick([gopay.id, dompet.id]), 'Transport', a, addDays(ms, Math.floor(rnd() * maxDay)), n); }
        for (let i = 0; i < 3; i++) await tx('expense', bca.id, 'Belanja', round(120000 + rnd() * 600000, 5000), addDays(ms, Math.floor(rnd() * maxDay)), pick(['Belanja bulanan', 'Alfamart', 'Pasar minggu']), 'Belanja Bulanan');
      }
    }
    // hari ini & kemarin (data "hidup" di Beranda)
    await tx('expense', dompet.id, 'Makan', 35000, today, 'Sarapan bubur');
    await tx('expense', gopay.id, 'Transport', 18000, today, 'Ojek online');
    await tx('expense', bca.id, 'Belanja', 86500, today, 'Indomaret', 'Belanja Bulanan');
    await tx('expense', gopay.id, 'Makan', 24000, addDays(today, -1), 'Kopi susu');
    await tx('expense', bca.id, 'Internet / PLN / WiFi', 375000, addDays(today, -1), 'Token listrik');
    await rani.post('/api/transfers', { from_account_id: bca.id, to_account_id: gopay.id, amount: 250000, transfer_date: today, note: 'Isi saldo GoPay' });

    // ruang bareng: Rani (owner), Andi (anggota), Tamu (hanya lihat) lewat undangan
    const kel = await rani.post('/api/spaces', { name: 'Keluarga Demo' });
    const invM = await rani.post(`/api/spaces/${kel.id}/invites`, { role: 'member', max_uses: 1 });
    await andi.post('/api/invites/redeem', { code: invM.code });
    const invV = await rani.post(`/api/spaces/${kel.id}/invites`, { role: 'viewer', max_uses: 1 });
    await tamu.post('/api/invites/redeem', { code: invV.code });
    await rani.post(`/api/spaces/${kel.id}/invites`, { role: 'member', max_uses: 5, expires_in_days: 14 }); // satu undangan aktif untuk screenshot
    const kas = await acc(rani, kel.id, { name: 'Kas Keluarga', type: 'bank', provider: 'BCA', initial_balance: 6000000 });
    const andiSp = await personal(andi);
    const dompetAndi = await acc(andi, andiSp.id, { name: 'Dompet Andi', type: 'cash', initial_balance: 300000 });
    const kcats = (await rani.get(`/api/spaces/${kel.id}/categories`)).reduce((m, c) => { m[c.name] = c.id; return m; }, {});
    const ktx = (c, type, cat, amount, date, note) => c.post(`/api/spaces/${kel.id}/transactions`, { type, account_id: kas.id, category_id: kcats[cat], amount, transaction_date: date, note });
    await ktx(rani, 'income', 'Gaji', 3000000, monthStart(today, 0), 'Setoran bulanan');
    await ktx(andi, 'expense', 'Rumah Tangga', 450000, addDays(today, -3), 'Galon & gas');
    await ktx(rani, 'expense', 'Makan', 220000, addDays(today, -2), 'Makan malam keluarga');
    await rani.post('/api/transfers', { from_account_id: kas.id, to_account_id: dompetAndi.id, amount: 500000, transfer_date: addDays(today, -1), note: 'Uang saku Andi', counted_as_expense: true });
    log('seed demo selesai: users demo/andi/tamu (password demo), space personal + "Keluarga Demo"');
    return { base, S, kel: kel.id };
  } finally { await new Promise(r => server.close(r)); }
}

module.exports = { seedDemo, DEMO_PASSWORD };
if (require.main === module) seedDemo().then(() => pool.end()).catch(e => { console.error('ERR', e.message); process.exit(1); });
