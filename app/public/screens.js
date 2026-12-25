// Layar utama: Beranda, Akun, Pot, Kategori.
(function () {
  'use strict';
  const F = window.F, t = F.t, esc = F.esc, $ = F.$;
  const on = (el, fn) => { el.onclick = e => { const b = e.target.closest('[data-act]'); if (b) fn(b.dataset.act, b, e); }; };
  // keterangan periode budget pot: "sejak gajian 30 Okt", atau nama bulan bila space belum pernah punya Gaji
  const periodLabel = b => b.period.basis === 'gaji' ? t('sejak gajian {d}', { d: F.fmtShort(b.period.start) }) : F.fmtMonth(b.period.start);
  const addBtn = (label, act = 'add') => `<button class="btn primary addtop" data-act="${act}">${F.ic('plus')}${esc(label)}</button>`;

  // ---------- Beranda ----------
  F.routes.home = {
    title: () => t('Beranda'),
    async render(el, ctx) {
      const sid = F.s.sid, today = F.todayWIB(), name = F.s.user.display_name;
      const [accs, sum, pots, rec] = await Promise.all([
        F.get('accounts', true), F.api('GET', `/api/spaces/${sid}/reports/summary?period=month&date=${today}`),
        F.get('pots', true), F.api('GET', `/api/spaces/${sid}/transactions?per_page=6`)
      ]);
      if (!ctx.alive()) return;
      const inTotal = accs.accounts.filter(a => a.include_in_total_balance && a.is_active).length;
      const b = pots.budget;
      let budget;
      if (b.monthly_pot_budget === null) {
        budget = `<p class="muted sm">${esc(t('Budget bulanan pot belum diatur.'))}</p>${F.can.manage() ? `<button class="btn soft small" style="margin-top:10px" data-act="set-budget">${esc(t('Atur budget'))}</button>` : ''}`;
      } else {
        const over = b.remaining < 0;
        budget = `<div class="row-flex" style="justify-content:space-between;align-items:baseline"><span class="muted sm">${esc(t('Sisa untuk dialokasikan'))}</span><b class="num ${over ? 'neg' : ''}" style="font-size:20px">${esc(F.rp(b.remaining))}</b></div>
          <div class="bar ${over ? 'over' : ''}" style="margin:10px 0 8px" role="progressbar" aria-valuenow="${b.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(t('Budget pot terpakai'))}"><i style="width:${b.pct}%"></i></div>
          <div class="muted xs row-flex" style="justify-content:space-between"><span class="num">${esc(t('Dialokasikan'))} ${esc(F.rp(b.allocated))}</span><span class="num">${esc(t('dari'))} ${esc(F.rp(b.monthly_pot_budget))}</span></div>`;
      }
      const quick = F.can.write() ? `<div class="row-flex quick" style="gap:8px;margin-top:12px">
        <button class="btn soft grow" data-act="q-expense">${F.ic('up')}${esc(t('Keluar'))}</button>
        <button class="btn soft grow" data-act="q-income">${F.ic('down')}${esc(t('Masuk'))}</button>
        <button class="btn soft grow" data-act="q-transfer">${F.ic('swap')}${esc(t('Transfer'))}</button></div>` : '';
      el.innerHTML = `<div class="pagehead"><div class="grow"><h1>${esc(t('Halo, {n}', { n: name }))}</h1><p class="muted sm">${esc(F.fmtDay(today))}</p></div>${F.can.write() ? addBtn(t('Tambah transaksi'), 'q-expense') : ''}</div>
        <section class="hero" aria-label="${esc(t('Total saldo'))}"><div class="lbl"><span>${esc(t('Total saldo'))}</span><button class="icon-btn" data-act="hide" aria-label="${esc(F.s.hide ? t('Tampilkan saldo') : t('Sembunyikan saldo'))}">${F.ic(F.s.hide ? 'eyeoff' : 'eye')}</button></div>
          <div class="big num ${accs.total_balance < 0 ? 'neg' : ''}">${esc(F.rpH(accs.total_balance))}</div>
          <div class="sub">${esc(t('{n} akun dihitung', { n: inTotal }))} · <button class="link" data-act="go-acc" style="color:#fff;text-decoration:underline;padding:0 4px">${esc(t('Lihat akun'))}</button></div></section>
        ${quick}
        <div class="grid2"><div>
          <section class="card"><h2>${esc(t('Bulan ini'))} <span class="muted xs" style="font-weight:500">${esc(F.fmtMonth(today))}</span></h2>
            <div class="stats"><div class="stat"><div class="k">${esc(t('Masuk'))}</div><div class="v num pos">${esc(F.rpn(sum.total_income))}</div></div>
            <div class="stat"><div class="k">${esc(t('Keluar'))}</div><div class="v num neg">${esc(F.rpn(sum.total_expense))}</div></div>
            <div class="stat"><div class="k">${esc(t('Selisih'))}</div><div class="v num ${F.cls(sum.net)}">${esc(F.rpn(sum.net))}</div></div></div></section>
          <section class="card"><h2>${esc(t('Budget pot periode ini'))} <button class="lnk link" data-act="go-pots" >${esc(t('Pot'))} ›</button></h2>${b.monthly_pot_budget === null ? '' : `<p class="muted xs" style="margin:-4px 0 10px">${esc(periodLabel(b))}</p>`}${budget}</section></div>
        <section class="card"><h2>${esc(t('Transaksi terakhir'))} <button class="lnk link" data-act="go-tx" >${esc(t('Lihat semua'))} ›</button></h2>
          ${rec.items.length ? `<div class="list">${rec.items.map(x => F.txItem(x, true)).join('')}</div>` : F.empty('list', t('Belum ada transaksi'), t('Catat pemasukan dan pengeluaran pertama Anda.'), F.can.write() ? `<button class="btn primary" data-act="q-expense">${F.ic('plus')}${esc(t('Tambah transaksi'))}</button>` : '')}</section></div>`;
      on(el, (a, b2) => {
        if (a === 'open-tx') F.txOpen(b2.dataset.id);
        else if (a === 'q-expense') F.txSheet({ type: 'expense' });
        else if (a === 'q-income') F.txSheet({ type: 'income' });
        else if (a === 'q-transfer') F.txSheet({ type: 'transfer' });
        else if (a === 'hide') { F.s.hide = !F.s.hide; try { localStorage.setItem('finora.hide', F.s.hide ? '1' : '0'); } catch (e) { /* abaikan */ } F.refresh(true); }
        else if (a === 'go-acc') F.go('accounts'); else if (a === 'go-pots') F.go('pots');
        else if (a === 'go-tx') { F.resetTxFilter(); F.go('tx'); }
        else if (a === 'set-budget') budgetSheet(b.monthly_pot_budget);
      });
    }
  };

  // ---------- Akun ----------
  F.routes.accounts = {
    title: () => t('Akun'),
    async render(el, ctx) {
      const data = await F.get('accounts', true);
      if (!ctx.alive()) return;
      const act = data.accounts.filter(a => a.is_active), off = data.accounts.filter(a => !a.is_active);
      const row = a => `<div class="item" style="${a.is_active ? '' : 'opacity:.62'}"><button class="item-main" data-act="drill" data-id="${esc(a.id)}"><span class="ico">${F.ic(F.accIcon(a.type))}</span>
        <span class="mid"><span class="t">${esc(a.name)}</span><span class="s">${esc([F.accTypeLabel(a.type), a.provider].filter(Boolean).join(' · '))}${a.include_in_total_balance ? '' : ' · ' + esc(t('Tidak masuk total'))}</span></span>
        <span class="r num ${F.cls(a.balance)}">${esc(F.rpH(a.balance))}</span></button>${F.can.manage() ? `<button class="icon-btn" data-act="edit" data-id="${esc(a.id)}" aria-label="${esc(t('Ubah akun'))} ${esc(a.name)}">${F.ic('edit')}</button>` : ''}</div>`;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Akun'))}</h1>${F.can.manage() ? addBtn(t('Tambah akun')) : ''}</div>
        <section class="hero"><div class="lbl"><span>${esc(t('Total saldo'))}</span><button class="icon-btn" data-act="hide" aria-label="${esc(F.s.hide ? t('Tampilkan saldo') : t('Sembunyikan saldo'))}">${F.ic(F.s.hide ? 'eyeoff' : 'eye')}</button></div><div class="big num ${data.total_balance < 0 ? 'neg' : ''}">${esc(F.rpH(data.total_balance))}</div>
        <div class="sub">${esc(t('Hanya akun yang ditandai "masuk total"'))}</div></section>
        ${act.length ? `<section class="card"><div class="list">${act.map(row).join('')}</div></section>` : `<section class="card">${F.empty('wallet', t('Belum ada akun'), t('Tambahkan akun seperti Tunai, rekening bank, atau e-wallet.'), F.can.manage() ? `<button class="btn primary" data-act="add">${F.ic('plus')}${esc(t('Tambah akun'))}</button>` : '')}</section>`}
        ${off.length ? `<h2 class="dayhead" style="margin-top:10px">${esc(t('Nonaktif'))}</h2><section class="card" style="margin-top:0"><div class="list">${off.map(row).join('')}</div></section>` : ''}`;
      on(el, (a, b) => {
        const acc = data.accounts.find(x => x.id === b.dataset.id);
        if (a === 'add') accountSheet(); else if (a === 'edit') accountSheet(acc); else if (a === 'drill') F.openTx({ account_id: acc.id, period: 'year' });
        else if (a === 'hide') { F.s.hide = !F.s.hide; try { localStorage.setItem('finora.hide', F.s.hide ? '1' : '0'); } catch (e) { /* abaikan */ } F.refresh(true); }
      });
      if (F.pendingAction === 'new-account') { F.pendingAction = null; accountSheet(); }
    }
  };

  function accountSheet(a) {
    const isEdit = !!a, neg0 = isEdit && a.initial_balance < 0;
    let neg = neg0;
    const sh = F.sheet({
      title: isEdit ? t('Ubah akun') : t('Tambah akun'), focus: '#a-name', dismiss: false,
      body: F.field(t('Nama akun'), `<input id="a-name" class="in" maxlength="100" value="${esc(isEdit ? a.name : '')}" placeholder="${esc(t('mis. BCA, Dompet, GoPay'))}">`) +
        F.field(t('Tipe'), `<select id="a-type" class="in">${F.accTypes().map(([k, l]) => F.opt(k, l, (isEdit ? a.type : 'bank') === k)).join('')}</select>`) +
        F.field(t('Penyedia (opsional)'), `<input id="a-prov" class="in" maxlength="100" value="${esc(isEdit ? a.provider || '' : '')}" placeholder="${esc(t('mis. BCA, Mandiri, OVO'))}">`) +
        F.field(t('Nomor akun (opsional)'), `<input id="a-num" class="in" maxlength="100" inputmode="numeric" value="${esc(isEdit ? a.account_number || '' : '')}">`) +
        F.field(t('Saldo awal'), `<div class="row-flex" style="gap:8px"><input id="a-init" class="in grow" type="text" value="${esc(isEdit ? F.amountStr(Math.abs(a.initial_balance)) : '')}" placeholder="0" aria-label="${esc(t('Saldo awal'))}"><div class="seg" style="flex:none;width:150px"><button type="button" data-neg="0" class="${neg ? '' : 'on'}">${esc(t('Positif'))}</button><button type="button" data-neg="1" class="${neg ? 'on' : ''}">${esc(t('Utang'))}</button></div></div>`) +
        `<div style="margin-top:8px">${F.sw('a-inc', t('Hitung di total saldo'), isEdit ? a.include_in_total_balance : true)}${isEdit ? F.sw('a-act', t('Akun aktif'), a.is_active) : ''}</div><div class="err" id="a-err" role="alert"></div>`,
      foot: (isEdit ? `<button class="btn danger" id="a-del" style="flex:0 0 auto" aria-label="${esc(t('Hapus'))}">${F.ic('trash')}</button>` : '') + `<button class="btn primary" id="a-save">${esc(t('Simpan'))}</button>`
    });
    F.bindAmount($('#a-init', sh.el)); F.bindSw(sh.el);
    F.$$('[data-neg]', sh.el).forEach(b => b.onclick = () => { neg = b.dataset.neg === '1'; F.$$('[data-neg]', sh.el).forEach(x => x.classList.toggle('on', x === b)); });
    $('#a-save', sh.el).onclick = async e => {
      const name = $('#a-name', sh.el).value.trim(), er = $('#a-err', sh.el);
      if (!name) { er.textContent = t('Nama akun wajib diisi'); return; }
      const raw = F.amountVal($('#a-init', sh.el)); const init = isNaN(raw) ? 0 : (neg ? -raw : raw);
      const body = { name, type: $('#a-type', sh.el).value, provider: $('#a-prov', sh.el).value.trim(), account_number: $('#a-num', sh.el).value.trim(), initial_balance: init, include_in_total_balance: F.swOn($('#a-inc', sh.el)) };
      if (isEdit) body.is_active = F.swOn($('#a-act', sh.el));
      const r = await F.act(e.currentTarget, () => isEdit ? F.api('PUT', '/api/accounts/' + a.id, body) : F.api('POST', `/api/spaces/${F.s.sid}/accounts`, body));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(isEdit ? t('Akun diperbarui') : t('Akun dibuat'));
    };
    if (isEdit) $('#a-del', sh.el).onclick = async e => {
      if (!(await F.confirm({ title: t('Hapus akun?'), msg: t('Akun "{n}" akan dihapus. Akun yang masih punya transaksi tidak bisa dihapus — nonaktifkan saja.', { n: a.name }), ok: t('Hapus') }))) return;
      const r = await F.act(e.currentTarget, () => F.api('DELETE', '/api/accounts/' + a.id));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Akun dihapus'));
    };
  }

  // ---------- Pot ----------
  F.routes.pots = {
    title: () => t('Pot'),
    async render(el, ctx) {
      const data = await F.get('pots', true);
      if (!ctx.alive()) return;
      const b = data.budget, over = b.remaining !== null && b.remaining < 0;
      const w = F.can.write();
      const budget = `<section class="card"><h2>${esc(t('Budget bulanan'))} <span class="muted xs" style="font-weight:500">${esc(periodLabel(b))}</span></h2>` +
        (b.monthly_pot_budget === null ? `<p class="muted sm">${esc(t('Belum ada budget bulanan. Atur batas total uang yang dialokasikan ke pot tiap bulan.'))}</p>`
          : `<div class="row-flex" style="justify-content:space-between;align-items:baseline"><span class="muted sm">${esc(t('Sisa'))}</span><b class="num ${over ? 'neg' : ''}" style="font-size:22px">${esc(F.rp(b.remaining))}</b></div>
          <div class="bar ${over ? 'over' : ''}" style="margin:10px 0 8px" role="progressbar" aria-valuenow="${b.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${b.pct}%"></i></div>
          <div class="muted xs row-flex" style="justify-content:space-between"><span class="num">${esc(t('Dialokasikan'))} ${esc(F.rp(b.allocated))}</span><span class="num">${esc(t('dari'))} ${esc(F.rp(b.monthly_pot_budget))}</span></div>`) +
        (F.can.manage() ? `<button class="btn soft small" style="margin-top:12px" data-act="budget">${F.ic('edit')}${esc(t('Atur budget'))}</button>` : '') + `</section>`;
      const acts = w && data.pots.length ? `<div class="row-flex" style="gap:8px;margin-top:12px"><button class="btn soft grow" data-act="allocate">${F.ic('down')}${esc(t('Alokasi'))}</button><button class="btn soft grow" data-act="ptransfer">${F.ic('swap')}${esc(t('Pindah antar pot'))}</button></div>` : '';
      const list = data.pots.length ? `<section class="card"><div class="list">${data.pots.map(p => `<div class="item"><button class="item-main" data-act="detail" data-id="${esc(p.id)}"><span class="ico">${F.ic('pot')}</span><span class="mid"><span class="t">${esc(p.name)}</span><span class="s num ${F.cls(p.balance)}" style="font-weight:700">${esc(F.rp(p.balance))}</span></span></button>${w ? `<button class="btn soft small" data-act="topup" data-id="${esc(p.id)}" aria-label="${esc(t('Tambah ke pot {n}', { n: p.name }))}">${F.ic('plus')}${esc(t('Tambah'))}</button>` : ''}</div>`).join('')}</div></section>`
        : `<section class="card">${F.empty('pot', t('Belum ada pot'), t('Pot adalah amplop anggaran: bagi uang untuk kebutuhan tertentu, mis. Belanja bulanan atau Dana darurat.'), w ? `<button class="btn primary" data-act="add">${F.ic('plus')}${esc(t('Buat pot'))}</button>` : '')}</section>`;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Pot'))}</h1>${w ? addBtn(t('Pot baru')) : ''}</div>${budget}${acts}
        <div class="row-flex" style="justify-content:space-between;margin-top:6px"><h2 class="dayhead" style="padding-left:4px">${esc(t('Saldo pot'))}</h2>${w && data.pots.length ? `<button class="link" data-act="add">${F.ic('plus', '')}</button>` : ''}</div>${list}`;
      on(el, (a, btn) => {
        if (a === 'add') potSheet(); else if (a === 'budget') budgetSheet(b.monthly_pot_budget);
        else if (a === 'allocate') allocSheet(data); else if (a === 'ptransfer') potTransferSheet(data);
        else if (a === 'detail') potDetail(btn.dataset.id);
        else if (a === 'topup') topupSheet(data.pots.find(p => p.id === btn.dataset.id));
      });
    }
  };

  function budgetSheet(cur) {
    const sh = F.sheet({
      title: t('Budget bulanan pot'), focus: '#b-amt', dismiss: false,
      body: `<p class="muted sm" style="margin-top:4px">${esc(t('Batas total alokasi ke semua pot dalam satu bulan. Kosongkan untuk menghapus batas.'))}</p><div class="amtbox"><div class="cur">Rp</div><input id="b-amt" class="amt" type="text" placeholder="0" value="${cur === null ? '' : esc(F.amountStr(cur))}" aria-label="${esc(t('Budget bulanan'))}"></div><div class="err" id="b-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="b-save">${esc(t('Simpan'))}</button>`
    });
    F.bindAmount($('#b-amt', sh.el));
    $('#b-save', sh.el).onclick = async e => {
      const v = F.amountVal($('#b-amt', sh.el));
      if (!isNaN(v) && v < 0) { $('#b-err', sh.el).textContent = t('Tidak boleh negatif'); return; }
      const r = await F.act(e.currentTarget, () => F.api('PATCH', '/api/spaces/' + F.s.sid, { monthly_pot_budget: isNaN(v) ? null : v }));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Budget disimpan'));
    };
  }
  function potSheet() {
    const sh = F.sheet({ title: t('Pot baru'), focus: '#p-name', dismiss: false, body: F.field(t('Nama pot'), `<input id="p-name" class="in" maxlength="100" placeholder="${esc(t('mis. Belanja bulanan'))}">`) + `<div class="err" id="p-err" role="alert"></div>`, foot: `<button class="btn primary" id="p-save">${esc(t('Simpan'))}</button>` });
    $('#p-save', sh.el).onclick = async e => {
      const name = $('#p-name', sh.el).value.trim(); if (!name) { $('#p-err', sh.el).textContent = t('Nama pot wajib diisi'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', `/api/spaces/${F.s.sid}/pots`, { name }));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Pot dibuat'));
    };
  }
  function allocSheet(data) {
    const b = data.budget;
    const sh = F.sheet({
      title: t('Alokasi ke pot'), dismiss: false,
      body: `<p class="muted sm" style="margin-top:4px">${esc(b.monthly_pot_budget === null ? t('Isi nominal untuk pot yang ingin diisi; kosong = dilewati.') : t('Sisa budget periode ini: {n}. Isi nominal untuk pot yang ingin diisi.', { n: F.rp(b.remaining) }))}</p>` +
        data.pots.map(p => F.field(p.name, `<input class="in al" type="text" data-pot="${esc(p.id)}" placeholder="0" value="${p.default_allocation === null ? '' : esc(F.amountStr(p.default_allocation))}" aria-label="${esc(p.name)}">`)).join('') +
        `<div class="row-flex" style="justify-content:space-between;margin-top:14px"><b>${esc(t('Total'))}</b><b class="num" id="al-sum">${esc(F.rp(0))}</b></div>` +
        F.field(t('Tanggal'), `<input id="al-date" class="in" type="date" value="${esc(F.todayWIB())}">`) + F.field(t('Catatan'), `<input id="al-note" class="in" maxlength="500" placeholder="${esc(t('mis. Gaji November'))}">`) + `<div class="err" id="al-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="al-save">${esc(t('Alokasikan'))}</button>`
    });
    const ins = F.$$('.al', sh.el); const upd = () => { $('#al-sum', sh.el).textContent = F.rp(F.sum(ins.map(i => isNaN(F.amountVal(i)) ? 0 : F.amountVal(i)))); };
    ins.forEach(i => { F.bindAmount(i); i.addEventListener('input', upd); }); upd(); // nilai awal = alokasi rutin terakhir tiap pot
    $('#al-save', sh.el).onclick = async e => {
      const allocations = ins.filter(i => F.amountVal(i) > 0).map(i => ({ pot_id: i.dataset.pot, amount: F.amountVal(i) }));
      if (!allocations.length) { $('#al-err', sh.el).textContent = t('Isi nominal minimal satu pot'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', `/api/spaces/${F.s.sid}/pots/allocate`, { allocations, routine: true, entry_date: $('#al-date', sh.el).value, note: $('#al-note', sh.el).value.trim() }));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Alokasi dicatat'));
    };
  }
  // Top-up manual satu pot di luar alokasi rutin: mengurangi sisa budget periode, tidak mengubah alokasi rutin tersimpan
  async function topupSheet(p) {
    let data;
    try { data = await F.get('pots', true); } catch (e) { F.fail(e); return; }
    const b = data.budget;
    const sh = F.sheet({
      title: t('Tambah ke pot {n}', { n: p.name }), focus: '#tu-amt', dismiss: false,
      body: `<p class="muted sm" style="margin-top:4px">${esc(b.monthly_pot_budget === null ? periodLabel(b) : t('Sisa budget periode ini: {n}', { n: F.rp(b.remaining) }) + ' · ' + periodLabel(b))}</p>` +
        `<div class="amtbox"><div class="cur">Rp</div><input id="tu-amt" class="amt" type="text" placeholder="0" aria-label="${esc(t('Nominal'))}"></div>` +
        F.field(t('Tanggal'), `<input id="tu-date" class="in" type="date" value="${esc(F.todayWIB())}">`) + F.field(t('Catatan'), `<input id="tu-note" class="in" maxlength="500">`) + `<div class="err" id="tu-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="tu-save">${esc(t('Tambahkan'))}</button>`
    });
    F.bindAmount($('#tu-amt', sh.el));
    $('#tu-save', sh.el).onclick = async e => {
      const n = F.amountVal($('#tu-amt', sh.el));
      if (!(n > 0)) { $('#tu-err', sh.el).textContent = t('Isi nominal lebih dari 0'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', `/api/spaces/${F.s.sid}/pots/allocate`, { allocations: [{ pot_id: p.id, amount: n }], routine: false, entry_date: $('#tu-date', sh.el).value, note: $('#tu-note', sh.el).value.trim() }));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Ditambahkan ke pot'));
    };
  }
  function potTransferSheet(data) {
    const pots = data.pots;
    const sh = F.sheet({
      title: t('Pindah antar pot'), focus: '#pt-amt', dismiss: false,
      body: F.field(t('Dari pot'), `<select id="pt-from" class="in">${pots.map((p, i) => F.opt(p.id, `${p.name} (${F.rp(p.balance)})`, i === 0)).join('')}</select>`) +
        F.field(t('Ke pot'), `<select id="pt-to" class="in">${pots.map((p, i) => F.opt(p.id, p.name, i === 1)).join('')}</select>`) +
        `<div class="amtbox"><div class="cur">Rp</div><input id="pt-amt" class="amt" type="text" placeholder="0" aria-label="${esc(t('Nominal'))}"></div>` +
        F.field(t('Tanggal'), `<input id="pt-date" class="in" type="date" value="${esc(F.todayWIB())}">`) + F.field(t('Catatan'), `<input id="pt-note" class="in" maxlength="500">`) + `<div class="err" id="pt-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="pt-save">${esc(t('Pindahkan'))}</button>`
    });
    F.bindAmount($('#pt-amt', sh.el));
    $('#pt-save', sh.el).onclick = async e => {
      const from = $('#pt-from', sh.el).value, to = $('#pt-to', sh.el).value, n = F.amountVal($('#pt-amt', sh.el)), er = $('#pt-err', sh.el);
      if (from === to) { er.textContent = t('Pot asal dan tujuan tidak boleh sama'); return; }
      if (!(n > 0)) { er.textContent = t('Isi nominal lebih dari 0'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', `/api/spaces/${F.s.sid}/pots/transfer`, { from_pot_id: from, to_pot_id: to, amount: n, entry_date: $('#pt-date', sh.el).value, note: $('#pt-note', sh.el).value.trim() }));
      if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Saldo pot dipindahkan'));
    };
  }
  async function potDetail(id) {
    let p;
    try { p = await F.api('GET', '/api/pots/' + id); } catch (e) { F.fail(e); return; }
    const TL = { allocation: t('Alokasi'), transfer_in: t('Pindah masuk'), transfer_out: t('Pindah keluar') };
    const m = F.can.manage();
    const sh = F.sheet({
      title: p.name,
      body: `<div class="hero" style="margin-top:6px;padding:14px 18px"><div class="lbl">${esc(t('Saldo pot'))}</div><div class="big num ${p.balance < 0 ? 'neg' : ''}" style="font-size:28px">${esc(F.rp(p.balance))}</div>
        <div class="sub">${esc(t('Alokasi + transaksi bertag pot ini'))}</div></div>
        <div class="row-flex pd-actions">${F.can.write() ? `<button class="btn primary grow" id="pd-add">${F.ic('plus')}<span>${esc(t('Tambah'))}</span></button>` : ''}<button class="btn soft grow" id="pd-tx">${F.ic('list')}<span>${esc(t('Transaksi'))}</span></button>${m ? `<button class="btn ghost icon-only" id="pd-ren" aria-label="${esc(t('Ubah nama'))}">${F.ic('edit')}</button><button class="btn danger icon-only" id="pd-del" aria-label="${esc(t('Hapus'))}">${F.ic('trash')}</button>` : ''}</div>
        <h2 class="dayhead" style="padding-left:2px">${esc(t('Riwayat alokasi & pindah'))}</h2>
        ${p.entries.length ? `<div class="list">${p.entries.map(e => `<div class="item"><span class="ico ${e.type === 'transfer_out' ? 'exp' : 'inc'}">${F.ic(e.type === 'transfer_out' ? 'up' : 'down')}</span><span class="mid"><span class="t">${esc(TL[e.type] || e.type)}</span><span class="s">${esc([F.fmtShort(e.entry_date), e.note].filter(Boolean).join(' · '))}</span></span>
          <span class="r num ${e.type === 'transfer_out' ? 'neg' : 'pos'}">${e.type === 'transfer_out' ? '-' : '+'}${esc(F.rp(e.amount))}</span>${m ? `<button class="icon-btn" data-ent="${esc(e.id)}" aria-label="${esc(t('Batalkan entri'))}">${F.ic('trash')}</button>` : ''}</div>`).join('')}</div>` : `<p class="muted sm">${esc(t('Belum ada alokasi.'))}</p>`}`
    });
    if (F.can.write()) $('#pd-add', sh.el).onclick = () => { sh.close(); topupSheet(p); };
    $('#pd-tx', sh.el).onclick = () => { sh.close(); F.openTx({ pot_id: p.id, period: 'year' }); };
    if (m) {
      $('#pd-ren', sh.el).onclick = () => { sh.close(); renameSheet(p); };
      $('#pd-del', sh.el).onclick = async e => {
        if (!(await F.confirm({ title: t('Hapus pot?'), msg: t('Pot "{n}" dihapus. Transaksi yang bertag pot ini tetap ada.', { n: p.name }), ok: t('Hapus') }))) return;
        const r = await F.act(e.currentTarget, () => F.api('DELETE', '/api/pots/' + p.id)); if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Pot dihapus'));
      };
      sh.body.onclick = async e => {
        const b = e.target.closest('[data-ent]'); if (!b) return;
        if (!(await F.confirm({ title: t('Batalkan entri?'), msg: t('Entri dibatalkan; untuk pindah antar pot kedua sisinya ikut dibatalkan.'), ok: t('Batalkan entri') }))) return;
        const r = await F.act(b, () => F.api('DELETE', '/api/pot-entries/' + b.dataset.ent)); if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Entri dibatalkan'));
      };
    }
  }
  function renameSheet(p) {
    const sh = F.sheet({ title: t('Ubah nama pot'), focus: '#rn-name', dismiss: false, body: F.field(t('Nama pot'), `<input id="rn-name" class="in" maxlength="100" value="${esc(p.name)}">`) + `<div class="err" id="rn-err" role="alert"></div>`, foot: `<button class="btn primary" id="rn-save">${esc(t('Simpan'))}</button>` });
    $('#rn-save', sh.el).onclick = async e => {
      const name = $('#rn-name', sh.el).value.trim(); if (!name) { $('#rn-err', sh.el).textContent = t('Nama pot wajib diisi'); return; }
      const r = await F.act(e.currentTarget, () => F.api('PUT', '/api/pots/' + p.id, { name })); if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Nama pot diubah'));
    };
  }

  // ---------- Kategori ----------
  let catTab = 'expense';
  F.routes.cats = {
    title: () => t('Kategori'),
    async render(el, ctx) {
      const all = await F.get('cats', true);
      if (!ctx.alive()) return;
      const list = all.filter(c => c.type === catTab);
      const parents = list.filter(c => !c.parent_id), kids = pid => list.filter(c => c.parent_id === pid);
      const orphan = list.filter(c => c.parent_id && !parents.some(p => p.id === c.parent_id));
      const ordered = [];
      parents.forEach(p => { ordered.push([p, 0]); kids(p.id).forEach(k => ordered.push([k, 1])); });
      orphan.forEach(c => ordered.push([c, 0]));
      const row = ([c, lvl]) => `<div class="item" style="${c.is_active ? '' : 'opacity:.6'};padding-left:${lvl ? 22 : 2}px"><button class="item-main" data-act="drill" data-id="${esc(c.id)}"><span class="ico ${catTab === 'income' ? 'inc' : 'exp'}">${F.ic(F.catIcon(c.name))}</span>
        <span class="mid"><span class="t">${esc(c.name)}</span>${c.is_active ? '' : `<span class="s">${esc(t('Nonaktif'))}</span>`}</span></button>${F.can.manage() ? `<button class="icon-btn" data-act="edit" data-id="${esc(c.id)}" aria-label="${esc(t('Ubah kategori'))} ${esc(c.name)}">${F.ic('edit')}</button>` : ''}</div>`;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Kategori'))}</h1>${F.can.write() ? addBtn(t('Tambah kategori')) : ''}</div>
        <div class="seg" role="tablist"><button role="tab" aria-selected="${catTab === 'expense'}" class="${catTab === 'expense' ? 'on exp' : ''}" data-act="tab" data-v="expense">${esc(t('Pengeluaran'))}</button><button role="tab" aria-selected="${catTab === 'income'}" class="${catTab === 'income' ? 'on inc' : ''}" data-act="tab" data-v="income">${esc(t('Pemasukan'))}</button></div>
        ${ordered.length ? `<section class="card"><div class="list">${ordered.map(row).join('')}</div></section>` : `<section class="card">${F.empty('tag', t('Belum ada kategori'), t('Kategori membantu melihat ke mana uang pergi.'), F.can.write() ? `<button class="btn primary" data-act="add">${F.ic('plus')}${esc(t('Tambah kategori'))}</button>` : '')}</section>`}`;
      on(el, (a, b) => {
        const c = all.find(x => x.id === b.dataset.id);
        if (a === 'tab') { catTab = b.dataset.v; F.refresh(true); } else if (a === 'add') catSheet(null, all);
        else if (a === 'edit') catSheet(c, all); else if (a === 'drill') F.openTx({ category_id: c.id, period: 'year' });
      });
    }
  };
  function catSheet(c, all) {
    const isEdit = !!c; let type = isEdit ? c.type : catTab;
    const hasKids = isEdit && all.some(x => x.parent_id === c.id);
    const sh = F.sheet({
      title: isEdit ? t('Ubah kategori') : t('Tambah kategori'), focus: '#c-name', dismiss: false,
      body: `<div class="seg" style="margin-top:6px"><button type="button" data-ty="expense" class="${type === 'expense' ? 'on exp' : ''}">${esc(t('Pengeluaran'))}</button><button type="button" data-ty="income" class="${type === 'income' ? 'on inc' : ''}">${esc(t('Pemasukan'))}</button></div>` +
        F.field(t('Nama kategori'), `<input id="c-name" class="in" maxlength="100" value="${esc(isEdit ? c.name : '')}" placeholder="${esc(t('mis. Makan, Gaji'))}">`) +
        `<div id="c-par"></div>` + (isEdit ? `<div style="margin-top:8px">${F.sw('c-act', t('Kategori aktif'), c.is_active)}</div>` : '') + `<div class="err" id="c-err" role="alert"></div>`,
      foot: (isEdit && F.can.manage() ? `<button class="btn danger" id="c-del" style="flex:0 0 auto" aria-label="${esc(t('Hapus'))}">${F.ic('trash')}</button>` : '') + `<button class="btn primary" id="c-save">${esc(t('Simpan'))}</button>`
    });
    let parent = isEdit ? c.parent_id || '' : '';
    const drawPar = () => {
      const opts = all.filter(x => x.type === type && !x.parent_id && x.is_active && (!isEdit || x.id !== c.id));
      $('#c-par', sh.el).innerHTML = hasKids ? '' : F.field(t('Induk (opsional)'), `<select id="c-parent" class="in">${F.opt('', t('Tanpa induk'), !parent)}${opts.map(x => F.opt(x.id, x.name, x.id === parent)).join('')}</select>`);
      const s = $('#c-parent', sh.el); if (s) s.onchange = () => { parent = s.value; };
    };
    drawPar(); F.bindSw(sh.el);
    F.$$('[data-ty]', sh.el).forEach(b => b.onclick = () => { type = b.dataset.ty; parent = ''; F.$$('[data-ty]', sh.el).forEach(x => x.className = x === b ? 'on ' + (type === 'income' ? 'inc' : 'exp') : ''); drawPar(); });
    $('#c-save', sh.el).onclick = async e => {
      const name = $('#c-name', sh.el).value.trim(); if (!name) { $('#c-err', sh.el).textContent = t('Nama kategori wajib diisi'); return; }
      const sel = $('#c-parent', sh.el), body = { name, type, parent_id: sel ? (sel.value || null) : (isEdit ? c.parent_id : null) };
      if (isEdit) body.is_active = F.swOn($('#c-act', sh.el));
      const r = await F.act(e.currentTarget, () => isEdit ? F.api('PUT', '/api/categories/' + c.id, body) : F.api('POST', `/api/spaces/${F.s.sid}/categories`, body));
      if (!r) return; catTab = type; sh.close(); F.bust(); F.afterWrite(); F.ok(isEdit ? t('Kategori diperbarui') : t('Kategori dibuat'));
    };
    if (isEdit && F.can.manage()) $('#c-del', sh.el).onclick = async e => {
      if (!(await F.confirm({ title: t('Hapus kategori?'), msg: t('Kategori "{n}" dihapus. Transaksi lama tetap tersimpan.', { n: c.name }), ok: t('Hapus') }))) return;
      const r = await F.act(e.currentTarget, () => F.api('DELETE', '/api/categories/' + c.id)); if (!r) return; sh.close(); F.bust(); F.afterWrite(); F.ok(t('Kategori dihapus'));
    };
  }
})();
