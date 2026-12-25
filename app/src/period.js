// Port src/lib/period.ts. Semua aritmetika tanggal UTC murni (transaction_date = tanggal kalender tanpa zona).
const { todayJkt, isDate, bad } = require('./util');
const PERIODS = ['day', 'week', 'month', 'year'];
const DAY_MS = 86400000;
const iso = d => d.toISOString().slice(0, 10);
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

function getPeriodRange(period, referenceDate) {
  const ref = parse(referenceDate);
  const y = ref.getUTCFullYear(), m = ref.getUTCMonth();
  switch (period) {
    case 'day': return { start: iso(ref), end: iso(ref), prevDate: iso(new Date(ref - DAY_MS)), nextDate: iso(new Date(+ref + DAY_MS)) };
    case 'week': {
      const start = new Date(ref - ((ref.getUTCDay() + 6) % 7) * DAY_MS); // Senin
      return { start: iso(start), end: iso(new Date(+start + 6 * DAY_MS)), prevDate: iso(new Date(start - 7 * DAY_MS)), nextDate: iso(new Date(+start + 7 * DAY_MS)) };
    }
    case 'month': return {
      start: iso(new Date(Date.UTC(y, m, 1))), end: iso(new Date(Date.UTC(y, m + 1, 0))),
      prevDate: iso(new Date(Date.UTC(y, m - 1, 1))), nextDate: iso(new Date(Date.UTC(y, m + 1, 1)))
    };
    case 'year': return {
      start: iso(new Date(Date.UTC(y, 0, 1))), end: iso(new Date(Date.UTC(y, 11, 31))),
      prevDate: iso(new Date(Date.UTC(y - 1, 0, 1))), nextDate: iso(new Date(Date.UTC(y + 1, 0, 1)))
    };
  }
}

// Baca ?period=&date=&start=&end= -> {start,end,period,...} atau null bila tak ada filter tanggal.
// start/end eksplisit menang atas period.
function rangeFromQuery(q, { defaultPeriod } = {}) {
  if (q.start !== undefined || q.end !== undefined) {
    if (q.start !== undefined && !isDate(q.start)) throw bad('start tidak valid (YYYY-MM-DD)');
    if (q.end !== undefined && !isDate(q.end)) throw bad('end tidak valid (YYYY-MM-DD)');
    return { start: q.start || null, end: q.end || null, period: null };
  }
  const period = q.period !== undefined ? q.period : defaultPeriod;
  if (period === undefined) return null;
  if (!PERIODS.includes(period)) throw bad('period harus salah satu dari: ' + PERIODS.join(', '));
  if (q.date !== undefined && !isDate(q.date)) throw bad('date tidak valid (YYYY-MM-DD)');
  return { ...getPeriodRange(period, q.date || todayJkt()), period };
}
module.exports = { PERIODS, getPeriodRange, rangeFromQuery };
