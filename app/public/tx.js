// Transaksi: daftar per tanggal, filter periode, sheet cepat tambah/ubah (masuk/keluar/transfer).
(function () {
  'use strict';
  const F = window.F, t = F.t, esc = F.esc, $ = F.$;
  const DEF_FILTER = { period: 'month', date: null, account_id: '', category_id: '', pot_id: '', type: '', q: '' };
  F.resetTxFilter = () => { Object.assign(F.txf, DEF_FILTER); };
  F.openTx = (f) => { F.resetTxFilter(); Object.assign(F.txf, f || {}); F.go('tx'); };
  const txIndex = {};

  // ---------- baris ----------
  const isXfer = x => x.type === 'transfer_in' || x.type === 'transfer_out';
  const sign = x => (x.type === 'income' || x.type === 'transfer_in' ? 1 : -1);
  F.txItem = (x, showDate) => {
    txIndex[x.id] = x;
    const xf = isXfer(x);
    const title = xf ? (x.type === 'transfer_in' ? t('Transfer masuk') : t('Transfer keluar')) : (x.category_name || t('Tanpa kategori'));
    const ico = xf ? 'swap' : (x.category_name ? F.catIcon(x.category_name) : (x.type === 'income' ? 'down' : 'up'));
    const klass = xf ? 'xfer' : (x.type === 'income' ? 'inc' : 'exp');
    const sub = [showDate ? F.fmtShort(x.transaction_date) : '', x.account_name, x.pot_name ? '◆ ' + x.pot_name : '', x.note].filter(Boolean).join(' · ');
    const amt = sign(x) * x.amount;
    return `<button class="item" data-act="open-tx" data-id="${esc(x.id)}"><span class="ico ${klass}">${F.ic(ico)}</span>
      <span class="mid"><span class="t">${esc(title)}</span><span class="s">${esc(sub)}</span></span>
      <span class="r num ${xf ? '' : (sign(x) > 0 ? 'pos' : 'neg')}">${sign(x) > 0 ? '+' : '-'}${esc(F.rp(Math.abs(amt)))}</span></button>`;
  };
  // kelompokkan per tanggal; subtotal harian = masuk - keluar (transfer tak dihitung)
  F.txGroups = (items, hasMore) => {
    const days = [];
    for (const x of items) {
      let d = days[days.length - 1];
      if (!d || d.date !== x.transaction_date) { d = { date: x.transaction_date, rows: [] }; days.push(d); }
      d.rows.push(x);
    }
    return days.map((d, i) => {
      const net = F.sum(d.rows.filter(x => !isXfer(x)).map(x => sign(x) * x.amount));
      const partial = hasMore && i === days.length - 1; // hari terakhir mungkin berlanjut di halaman berikut
      return `<div class="dayhead"><span>${esc(F.dayTitle(d.date))}</span>${partial ? '' : `<span class="num ${F.cls(net)}">${net > 0 ? '+' : ''}${esc(F.rp(net))}</span>`}</div>
        <div class="daycard list">${d.rows.map(x => F.txItem(x)).join('')}</div>`;
    }).join('');
  };
  F.txOpen = async function (id) {
    const x = txIndex[id]; if (!x) return;
    if (x.transfer_id) {
      try { const tr = await F.api('GET', '/api/transfers/' + x.transfer_id); F.txSheet({ transfer: tr }); } catch (e) { F.fail(e); }
    } else F.txSheet({ tx: x });
  };

  // ---------- sheet tambah / ubah ----------
  F.txSheet = async function (opts = {}) {
    const sid = F.s.sid, editTx = opts.tx || null, editTr = opts.transfer || null, isEdit = !!(editTx || editTr);
    let cats, accs, pots, targets;
    try {
      [cats, accs, pots] = await Promise.all([F.get('cats'), F.get('accounts'), F.get('pots')]);
      targets = (!isEdit || editTr) ? await F.get('targets') : [];
    } catch (e) { F.fail(e); return; }
    const accounts = accs.accounts;
    const canEdit = isEdit ? (editTr ? F.can.manage() && editTr.from_space_id === sid : F.can.manage()) : F.can.write();
    if (!canEdit && !isEdit) { F.toast(t('Peran Anda tidak boleh menambah transaksi'), 'bad'); return; }
    const activeAcc = accounts.filter(a => a.is_active);
    if (!isEdit && !activeAcc.length) {
      F.sheet({ title: t('Tambah transaksi'), body: F.empty('wallet', t('Belum ada akun'), F.can.manage() ? t('Buat akun (mis. Tunai atau rekening bank) dulu sebelum mencatat transaksi.') : t('Minta admin membuat akun dulu.'), F.can.manage() ? `<button class="btn primary" data-go-acc>${t('Buat akun')}</button>` : ''),
        onMount: s => { const b = $('[data-go-acc]', s.el); if (b) b.onclick = () => { s.close(); F.go('accounts'); F.pendingAction = 'new-account'; }; } });
      return;
    }
    let lastAcc = ''; try { lastAcc = localStorage.getItem('finora.acc.' + sid) || ''; } catch (e) { /* abaikan */ }
    const defAcc = (activeAcc.find(a => a.id === lastAcc) || activeAcc[0] || {}).id || '';
    const base = editTr ? editTr : editTx;
    const st = {
      type: editTr ? 'transfer' : editTx ? editTx.type : (opts.type || 'expense'),
      amount: base ? F.amountStr(base.amount) : '',
      account_id: editTx ? editTx.account_id : defAcc,
      to_account_id: editTr ? editTr.to_account_id : '',
      category_id: editTx ? (editTx.category_id || '') : '',
      pot_id: editTr ? (editTr.pot_id || '') : editTx ? (editTx.pot_id || '') : '',
      date: editTr ? editTr.transfer_date : editTx ? editTx.transaction_date : F.todayWIB(),
      note: base ? (base.note || '') : '',
      counted: editTr ? !!editTr.counted_as_expense : false
    };
    const title = !isEdit ? t('Tambah transaksi') : (canEdit ? t('Ubah transaksi') : t('Detail transaksi'));
    const dis = canEdit ? '' : ' disabled';
    const sh = F.sheet({ title, body: '', foot: '', focus: null, dismiss: !canEdit || isEdit });
    let errMsg = '';

    function harvest() {
      const g = id => $('#' + id, sh.el);
      if (g('f-amt')) st.amount = g('f-amt').value;
      if (g('f-acc')) st.account_id = g('f-acc').value;
      if (g('f-to')) st.to_account_id = g('f-to').value;
      if (g('f-pot')) st.pot_id = g('f-pot').value;
      if (g('f-date')) st.date = g('f-date').value;
      if (g('f-note')) st.note = g('f-note').value;
      if (g('f-cnt')) st.counted = F.swOn(g('f-cnt'));
    }
    function draw(focusAmt) {
      const isT = st.type === 'transfer';
      const types = [['expense', t('Keluar'), 'exp'], ['income', t('Masuk'), 'inc']].concat(editTx ? [] : [['transfer', t('Transfer'), '']]);
      const seg = editTr ? '' : `<div class="seg" role="tablist" aria-label="${esc(t('Tipe transaksi'))}">${types.map(([k, l, c]) => `<button type="button" role="tab" aria-selected="${st.type === k}" class="${st.type === k ? 'on ' + c : ''}" data-type="${k}"${dis}>${esc(l)}</button>`).join('')}</div>`;
      const amt = `<div class="amtbox ${st.type === 'income' ? 'inc' : st.type === 'expense' ? 'exp' : ''}"><div class="cur">Rp</div><input id="f-amt" class="amt" type="text" placeholder="0" value="${esc(st.amount)}" aria-label="${esc(t('Nominal'))}"${dis}></div>`;
      const accOpts = a => a.map(x => F.opt(x.id, x.name, x.id === st.account_id)).join('');
      const accList = activeAcc.concat(accounts.filter(a => !a.is_active && a.id === st.account_id));
      const potSel = F.field(isT ? t('Pot sumber (opsional)') : t('Pot (opsional)'), `<select id="f-pot" class="in"${dis}>${F.opt('', t('Tanpa pot'), !st.pot_id)}${pots.pots.map(p => F.opt(p.id, p.name, p.id === st.pot_id)).join('')}</select>`);
      const dateNote = F.field(t('Tanggal'), `<input id="f-date" class="in" type="date" value="${esc(st.date)}"${dis}>`) +
        F.field(t('Catatan'), `<input id="f-note" class="in" type="text" maxlength="500" placeholder="${esc(t('Opsional'))}" value="${esc(st.note)}"${dis}>`);
      let mid = '';
      if (isT) {
        let to;
        if (editTr) to = F.field(t('Dari → Ke'), `<div class="in" style="display:flex;align-items:center;min-height:48px">${esc(editTr.from_account_name)} → ${esc(editTr.to_account_name)}</div>`);
        else {
          const groups = {};
          for (const x of targets) if (x.account_id !== st.account_id) (groups[x.space_id] = groups[x.space_id] || { x, list: [] }).list.push(x);
          const gl = Object.values(groups).map(g => `<optgroup label="${esc(g.x.space_name + (g.x.space_type === 'PERSONAL' && g.x.space_id !== sid && g.x.owner_display_name ? ' (' + g.x.owner_display_name + ')' : ''))}">${g.list.map(x => F.opt(x.account_id, x.account_name, x.account_id === st.to_account_id)).join('')}</optgroup>`).join('');
          to = F.field(t('Dari akun'), `<select id="f-acc" class="in">${accOpts(activeAcc)}</select>`) + F.field(t('Ke akun'), `<select id="f-to" class="in">${F.opt('', t('Pilih akun tujuan'), !st.to_account_id)}${gl}</select>`);
        }
        mid = to + potSel + dateNote + `<div style="margin-top:8px">${F.sw('f-cnt', t('Hitung sebagai pengeluaran'), st.counted)}<p class="xs muted" style="margin:-4px 0 0 62px">${esc(t('Aktifkan bila uang keluar dari keuangan Anda (mis. kirim ke anggota keluarga).'))}</p></div>`;
      } else {
        const cl = cats.filter(c => c.is_active && c.type === st.type);
        const grid = cl.length ? `<div class="catgrid" role="radiogroup" aria-label="${esc(t('Kategori'))}">${cl.map(c => `<button type="button" role="radio" aria-checked="${c.id === st.category_id}" class="cat${c.id === st.category_id ? ' on' : ''}" data-cat="${esc(c.id)}"${dis}><span class="ico">${F.ic(F.catIcon(c.name))}</span><span class="nm">${esc(c.name)}</span></button>`).join('')}</div>` : `<p class="muted sm">${esc(t('Belum ada kategori untuk tipe ini.'))}</p>`;
        mid = F.field(t('Kategori'), grid).replace('<label', '<div').replace('</label>', '</div>') +
          F.field(t('Akun'), `<select id="f-acc" class="in"${dis}>${accOpts(accList)}</select>`) + potSel + dateNote;
      }
      sh.body.innerHTML = seg + amt + `<div class="err" id="f-err" role="alert">${esc(errMsg)}</div>` + (!canEdit && isEdit ? `<div class="notice" style="margin-top:10px">${esc(editTr && editTr.from_space_id !== sid ? t('Transfer ini dibuat dari space lain; ubah lewat space pengirim.') : t('Peran Anda hanya boleh melihat transaksi ini.'))}</div>` : '') + mid;
      F.bindAmount($('#f-amt', sh.el)); F.bindSw(sh.el);
      if (sh.foot) sh.foot.remove();
      if (canEdit) {
        const f = document.createElement('div'); f.className = 'sh-foot';
        f.innerHTML = (isEdit ? `<button class="btn danger" id="f-del" style="flex:0 0 auto" aria-label="${esc(t('Hapus'))}">${F.ic('trash')}</button>` : '') + `<button class="btn primary" id="f-save">${esc(t('Simpan'))}</button>`;
        sh.el.appendChild(f); sh.foot = f;
        $('#f-save', f).onclick = e => save(e.currentTarget);
        if (isEdit) $('#f-del', f).onclick = e => del(e.currentTarget);
      } else sh.foot = null;
      if (focusAmt && canEdit) $('#f-amt', sh.el).focus();
    }
    sh.body.onclick = e => {
      const ty = e.target.closest('[data-type]'), ct = e.target.closest('[data-cat]');
      if (ty) {
        harvest(); if (ty.dataset.type !== st.type) { st.type = ty.dataset.type; st.category_id = ''; if (st.type === 'transfer') st.to_account_id = ''; } errMsg = ''; draw(true);
      } else if (ct) { st.category_id = st.category_id === ct.dataset.cat ? '' : ct.dataset.cat; harvest(); draw(); const b = $(`[data-cat="${ct.dataset.cat}"]`, sh.el); if (b) b.focus({ preventScroll: true }); }
    };
    sh.body.addEventListener('change', e => { if (e.target.id === 'f-acc' && st.type === 'transfer') { harvest(); draw(); $('#f-acc', sh.el).focus(); } });

    function validate() {
      harvest();
      const n = F.amountVal($('#f-amt', sh.el));
      if (!(n > 0)) { errMsg = t('Isi nominal lebih dari 0'); return null; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(st.date)) { errMsg = t('Tanggal tidak valid'); return null; }
      if (st.type === 'transfer' && !editTr) {
        if (!st.account_id) { errMsg = t('Pilih akun asal'); return null; }
        if (!st.to_account_id) { errMsg = t('Pilih akun tujuan'); return null; }
      }
      errMsg = ''; return n;
    }
    async function save(btn) {
      const n = validate(); const er = $('#f-err', sh.el); er.textContent = errMsg; if (n === null) { return; }
      const note = st.note.trim();
      const r = await F.act(btn, async () => {
        if (editTr) return F.api('PUT', '/api/transfers/' + editTr.id, { amount: n, transfer_date: st.date, note, pot_id: st.pot_id || '', counted_as_expense: st.counted });
        if (st.type === 'transfer') return F.api('POST', '/api/transfers', { from_account_id: st.account_id, to_account_id: st.to_account_id, amount: n, transfer_date: st.date, note, pot_id: st.pot_id || null, counted_as_expense: st.counted });
        const body = { account_id: st.account_id, category_id: st.category_id || null, pot_id: st.pot_id || null, type: st.type, amount: n, transaction_date: st.date, note };
        return editTx ? F.api('PUT', '/api/transactions/' + editTx.id, body) : F.api('POST', `/api/spaces/${sid}/transactions`, body);
      });
      if (!r) return;
      try { localStorage.setItem('finora.acc.' + sid, st.account_id); } catch (e) { /* abaikan */ }
      sh.close(); F.bust(); F.afterWrite(); F.ok(isEdit ? t('Perubahan disimpan') : t('Transaksi dicatat'));
    }
    async function del(btn) {
      if (!(await F.confirm({ title: t('Hapus transaksi?'), msg: editTr ? t('Kedua sisi transfer akan dihapus dan saldo kembali.') : t('Saldo akun akan dikembalikan.'), ok: t('Hapus') }))) return;
      const r = await F.act(btn, () => F.api('DELETE', editTr ? '/api/transfers/' + editTr.id : '/api/transactions/' + editTx.id));
      if (!r) return;
      sh.close(); F.bust(); F.afterWrite(); F.ok(t('Transaksi dihapus'));
    }
    draw(!isEdit);
  };

  // ---------- layar Transaksi ----------
  F.routes.tx = {
    title: () => t('Transaksi'),
    async render(el, ctx) {
      const f = F.txf; if (!f.date) f.date = F.todayWIB();
      const PERIODS = [['day', t('Hari')], ['week', t('Minggu')], ['month', t('Bulan')], ['year', t('Tahun')]];
      const sid = F.s.sid;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Transaksi'))}</h1>${F.can.write() ? `<button class="btn primary addtop" data-act="add">${F.ic('plus')}${esc(t('Tambah'))}</button>` : ''}</div>
        <div class="row-flex" style="gap:8px"><label class="grow" style="position:relative;display:block"><span class="sr">${esc(t('Cari catatan'))}</span>
          <input id="tx-q" class="in" type="search" placeholder="${esc(t('Cari catatan…'))}" value="${esc(f.q)}" style="padding-left:42px"><span style="position:absolute;left:13px;top:13px;color:var(--muted)">${F.ic('search')}</span></label>
          <button class="btn soft" data-act="filter" style="padding:0 14px" aria-label="${esc(t('Filter'))}">${F.ic('filter')}<span id="fcount"></span></button></div>
        <div id="txhead"></div><div id="txbody">${F.skel(5)}</div>`;
      let items = [], page = 1, hasMore = false, tot = null, busy = false, obs = null;

      const nFilters = () => ['account_id', 'category_id', 'pot_id', 'type'].filter(k => f[k]).length;
      function head() {
        const lab = F.periodLabel(f.period, f.date), r = F.range(f.period, f.date), cur = F.range(f.period, F.todayWIB()).start === r.start;
        $('#txhead', el).innerHTML = `<div class="seg" style="margin-top:12px" role="tablist">${PERIODS.map(([k, l]) => `<button role="tab" aria-selected="${f.period === k}" class="${f.period === k ? 'on' : ''}" data-act="period" data-p="${k}">${esc(l)}</button>`).join('')}</div>
          <div class="pnav"><button class="icon-btn" data-act="prev" aria-label="${esc(t('Sebelumnya'))}">${F.ic('chevL')}</button>
          <div class="lbl">${esc(lab.main)}${lab.sub ? `<small>${esc(lab.sub)}</small>` : (cur ? '' : `<small><button class="link" data-act="today" >${esc(t('Ke hari ini'))}</button></small>`)}</div>
          <button class="icon-btn" data-act="next" aria-label="${esc(t('Berikutnya'))}">${F.ic('chevR')}</button></div>`;
        const fc = nFilters(); $('#fcount', el).textContent = fc ? fc : '';
      }
      function chips() {
        const out = [];
        const nm = (arr, id, k) => ((arr || []).find(x => x.id === id) || {})[k || 'name'] || '…';
        if (f.type) out.push(['type', { income: t('Masuk'), expense: t('Keluar'), transfer: t('Transfer') }[f.type]]);
        if (f.account_id) out.push(['account_id', nm(lookup.accounts, f.account_id)]);
        if (f.category_id) out.push(['category_id', f.category_id === 'uncategorized' ? t('Tanpa kategori') : nm(lookup.cats, f.category_id)]);
        if (f.pot_id) out.push(['pot_id', '◆ ' + nm(lookup.pots, f.pot_id)]);
        return out.length ? `<div class="chips" style="margin-top:6px">${out.map(([k, l]) => `<button class="chip on" data-act="rm-filter" data-k="${k}" aria-label="${esc(t('Hapus filter'))} ${esc(l)}">${esc(l)}${F.ic('x')}</button>`).join('')}</div>` : '';
      }
      const lookup = {};
      F.get('accounts').then(a => { lookup.accounts = a.accounts; }).catch(() => {});
      F.get('cats').then(c => { lookup.cats = c; }).catch(() => {});
      F.get('pots').then(p => { lookup.pots = p.pots; }).catch(() => {});

      function paint(err) {
        const body = $('#txbody', el); if (!body) return;
        if (err) { body.innerHTML = F.errState(err); return; }
        const stats = tot ? `<div class="stats" style="margin-top:6px"><div class="stat"><div class="k">${esc(t('Masuk'))}</div><div class="v num pos">${esc(F.rpn(tot.income))}</div></div>
          <div class="stat"><div class="k">${esc(t('Keluar'))}</div><div class="v num neg">${esc(F.rpn(tot.expense))}</div></div>
          <div class="stat"><div class="k">${esc(t('Selisih'))}</div><div class="v num ${F.cls(tot.net)}">${esc(F.rpn(tot.net))}</div></div></div>` : '';
        let list;
        if (!items.length) {
          const filtered = nFilters() || f.q;
          list = F.empty('list', filtered ? t('Tidak ada transaksi yang cocok') : t('Belum ada transaksi'), filtered ? t('Coba ubah filter atau periode.') : t('Catat pemasukan dan pengeluaran pertama Anda.'),
            F.can.write() && !filtered ? `<button class="btn primary" data-act="add">${F.ic('plus')}${esc(t('Tambah transaksi'))}</button>` : (filtered ? `<button class="btn soft" data-act="reset">${esc(t('Reset filter'))}</button>` : ''));
        } else list = F.txGroups(items, hasMore) + (hasMore ? `<div class="more"><button class="btn ghost" data-act="more" id="morebtn">${esc(t('Muat lebih banyak'))}</button></div>` : `<p class="muted xs" style="text-align:center;margin-top:14px">${esc(t('{n} transaksi', { n: tot ? tot.count : items.length }))}</p>`);
        body.innerHTML = stats + chips() + list;
        if (obs) obs.disconnect();
        const mb = $('#morebtn', el);
        if (mb && 'IntersectionObserver' in window) { obs = new IntersectionObserver(es => { if (es[0].isIntersecting) more(); }, { rootMargin: '300px' }); obs.observe(mb); }
      }
      const params = pg => F.q({ period: f.period, date: f.date, account_id: f.account_id, category_id: f.category_id, pot_id: f.pot_id, type: f.type, q: f.q.trim(), page: pg, per_page: 100 });
      async function load() {
        head(); busy = true;
        try {
          const r = await F.api('GET', `/api/spaces/${sid}/transactions?${params(1)}`);
          if (!ctx.alive() || sid !== F.s.sid) return;
          items = r.items; page = 1; hasMore = r.has_more; tot = Object.assign({}, r.totals, { count: r.total }); paint();
        } catch (e) { if (ctx.alive()) paint(e); } finally { busy = false; }
      }
      async function more() {
        if (busy || !hasMore) return; busy = true;
        const mb = $('#morebtn', el); if (mb) { mb.disabled = true; mb.classList.add('loading'); }
        try {
          const r = await F.api('GET', `/api/spaces/${sid}/transactions?${params(page + 1)}`);
          if (!ctx.alive()) return;
          items = items.concat(r.items); page++; hasMore = r.has_more; paint();
        } catch (e) { F.fail(e); if (mb) { mb.disabled = false; mb.classList.remove('loading'); } } finally { busy = false; }
      }
      $('#tx-q', el).addEventListener('input', F.debounce(e => { f.q = e.target.value; load(); }, 350));
      el.onclick = e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const a = b.dataset.act;
        if (a === 'open-tx') F.txOpen(b.dataset.id);
        else if (a === 'add') F.txSheet();
        else if (a === 'period') { f.period = b.dataset.p; load(); }
        else if (a === 'prev') { f.date = F.range(f.period, f.date).prev; load(); }
        else if (a === 'next') { f.date = F.range(f.period, f.date).next; load(); }
        else if (a === 'today') { f.date = F.todayWIB(); load(); }
        else if (a === 'more') more();
        else if (a === 'retry') { $('#txbody', el).innerHTML = F.skel(5); load(); }
        else if (a === 'rm-filter') { f[b.dataset.k] = ''; load(); }
        else if (a === 'reset') { const p = f.period, d = f.date; F.resetTxFilter(); f.period = p; f.date = d; $('#tx-q', el).value = ''; load(); }
        else if (a === 'filter') filterSheet(load, lookup);
      };
      reloadFn = load;
      await load();
    }
  };
  // setelah tulis: muat ulang daftar tanpa membangun ulang layar (pencarian & scroll tetap)
  let reloadFn = null;
  F.routes.tx.reload = () => { if (!reloadFn || !$('#txbody')) return false; reloadFn(); return true; };

  async function filterSheet(apply, lookup) {
    const f = F.txf;
    let accs, cats, pots;
    try { [accs, cats, pots] = await Promise.all([F.get('accounts'), F.get('cats'), F.get('pots')]); } catch (e) { F.fail(e); return; }
    const cl = cats.filter(c => c.is_active || c.id === f.category_id);
    const sh = F.sheet({
      title: t('Filter transaksi'),
      body: F.field(t('Tipe'), `<select id="fl-type" class="in">${[['', t('Semua')], ['income', t('Masuk')], ['expense', t('Keluar')], ['transfer', t('Transfer')]].map(([k, l]) => F.opt(k, l, f.type === k)).join('')}</select>`) +
        F.field(t('Akun'), `<select id="fl-acc" class="in">${F.opt('', t('Semua akun'), !f.account_id)}${accs.accounts.map(a => F.opt(a.id, a.name + (a.is_active ? '' : ' (' + t('nonaktif') + ')'), f.account_id === a.id)).join('')}</select>`) +
        F.field(t('Kategori'), `<select id="fl-cat" class="in">${F.opt('', t('Semua kategori'), !f.category_id)}${F.opt('uncategorized', t('Tanpa kategori'), f.category_id === 'uncategorized')}
          <optgroup label="${esc(t('Pengeluaran'))}">${cl.filter(c => c.type === 'expense').map(c => F.opt(c.id, c.name, f.category_id === c.id)).join('')}</optgroup>
          <optgroup label="${esc(t('Pemasukan'))}">${cl.filter(c => c.type === 'income').map(c => F.opt(c.id, c.name, f.category_id === c.id)).join('')}</optgroup></select>`) +
        F.field(t('Pot'), `<select id="fl-pot" class="in">${F.opt('', t('Semua pot'), !f.pot_id)}${pots.pots.map(p => F.opt(p.id, p.name, f.pot_id === p.id)).join('')}</select>`),
      foot: `<button class="btn ghost" id="fl-reset">${esc(t('Reset'))}</button><button class="btn primary" id="fl-ok">${esc(t('Terapkan'))}</button>`
    });
    $('#fl-reset', sh.el).onclick = () => { Object.assign(f, { type: '', account_id: '', category_id: '', pot_id: '' }); sh.close(); apply(); };
    $('#fl-ok', sh.el).onclick = () => { Object.assign(f, { type: $('#fl-type', sh.el).value, account_id: $('#fl-acc', sh.el).value, category_id: $('#fl-cat', sh.el).value, pot_id: $('#fl-pot', sh.el).value }); sh.close(); apply(); };
  }
})();
