/* E2E Memo Mayhem terhadap build Firebase-palsu (port 4174). TIDAK menyentuh Firebase asli.
   Ronde dihitung di Node dari modul yang sama (esbuild → /tmp/rounds.cjs) lalu dimainkan lewat UI. */
const { chromium } = require('playwright');
const { rounds } = require('/tmp/rounds.cjs');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);

const { answer } = require('./memo-helpers.cjs');

async function playRounds(p, rs, wrongAt = [], extra = async () => {}) {
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    await p.waitForSelector('.memo-stage.is-recall, [data-mini]', { timeout: 40000 });
    if (r.mini && (await p.locator('[data-mini]').count())) { await p.click(`[data-mini="${r.mini.answer}"]`); await p.waitForSelector('.memo-stage.is-recall', { timeout: 15000 }); }
    await extra(i, r);
    await answer(p, r, wrongAt.includes(i));
    await p.waitForSelector('.memo-stage.is-feedback', { timeout: 5000 });
    const txt = await p.locator('.memo-feedback h2').innerText();
    ok(`r${i + 1} ${r.mode}/${r.kind}/${r.recall.type} ${wrongAt.includes(i) ? 'salah' : 'benar'}`, wrongAt.includes(i) ? /Belum tepat/.test(txt) : /Recall benar/.test(txt), txt);
    if (i < rs.length - 1) await p.click('[data-next]');
    else await p.click('[data-next]');
  }
}

const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, timezoneId: 'Asia/Jakarta' });
  await ctx.route(/googleapis|gstatic/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub: kartu Memo aktif', (await p.locator('a.card[data-go="memo"]').count()) === 1);

  // ---- profil terdaftar (fake)
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Bintang');
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Bintang'));
  const uid = await p.evaluate(() => sessionStorage.getItem('fakeauth:uid'));
  ok('uid fake tersedia', !!uid, uid);

  // ---- lobi
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-lobby-root]');
  ok('lobi: komponen wajib (tanpa Setting)', (await p.locator('.lobby__title').count()) === 1 && (await p.locator('.lobby__desc').count()) === 1 && (await p.locator('[data-lobby="sound"]').count()) === 1 && (await p.locator('[data-lobby="help"]').count()) === 1 && (await p.locator('details.lobby__rules').count()) === 1 && (await p.locator('[data-lobby="solo"]').count()) === 1 && (await p.locator('[data-lobby="duel"]').count()) === 1 && (await p.locator('[data-lb]').count()) === 1 && (await p.locator('[data-lobby="settings"]').count()) === 0);
  ok('papan: 13 kategori SOLO (6 + 4 + 3) + 1 DUEL', (await p.locator('.lb__tab').count()) === 13 && (await p.locator('.leaderboard-tabs').count()) === 4 && (await p.locator('[data-lb-mode]').count()) === 2);
  ok('papan: 6 tab tantangan hanya ikon (aria-label)', (await p.locator('.lb__tab--ico[aria-label]').count()) === 6);
  ok('lobi: tanpa overflow', !(await overflow(p)));
  await p.click('[data-lobby="solo"]');
  ok('solo: dua panel + satu tombol Main Solo', (await p.locator('.lobby-sheet .memo-cfg__panel').count()) === 2 && (await p.locator('.lobby-sheet [data-start="standard"]').count()) === 1 && (await p.locator('.lobby-sheet [data-mode]').count()) === 6 && (await p.locator('.lobby-sheet [data-diff]').count()) === 4 && (await p.locator('.lobby-sheet [data-rounds]').count()) === 3);
  await p.waitForTimeout(500);
  ok('solo: tanpa scroll di layar mobile (tombol terlihat)', await p.evaluate(() => { const b = document.querySelector('.lobby-sheet [data-start="standard"]').getBoundingClientRect(); return b.bottom <= window.innerHeight && b.top >= 0; }));
  await p.click('[data-mode="sequence"]'); ok('pilih jenis → aria-pressed', (await p.locator('[data-mode="sequence"]').getAttribute('aria-pressed')) === 'true');
  await p.click('[data-diff="hard"]'); await p.click('[data-rounds="30"]');
  ok('pilihan tersimpan di tempat (lembar tidak tertutup)', (await p.locator('.lobby-sheet').count()) === 1 && (await p.locator('[data-diff="hard"]').getAttribute('aria-pressed')) === 'true' && (await p.locator('[data-rounds="30"]').getAttribute('aria-pressed')) === 'true');
  await p.click('[data-mode="snapshot"]'); await p.click('[data-diff="normal"]'); await p.click('[data-rounds="10"]');
  await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); await p.click('[data-lobby="create"]');
  ok('buat room: dua panel + tombol Buat Room', (await p.locator('.lobby-sheet .memo-cfg__panel').count()) === 2 && (await p.locator('.lobby-sheet [data-duel-create]').count()) === 1);
  await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); await p.click('[data-lobby="join"]'); ok('gabung room: tombol kode', (await p.locator('.lobby-sheet [data-duel-join]').count()) === 1); await p.keyboard.press('Escape');
  await p.click('details.lobby__rules summary'); await p.click('details.lobby__rules summary'); ok('rules: terbuka', await p.evaluate(() => document.querySelector('details.lobby__rules').open)); await p.click('details.lobby__rules summary');
  await p.click('[data-lobby="help"]'); ok('help: lembar terbuka', /Cara bermain/.test(await p.locator('.lobby-sheet').innerText())); await p.keyboard.press('Escape');

  // ---- Main Solo: sesi peringkat (3 nyawa, 3 petunjuk), keluar → LOBI
  await p.click('[data-lobby="solo"]'); await p.click('[data-start="standard"]'); await p.waitForSelector('.memo-stage');
  ok('solo: 3 nyawa tampil (sesi peringkat)', (await p.locator('[data-lives]').innerText()) === '3');
  await p.click('[data-exit]'); await p.waitForSelector('.modal');
  ok('keluar saat bermain → konfirmasi', /keluar sekarang/i.test(await p.locator('.modal').innerText()));
  await p.click('.modal .btn-playful-outline[data-dismiss]'); await p.waitForTimeout(150);
  ok('Lanjut bermain tetap di sesi', (await p.locator('.memo-stage').count()) === 1);
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForSelector('[data-lobby-root]', { timeout: 4000 });
  ok('Ya, keluar → LOBI Memo (bukan Hub)', (await p.locator('.cards').count()) === 0 && /memo/.test(await p.evaluate(() => location.hash)));
  await p.click('[data-lb-mode="duel"]'); await p.waitForTimeout(300);
  ok('papan DUEL: tiga baris tab tersembunyi', await p.evaluate(() => document.querySelector('[data-lb-tabset]').hidden));
  ok('tanpa penyimpanan data game di localStorage asli', await p.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith('fakefs:')).length === 0));
  ok('tidak ada error konsol/halaman', errs.length === 0, errs.join(' || ').slice(0, 300));
  console.log(log.join('\n')); console.log(fails.length ? '\nGAGAL:\n' + fails.join('\n') : '\nSEMUA OK (' + log.length + ' cek)');
  await b.close(); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log(log.join('\n')); console.log('CRASH', e); process.exit(2); });
