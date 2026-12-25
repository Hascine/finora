// Screenshot & uji UI Finora lewat Chrome headless (CDP). HANYA memakai instance uji :8092 + DB finora_test (data demo rekaan).
// Alur: isi data demo (seed-demo.js) -> jalankan server :8092 -> Chrome 390x844 (terang & gelap) + desktop 1280x800 -> simpan ke docs/ui_v1/.
// Jalankan: node scripts/ui-shots.js   (tidak menyentuh :8091 / DB nyata / BIPHA)
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const PORT = 8092, BASE = 'http://localhost:' + PORT, CDP = 9334;
if (PORT === 8091 || PORT === 8090) throw new Error('port nyata dilarang');
const OUT = path.join(__dirname, '..', '..', 'docs', process.env.UI_SHOTS_DIR || 'ui_v1'); // UI_SHOTS_DIR=ui_v2 untuk set screenshot baru tanpa menimpa ui_v1
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const { seedDemo, DEMO_PASSWORD } = require('./seed-demo');
  const pool = require('../src/db');
  const TEST_URL = process.env.DATABASE_URL; // sudah dipaksa ke finora_test oleh seed-demo
  if (!/\/finora_test$/.test(TEST_URL)) throw new Error('DATABASE_URL bukan finora_test');
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/\.(png|txt)$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  await seedDemo({ log: () => {} });
  await pool.end();

  const server = spawn(process.execPath, ['src/server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), DATABASE_URL: TEST_URL, SESSION_SECRET: 'demo-secret' }, stdio: 'ignore' });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finora-chrome-'));
  let chrome, ws;
  const cleanup = () => { try { ws && ws.close(); } catch (e) { /* abaikan */ } try { chrome && chrome.kill(); } catch (e) { /* abaikan */ } try { server.kill(); } catch (e) { /* abaikan */ } try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* abaikan */ } };
  process.on('exit', cleanup);
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch (e) { /* belum siap */ } await sleep(250); }
    chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
    let tabs;
    for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json(); if (tabs.length) break; } catch (e) { /* belum siap */ } await sleep(300); }
    ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise(r => { ws.onopen = r; });
    let id = 0; const pend = new Map(); let logs = [];
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push('CON ' + m.params.type + ' ' + m.params.args.map(a => a.value || a.description).join(' '));
      if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) logs.push('LOG ' + m.params.entry.level + ' ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error('eval: ' + r.result.exceptionDetails.text + ' ' + expr.slice(0, 80)); return r.result?.result?.value; };
    await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

    const report = []; // ringkasan per layar -> _console.txt
    let VW = 390, VH = 844, MOBILE = true, DARK = false;
    const setView = async (w, h, mobile, dark) => {
      VW = w; VH = h; MOBILE = mobile; DARK = dark;
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
      await send('Emulation.setUserAgentOverride', { userAgent: mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    };
    const go = async (url) => { await send('Page.navigate', { url }); await sleep(900); };
    const waitFor = async (cond, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(cond)) return true; await sleep(120); } return false; };
    const settle = async () => { await waitFor(`!document.querySelector('#m .skel') && !!document.querySelector('#m') && !document.querySelector('#m .boot')`); await sleep(350); };
    const click = async sel => { const r = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'NOT FOUND';e.click();return 'ok'})()`); if (r !== 'ok') throw new Error('klik gagal: ' + sel); };
    const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const hash = async h => { await ev(`location.hash=${JSON.stringify(h)}`); await sleep(250); await settle(); };
    const audit = async () => ev(`(()=>{
      const out={overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,small:[]};
      const sel='button,a[href],input:not([type=hidden]):not(.sr),select,textarea,[role=tab],[role=radio],[role=switch]';
      document.querySelectorAll(sel).forEach(e=>{const r=e.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(e).visibility==='hidden')return;
        if(r.height<43.5||r.width<43.5){const lbl=(e.getAttribute('aria-label')||e.innerText||e.id||e.className||'').toString().trim().slice(0,28);out.small.push(e.tagName.toLowerCase()+'['+lbl+'] '+Math.round(r.width)+'x'+Math.round(r.height));}});
      return out;})()`);
    const shot = async (name, { full = false, note = '' } = {}) => {
      await sleep(300);
      let restore = null;
      if (full) {
        const h = await ev('Math.min(2600, document.documentElement.scrollHeight)');
        if (h > VH) { await send('Emulation.setDeviceMetricsOverride', { width: VW, height: h, deviceScaleFactor: MOBILE ? 2 : 1, mobile: MOBILE }); restore = true; await sleep(250); }
      }
      const a = await audit();
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      if (restore) await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: MOBILE ? 2 : 1, mobile: MOBILE });
      const errs = logs.filter(l => !/favicon/.test(l)); logs = [];
      report.push({ name, errs, overflow: a.overflow, small: a.small, note });
      console.log('shot', name, 'err:', errs.length, 'overflow:', a.overflow, 'kecil<44:', a.small.length);
    };
    const login = async (user, pass = DEMO_PASSWORD) => {
      await go(BASE + '/'); await waitFor(`!!document.querySelector('#au-user')`);
      await setVal('#au-user', user); await setVal('#au-pass', pass); await click('#au-go');
      if (!(await waitFor(`!!document.querySelector('.shell')`))) throw new Error('login gagal ' + user);
      await settle();
    };
    const logout = async () => { await ev(`fetch('/api/logout',{method:'POST'})`); await sleep(200); };
    const clearState = async () => { await ev(`localStorage.clear()`); };

    // ===== MOBILE TERANG =====
    await setView(390, 844, true, false);
    await go(BASE + '/'); await clearState(); await go(BASE + '/'); await waitFor(`!!document.querySelector('#au-user')`);
    await shot('01_login');
    await click('#au-sw'); await sleep(200); await shot('02_daftar');
    // salah password -> pesan galat inline (tanpa error konsol tak terduga)
    await click('#au-sw'); await setVal('#au-user', 'demo'); await setVal('#au-pass', 'salahsalah'); await click('#au-go'); await waitFor(`!document.querySelector('#au-err').classList.contains('hide')`);
    console.log('pesan salah-password:', await ev(`document.querySelector('#au-err').innerText`));
    await shot('02b_login_salah', { note: 'galat 401 login sengaja dipicu: entri konsol "Failed to load resource 401" diharapkan' });
    await login('demo');
    await shot('03_beranda', { full: true });
    // transaksi: bulan lalu (data lebih kaya)
    await hash('#/tx'); await click('[data-act=prev]'); await settle();
    await shot('04_transaksi');
    // tambah transaksi lewat sheet cepat
    await ev(`document.querySelector('.fab').click()`); await waitFor(`!!document.querySelector('#f-amt')`);
    await ev(`(()=>{const e=document.querySelector('#f-amt');e.value='';})()`);
    for (const ch of '125000') await ev(`(()=>{const e=document.querySelector('#f-amt');e.value+=${JSON.stringify(ch)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    console.log('format nominal:', await ev(`document.querySelector('#f-amt').value`));
    await click('[data-cat]'); await setVal('#f-note', 'Uji coba UI otomatis');
    await shot('05_tambah_transaksi');
    await click('#f-save'); const okTx = await waitFor(`/dicatat/i.test((document.querySelector('.toast')||{}).textContent||'')`);
    console.log('simpan transaksi -> toast sukses:', okTx);
    await sleep(500);
    // transfer
    await ev(`document.querySelector('.fab').click()`); await waitFor(`!!document.querySelector('#f-amt')`);
    await waitFor(`!document.querySelector('.toast.show')`, 5000); await click('[data-type=transfer]'); await waitFor(`!!document.querySelector('#f-to')`);
    await ev(`(()=>{const s=document.querySelector('#f-to');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await setVal('#f-amt', '300000');
    await shot('06_transfer');
    await ev(`document.querySelector('.sheet [data-x]').click()`); await sleep(300);
    await hash('#/accounts'); await shot('07_akun', { full: true });
    await hash('#/pots'); await shot('08_pot', { full: true });
    // v2: alokasi rutin terisi otomatis (default_allocation) dan top-up manual per pot
    await click('[data-act=allocate]'); await waitFor(`!!document.querySelector('#al-save')`); await shot('08b_alokasi_terisi');
    await ev(`document.querySelector('.sheet [data-x]').click()`); await sleep(300);
    await click('[data-act=topup]'); await waitFor(`!!document.querySelector('#tu-amt')`); await setVal('#tu-amt', '350000'); await shot('08c_topup');
    await ev(`document.querySelector('.sheet [data-x]').click()`); await sleep(300);
    await hash('#/reports'); await click('[data-act=prev]'); await settle(); await shot('09_laporan', { full: true });
    await hash('#/cats'); await shot('10_kategori');
    await hash('#/more'); await shot('11_lainnya');
    await hash('#/settings'); await shot('12_pengaturan', { full: true });
    await ev(`document.querySelector('[data-act=space]').click()`); await waitFor(`!!document.querySelector('.sheet')`); await shot('13_pilih_space');
    await ev(`document.querySelector('.sheet [data-x]').click()`);
    // sheet tambah akun
    await hash('#/accounts'); await click('.item [data-act=edit]'); await waitFor(`!!document.querySelector('#a-name')`); await shot('14_ubah_akun');
    await ev(`document.querySelector('.sheet [data-x]').click()`);
    // detail pot
    await hash('#/pots'); await click('[data-act=detail]'); await waitFor(`!!document.querySelector('#pd-tx')`); await shot('15_detail_pot');
    await ev(`document.querySelector('.sheet [data-x]').click()`);
    // hapus transaksi uji (edit + konfirmasi hapus)
    await hash('#/tx'); await ev(`document.querySelector('[data-act=today]')&&document.querySelector('[data-act=today]').click()`); await sleep(500); await setVal('#tx-q', 'Uji coba UI'); await sleep(900); await settle();
    const found = await ev(`document.querySelectorAll('#txbody .item').length`); console.log('hasil cari "Uji coba UI":', found);
    await shot('16_cari_transaksi');
    await click('#txbody .item'); await waitFor(`!!document.querySelector('#f-del')`); await click('#f-del'); await waitFor(`!!document.querySelector('[data-yes]')`); await shot('17_konfirmasi_hapus');
    await click('[data-yes]'); const okDel = await waitFor(`/dihapus/i.test((document.querySelector('.toast')||{}).textContent||'')`);
    console.log('hapus transaksi -> toast:', okDel); await sleep(700);
    console.log('sisa hasil cari setelah hapus:', await ev(`document.querySelectorAll('#txbody .item').length`));
    // halaman undangan: ambil kode undangan aktif lewat API (login demo di Chrome yang sama)
    const inv = await ev(`(async()=>{const sp=await (await fetch('/api/spaces')).json();const k=sp.find(s=>s.name==='Keluarga Demo');const l=await (await fetch('/api/spaces/'+k.id+'/invites')).json();return l.find(i=>i.active).code})()`);
    await logout(); await go(BASE + '/invite/' + inv); await waitFor(`!!document.querySelector('#au-user')`); await shot('18_undangan_belum_login');
    await login('andi'); // andi sudah anggota: halaman undangan tetap menampilkan pratinjau
    await go(BASE + '/invite/' + inv); await waitFor(`!!document.querySelector('#iv-join')`); await shot('19_undangan');
    await logout();
    // viewer: tanpa tombol tulis
    await login('tamu'); await ev(`(()=>{const s=document.querySelector('[data-act=space]');s.click()})()`); await waitFor(`!!document.querySelector('.sheet')`);
    await ev(`[...document.querySelectorAll('.sheet [data-id]')].find(b=>/Keluarga/.test(b.innerText)).click()`); await sleep(500); await settle();
    console.log('viewer: FAB ada?', await ev(`!!document.querySelector('.fab')`), '| tombol tambah ada?', await ev(`!!document.querySelector('[data-act=q-expense]')`));
    await shot('20_viewer_beranda', { note: 'role viewer: tanpa FAB/tombol tulis' });
    await hash('#/accounts'); await shot('20b_viewer_akun');
    await logout(); await ev(`localStorage.removeItem('finora.space')`);

    // ===== MOBILE GELAP =====
    await setView(390, 844, true, true);
    await go(BASE + '/'); await waitFor(`!!document.querySelector('#au-user')`); await shot('d01_login');
    await login('demo');
    await shot('d03_beranda', { full: true });
    await hash('#/tx'); await click('[data-act=prev]'); await settle(); await shot('d04_transaksi');
    await ev(`document.querySelector('.fab').click()`); await waitFor(`!!document.querySelector('#f-amt')`); await setVal('#f-amt', '48500'); await click('[data-cat]'); await shot('d05_tambah_transaksi');
    await ev(`document.querySelector('.sheet [data-x]').click()`);
    await hash('#/pots'); await shot('d08_pot', { full: true });
    await hash('#/reports'); await click('[data-act=prev]'); await settle(); await shot('d09_laporan', { full: true });
    await hash('#/settings'); await shot('d12_pengaturan', { full: true });
    // toggle tema manual (terang) dan bahasa Inggris
    await click('[data-act=theme][data-v=light]'); await sleep(400);
    console.log('toggle tema -> data-theme:', await ev(`document.documentElement.getAttribute('data-theme')`));
    await click('[data-act=lang][data-v=en]'); await sleep(500); await shot('e12_settings_en_light', { full: true });
    await hash('#/home'); await shot('e03_home_en', { note: 'bahasa Inggris, tema terang manual meski OS gelap' });
    await click('[data-act=lang][data-v=id]').catch(() => {}); await ev(`localStorage.setItem('finora.lang','id')`);

    // ===== DESKTOP 1280x800 =====
    await setView(1280, 800, false, false);
    await ev(`localStorage.removeItem('finora.theme');localStorage.removeItem('finora.space');localStorage.setItem('finora.lang','id')`); await go(BASE + '/'); await waitFor(`!!document.querySelector('.shell')`); await settle();
    await hash('#/home'); await shot('x01_desktop_beranda');
    await hash('#/tx'); await click('[data-act=prev]'); await settle(); await shot('x02_desktop_transaksi');
    await hash('#/reports'); await click('[data-act=prev]'); await settle(); await shot('x03_desktop_laporan');
    await ev(`document.querySelector('[data-act=add]').click()`).catch(() => {});
    await hash('#/accounts'); await shot('x04_desktop_akun');
    await setView(1280, 800, false, true); await go(BASE + '/'); await waitFor(`!!document.querySelector('.shell')`); await settle(); await shot('xd01_desktop_beranda_gelap');

    // ===== ringkasan =====
    const lines = ['Cek konsol browser per layar (Chrome headless, instance uji :8092, data demo). "err" = error/warning konsol + exception + request gagal.', ''];
    let totalErr = 0;
    for (const r of report) {
      totalErr += r.errs.length;
      lines.push(`${r.errs.length ? 'ERR' : 'OK '}  ${r.name.padEnd(28)} err=${r.errs.length} overflow-horizontal=${r.overflow}px target<44px=${r.small.length}${r.note ? '  [' + r.note + ']' : ''}`);
      r.errs.forEach(e => lines.push('       ' + e.slice(0, 220)));
      if (r.small.length) lines.push('       kecil: ' + r.small.slice(0, 8).join('; '));
    }
    lines.push('', `TOTAL layar: ${report.length}, total entri error/warning: ${totalErr}`);
    fs.writeFileSync(path.join(OUT, '_console.txt'), lines.join('\n') + '\n');
    console.log(lines.slice(-2).join('\n'));
  } finally { cleanup(); }
})().catch(e => { console.error('ERR', e); process.exit(1); });
