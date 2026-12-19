/* Tampilan sederhana (VITE_MODE_LENGKAP kosong): tiap game = Main solo + Duel/Party. Build Firebase-palsu, port 4181. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.clock.install();
  const open = async (id) => { await p.goto(URL + '#/' + id); await p.reload(); await p.waitForTimeout(300); };
  const n = (s) => p.locator(s).count();
  const body = () => p.locator('main').innerText();
  const overflow = () => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);

  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub: 8 kartu', (await n('a.card')) === 8);

  // Lobi seragam semua game (mode sederhana): judul, deskripsi, ikon suara/setting, papan, Main Solo (+ Duel).
  const lobi = async (rute, label, { duel = true, settings = true, soloIsi = [], duelIsi = [] }) => {
    await open(rute);
    ok(`${label}: lobi seragam (judul, deskripsi, papan)`, (await n('[data-lobby-root] .lobby__title')) === 1 && (await n('[data-lobby-root] .lobby__desc')) === 1 && (await n('.lb .lb__tab')) > 0);
    ok(`${label}: ikon suara${settings ? ' + setting' : ''}`, (await n('[data-lobby="sound"]')) === 1 && (await n('[data-lobby="settings"]')) === (settings ? 1 : 0));
    ok(`${label}: tombol Main Solo${duel ? ' dan Duel' : ''} saja`, (await n('[data-lobby="solo"]')) === 1 && (await n('[data-lobby="duel"]')) === (duel ? 1 : 0));
    ok(`${label}: tanpa tombol mode di lobi (hanya dalam lembar)`, (await n('[data-lobby-root] ~ * [data-ka], .game-shell > [data-rf-mode], .su-mode, .ka-mode, .rf-mode, .memo-mode, .pk-track')) === 0 && !(await p.locator('.lobby-sheet').count()));
    ok(`${label}: tanpa statistik/lencana`, !/Lencana|Statistik/.test(await body()));
    ok(`${label}: tanpa overflow`, !(await overflow()));
    await p.click('[data-lobby="solo"]'); await p.waitForTimeout(300);
    ok(`${label}: Main Solo membuka lembar mode`, (await n('.lobby-sheet .lobby-sheet__panel')) === 1);
    for (const sel of soloIsi) ok(`${label}: lembar solo memuat ${sel}`, (await n('.lobby-sheet ' + sel)) > 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    ok(`${label}: Esc menutup lembar`, (await n('.lobby-sheet')) === 0);
    if (duel) { await p.click('[data-lobby="duel"]'); await p.waitForTimeout(300); for (const sel of duelIsi) ok(`${label}: lembar duel memuat ${sel}`, (await n('.lobby-sheet ' + sel)) > 0); await p.keyboard.press('Escape'); }
    await p.click('[data-lobby="sound"]'); ok(`${label}: tombol suara bekerja`, (await n('[data-lobby="sound"]')) === 1);
  };
  await lobi('memo', 'memo', { soloIsi: ['[data-start="practice"]', '.memo-mode'], duelIsi: ['[data-duel-create]', '[data-duel-join]'] });
  await p.click('[data-lobby="solo"]'); await p.click('[data-start="practice"]'); await p.waitForTimeout(500);
  ok('memo: Main solo memulai sesi', (await n('[data-lobby-root]')) === 0);
  await lobi('refleks', 'refleks', { soloIsi: ['[data-rf-mode="uji"]'], duelIsi: ['[data-rf-mode="duel"]'] });
  await p.click('[data-rf-mode="uji"]'); ok('refleks: Main solo membuka pilihan tantangan', (await n('[data-rf-type]')) === 4);
  await lobi('kata', 'kata', { soloIsi: ['[data-ka="latihan"]'], duelIsi: ['[data-ka="sandi"]', '[data-ka="coop"]'] });
  await p.click('[data-ka="latihan"]'); await p.waitForTimeout(400); ok('kata: Main solo memulai papan', (await n('.ka-tile')) > 0);
  await lobi('susun', 'susun', { soloIsi: ['[data-v="bebas"]'], duelIsi: ['[data-v="race"]', '[data-v="coop"]'] });
  await p.click('[data-v="bebas"]'); await p.clock.runFor(4500); ok('susun: Main solo memulai ronde', (await n('.su-tile')) >= 6);
  await lobi('piksel', 'piksel', { duel: false, soloIsi: ['[data-pk="drive"]', '.pk-track'] });
  await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-pk-canvas]'); await p.click('[data-pk="rotate-dismiss"]').catch(() => {});
  await p.clock.runFor(1000); await p.keyboard.press('F2'); await p.waitForTimeout(100);
  ok('piksel: F2 tidak membuka panel', await p.locator('[data-pk-debug]').isHidden());
  ok('piksel: tanpa tombol Setelan saat balap', (await n('[data-pk="debug"]')) === 0);
  ok('piksel: balapan berjalan', Number(await p.locator('[data-pk-speed]').textContent()) > 10);
  ok('tanpa error konsol/halaman', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); console.log(fails.length + ' GAGAL'); process.exit(1); }
  console.log(log.length + ' OK');
})().catch((e) => { console.error(e); process.exit(1); });
