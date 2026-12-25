// Cangkang aplikasi: sidebar (desktop) / header + tab bawah (mobile), router berbasis hash, boot.
(function () {
  'use strict';
  const F = window.F, t = F.t, esc = F.esc, $ = F.$;
  const app = document.getElementById('app');
  const isDesk = () => window.matchMedia('(min-width: 1024px)').matches;
  F.route = 'home'; F.seq = 0;
  F.go = p => { if (location.hash === '#/' + p) F.refresh(); else location.hash = '#/' + p; };
  F.afterWrite = () => { F.loadSpaces().then(() => F.updateShell()).catch(() => {}); F.refresh(true); };

  const NAV = () => [['home', 'home', t('Beranda')], ['tx', 'list', t('Transaksi')], ['reports', 'chart', t('Laporan')], ['accounts', 'wallet', t('Akun')], ['pots', 'pot', t('Pot')], ['cats', 'tag', t('Kategori')], ['settings', 'sliders', t('Pengaturan')]];
  const spaceLabel = sp => (sp.type === 'PERSONAL' ? t('Personal') : sp.name);
  const spaceBtn = () => { const sp = F.space(); return `<button class="spacebtn" data-act="space" aria-haspopup="dialog" aria-label="${esc(t('Pilih space'))}: ${esc(spaceLabel(sp))}"><span class="sn">${esc(spaceLabel(sp))}</span>${sp.type === 'PERSONAL' ? '' : `<span class="ty">${esc(t('Bareng'))}</span>`}<span style="color:var(--muted);display:inline-flex">${F.ic('chevD')}</span></button>`; };
  const initial = () => esc((F.s.user.display_name || F.s.user.username || '?').charAt(0).toUpperCase());

  function sideHTML() {
    return `<div class="sidehead"><img class="logo" src="/icon.svg" alt="" width="34" height="34">Finora</div>${spaceBtn()}
      <nav aria-label="${esc(t('Navigasi utama'))}">${NAV().map(([k, ic, l]) => `<button data-nav="${k}">${F.ic(ic)}${esc(l)}</button>`).join('')}</nav>
      <div class="who"><span class="avatar">${initial()}</span><div class="grow"><div class="trunc" style="font-weight:700">${esc(F.s.user.display_name)}</div><div class="muted xs">@${esc(F.s.user.username)}</div></div><button class="icon-btn" data-act="logout" aria-label="${esc(t('Keluar|akun'))}">${F.ic('logout')}</button></div>`;
  }
  const topHTML = () => `<img class="logo" src="/icon.svg" alt="" width="34" height="34">${spaceBtn()}<span class="spacer"></span><button class="avatar" data-nav="settings" aria-label="${esc(t('Pengaturan'))}">${initial()}</button>`;
  function tabHTML() {
    const tb = (k, ic, l) => `<button class="tab" data-nav="${k}" data-tab="${k}">${F.ic(ic)}<span>${esc(l)}</span></button>`;
    return tb('home', 'home', t('Beranda')) + tb('tx', 'list', t('Transaksi')) +
      (F.can.write() ? `<button class="fab" data-act="fab" aria-label="${esc(t('Tambah transaksi'))}">${F.ic('plus')}</button>` : '<span></span>') +
      tb('reports', 'chart', t('Laporan')) + tb('more', 'more', t('Lainnya|menu'));
  }
  function shell() {
    app.innerHTML = `<div class="shell"><aside class="side">${sideHTML()}</aside><header class="top">${topHTML()}</header><main id="m" tabindex="-1" aria-live="polite"></main><nav class="tabbar" aria-label="${esc(t('Navigasi utama'))}">${tabHTML()}</nav></div>`;
    app.onclick = e => {
      const n = e.target.closest('[data-nav]'), a = e.target.closest('[data-act]');
      if (n) { if (n.dataset.nav === F.route) { window.scrollTo(0, 0); F.refresh(true); } else F.go(n.dataset.nav); return; }
      if (!a || a.closest('#m')) return;
      if (a.dataset.act === 'space') F.spaceSheet(); else if (a.dataset.act === 'fab') F.txSheet(); else if (a.dataset.act === 'logout') F.logout();
    };
  }
  F.updateShell = () => {
    if (!F.s.user || !F.space() || !$('.shell')) return;
    $('.side').innerHTML = sideHTML(); $('.top').innerHTML = topHTML(); $('.tabbar').innerHTML = tabHTML(); markNav();
  };
  function markNav() {
    const mobileTab = ['accounts', 'pots', 'cats', 'settings', 'more'].includes(F.route) ? 'more' : F.route;
    F.$$('.side [data-nav]').forEach(b => { const on = b.dataset.nav === F.route; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    F.$$('.tabbar [data-tab]').forEach(b => { const on = b.dataset.tab === mobileTab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  }

  async function paint(soft) {
    const el = $('#m'); if (!el) return;
    const name = F.route, r = F.routes[name];
    if (soft && r.reload && r.reload()) return; // muat ulang daftar tanpa membangun ulang layar (seq tidak berubah)
    const seq = ++F.seq;
    const ctx = { soft, alive: () => seq === F.seq && F.route === name && el.isConnected };
    el.onclick = el.onchange = el.onkeydown = null;
    document.title = r.title() + ' · Finora';
    if (!soft) {
      el.innerHTML = `<div class="pagehead"><h1>${esc(r.title())}</h1></div>` + F.skel(name === 'home' || name === 'accounts' ? 4 : 5, name === 'home' || name === 'accounts');
      window.scrollTo(0, 0); el.focus({ preventScroll: true });
    }
    try { await r.render(el, ctx); } catch (e) {
      if (!ctx.alive() || e.status === 401) return;
      el.innerHTML = `<div class="pagehead"><h1>${esc(r.title())}</h1></div>` + F.errState(e);
      el.onclick = ev => { if (ev.target.closest('[data-act=retry]')) paint(); };
    }
  }
  F.refresh = soft => paint(!!soft);

  function route() {
    if (!F.s.user) return;
    let name = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'home';
    if (!F.routes[name]) name = 'home';
    if (name === 'more' && isDesk()) name = 'home';
    F.closeAllSheets();
    F.route = name; markNav(); paint(false);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', F.debounce(() => { if (F.route === 'more' && isDesk()) F.go('home'); }, 150));
  window.addEventListener('offline', () => F.toast(t('Anda sedang offline'), 'bad'));
  window.addEventListener('online', () => { F.ok(t('Kembali online')); F.refresh(true); });

  F.onUnauth = manual => {
    if (!F.s.user && !manual) return;
    F.s.user = null; F.s.spaces = []; F.s.sid = null; F.bust(); F.closeAllSheets();
    history.replaceState(null, '', location.pathname.startsWith('/invite/') ? location.pathname : '/');
    F.authView(manual ? null : t('Sesi berakhir. Silakan masuk lagi.'));
  };

  F.start = async function () {
    let me;
    try { me = await F.api('GET', '/api/me'); } catch (e) {
      app.innerHTML = `<div class="auth"><div class="box"><div class="card">${F.errState(e)}</div></div></div>`;
      app.onclick = ev => { if (ev.target.closest('[data-act=retry]')) F.start(); };
      return;
    }
    const inv = location.pathname.match(/^\/invite\/([^/]+)/);
    if (!me.user) { F.s.user = null; F.authView(inv ? t('Masuk atau daftar untuk menerima undangan.') : null); return; }
    F.s.user = me.user;
    try { await F.loadSpaces(); } catch (e) { app.innerHTML = `<div class="auth"><div class="box"><div class="card">${F.errState(e)}</div></div></div>`; app.onclick = ev => { if (ev.target.closest('[data-act=retry]')) F.start(); }; return; }
    if (inv) { app.onclick = null; F.inviteView(decodeURIComponent(inv[1])); return; }
    if (!F.s.spaces.length) { app.innerHTML = `<div class="auth"><div class="box"><div class="card">${F.empty('alert', t('Belum ada space'), t('Akun Anda belum punya space. Hubungi admin atau gunakan link undangan.'), `<button class="btn primary" data-act="logout">${esc(t('Keluar|akun'))}</button>`)}</div></div></div>`; app.onclick = ev => { if (ev.target.closest('[data-act=logout]')) F.logout(); }; return; }
    let saved = null; try { saved = localStorage.getItem('finora.space'); } catch (e) { /* abaikan */ }
    F.setSpace((F.s.spaces.find(s => s.id === saved) || F.s.spaces.find(s => s.type === 'PERSONAL') || F.s.spaces[0]).id);
    F.resetTxFilter();
    shell(); route();
  };

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  F.start();
})();
