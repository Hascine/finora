// Daftar string t('...') di public/*.js yang belum punya terjemahan Inggris di public/i18n.js. Exit 1 bila ada yang kurang.
// Jalankan: node scripts/i18n-check.js   (--list untuk mencetak semua string sumber)
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'public');
const src = new Set();
for (const f of ['core', 'tx', 'screens', 'reports', 'settings', 'app']) {
  const s = fs.readFileSync(path.join(dir, f + '.js'), 'utf8');
  for (const m of s.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) src.add(m[1].replace(/\\'/g, "'"));
}
if (process.argv.includes('--list')) { console.log(JSON.stringify([...src], null, 0)); process.exit(0); }
global.window = {}; global.document = { documentElement: {} }; global.localStorage = { getItem: () => null, setItem() {} };
require(path.join(dir, 'i18n.js'));
const EN = window.F.EN;
const missing = [...src].filter(k => EN[k] === undefined);
const extra = Object.keys(EN).filter(k => !src.has(k));
console.log(`string sumber: ${src.size}, terjemahan: ${Object.keys(EN).length}, kurang: ${missing.length}, tak terpakai: ${extra.length}`);
missing.forEach(k => console.log('  KURANG:', k));
extra.forEach(k => console.log('  TAK TERPAKAI:', k));
process.exit(missing.length ? 1 : 0);
