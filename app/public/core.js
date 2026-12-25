// Inti Finora: state, API, format (Rp, tanggal WIB), ikon, sheet/modal, toast, input nominal.
(function () {
  'use strict';
  const F = window.F = window.F || {};
  const t = F.t;

  // ---------- state ----------
  F.s = { user: null, spaces: [], sid: null, role: null, hide: false };
  try { F.s.hide = localStorage.getItem('finora.hide') === '1'; } catch (e) { /* abaikan */ }
  F.routes = {};
  F.txf = { period: 'month', date: null, account_id: '', category_id: '', pot_id: '', type: '', q: '' }; // filter daftar transaksi
  const WRITE = ['owner', 'admin', 'member'], MANAGE = ['owner', 'admin'];
  F.can = {
    write: () => WRITE.includes(F.s.role), manage: () => MANAGE.includes(F.s.role), owner: () => F.s.role === 'owner'
  };
  F.space = () => F.s.spaces.find(s => s.id === F.s.sid) || null;

  // ---------- util ----------
  const esc = F.esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  F.$ = (s, r) => (r || document).querySelector(s);
  F.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  F.sleep = ms => new Promise(r => setTimeout(r, ms));
  F.debounce = (fn, ms) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
  F.sum = (a, k) => Math.round(a.reduce((s, x) => s + Number(k ? x[k] : x), 0) * 100) / 100;

  // ---------- format ----------
  const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
  F.num = n => NF.format(Math.abs(Number(n) || 0));
  F.rp = n => ((Number(n) || 0) < 0 ? '-' : '') + 'Rp ' + F.num(n);
  F.rpn = n => ((Number(n) || 0) < 0 ? '-' : '') + F.num(n); // tanpa awalan Rp (untuk kotak statistik sempit)
  F.cls = n => (n < 0 ? 'neg' : n > 0 ? 'pos' : 'zero');
  F.mask = '••••••';
  F.rpH = n => (F.s.hide ? 'Rp ' + F.mask : F.rp(n)); // saldo bisa disembunyikan
  F.compact = n => {
    const a = Math.abs(n), sg = n < 0 ? '-' : '';
    const id = F.lang !== 'en';
    const f = (v, u) => sg + (Math.round(v * 10) / 10).toString().replace('.', id ? ',' : '.') + u;
    if (a >= 1e9) return f(a / 1e9, id ? 'M' : 'B');
    if (a >= 1e6) return f(a / 1e6, id ? 'jt' : 'M');
    if (a >= 1e3) return f(a / 1e3, id ? 'rb' : 'K');
    return sg + Math.round(a);
  };
  F.todayWIB = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const isoD = d => d.toISOString().slice(0, 10);
  F.addDays = (s, n) => isoD(new Date(+parseD(s) + n * 86400000));
  const dfmt = (s, o) => parseD(s).toLocaleDateString(F.locale(), Object.assign({ timeZone: 'UTC' }, o));
  F.fmtDay = s => dfmt(s, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  F.fmtShort = s => dfmt(s, { day: 'numeric', month: 'short' });
  F.fmtMonth = s => dfmt(s, { month: 'long', year: 'numeric' });
  F.fmtMon = s => dfmt(s, { month: 'short' });
  F.dayTitle = s => {
    const today = F.todayWIB();
    if (s === today) return t('Hari ini') + ' · ' + dfmt(s, { day: 'numeric', month: 'short' });
    if (s === F.addDays(today, -1)) return t('Kemarin') + ' · ' + dfmt(s, { day: 'numeric', month: 'short' });
    return dfmt(s, { weekday: 'long', day: 'numeric', month: 'short', year: s.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
  };
  // cermin src/period.js (Senin = awal minggu)
  F.range = (period, ref) => {
    const r = parseD(ref), y = r.getUTCFullYear(), m = r.getUTCMonth(), D = 86400000;
    if (period === 'day') return { start: ref, end: ref, prev: isoD(new Date(r - D)), next: isoD(new Date(+r + D)) };
    if (period === 'week') {
      const st = new Date(r - ((r.getUTCDay() + 6) % 7) * D);
      return { start: isoD(st), end: isoD(new Date(+st + 6 * D)), prev: isoD(new Date(st - 7 * D)), next: isoD(new Date(+st + 7 * D)) };
    }
    if (period === 'year') return { start: isoD(new Date(Date.UTC(y, 0, 1))), end: isoD(new Date(Date.UTC(y, 11, 31))), prev: isoD(new Date(Date.UTC(y - 1, 0, 1))), next: isoD(new Date(Date.UTC(y + 1, 0, 1))) };
    return { start: isoD(new Date(Date.UTC(y, m, 1))), end: isoD(new Date(Date.UTC(y, m + 1, 0))), prev: isoD(new Date(Date.UTC(y, m - 1, 1))), next: isoD(new Date(Date.UTC(y, m + 1, 1))) };
  };
  F.periodLabel = (period, ref) => {
    const r = F.range(period, ref);
    if (period === 'day') return { main: F.fmtDay(r.start), sub: '' };
    if (period === 'week') {
      const sameY = r.start.slice(0, 4) === r.end.slice(0, 4);
      return { main: dfmt(r.start, { day: 'numeric', month: 'short', year: sameY ? undefined : 'numeric' }) + ' – ' + dfmt(r.end, { day: 'numeric', month: 'short', year: 'numeric' }), sub: t('Senin–Minggu') };
    }
    if (period === 'year') return { main: ref.slice(0, 4), sub: '' };
    return { main: F.fmtMonth(r.start), sub: '' };
  };

  // ---------- ikon ----------
  const P = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
    list: '<path d="M8.5 6H20M8.5 12H20M8.5 18H20"/><circle cx="4.2" cy="6" r="1"/><circle cx="4.2" cy="12" r="1"/><circle cx="4.2" cy="18" r="1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chart: '<path d="M5 20v-9M12 20V4M19 20v-6"/>',
    more: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
    wallet: '<path d="M3 8a3 3 0 0 1 3-3h12v3"/><rect x="3" y="8" width="18" height="12" rx="3"/><circle cx="16.5" cy="14" r="1.3"/>',
    pot: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3.5 9l8.5 6 8.5-6"/>',
    tag: '<path d="M3.5 12.5V5A1.5 1.5 0 0 1 5 3.5h7.5l8 8a2 2 0 0 1 0 2.8l-5.2 5.2a2 2 0 0 1-2.8 0z"/><circle cx="8.5" cy="8.5" r="1.3"/>',
    sliders: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
    chevL: '<path d="M15 5l-7 7 7 7"/>', chevR: '<path d="M9 5l7 7-7 7"/>', chevD: '<path d="M6 9l6 6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    trash: '<path d="M4 7h16M10 7V4.5h4V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>',
    edit: '<path d="M14.5 5.5l4 4M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    down: '<path d="M12 4v14M6 12l6 6 6-6"/>', up: '<path d="M12 20V6M6 12l6-6 6 6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
    logout: '<path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10M15 8l4 4-4 4M19 12H9"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M16 5.5a3 3 0 0 1 0 6M18 14.5c1.8.6 2.9 2.2 3.2 4.5"/>',
    user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
    alert: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17.6v.01"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>',
    wifioff: '<path d="M3.5 9.5a12 12 0 0 1 4-2.5M20.5 9.5a12 12 0 0 0-8.5-3M6.5 12.8a8 8 0 0 1 3-1.7M17.5 12.8a8 8 0 0 0-3-1.7M12 19.2v.01M4 4l16 16"/>',
    // kategori / akun
    fork: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 4.5-3.5 8H17"/>',
    cup: '<path d="M5 8h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 9.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v2M12 3.5v2"/>',
    car: '<path d="M5 17V12l1.8-4.5A2 2 0 0 1 8.7 6h6.6a2 2 0 0 1 1.9 1.5L19 12v5M3.5 12h17M5 17h14v2.5H5z"/><path d="M8 14.5v.01M16 14.5v.01"/>',
    bag: '<path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14c1 1.5 2.2 2.2 3.5 2.2s2.5-.7 3.5-2.2M9 9.5v.01M15 9.5v.01"/>',
    book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H12v15H5.5A1.5 1.5 0 0 0 4 20.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H12v15h6.5a1.5 1.5 0 0 1 1.5 1.5z"/>',
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v10M9.5 9.5c0-1 1-1.7 2.5-1.7s2.5.7 2.5 1.7-1 1.6-2.5 1.9-2.5.8-2.5 1.9 1 1.7 2.5 1.7 2.5-.7 2.5-1.7"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M3 9h18M12 9v11M12 9c-1.5-4.5-6-4-5-.5.5 1.5 3 .5 5 .5zM12 9c1.5-4.5 6-4 5-.5-.5 1.5-3 .5-5 .5z"/>',
    case: '<rect x="3.5" y="8" width="17" height="11.5" rx="2.5"/><path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8M3.5 13h17"/>',
    trend: '<path d="M4 16l5-5 3.5 3.5L20 7M15 7h5v5"/>',
    wifi: '<path d="M3.5 9.5a12 12 0 0 1 17 0M6.5 12.8a8 8 0 0 1 11 0M9.5 16a4 4 0 0 1 5 0M12 19.2v.01"/>',
    bank: '<path d="M3.5 9.5L12 4l8.5 5.5M5.5 10.5v6.5M10 10.5v6.5M14 10.5v6.5M18.5 10.5v6.5M3.5 20h17"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
    paw: '<circle cx="7" cy="10" r="1.8"/><circle cx="12" cy="7" r="1.8"/><circle cx="17" cy="10" r="1.8"/><path d="M12 12.5c-3 0-5 2.2-5 4.2 0 1.8 1.5 2.3 2.7 2.3 1 0 1.6-.5 2.3-.5s1.3.5 2.3.5c1.2 0 2.7-.5 2.7-2.3 0-2-2-4.2-5-4.2z"/>'
  };
  F.ic = (n, cls) => `<svg class="i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || P.tag}</svg>`;
  const CATMAP = [
    [/gaji|salary|upah|bonus|thr|honor|pendapatan/, 'case'], [/investasi|invest|reksa|saham|emas|dividen|bunga/, 'trend'],
    [/kopi|coffee|minum|cafe|kafe/, 'cup'], [/makan|food|resto|jajan|kuliner|snack|dapur/, 'fork'],
    [/transport|bensin|bbm|ojek|parkir|tol|grab|gojek|kendaraan|motor|mobil|bus|kereta/, 'car'],
    [/belanja|shop|grocer|sembako|pasar|market|pakaian|baju/, 'bag'], [/sekolah|pendidikan|kuliah|kursus|buku|edu|spp/, 'book'],
    [/anak|bayi|kid|baby/, 'smile'], [/internet|wifi|pulsa|data|langganan/, 'wifi'], [/pln|listrik|air|pdam|tagihan|bill|gas|utilit/, 'bolt'],
    [/rumah|home|kontrak|sewa|kos|rt\b|iuran|perabot|house/, 'home'], [/sehat|health|obat|dokter|medis|rs\b|apotek|klinik/, 'heart'],
    [/tabung|saving|simpan|darurat/, 'coin'], [/hiburan|game|film|nonton|entertain|wisata|liburan|rekreasi|hobi/, 'star'],
    [/hadiah|gift|donasi|zakat|sedekah|amal|infaq|sosial/, 'gift'], [/hewan|pet|kucing|anjing/, 'paw']
  ];
  F.catIcon = name => { const n = String(name || '').toLowerCase(); for (const [re, ic] of CATMAP) if (re.test(n)) return ic; return 'tag'; };
  F.accIcon = ty => ({ cash: 'coin', bank: 'bank', ewallet: 'wallet', saving: 'target' }[ty] || 'wallet');
  F.accTypes = () => [['cash', t('Tunai')], ['bank', t('Bank')], ['ewallet', t('E-wallet')], ['saving', t('Tabungan')], ['other', t('Lainnya')]];
  F.accTypeLabel = ty => (F.accTypes().find(x => x[0] === ty) || [0, ty])[1];

  // ---------- API ----------
  class ApiError extends Error { constructor(msg, status, net) { super(msg); this.status = status; this.net = !!net; } }
  F.ApiError = ApiError;
  F.api = async function (method, url, body) {
    let r, j = {};
    try {
      r = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    } catch (e) { throw new ApiError(t('Tidak ada koneksi ke server. Periksa jaringan lalu coba lagi.'), 0, true); }
    try { j = await r.json(); } catch (e) { j = {}; }
    if (r.status === 401 && F.onUnauth && !/^\/api\/(login|register)/.test(url)) F.onUnauth();
    if (!r.ok) throw new ApiError(j.error || t('Terjadi kesalahan ({n})', { n: r.status }), r.status);
    return j;
  };
  const q = o => Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  F.q = q;
  const KIND = { accounts: 'accounts', cats: 'categories', pots: 'pots', targets: 'transfer-targets' };
  const cache = {};
  F.get = (kind, force) => {
    const k = F.s.sid + ':' + kind;
    if (!force && cache[k]) return cache[k];
    const p = F.api('GET', `/api/spaces/${F.s.sid}/${KIND[kind]}`);
    cache[k] = p; p.catch(() => { if (cache[k] === p) delete cache[k]; });
    return p;
  };
  F.bust = () => { Object.keys(cache).forEach(k => delete cache[k]); };
  F.loadSpaces = async () => { F.s.spaces = await F.api('GET', '/api/spaces'); const sp = F.space(); F.s.role = sp ? sp.role : null; return F.s.spaces; };
  F.setSpace = id => {
    const sp = F.s.spaces.find(s => s.id === id); if (!sp) return;
    F.s.sid = id; F.s.role = sp.role; F.bust();
    try { localStorage.setItem('finora.space', id); } catch (e) { /* abaikan */ }
  };

  // ---------- toast ----------
  let toastEl, toastT = 0;
  F.toast = (msg, kind) => {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.className = 'toast show ' + (kind || '');
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.classList.remove('show'); }, kind === 'bad' ? 4200 : 2600);
  };
  F.ok = m => F.toast(m, 'ok');
  F.fail = e => F.toast(e && e.message ? e.message : String(e), 'bad');

  // ---------- tombol sibuk ----------
  // Jalankan aksi tulis: nonaktifkan tombol (dan saudara di footer) selama proses; toast galat dari API; hasil null bila gagal.
  F.act = async function (btn, fn) {
    if (btn.disabled) return null;
    const scope = btn.closest('.sh-foot') || btn.parentElement;
    const sibs = F.$$('button', scope).filter(b => !b.disabled);
    sibs.forEach(b => { b.disabled = true; });
    btn.classList.add('loading');
    try { const r = await fn(); return r === undefined ? true : r; }
    catch (e) { F.fail(e); return null; }
    finally { btn.classList.remove('loading'); sibs.forEach(b => { if (b.isConnected) b.disabled = false; }); }
  };

  // ---------- sheet / modal ----------
  const stack = [];
  F.sheet = function (o) {
    const prev = document.activeElement;
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(o.title)}" tabindex="-1"><div class="sh-grab"></div>
      <div class="sh-head"><h2>${esc(o.title)}</h2><button class="icon-btn" data-x aria-label="${esc(t('Tutup'))}">${F.ic('x')}</button></div>
      <div class="sh-body">${o.body || ''}</div>${o.foot ? `<div class="sh-foot">${o.foot}</div>` : ''}</div>`;
    document.body.appendChild(scrim);
    document.body.classList.add('noscroll');
    const sh = scrim.firstElementChild;
    const api = {
      el: sh, body: F.$('.sh-body', sh), foot: F.$('.sh-foot', sh),
      close() {
        const i = stack.indexOf(api); if (i < 0) return;
        stack.splice(i, 1); scrim.remove();
        if (!stack.length) document.body.classList.remove('noscroll');
        if (prev && prev.isConnected && prev.focus) prev.focus();
        if (o.onClose) o.onClose();
      }
    };
    stack.push(api);
    scrim.addEventListener('mousedown', e => { if (e.target === scrim && o.dismiss !== false) api.close(); });
    F.$('[data-x]', sh).onclick = api.close;
    if (o.onMount) o.onMount(api);
    const f = o.focus ? F.$(o.focus, sh) : null;
    (f || sh).focus({ preventScroll: true });
    return api;
  };
  document.addEventListener('keydown', e => {
    const top = stack[stack.length - 1]; if (!top) return;
    if (e.key === 'Escape') { top.close(); return; }
    if (e.key === 'Tab') { // jebakan fokus
      const fs = F.$$('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])', top.el).filter(x => x.offsetParent !== null);
      if (!fs.length) return;
      const first = fs[0], last = fs[fs.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === top.el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  F.closeAllSheets = () => stack.slice().forEach(s => s.close());

  F.confirm = function ({ title, msg, ok, danger = true }) {
    return new Promise(res => {
      let done = false;
      const fin = v => { if (!done) { done = true; res(v); } };
      const sh = F.sheet({
        title: title || t('Yakin?'), dismiss: true, focus: '[data-no]',
        body: `<p class="muted" style="margin:6px 0 4px">${esc(msg || '')}</p>`,
        foot: `<button class="btn ghost" data-no>${esc(t('Batal'))}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok || t('Ya'))}</button>`,
        onClose: () => fin(false)
      });
      F.$('[data-no]', sh.el).onclick = () => sh.close();
      F.$('[data-yes]', sh.el).onclick = () => { fin(true); sh.close(); };
    });
  };

  // ---------- input nominal: titik ribuan saat mengetik, koma desimal ----------
  function fmtTyped(raw) {
    const s = raw.replace(/[^\d,]/g, ''), i = s.indexOf(',');
    let ip = i < 0 ? s : s.slice(0, i); const dp = i < 0 ? null : s.slice(i + 1).replace(/,/g, '').slice(0, 2);
    ip = ip.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return dp === null ? ip : (ip || '0') + ',' + dp;
  }
  F.bindAmount = el => {
    el.setAttribute('inputmode', 'decimal'); el.setAttribute('autocomplete', 'off');
    el.addEventListener('input', () => {
      const pos = el.selectionStart ?? el.value.length;
      const keep = el.value.slice(0, pos).replace(/[^\d,]/g, '').length;
      const nv = fmtTyped(el.value);
      if (nv !== el.value) {
        el.value = nv;
        let c = 0, p = 0;
        for (; p < nv.length && c < keep; p++) if (/[\d,]/.test(nv[p])) c++;
        try { el.setSelectionRange(p, p); } catch (e) { /* tipe input tak mendukung */ }
      }
    });
  };
  F.amountVal = el => { const v = el.value.replace(/\./g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
  F.amountStr = n => fmtTyped(String(Math.round(Number(n) * 100) / 100).replace('.', ','));

  // ---------- potongan UI ----------
  F.skel = (n = 4, hero = false) => (hero ? '<div class="skel h"></div><div class="skel l" style="width:50%;margin-top:18px"></div>' : '') + Array.from({ length: n }, () => '<div class="skel r"></div>').join('');
  F.empty = (icon, title, text, btn) => `<div class="empty"><div class="eic">${F.ic(icon)}</div><b>${esc(title)}</b><p>${esc(text || '')}</p>${btn || ''}</div>`;
  F.errState = e => `<div class="empty"><div class="eic" style="background:var(--neg-soft);color:var(--neg)">${F.ic(e && e.net ? 'wifioff' : 'alert')}</div><b>${esc(e && e.net ? t('Tidak ada koneksi') : t('Gagal memuat'))}</b><p>${esc(e && e.message || '')}</p><button class="btn primary" data-act="retry">${F.ic('refresh')}${esc(t('Coba lagi'))}</button></div>`;
  F.field = (label, inner, id) => `<label class="field"><span class="lb">${esc(label)}</span>${inner}</label>`;
  F.opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  F.sw = (id, label, on) => `<button type="button" class="sw" role="switch" aria-checked="${on ? 'true' : 'false'}" id="${id}"><span class="tg"></span><span class="grow">${esc(label)}</span></button>`;
  F.bindSw = root => F.$$('.sw', root).forEach(b => { b.onclick = () => b.setAttribute('aria-checked', b.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); });
  F.swOn = b => b.getAttribute('aria-checked') === 'true';
  F.download = async (url, fallbackName) => {
    let r;
    try { r = await fetch(url, { credentials: 'same-origin' }); } catch (e) { throw new ApiError(t('Tidak ada koneksi ke server. Periksa jaringan lalu coba lagi.'), 0, true); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch (e) { /* bukan JSON */ } throw new ApiError(m || t('Gagal mengunduh'), r.status); }
    const cd = r.headers.get('Content-Disposition') || '', m = cd.match(/filename="([^"]+)"/);
    const blob = await r.blob(), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = m ? m[1] : fallbackName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
})();
