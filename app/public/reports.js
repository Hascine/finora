// Laporan: ringkasan per periode, donut kategori (SVG), tren bulanan (SVG), export.
(function () {
  'use strict';
  const F = window.F, t = F.t, esc = F.esc, $ = F.$;
  const R = F.rep = { period: 'month', date: null, tab: 'expense', months: 6 };
  const COLORS = 8;

  function donut(rows, total) {
    const C = 2 * Math.PI * 70;
    let off = 0, parts = '';
    rows.forEach((r, i) => {
      const len = total > 0 ? r.amount / total * C : 0, gap = rows.length > 1 ? Math.min(2.5, len / 3) : 0;
      parts += `<circle cx="100" cy="100" r="70" fill="none" stroke-width="28" style="stroke:var(--c${r.color})" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 100 100)"><title>${esc(r.name)}: ${esc(F.rp(r.amount))}</title></circle>`;
      off += len;
    });
    const big = F.rp(total), fs = big.length > 13 ? 13 : big.length > 11 ? 15 : 17;
    return `<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="${esc(t('Grafik donat kategori'))}"><circle cx="100" cy="100" r="70" fill="none" stroke-width="28" style="stroke:var(--surface2)"/>${parts}
      <text class="ctr" x="100" y="102" style="font-size:${fs}px">${esc(big)}</text><text class="ctr2" x="100" y="120">${esc(R.tab === 'expense' ? t('Total pengeluaran') : t('Total pemasukan'))}</text></svg>`;
  }

  function bars(months, sel) {
    const W = 360, H = 190, pl = 34, pb = 24, pt = 10, iw = W - pl - 6, ih = H - pb - pt;
    const max = Math.max(1, ...months.flatMap(m => [m.income, m.expense]));
    const step = Math.pow(10, Math.floor(Math.log10(max))), nice = Math.ceil(max / step) * step;
    const y = v => pt + ih - v / nice * ih;
    const gw = iw / months.length, bw = Math.min(16, gw / 2.6);
    let g = '';
    for (let i = 0; i <= 3; i++) { const v = nice / 3 * i; g += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--line)" stroke-width="1"/><text x="${pl - 5}" y="${y(v) + 4}" text-anchor="end">${esc(F.compact(v))}</text>`; }
    months.forEach((m, i) => {
      const cx = pl + gw * i + gw / 2, d = m.month + '-01';
      const hi = (v, c) => { const h = Math.max(v > 0 ? 2 : 0, ih - (y(v) - pt)); return `<rect x="${(c).toFixed(1)}" y="${(pt + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>`; };
      g += `<g class="bg" data-i="${i}" role="button" tabindex="0" aria-label="${esc(F.fmtMonth(d))}: ${esc(t('Masuk'))} ${esc(F.rp(m.income))}, ${esc(t('Keluar'))} ${esc(F.rp(m.expense))}" style="cursor:pointer;outline-offset:0">
        <rect x="${(cx - gw / 2).toFixed(1)}" y="${pt}" width="${gw.toFixed(1)}" height="${ih + pb}" style="fill:${i === sel ? 'var(--primary-soft)' : 'transparent'}" rx="6"/>
        <g style="fill:var(--pos)">${hi(m.income, cx - bw - 1)}</g><g style="fill:var(--neg)">${hi(m.expense, cx + 1)}</g>
        <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" ${i === sel ? 'style="fill:var(--text);font-weight:700"' : ''}>${esc(F.fmtMon(d))}</text></g>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(t('Tren bulanan masuk dan keluar'))}">${g}</svg>`;
  }

  F.routes.reports = {
    title: () => t('Laporan'),
    async render(el, ctx) {
      if (!R.date) R.date = F.todayWIB();
      const sid = F.s.sid, PER = [['day', t('Hari')], ['week', t('Minggu')], ['month', t('Bulan')], ['year', t('Tahun')]];
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Laporan'))}</h1><button class="btn soft addtop" data-act="export">${F.ic('download')}${esc(t('Ekspor'))}</button></div>
        <div class="seg" role="tablist">${PER.map(([k, l]) => `<button role="tab" aria-selected="${R.period === k}" class="${R.period === k ? 'on' : ''}" data-act="period" data-p="${k}">${esc(l)}</button>`).join('')}</div>
        <div id="rp-nav"></div><div id="rp-body">${F.skel(3, true)}</div>`;
      let sel = -1, trend = null;
      const nav = () => {
        const lab = F.periodLabel(R.period, R.date);
        $('#rp-nav', el).innerHTML = `<div class="pnav"><button class="icon-btn" data-act="prev" aria-label="${esc(t('Sebelumnya'))}">${F.ic('chevL')}</button><div class="lbl">${esc(lab.main)}${lab.sub ? `<small>${esc(lab.sub)}</small>` : ''}</div><button class="icon-btn" data-act="next" aria-label="${esc(t('Berikutnya'))}">${F.ic('chevR')}</button></div>`;
      };
      let sum = null;
      function paint() {
        const rows0 = (R.tab === 'expense' ? sum.expense_by_category : sum.income_by_category);
        const total = R.tab === 'expense' ? sum.total_expense : sum.total_income;
        let rows = rows0.map(r => ({ ...r }));
        if (rows.length > COLORS - 1) { const rest = rows.slice(COLORS - 1); rows = rows.slice(0, COLORS - 1); rows.push({ name: t('Lainnya'), amount: F.sum(rest, 'amount'), share_pct: rest.reduce((s, r) => s + r.share_pct, 0), count: null, other: true }); }
        rows.forEach((r, i) => { r.color = r.other ? 9 : i + 1; });
        const legend = rows.map(r => {
          const clickable = !r.other && !r.is_transfer;
          const inner = `<span class="dot" style="background:var(--c${r.color})"></span><span class="mid"><span class="t">${esc(r.name)}</span><span class="s">${r.is_transfer ? esc(t('Transfer yang dihitung pengeluaran')) : r.count ? esc(t('{n} transaksi', { n: r.count })) : ''}</span></span><span class="r"><span class="num">${esc(F.rp(r.amount))}</span><br><span class="pct">${r.share_pct}%</span></span>`;
          return clickable ? `<button class="item" data-act="drill" data-id="${esc(r.category_id || 'uncategorized')}">${inner}</button>` : `<div class="item">${inner}</div>`;
        }).join('');
        const net = sum.net;
        $('#rp-body', el).innerHTML = `<div class="stats" style="margin-top:6px"><div class="stat"><div class="k">${esc(t('Masuk'))}</div><div class="v num pos">${esc(F.rpn(sum.total_income))}</div></div>
          <div class="stat"><div class="k">${esc(t('Keluar'))}</div><div class="v num neg">${esc(F.rpn(sum.total_expense))}</div></div>
          <div class="stat"><div class="k">${esc(t('Selisih'))}</div><div class="v num ${F.cls(net)}">${esc(F.rpn(net))}</div></div></div>
          <div class="grid2"><section class="card"><div class="seg" role="tablist"><button role="tab" aria-selected="${R.tab === 'expense'}" class="${R.tab === 'expense' ? 'on exp' : ''}" data-act="tab" data-v="expense">${esc(t('Pengeluaran'))}</button><button role="tab" aria-selected="${R.tab === 'income'}" class="${R.tab === 'income' ? 'on inc' : ''}" data-act="tab" data-v="income">${esc(t('Pemasukan'))}</button></div>
            ${rows.length ? `<div class="donutwrap" style="margin-top:14px">${donut(rows, total)}</div><div class="list legend" style="margin-top:6px">${legend}</div>` : F.empty('chart', t('Belum ada data'), R.tab === 'expense' ? t('Belum ada pengeluaran pada periode ini.') : t('Belum ada pemasukan pada periode ini.'))}</section>
          <section class="card"><h2>${esc(t('Tren bulanan'))}<span class="seg" style="width:128px;padding:3px"><button data-act="months" data-n="6" class="${R.months === 6 ? 'on' : ''}" style="min-height:44px;font-size:13px">6 ${esc(t('bln'))}</button><button data-act="months" data-n="12" class="${R.months === 12 ? 'on' : ''}" style="min-height:44px;font-size:13px">12 ${esc(t('bln'))}</button></span></h2>
            <div id="trend">${trend ? '' : F.skel(1, true)}</div></section></div>`;
        if (trend) paintTrend();
      }
      function paintTrend() {
        const box = $('#trend', el); if (!box) return;
        const ms = trend.months; if (sel < 0 || sel >= ms.length) sel = ms.length - 1;
        const m = ms[sel], d = m.month + '-01';
        box.innerHTML = bars(ms, sel) + `<div class="key"><span><i style="background:var(--pos)"></i>${esc(t('Masuk'))}</span><span><i style="background:var(--neg)"></i>${esc(t('Keluar'))}</span></div>
          <div class="stats" style="margin-top:10px"><div class="stat"><div class="k">${esc(F.fmtMonth(d))}</div><div class="v num ${F.cls(m.net)}">${esc(F.rpn(m.net))}</div></div><div class="stat"><div class="k">${esc(t('Masuk'))}</div><div class="v num pos">${esc(F.rpn(m.income))}</div></div><div class="stat"><div class="k">${esc(t('Keluar'))}</div><div class="v num neg">${esc(F.rpn(m.expense))}</div></div></div>`;
      }
      async function load(withTrend) {
        nav();
        try {
          const [s, tr] = await Promise.all([F.api('GET', `/api/spaces/${sid}/reports/summary?period=${R.period}&date=${R.date}`), withTrend ? F.api('GET', `/api/spaces/${sid}/reports/trend?months=${R.months}&date=${R.date}`) : Promise.resolve(trend)]);
          if (!ctx.alive()) return; sum = s; if (withTrend) { trend = tr; sel = -1; } paint();
        } catch (e) { if (ctx.alive()) $('#rp-body', el).innerHTML = F.errState(e); }
      }
      el.onclick = e => {
        const b = e.target.closest('[data-act]'), g = e.target.closest('.bg');
        if (g) { sel = Number(g.dataset.i); paintTrend(); return; }
        if (!b) return; const a = b.dataset.act;
        if (a === 'period') { R.period = b.dataset.p; F.$$('[data-act=period]', el).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); load(false); }
        else if (a === 'prev') { R.date = F.range(R.period, R.date).prev; load(true); }
        else if (a === 'next') { R.date = F.range(R.period, R.date).next; load(true); }
        else if (a === 'tab') { R.tab = b.dataset.v; paint(); }
        else if (a === 'months') { R.months = Number(b.dataset.n); trend = null; paint(); load(true); }
        else if (a === 'retry') { $('#rp-body', el).innerHTML = F.skel(3, true); load(true); }
        else if (a === 'drill') F.openTx({ category_id: b.dataset.id, type: b.dataset.id === 'uncategorized' ? R.tab : '', period: R.period, date: R.date });
        else if (a === 'export') exportSheet();
      };
      el.onkeydown = e => { const g = e.target.closest && e.target.closest('.bg'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sel = Number(g.dataset.i); paintTrend(); } };
      await load(true);
    }
  };

  function exportSheet() {
    let fmt = 'xlsx', scope = 'all';
    const seg = (name, items, cur) => `<div class="seg" data-seg="${name}">${items.map(([k, l]) => `<button type="button" data-v="${k}" class="${cur === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
    const lab = F.periodLabel(R.period, R.date).main;
    const sh = F.sheet({
      title: t('Ekspor transaksi'),
      body: F.field(t('Format'), seg('fmt', [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV']], fmt)).replace('<label', '<div').replace('</label>', '</div>') +
        F.field(t('Cakupan'), seg('scope', [['all', t('Semua data')], ['filtered', t('Periode: {p}', { p: lab })]], scope)).replace('<label', '<div').replace('</label>', '</div>') +
        `<p class="muted xs" style="margin-top:10px">${esc(t('"Semua data" Excel juga memuat lembar Akun dan Pot.'))}</p>`,
      foot: `<button class="btn primary" id="ex-go">${F.ic('download')}${esc(t('Unduh'))}</button>`
    });
    F.$$('[data-seg]', sh.el).forEach(s => s.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; if (s.dataset.seg === 'fmt') fmt = b.dataset.v; else scope = b.dataset.v; F.$$('[data-v]', s).forEach(x => x.classList.toggle('on', x === b)); });
    $('#ex-go', sh.el).onclick = async e => {
      const url = `/api/spaces/${F.s.sid}/export?` + F.q({ format: fmt, scope, period: scope === 'filtered' ? R.period : '', date: scope === 'filtered' ? R.date : '' });
      const r = await F.act(e.currentTarget, () => F.download(url, 'finora.' + fmt));
      if (!r) return; sh.close(); F.ok(t('Berkas diunduh'));
    };
  }
})();
