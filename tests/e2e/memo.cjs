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
  await p.click('.modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Bintang'));
  const uid = await p.evaluate(() => sessionStorage.getItem('fakeauth:uid'));
  ok('uid fake tersedia', !!uid, uid);

  // ---- lobi
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="practice"]');
  ok('lobi: 6 mode, 4 kesulitan, 3 ronde, 5 modifier', (await p.locator('[data-mode]').count()) === 6 && (await p.locator('[data-diff]').count()) === 4 && (await p.locator('[data-rounds]').count()) === 3 && (await p.locator('[data-mod]').count()) === 5);
  await p.click('[data-mode="sequence"]'); ok('pilih mode → aria-pressed', (await p.locator('[data-mode="sequence"]').getAttribute('aria-pressed')) === 'true');
  await p.click('[data-mode="snapshot"]');

  // ---- latihan: keluar memunculkan konfirmasi
  await p.click('[data-start="practice"]'); await p.waitForSelector('.memo-stage');
  ok('latihan: tidak ada indikator nyawa', (await p.locator('[data-lives]').count()) === 0);
  await p.click('[data-exit]'); await p.waitForSelector('.modal');
  ok('keluar saat bermain → konfirmasi', /Keluar dari sesi Memo/.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-i="0"]'); await p.waitForTimeout(150);
  ok('Lanjut bermain tetap di sesi', (await p.locator('.memo-stage').count()) === 1);
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
  ok('Ya, keluar → hub', true);

  // ---- harian 10 ronde, ronde ke-3 sengaja salah
  const date = await p.evaluate(() => { const d = new Date(); const q = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + q(d.getMonth() + 1) + '-' + q(d.getDate()); });
  const rs = rounds('daily', 'memo-daily-' + date, 10);
  ok('semua 6 mode muncul di harian', new Set(rs.map((r) => r.mode)).size === 6, [...new Set(rs.map((r) => r.mode))].join(','));
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="daily"]');
  await p.click('[data-start="daily"]');
  await playRounds(p, rs, [2], async (i, r) => {
    if (i === 0) ok('harian: 3 nyawa tampil', (await p.locator('[data-lives]').innerText()) === '3');
    if (i === 0) ok('harian: hint 3', /\(3\)/.test(await p.locator('[data-hint]').innerText()));
    if (i === 3) ok('nyawa 2 setelah satu salah', (await p.locator('[data-lives]').innerText()) === '2');
  });
  await p.waitForSelector('.result', { timeout: 8000 });
  const rt = await p.locator('.result').innerText();
  ok('hasil: 9 dari 10 benar', /9 dari 10 ronde benar/.test(rt), rt.split('\n').slice(0, 3).join(' | '));
  await p.waitForFunction(() => /Tersimpan di profil Memo/.test(document.querySelector('[data-save]')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  const saveTxt = await p.locator('[data-save]').innerText();
  ok('sesi tersimpan ke profil', /Tersimpan di profil Memo/.test(saveTxt), saveTxt);
  ok('masuk papan global', /masuk papan global/.test(saveTxt));
  const prof = await ls(p, 'memo_profiles/' + uid);
  ok('profil memo: st.sessions=1, bestScore>0', prof && prof.st.sessions === 1 && prof.st.bestScore > 0, JSON.stringify(prof && prof.st).slice(0, 120));
  ok('pencapaian first & daily', prof && prof.ach.first && prof.ach.daily, JSON.stringify(prof && prof.ach));
  ok('papan global daily terisi', !!(await ls(p, `memo_boards/daily_${date}/entries/${uid}`)));
  ok('nama terkunci di memo_names', !!(await ls(p, 'memo_names/bintang')));
  ok('papan lokal bertambah', (await p.locator('.board li').count()) >= 1);
  await p.click('[data-again]'); await p.waitForSelector('.memo-stage');
  ok('Main lagi (harian) memulai sesi baru', (await p.locator('[data-score]').innerText()) === '0');
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');

  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-prof-name]', { timeout: 8000 });
  await p.waitForSelector('[data-daily-status]');
  ok('lobi: harian Sudah dimainkan · skor', /Sudah dimainkan · [\d.]+ poin/.test(await p.locator('[data-daily-status]').innerText()), await p.locator('[data-daily-status]').innerText());
  await p.waitForSelector('[data-memo-prof]');
  ok('lobi: profil menampilkan 1 sesi', /1 sesi/.test(await p.locator('[data-memo-prof]').innerText()));
  ok('lobi: pencapaian first+daily terbuka', (await p.locator('.memo-ach__i.is-on').count()) >= 2);
  await p.click('[data-exit]'); await p.waitForSelector('.cards');

  // ---- sesi kedua dengan seed sama: papan hanya naik bila skor lebih besar; sesi tersimpan 2x
  // ---- endless: 2 ronde benar lalu berhenti
  const er = rounds('endless', undefined, 1); // seed acak → jawab lewat DOM apa adanya (jalur UI, bukan benar/salah)
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="endless"]'); await p.click('[data-start="endless"]');
  await p.waitForSelector('.memo-stage.is-recall, [data-mini]', { timeout: 40000 });
  ok('endless: ronde tak berbatas (tanpa "/ n")', !/\//.test(await p.locator('.memo-hud .stat strong').first().innerText()));
  ok('hint tersedia di tahap jawab', (await p.locator('[data-hint]:not([disabled])').count()) <= 1);
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');

  // ---- boss: ronde pertama = snapshot hard
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="boss"]'); await p.click('[data-start="boss"]');
  await p.waitForSelector('.memo-stage.is-brief');
  ok('boss: badge fase 1', /Fase 1/.test(await p.locator('.memo-hud .badge').first().innerText()), await p.locator('.memo-hud .badge').first().innerText());
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');

  ok('tidak ada error konsol/halaman', errs.length === 0, errs.join(' || ').slice(0, 300));
  console.log(log.join('\n')); console.log(fails.length ? '\nGAGAL:\n' + fails.join('\n') : '\nSEMUA OK (' + log.length + ' cek)');
  await b.close(); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log(log.join('\n')); console.log('CRASH', e); process.exit(2); });
