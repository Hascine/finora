// npm run create-invite -- [jumlah]   -> cetak kode undangan PENDAFTARAN sekali pakai (berlaku 7 hari), satu per baris
// (undangan ke sebuah space dibuat lewat API: POST /api/spaces/:id/invites)
const crypto = require('crypto');
const pool = require('../src/db');
const { hashCode } = require('../src/invite');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 karakter, tanpa 0/O/1/I
const n = process.argv[2] === undefined ? 1 : Number(process.argv[2]);
if (!Number.isInteger(n) || n < 1 || n > 50) { console.error('Pakai: npm run create-invite -- [jumlah 1-50]'); process.exit(1); }
const gen = () => Array.from(crypto.randomBytes(8), b => ALPHA[b % 32]).join(''); // 256 % 32 == 0 -> tanpa bias
(async () => {
  const codes = [];
  for (let i = 0; i < n; i++) {
    const c = gen();
    await pool.query('INSERT INTO signup_invites(code_hash) VALUES($1)', [hashCode(c)]);
    codes.push(c);
  }
  console.log(codes.join('\n'));
  await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
