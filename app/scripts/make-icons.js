// Membuat public/apple-touch-icon.png (180), icon-192.png, icon-512.png, favicon-64.png tanpa dependensi (rasterisasi manual + zlib).
// Geometri sama dengan public/icon.svg (versi PNG: kotak penuh tanpa sudut membulat, aman untuk maskable). Jalankan: node scripts/make-icons.js
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const C1 = [91, 120, 240], C2 = [39, 56, 154], WHITE = [255, 255, 255], MINT = [47, 212, 167];
const inRRect = (x, y, rx0, ry0, w, h, r) => {
  const cx = Math.min(Math.max(x, rx0 + r), rx0 + w - r), cy = Math.min(Math.max(y, ry0 + r), ry0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
function colorAt(x, y) { // koordinat 0..100
  if ((x - 66) ** 2 + (y - 70) ** 2 <= 49) return MINT;
  if (inRRect(x, y, 30, 24, 12, 52, 6) || inRRect(x, y, 30, 24, 42, 12, 6) || inRRect(x, y, 30, 44, 30, 12, 6)) return WHITE;
  const t = Math.min(1, Math.max(0, (x + y) / 200)); // gradien diagonal
  return C1.map((v, i) => v + (C2[i] - v) * t);
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), cr = Buffer.alloc(4);
  len.writeUInt32BE(data.length); cr.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, cr]);
};
function png(S) {
  const SS = 4, raw = Buffer.alloc(S * (S * 3 + 1));
  for (let j = 0; j < S; j++) {
    raw[j * (S * 3 + 1)] = 0;
    for (let i = 0; i < S; i++) {
      let r = 0, g = 0, b = 0;
      for (let sj = 0; sj < SS; sj++) for (let si = 0; si < SS; si++) {
        const c = colorAt((i + (si + .5) / SS) * 100 / S, (j + (sj + .5) / SS) * 100 / S);
        r += c[0]; g += c[1]; b += c[2];
      }
      const o = j * (S * 3 + 1) + 1 + i * 3, n = SS * SS;
      raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const out = path.join(__dirname, '..', 'public');
for (const [name, s] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['favicon-64.png', 64]]) {
  fs.writeFileSync(path.join(out, name), png(s)); console.log('tulis', name, s + 'x' + s);
}
