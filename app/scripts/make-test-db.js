// Buat DB uji `finora_test` (bila belum ada) dan cetak nama saja. URL diambil dari .env, DB diganti.
const fs = require('fs'), path = require('path');
const { Client } = require('pg');
const env = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8');
const u = env.match(/^DATABASE_URL=(.*)/m)[1].trim();
(async () => {
  const c = new Client({ connectionString: u.replace(/\/finora$/, '/postgres') });
  await c.connect();
  const r = await c.query("SELECT 1 FROM pg_database WHERE datname='finora_test'");
  if (!r.rowCount) { await c.query('CREATE DATABASE finora_test'); console.log('finora_test dibuat'); } else console.log('finora_test sudah ada');
  await c.end();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
