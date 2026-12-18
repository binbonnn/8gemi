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

  // MEMO
  await open('memo');
  ok('memo: tombol Main solo', (await n('[data-start="practice"]')) === 1 && (await p.locator('[data-start="practice"]').innerText()).includes('Main solo'));
  ok('memo: tanpa harian/endless/boss', (await n('[data-start="daily"], [data-start="endless"], [data-start="boss"]')) === 0);
  ok('memo: tanpa modifier & papan kosong', (await n('.memo-mods')) === 0 && (await n('[data-board-global]')) === 0 && (await n('[data-board-local]')) === 0);
  ok('memo: duel tetap ada', (await n('[data-duel-create]')) === 1 && (await n('[data-duel-join]')) === 1);
  ok('memo: profil (pencapaian) tetap ada', (await n('[data-memo-prof]')) === 1);
  ok('memo: 6 mode tetap ada', (await n('.memo-mode')) === 6);
  ok('memo: teks tanpa kata harian/Endless/Boss', !/Tantangan harian|Endless|Boss/.test(await body()));
  ok('memo: tanpa overflow', !(await overflow()));
  await p.click('[data-start="practice"]'); await p.waitForTimeout(500);
  ok('memo: Main solo memulai sesi', (await n('[data-start="practice"]')) === 0);

  // REFLEKS
  await open('refleks');
  const rf = await p.locator('[data-rf-mode]').evaluateAll((e) => e.map((x) => x.dataset.rfMode));
  ok('refleks: mode = uji, duel, stat', JSON.stringify(rf) === JSON.stringify(['uji', 'duel', 'stat']), JSON.stringify(rf));
  ok('refleks: judul Main solo', (await p.locator('[data-rf-mode="uji"]').innerText()).includes('Main solo'));
  ok('refleks: tanpa statistik harian', !/Harian|Maraton/.test(await body()));
  await p.click('[data-rf-mode="uji"]'); ok('refleks: Main solo membuka pilihan tantangan', (await n('[data-rf-type]')) === 4);
  await open('refleks'); await p.click('[data-rf-mode="stat"]'); await p.waitForTimeout(300); ok('refleks: papan peringkat terbuka (tanpa statistik)', /Papan peringkat/.test(await body()) && (await n('.lb__tab')) > 0);

  // KATA
  await open('kata');
  const ka = await p.locator('.ka-mode').evaluateAll((e) => e.map((x) => x.dataset.ka));
  ok('kata: mode = latihan, sandi, coop, papan', JSON.stringify(ka) === JSON.stringify(['latihan', 'sandi', 'coop', 'papan']), JSON.stringify(ka));
  ok('kata: judul Main solo', (await p.locator('[data-ka="latihan"]').innerText()).includes('Main solo'));
  ok('kata: tanpa harian/ekspedisi', !/Misi Harian|Ekspedisi/.test(await body()));
  await p.click('[data-ka="papan"]'); await p.waitForTimeout(300); ok('kata: papan peringkat terbuka, tanpa lencana', /Papan peringkat/.test(await body()) && !/Lencana/.test(await body()));
  await open('kata'); await p.click('[data-ka="latihan"]'); await p.waitForTimeout(400); ok('kata: Main solo memulai papan', (await n('.ka-tile')) > 0);

  // SUSUN
  await open('susun');
  const su = await p.locator('.su-mode').evaluateAll((e) => e.map((x) => x.dataset.v));
  ok('susun: mode = bebas, race, coop, stats', JSON.stringify(su) === JSON.stringify(['bebas', 'race', 'coop', 'stats']), JSON.stringify(su));
  ok('susun: judul Main solo', (await p.locator('[data-v="bebas"]').innerText()).includes('Main solo'));
  ok('susun: tanpa harian/level/panjang/streak', !/Tantangan Harian|30 Level|Kata Panjang|Streak harian/.test(await body()));
  ok('susun: tanpa ringkasan lencana', !/Lencana/.test(await body()));
  await p.click('[data-v="stats"]'); await p.waitForTimeout(400); ok('susun: papan peringkat, tanpa lencana', (await n('.lb__tab')) > 0 && (await n('.su-badge')) === 0);
  await open('susun'); await p.click('[data-v="bebas"]'); await p.clock.runFor(4500); ok('susun: Main solo memulai ronde', (await n('.su-tile')) >= 6);

  // PIKSEL
  await open('piksel');
  ok('piksel: 10 sirkuit', (await n('.pk-track')) === 10);
  ok('piksel: tombol Main solo', (await p.locator('[data-pk="drive"]').innerText()).includes('Main solo'));
  ok('piksel: tanpa Latihan A1 / F2', (await n('[data-pk="latihan"]')) === 0 && (await n('[data-pk="debug"]')) === 0);
  ok('piksel: tanpa overflow', !(await overflow()));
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
