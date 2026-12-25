const fs = require('fs'), path = require('path');
// loader file konfigurasi lokal sederhana (tanpa dependensi); variabel yang sudah ada di environment menang
const cfgFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(cfgFile)) {
  for (const l of fs.readFileSync(cfgFile, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const { Pool, types } = require('pg');
types.setTypeParser(1082, v => v);        // DATE tetap string YYYY-MM-DD
types.setTypeParser(1700, v => Number(v)); // NUMERIC(14,2) -> number (aman < 2^53); rekonsiliasi pakai ::text
types.setTypeParser(20, v => Number(v));   // BIGINT (count/sum)
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c timezone=Asia/Jakarta' });
module.exports = pool;
