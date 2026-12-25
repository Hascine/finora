// Auth (masuk/daftar), undangan /invite/<kode>, pemilih space, menu Lainnya, Pengaturan.
(function () {
  'use strict';
  const F = window.F, t = F.t, esc = F.esc, $ = F.$;
  const on = (el, fn) => { el.onclick = e => { const b = e.target.closest('[data-act]'); if (b) fn(b.dataset.act, b, e); }; };
  const ROLE = () => ({ owner: t('Pemilik'), admin: 'Admin', member: t('Anggota'), viewer: t('Hanya lihat') });
  F.roleLabel = r => ROLE()[r] || r;

  // ---------- tema ----------
  F.theme = () => { try { const v = localStorage.getItem('finora.theme'); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } };
  F.applyTheme = m => {
    try { if (m === 'auto') localStorage.removeItem('finora.theme'); else localStorage.setItem('finora.theme', m); } catch (e) { /* abaikan */ }
    if (m === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', m);
    const dark = m === 'dark' || (m === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    const tc = document.getElementById('tc'); if (tc) tc.setAttribute('content', dark ? '#0e1322' : '#f5f6fb');
  };
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (F.theme() === 'auto') F.applyTheme('auto'); });

  async function copyText(s) {
    try { await navigator.clipboard.writeText(s); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = s; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { /* abaikan */ } ta.remove(); return ok;
    }
  }

  // ---------- auth ----------
  F.authView = function (note) {
    let mode = 'login';
    const root = document.getElementById('app');
    const langRow = `<div class="langrow"><button class="chip ${F.lang === 'id' ? 'on' : ''}" data-lang="id">Indonesia</button><button class="chip ${F.lang === 'en' ? 'on' : ''}" data-lang="en">English</button></div>`;
    function draw(err) {
      const reg = mode === 'register';
      root.innerHTML = `<div class="auth"><div class="box"><div class="brand"><img class="logo" src="/icon.svg" alt="" width="72" height="72"><h1>Finora</h1><p>${esc(t('Money manager pribadi & keluarga'))}</p></div>
        <form class="card" id="auth-form" novalidate>${note ? `<div class="notice" style="margin-bottom:6px">${esc(note)}</div>` : ''}
          <h2 style="font-size:18px;margin-bottom:2px">${esc(reg ? t('Buat akun') : t('Masuk|akun'))}</h2>
          ${reg ? F.field(t('Kode undangan pendaftaran'), '<input id="au-code" class="in" autocomplete="off" autocapitalize="off" spellcheck="false">') : ''}
          ${F.field('Username', `<input id="au-user" class="in" autocomplete="username" autocapitalize="off" spellcheck="false" ${reg ? 'placeholder="' + esc(t('huruf kecil & angka, 3-20')) + '"' : ''}>`)}
          ${reg ? F.field(t('Nama tampilan'), '<input id="au-name" class="in" autocomplete="name" maxlength="60">') : ''}
          ${F.field('Password', `<input id="au-pass" class="in" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" ${reg ? 'placeholder="' + esc(t('minimal 8 karakter')) + '"' : ''}>`)}
          <div class="errbox ${err ? '' : 'hide'}" id="au-err" role="alert" style="margin-top:12px">${esc(err || '')}</div>
          <button class="btn primary block" id="au-go" type="submit" style="margin-top:16px">${esc(reg ? t('Daftar') : t('Masuk|akun'))}</button>
          <button class="link block" type="button" id="au-sw" style="width:100%;margin-top:6px">${esc(reg ? t('Sudah punya akun? Masuk') : t('Punya kode undangan? Daftar'))}</button></form>${langRow}</div></div>`;
      $('#au-sw').onclick = () => { mode = reg ? 'login' : 'register'; draw(); };
      F.$$('[data-lang]').forEach(b => b.onclick = () => { F.setLang(b.dataset.lang); draw(); });
      $('#auth-form').onsubmit = async e => {
        e.preventDefault();
        const user = $('#au-user').value.trim().toLowerCase(), pass = $('#au-pass').value, er = $('#au-err');
        const showErr = m => { er.textContent = m; er.classList.remove('hide'); F.toast(m, 'bad'); };
        if (!user || !pass) return showErr(t('Username dan password wajib diisi'));
        const body = reg ? { code: $('#au-code').value.trim(), username: user, password: pass, display_name: $('#au-name').value.trim() } : { username: user, password: pass };
        if (reg && !body.code) return showErr(t('Kode undangan wajib diisi'));
        const btn = $('#au-go'); btn.disabled = true; btn.classList.add('loading'); er.classList.add('hide');
        try { await F.api('POST', reg ? '/api/register' : '/api/login', body); } catch (ex) { btn.disabled = false; btn.classList.remove('loading'); return showErr(ex.message); }
        await F.start();
      };
      setTimeout(() => { const f = $(reg ? '#au-code' : '#au-user'); if (f) f.focus({ preventScroll: true }); }, 30);
    }
    draw();
  };

  // ---------- undangan /invite/<kode> ----------
  F.inviteView = async function (code) {
    const root = document.getElementById('app');
    root.innerHTML = `<div class="auth"><div class="box"><div class="brand"><img class="logo" src="/icon.svg" alt="" width="72" height="72"><h1>Finora</h1></div><div class="card">${F.skel(2)}</div></div></div>`;
    let inv, err = '';
    try { inv = await F.api('GET', '/api/invites/' + encodeURIComponent(code)); } catch (e) { err = e.message; }
    const box = $('.card', root);
    if (err || !inv.valid) {
      box.className = 'card invite-card';
      box.innerHTML = F.empty('alert', t('Undangan tidak berlaku'), err || t('Undangan ini sudah dicabut, kedaluwarsa, atau mencapai batas pemakaian.'), `<button class="btn primary" id="iv-home">${esc(t('Ke beranda'))}</button>`);
      $('#iv-home').onclick = () => { history.replaceState(null, '', '/'); F.start(); };
      return;
    }
    box.className = 'card invite-card';
    box.innerHTML = `<div class="eic" style="width:64px;height:64px;border-radius:22px;margin:0 auto 10px;display:grid;place-items:center;background:var(--primary-soft);color:var(--primary-text)">${F.ic('users')}</div>
      <p class="muted">${esc(t('Anda diundang ke space'))}</p><div class="big">${esc(inv.space_name)}</div><p class="muted sm">${esc(t('Peran Anda'))}: <b>${esc(F.roleLabel(inv.role))}</b></p>
      <button class="btn primary block" id="iv-join" style="margin-top:18px">${esc(t('Gabung'))}</button><button class="link" id="iv-skip" style="margin-top:6px">${esc(t('Nanti saja'))}</button>`;
    $('#iv-skip').onclick = () => { history.replaceState(null, '', '/'); F.start(); };
    $('#iv-join').onclick = async e => {
      const r = await F.act(e.currentTarget, () => F.api('POST', '/api/invites/redeem', { code }));
      if (!r) return;
      history.replaceState(null, '', '/'); await F.loadSpaces(); F.setSpace(r.space_id); F.ok(t('Berhasil bergabung ke {n}', { n: inv.space_name })); location.hash = '#/home'; await F.start();
    };
  };

  // ---------- pemilih space ----------
  F.spaceSheet = function () {
    const sh = F.sheet({
      title: t('Pilih space'),
      body: `<div class="list" role="radiogroup" aria-label="${esc(t('Pilih space'))}">${F.s.spaces.map(s => `<button class="item" role="radio" aria-checked="${s.id === F.s.sid}" data-id="${esc(s.id)}"><span class="ico">${F.ic(s.type === 'PERSONAL' ? 'user' : 'users')}</span>
        <span class="mid"><span class="t">${esc(s.type === 'PERSONAL' ? t('Personal') : s.name)}</span><span class="s">${esc(s.type === 'PERSONAL' ? s.name : t('Bareng') + ' · ' + F.roleLabel(s.role))}</span></span><span class="r num">${esc(F.rpH(s.total_balance))}</span>${s.id === F.s.sid ? `<span style="color:var(--primary-text)">${F.ic('check')}</span>` : ''}</button>`).join('')}</div>
        <button class="btn soft block" id="sp-new" style="margin-top:14px">${F.ic('plus')}${esc(t('Buat space bareng'))}</button>`
    });
    sh.body.onclick = e => {
      const b = e.target.closest('[data-id]'); if (!b) return;
      sh.close(); if (b.dataset.id !== F.s.sid) { F.setSpace(b.dataset.id); F.resetTxFilter(); F.refresh(); F.updateShell(); }
    };
    $('#sp-new', sh.el).onclick = () => { sh.close(); newSpaceSheet(); };
    F.loadSpaces().then(() => { if (sh.el.isConnected) { /* saldo terbaru tampil saat dibuka lagi */ } }).catch(() => {});
  };
  function newSpaceSheet() {
    const sh = F.sheet({ title: t('Buat space bareng'), focus: '#ns-name', dismiss: false,
      body: `<p class="muted sm" style="margin-top:4px">${esc(t('Space bareng dipakai bersama keluarga atau pasangan. Anda jadi pemilik dan bisa mengundang anggota.'))}</p>` + F.field(t('Nama space'), `<input id="ns-name" class="in" maxlength="100" placeholder="${esc(t('mis. Keluarga'))}">`) + `<div class="err" id="ns-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="ns-go">${esc(t('Buat'))}</button>` });
    $('#ns-go', sh.el).onclick = async e => {
      const name = $('#ns-name', sh.el).value.trim(); if (!name) { $('#ns-err', sh.el).textContent = t('Nama space wajib diisi'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', '/api/spaces', { name })); if (!r) return;
      sh.close(); await F.loadSpaces(); F.setSpace(r.id); F.resetTxFilter(); F.updateShell(); F.go('home'); F.refresh(); F.ok(t('Space dibuat'));
    };
  }

  // ---------- Lainnya (mobile) ----------
  F.routes.more = {
    title: () => t('Lainnya|menu'),
    async render(el) {
      const sp = F.space(), item = (go, ic, label, sub) => `<button class="item" data-act="go" data-p="${go}"><span class="ico">${F.ic(ic)}</span><span class="mid"><span class="t">${esc(label)}</span><span class="s">${esc(sub)}</span></span><span class="muted">${F.ic('chevR')}</span></button>`;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Lainnya|menu'))}</h1></div>
        <button class="card item" data-act="space" style="width:100%;margin-top:6px"><span class="ico">${F.ic(sp.type === 'PERSONAL' ? 'user' : 'users')}</span><span class="mid"><span class="t">${esc(sp.type === 'PERSONAL' ? t('Personal') : sp.name)}</span><span class="s">${esc(t('Space aktif'))} · ${esc(F.roleLabel(sp.role))}</span></span><span class="pill">${esc(t('Ganti'))}</span></button>
        <section class="card" style="padding:4px 14px"><div class="list">${item('accounts', 'wallet', t('Akun'), t('Saldo & rekening'))}${item('pots', 'pot', t('Pot'), t('Amplop anggaran'))}${item('cats', 'tag', t('Kategori'), t('Kelola kategori'))}${item('settings', 'sliders', t('Pengaturan'), t('Profil, tema, anggota'))}</div></section>
        <button class="btn ghost block" data-act="logout" style="margin-top:16px">${F.ic('logout')}${esc(t('Keluar|akun'))}</button>`;
      on(el, (a, b) => { if (a === 'go') F.go(b.dataset.p); else if (a === 'space') F.spaceSheet(); else if (a === 'logout') F.logout(); });
    }
  };

  F.logout = async function () {
    if (!(await F.confirm({ title: t('Keluar dari Finora?'), msg: t('Anda perlu masuk lagi untuk membuka data.'), ok: t('Keluar|akun'), danger: false }))) return;
    try { await F.api('POST', '/api/logout'); } catch (e) { /* tetap keluar di sisi klien */ }
    F.onUnauth(true);
  };

  // ---------- Pengaturan ----------
  F.routes.settings = {
    title: () => t('Pengaturan'),
    async render(el, ctx) {
      const sp = F.space(), sid = F.s.sid, u = F.s.user, collab = sp.type === 'COLLABORATIVE', mg = F.can.manage();
      const [members, invites] = await Promise.all([F.api('GET', `/api/spaces/${sid}/members`), collab && mg ? F.api('GET', `/api/spaces/${sid}/invites`) : Promise.resolve([])]);
      if (!ctx.alive()) return;
      const th = F.theme();
      const segBtn = (act, v, label, cur) => `<button type="button" data-act="${act}" data-v="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${esc(label)}</button>`;
      const me = members.find(m => m.user_id === u.id);
      const mrow = m => {
        const self = m.user_id === u.id;
        const ctl = F.can.owner() && collab && !self ? `<select class="in" data-act="role" data-id="${esc(m.id)}" style="width:auto;min-height:44px;padding-right:34px" aria-label="${esc(t('Peran'))} ${esc(m.display_name)}">${['owner', 'admin', 'member', 'viewer'].map(r => F.opt(r, F.roleLabel(r), m.role === r)).join('')}</select><button class="icon-btn" data-act="kick" data-id="${esc(m.id)}" data-name="${esc(m.display_name)}" aria-label="${esc(t('Keluarkan'))} ${esc(m.display_name)}">${F.ic('trash')}</button>` : `<span class="pill">${esc(F.roleLabel(m.role))}</span>`;
        return `<div class="item"><span class="avatar" style="width:40px;height:40px">${esc((m.display_name || '?').charAt(0).toUpperCase())}</span><span class="mid"><span class="t">${esc(m.display_name)}${self ? ` <span class="badge">${esc(t('Anda'))}</span>` : ''}</span><span class="s">@${esc(m.username)}</span></span>${ctl}</div>`;
      };
      const exp = i => i.expires_at ? F.fmtShort(String(i.expires_at).slice(0, 10)) : '—';
      const irow = i => `<div class="item" style="${i.active ? '' : 'opacity:.55'}"><span class="ico">${F.ic('link')}</span><span class="mid"><span class="t">${esc(F.roleLabel(i.role))} · ${esc(t('dipakai {n}x', { n: i.uses_count }))}${i.max_uses ? '/' + i.max_uses : ''}</span><span class="s">${esc(i.revoked_at ? t('Dicabut') : i.active ? t('Berlaku sampai {d}', { d: exp(i) }) : t('Tidak berlaku'))}</span></span>
        ${i.active ? `<button class="icon-btn" data-act="copy-inv" data-code="${esc(i.code)}" aria-label="${esc(t('Salin link'))}">${F.ic('copy')}</button><button class="icon-btn" data-act="revoke" data-id="${esc(i.id)}" aria-label="${esc(t('Cabut undangan'))}">${F.ic('x')}</button>` : ''}</div>`;
      el.innerHTML = `<div class="pagehead"><h1>${esc(t('Pengaturan'))}</h1></div>
        <div class="grid2"><div>
        <section class="card" style="margin-top:6px"><h2>${esc(t('Profil'))}</h2>
          <div class="row-flex"><span class="avatar" style="width:52px;height:52px;font-size:20px">${esc((u.display_name || u.username).charAt(0).toUpperCase())}</span><div class="grow"><b>${esc(u.display_name)}</b><div class="muted sm">@${esc(u.username)}</div></div></div>
          ${F.field(t('Nama tampilan'), `<input id="st-name" class="in" maxlength="60" value="${esc(u.display_name)}">`)}
          <div class="row-flex" style="gap:8px;margin-top:12px"><button class="btn primary grow" data-act="save-name">${esc(t('Simpan nama'))}</button><button class="btn ghost" data-act="password">${F.ic('lock')}${esc(t('Ganti password'))}</button></div></section>
        <section class="card"><h2>${esc(t('Tampilan'))}</h2>
          <div class="lb sm muted" style="font-weight:700;margin:4px 0 6px">${esc(t('Tema'))}</div><div class="seg">${segBtn('theme', 'auto', t('Otomatis'), th)}${segBtn('theme', 'light', t('Terang'), th)}${segBtn('theme', 'dark', t('Gelap'), th)}</div>
          <div class="lb sm muted" style="font-weight:700;margin:14px 0 6px">${esc(t('Bahasa'))}</div><div class="seg">${segBtn('lang', 'id', 'Indonesia', F.lang)}${segBtn('lang', 'en', 'English', F.lang)}</div>
          <div style="margin-top:8px">${F.sw('st-hide', t('Sembunyikan saldo di layar'), F.s.hide)}</div></section></div>
        <div>
        <section class="card" style="margin-top:6px"><h2>${esc(t('Space'))}: ${esc(sp.type === 'PERSONAL' ? t('Personal') : sp.name)} <span class="pill">${esc(F.roleLabel(sp.role))}</span></h2>
          ${mg && collab ? `<button class="btn soft small" data-act="rename">${F.ic('edit')}${esc(t('Ubah nama space'))}</button>` : ''}
          <div class="dayhead" style="padding-left:0">${esc(t('Anggota'))} (${members.length})</div><div class="list">${members.map(mrow).join('')}</div>
          ${collab && mg ? `<div class="dayhead" style="padding-left:0;margin-top:6px">${esc(t('Link undangan'))}</div>${invites.length ? `<div class="list">${invites.map(irow).join('')}</div>` : `<p class="muted sm">${esc(t('Belum ada undangan.'))}</p>`}<button class="btn primary block" data-act="invite" style="margin-top:12px">${F.ic('plus')}${esc(t('Buat link undangan'))}</button>` : ''}
          ${!collab ? `<p class="muted sm" style="margin-top:10px">${esc(t('Space Personal hanya untuk Anda. Buat space bareng untuk mengundang orang lain.'))}</p><button class="btn soft block" data-act="new-space" style="margin-top:10px">${F.ic('users')}${esc(t('Buat space bareng'))}</button>` : ''}
          ${collab && me ? `<div class="sep"></div><div class="row-flex" style="gap:8px;flex-wrap:wrap"><button class="btn ghost grow" data-act="leave">${esc(t('Keluar dari space'))}</button>${F.can.owner() ? `<button class="btn danger grow" data-act="del-space">${F.ic('trash')}${esc(t('Hapus space'))}</button>` : ''}</div>` : ''}
        </section>
        ${u.role === 'admin' ? `<button class="btn soft block" data-act="admin-reset" style="margin-top:16px">${F.ic('lock')}Kelola akun / Reset password</button>` : ''}
        <button class="btn ghost block" data-act="logout" style="margin-top:16px">${F.ic('logout')}${esc(t('Keluar|akun'))}</button>
        <p class="muted xs" style="text-align:center;margin-top:14px">Finora · ${esc(sp.type === 'PERSONAL' ? '' : '')}${esc(t('Zona waktu Asia/Jakarta'))}</p></div></div>`;
      F.bindSw(el);
      $('#st-hide', el).addEventListener('click', () => { F.s.hide = F.swOn($('#st-hide', el)); try { localStorage.setItem('finora.hide', F.s.hide ? '1' : '0'); } catch (e) { /* abaikan */ } });
      el.onchange = async e => {
        const s = e.target.closest('[data-act=role]'); if (!s) return;
        s.disabled = true;
        try { await F.api('PATCH', `/api/spaces/${sid}/members/${s.dataset.id}`, { role: s.value }); F.ok(t('Peran diubah')); } catch (er) { F.fail(er); }
        F.refresh(true);
      };
      on(el, async (a, b) => {
        if (a === 'theme') { F.applyTheme(b.dataset.v); F.refresh(true); }
        else if (a === 'lang') { F.setLang(b.dataset.v); F.updateShell(); F.refresh(true); }
        else if (a === 'save-name') {
          const dn = $('#st-name', el).value.trim(); if (!dn) { F.toast(t('Nama tidak boleh kosong'), 'bad'); return; }
          const r = await F.act(b, () => F.api('PUT', '/api/me', { display_name: dn })); if (!r) return;
          F.s.user.display_name = r.display_name; F.updateShell(); F.ok(t('Nama disimpan')); F.refresh(true);
        } else if (a === 'password') passwordSheet();
        else if (a === 'admin-reset') adminResetSheet();
        else if (a === 'rename') renameSpace(sp);
        else if (a === 'new-space') F.spaceSheet();
        else if (a === 'invite') inviteSheet();
        else if (a === 'copy-inv') { const ok = await copyText(location.origin + '/invite/' + b.dataset.code); F.toast(ok ? t('Link undangan disalin') : t('Gagal menyalin'), ok ? 'ok' : 'bad'); }
        else if (a === 'revoke') {
          if (!(await F.confirm({ title: t('Cabut undangan?'), msg: t('Link ini tidak bisa dipakai lagi.'), ok: t('Cabut') }))) return;
          const r = await F.act(b, () => F.api('DELETE', `/api/spaces/${sid}/invites/${b.dataset.id}`)); if (!r) return; F.ok(t('Undangan dicabut')); F.refresh(true);
        } else if (a === 'kick') {
          if (!(await F.confirm({ title: t('Keluarkan anggota?'), msg: t('{n} tidak akan bisa mengakses space ini lagi.', { n: b.dataset.name }), ok: t('Keluarkan') }))) return;
          const r = await F.act(b, () => F.api('DELETE', `/api/spaces/${sid}/members/${b.dataset.id}`)); if (!r) return; F.ok(t('Anggota dikeluarkan')); F.refresh(true);
        } else if (a === 'leave') {
          if (!(await F.confirm({ title: t('Keluar dari space?'), msg: t('Anda kehilangan akses ke "{n}".', { n: sp.name }), ok: t('Keluar|akun') }))) return;
          const r = await F.act(b, () => F.api('POST', `/api/spaces/${sid}/leave`)); if (!r) return; await afterSpaceGone(t('Anda keluar dari space'));
        } else if (a === 'del-space') {
          if (!(await F.confirm({ title: t('Hapus space?'), msg: t('Space "{n}" beserta aksesnya dihapus untuk semua anggota.', { n: sp.name }), ok: t('Hapus space') }))) return;
          const r = await F.act(b, () => F.api('DELETE', '/api/spaces/' + sid)); if (!r) return; await afterSpaceGone(t('Space dihapus'));
        } else if (a === 'logout') F.logout();
      });
    }
  };
  async function afterSpaceGone(msg) {
    await F.loadSpaces(); const p = F.s.spaces.find(s => s.type === 'PERSONAL') || F.s.spaces[0]; F.setSpace(p.id); F.resetTxFilter(); F.updateShell(); F.go('home'); F.refresh(); F.ok(msg);
  }
  function renameSpace(sp) {
    const sh = F.sheet({ title: t('Ubah nama space'), focus: '#rs-name', dismiss: false, body: F.field(t('Nama space'), `<input id="rs-name" class="in" maxlength="100" value="${esc(sp.name)}">`) + `<div class="err" id="rs-err" role="alert"></div>`, foot: `<button class="btn primary" id="rs-go">${esc(t('Simpan'))}</button>` });
    $('#rs-go', sh.el).onclick = async e => {
      const name = $('#rs-name', sh.el).value.trim(); if (!name) { $('#rs-err', sh.el).textContent = t('Nama space wajib diisi'); return; }
      const r = await F.act(e.currentTarget, () => F.api('PATCH', '/api/spaces/' + sp.id, { name })); if (!r) return;
      sh.close(); await F.loadSpaces(); F.updateShell(); F.refresh(true); F.ok(t('Nama space diubah'));
    };
  }
  async function adminResetSheet() {
    const sh = F.sheet({ title: 'Kelola akun', body: '<p class="muted">Memuat akun…</p>' });
    let users; try { users = await F.api('GET', '/api/admin/users'); } catch (e) { sh.body.innerHTML = F.errState(e); return; }
    const list = () => { sh.body.innerHTML = `<p class="muted sm">Buat tautan sekali pakai untuk akun biasa. Tautan berlaku 30 menit dan hanya ditampilkan sekali.</p><div class="list">${users.map(u => `<div class="item"><span class="mid"><span class="t">@${esc(u.username)}</span><span class="s">${u.role === 'admin' ? 'Admin' : 'Pengguna'}</span></span>${u.role === 'user' ? `<button class="btn soft small" data-user="${esc(u.username)}">Reset</button>` : '<span class="pill">Tidak bisa</span>'}</div>`).join('')}</div>`; sh.body.onclick = e => { const b = e.target.closest('[data-user]'); if (b) confirm(b.dataset.user); }; };
    const confirm = name => { sh.body.innerHTML = `<form id="ar-form" novalidate><p>Akun: <b>@${esc(name)}</b></p><div class="notice">Siapa pun yang memiliki tautan dapat mengganti password akun ini. Membuat tautan baru akan mencabut tautan sebelumnya.</div>${F.field('Password admin Anda', '<input id="ar-pw" class="in" type="password" autocomplete="current-password">')}<div class="err" id="ar-err" role="alert"></div><div class="row-flex"><button class="btn ghost" type="button" id="ar-back">Batal</button><button class="btn primary grow" type="submit">Buat tautan</button></div></form>`; $('#ar-back', sh.el).onclick = list; $('#ar-form', sh.el).onsubmit = async e => { e.preventDefault(); const password = $('#ar-pw', sh.el).value; if (!password) { $('#ar-err', sh.el).textContent = 'Masukkan password Anda'; return; } const b = e.submitter; const r = await F.act(b, () => F.api('POST', '/api/admin/reset-links', { username:name, password })); if (!r) return; const link = location.origin + '/reset#' + r.token; $('#ar-pw', sh.el).value = ''; sh.body.innerHTML = `<h3>Tautan untuk @${esc(name)}</h3><div class="notice"><b>Ditampilkan sekali saja.</b> Kirim hanya kepada pemilik akun. Berlaku 30 menit.</div><div class="codebox"><input id="ar-link" readonly aria-label="Tautan reset"><button class="btn soft small" id="ar-copy">${F.ic('copy')}Salin</button></div><button class="btn ghost block" id="ar-done" style="margin-top:12px">Selesai</button>`; $('#ar-link', sh.el).value = link; $('#ar-copy', sh.el).onclick = async () => F.toast(await copyText(link) ? 'Link reset disalin' : 'Gagal menyalin', 'ok'); $('#ar-done', sh.el).onclick = list; }; };
    list();
  }
  function passwordSheet() {
    const sh = F.sheet({ title: t('Ganti password'), focus: '#pw-old', dismiss: false,
      body: F.field(t('Password lama'), '<input id="pw-old" class="in" type="password" autocomplete="current-password">') + F.field(t('Password baru'), `<input id="pw-new" class="in" type="password" autocomplete="new-password" placeholder="${esc(t('minimal 8 karakter'))}">`) + F.field(t('Ulangi password baru'), '<input id="pw-new2" class="in" type="password" autocomplete="new-password">') + `<div class="err" id="pw-err" role="alert"></div>`,
      foot: `<button class="btn primary" id="pw-go">${esc(t('Ganti password'))}</button>` });
    $('#pw-go', sh.el).onclick = async e => {
      const o = $('#pw-old', sh.el).value, n = $('#pw-new', sh.el).value, n2 = $('#pw-new2', sh.el).value, er = $('#pw-err', sh.el);
      if (!o || !n) { er.textContent = t('Isi password lama dan baru'); return; }
      if (n.length < 8) { er.textContent = t('Password baru minimal 8 karakter'); return; }
      if (n !== n2) { er.textContent = t('Ulangi password baru dengan sama'); return; }
      const r = await F.act(e.currentTarget, () => F.api('POST', '/api/me/password', { old_password: o, new_password: n })); if (!r) return;
      sh.close(); F.ok(t('Password diganti. Sesi di perangkat lain keluar.'));
    };
  }
  function inviteSheet() {
    const sid = F.s.sid;
    const roles = F.can.owner() ? ['member', 'viewer', 'admin'] : ['member', 'viewer'];
    const sh = F.sheet({ title: t('Buat link undangan'), dismiss: false,
      body: F.field(t('Peran'), `<select id="iv-role" class="in">${roles.map(r => F.opt(r, F.roleLabel(r))).join('')}</select>`) +
        F.field(t('Maksimal pemakaian (kosong = tanpa batas)'), '<input id="iv-max" class="in" type="number" min="1" max="1000" inputmode="numeric" placeholder="1">') +
        F.field(t('Berlaku (hari)'), '<input id="iv-days" class="in" type="number" min="1" max="365" inputmode="numeric" value="7">') + `<div class="err" id="iv-err" role="alert"></div><div id="iv-out"></div>`,
      foot: `<button class="btn primary" id="iv-go">${esc(t('Buat link'))}</button>` });
    $('#iv-go', sh.el).onclick = async e => {
      const mx = $('#iv-max', sh.el).value.trim(), dy = $('#iv-days', sh.el).value.trim();
      const body = { role: $('#iv-role', sh.el).value, max_uses: mx ? Number(mx) : null, expires_in_days: dy ? Number(dy) : 7 };
      const r = await F.act(e.currentTarget, () => F.api('POST', `/api/spaces/${sid}/invites`, body)); if (!r) return;
      const link = location.origin + r.link;
      $('#iv-out', sh.el).innerHTML = `<div class="notice" style="margin-top:14px;background:var(--pos-soft);color:var(--pos)">${esc(t('Link dibuat. Bagikan ke orang yang ingin diundang.'))}</div><div class="codebox" style="margin-top:10px"><input readonly value="${esc(link)}" aria-label="${esc(t('Link undangan'))}"><button class="btn soft small" id="iv-copy">${F.ic('copy')}${esc(t('Salin'))}</button></div>`;
      $('#iv-go', sh.el).classList.add('hide'); $('#iv-copy', sh.el).onclick = async () => { const ok = await copyText(link); F.toast(ok ? t('Link undangan disalin') : t('Gagal menyalin'), ok ? 'ok' : 'bad'); };
      F.refresh(true);
    };
  }
})();
