// util bersama: error API, validasi, tanggal (Asia/Jakarta)
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg, status = 400) => new ApiError(status, msg);
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = v => typeof v === 'string' && UUID_RE.test(v);
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) &&
  new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// "Hari ini" dalam WIB. Aplikasi lama memakai tanggal UTC sehingga jam 00:00-07:00 WIB masih dianggap kemarin.
function todayJkt() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
}

const MAX_AMOUNT = 999999999999.99; // batas numeric(14,2)
// Terima number atau string angka dengan <= 2 desimal. Mengembalikan number atau null bila tidak valid.
function parseAmount(v, { allowZero = false, allowNegative = false } = {}) {
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) v = Number(v);
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (Math.abs(Math.round(v * 100) - v * 100) > 1e-6) return null; // > 2 desimal
  if (!allowNegative && v < 0) return null;
  if (!allowZero && v === 0) return null;
  if (Math.abs(v) > MAX_AMOUNT) return null;
  return Math.round(v * 100) / 100;
}

function reqUuid(v, label) {
  if (!isUuid(v)) throw bad(`${label} tidak valid`);
  return v;
}
function optStr(v, label, max = 500) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw bad(`${label} harus teks`);
  const s = v.trim();
  if (s.length > max) throw bad(`${label} maksimal ${max} karakter`);
  return s || null;
}
function reqStr(v, label, max = 100) {
  if (typeof v !== 'string' || !v.trim()) throw bad(`${label} wajib diisi`);
  if (v.trim().length > max) throw bad(`${label} maksimal ${max} karakter`);
  return v.trim();
}
// LIKE aman: escape backslash, persen, underscore
const likeEscape = s => s.replace(/[\\%_]/g, c => '\\' + c);

module.exports = { ApiError, bad, wrap, isUuid, isDate, todayJkt, parseAmount, reqUuid, optStr, reqStr, likeEscape, MAX_AMOUNT };
