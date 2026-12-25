// Parser CSV minimal (RFC 4180: kutip ganda, koma/baris-baru dalam kutipan). Tanpa dependensi.
const fs = require('fs'), path = require('path');
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; rows.push(row); row = [];
    } else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter(r => !(r.length === 1 && r[0] === ''));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
}
const readCsv = (dir, name) => parseCsv(fs.readFileSync(path.join(dir, name + '_rows.csv'), 'utf8'));
module.exports = { parseCsv, readCsv };
