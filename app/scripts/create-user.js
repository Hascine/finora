// npm run create-user -- <username> [password] [display_name]   (tanpa password -> diminta interaktif)
// Membuat user + space PERSONAL + kategori bawaan. Jika username sudah ada, hanya password yang diganti.
const bcrypt = require('bcryptjs'), readline = require('readline');
const pool = require('../src/db');
const { createUserWithSpace } = require('../src/users');
const [username, pwArg, nameArg] = process.argv.slice(2);
function ask(q) {
  return new Promise(res => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, a => { rl.close(); res(a); });
  });
}
(async () => {
  if (!username) { console.error('Pakai: npm run create-user -- <username> [password] [display_name]'); process.exit(1); }
  const pw = pwArg || await ask('Password: ');
  if (!pw || pw.length < 8) { console.error('Password minimal 8 karakter'); process.exit(1); }
  const hash = await bcrypt.hash(pw, 10);
  const ex = await pool.query('UPDATE users SET password_hash=$2, updated_at=now() WHERE username=$1 RETURNING id', [username, hash]);
  if (ex.rowCount) { console.log('Password diganti untuk', username); await pool.end(); return; }
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await createUserWithSpace(c, { username, passwordHash: hash, displayName: nameArg || username });
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  console.log('User siap:', username);
  await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
