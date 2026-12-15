/* E2E Piksel Prix terhadap build Firebase-palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const txt = (p, s) => p.locator(s).first().textContent();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 900, height: 700 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.clock.install();
  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub: kartu Piksel siap', (await p.locator('a.card[data-go="piksel"]').count()) === 1 && (await p.locator('a.card[data-go="piksel"].is-soon').count()) === 0);
  await p.click('a[data-go="piksel"]'); await p.waitForSelector('.pk-track');
  ok('home: 10 sirkuit', (await p.locator('.pk-track').count()) === 10);
  ok('home: tema piksel', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'piksel');
  ok('home: tanpa overflow', !(await overflow(p)));
  await p.click('.pk-track[data-track="kota"]');
  ok('pilih: kota aktif', (await p.getAttribute('.pk-track[data-track="kota"]', 'aria-pressed')) === 'true' && (await p.locator('.pk-track.is-active').count()) === 1);
  await p.click('[data-pk="gas-manual"]');
  ok('gas manual aktif', (await txt(p, '[data-pk="gas-manual"]')).includes('aktif'));
  await p.click('[data-pk="gas-manual"]');

  // Balapan
  await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-pk-canvas]');
  ok('drive: nama sirkuit di HUD', (await txt(p, '[data-pk-nama]')) === 'Kota Lama');
  ok('drive: lap 1/3', (await txt(p, '[data-pk-lap]')) === '1/3');
  await p.clock.runFor(1000);
  const v1 = Number(await txt(p, '[data-pk-speed]'));
  ok('gas otomatis: kecepatan > 0', v1 > 20, 'v=' + v1);
  ok('kanvas tergambar (piksel bukan satu warna)', await p.evaluate(() => { const c = document.querySelector('[data-pk-canvas]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4 * 37) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size >= 4; }));
  // jeda
  await p.keyboard.press('KeyP'); await p.waitForTimeout(50);
  const t1 = await txt(p, '[data-pk-time]'); await p.clock.runFor(2000);
  ok('jeda: overlay tampil, waktu berhenti', !(await p.locator('[data-pk-pause]').isHidden()) && (await txt(p, '[data-pk-time]')) === t1);
  await p.keyboard.press('KeyP'); await p.clock.runFor(1000);
  ok('lanjut: waktu jalan', Number(await txt(p, '[data-pk-time]')) > Number(t1));
  // keyboard belok
  await p.keyboard.down('ArrowRight'); await p.clock.runFor(1500); await p.keyboard.up('ArrowRight');
  ok('keyboard belok: tidak error', errs.length === 0);
  // sentuh
  const kiri = p.locator('[data-pk-input="kiri"]');
  await kiri.dispatchEvent('pointerdown', { pointerId: 7, bubbles: true });
  ok('sentuh: tombol kiri is-down', await kiri.evaluate((e) => e.classList.contains('is-down')));
  await kiri.dispatchEvent('pointerup', { pointerId: 7, bubbles: true });
  ok('sentuh: lepas', !(await kiri.evaluate((e) => e.classList.contains('is-down'))));
  ok('tombol kemudi >= 44px', await p.evaluate(() => [...document.querySelectorAll('.pk-btn')].every((t) => { const r = t.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })));
  // reset penalti
  const tw = Number(await txt(p, '[data-pk-time]')); await p.keyboard.press('KeyR'); await p.clock.runFor(100);
  ok('reset R: penalti >= 3 s', Number(await txt(p, '[data-pk-time]')) - tw >= 2.9);
  // F2 dari dalam balapan
  await p.keyboard.press('F2'); ok('F2 membuka panel + menjeda', !(await p.locator('[data-pk-debug]').isHidden()) && !(await p.locator('[data-pk-pause]').isHidden()));
  const nFields = await p.locator('[data-pk-cfg]').count(); ok('F2: banyak field konstanta', nFields > 40, 'n=' + nFields);
  await p.fill('[data-pk-cfg="kecepatanPuncak"]', '100'); await p.fill('[data-pk-cfg="nitro.kapasitas"]', '');
  await p.click('[data-pk="debug-terapkan"]');
  ok('F2: angka invalid ditolak', (await txt(p, '[data-pk-debug-status]')).includes('tidak valid'));
  await p.fill('[data-pk-cfg="nitro.kapasitas"]', '100');
  await p.click('[data-pk="debug-terapkan"]');
  ok('F2: konstanta diterapkan', (await txt(p, '[data-pk-debug-status]')).includes('diterapkan'));
  await p.click('[data-pk="debug-ekspor"]');
  const js = JSON.parse(await p.inputValue('[data-pk-json]'));
  ok('F2: ekspor memuat 100', js.fisika.kecepatanPuncak === 100 && js.tuning.mesin === 3);
  // tuning
  await p.fill('[data-pk-tune="mesin"]', '6').catch(() => {});
  await p.locator('[data-pk-tune="mesin"]').evaluate((e) => { e.value = '6'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('tuning: total 15 ditolak', (await txt(p, '[data-pk-tune-total]')).includes('15/12'));
  await p.click('[data-pk="debug-tuning"]'); ok('tuning: pesan penolakan', (await txt(p, '[data-pk-debug-status]')).includes('tepat 12'));
  for (const [k, v] of [['mesin', 6], ['ban', 2], ['rem', 2], ['turbo', 2]]) await p.locator(`[data-pk-tune="${k}"]`).evaluate((e, v) => { e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await p.click('[data-pk="debug-tuning"]'); ok('tuning 6/2/2/2 diterima', (await txt(p, '[data-pk-debug-status]')).includes('6/2/2/2'));
  // impor
  js.fisika.kecepatanPuncak = 130; await p.fill('[data-pk-json]', JSON.stringify(js)); await p.click('[data-pk="debug-impor"]');
  ok('F2: impor diterapkan', (await p.inputValue('[data-pk-cfg="kecepatanPuncak"]')) === '130');
  await p.fill('[data-pk-json]', '{rusak'); await p.click('[data-pk="debug-impor"]');
  ok('F2: JSON rusak ditolak', (await txt(p, '[data-pk-debug-status]')).includes('tidak valid'));
  await p.click('[data-pk="debug-reset"]');
  ok('F2: reset bawaan', (await p.inputValue('[data-pk-cfg="kecepatanPuncak"]')) === '120' && (await p.inputValue('[data-pk-tune="mesin"]')) === '3');
  await p.keyboard.press('Escape'); ok('Escape menutup panel', await p.locator('[data-pk-debug]').isHidden());
  // hentikan -> hasil
  await p.keyboard.press('KeyP');
  await p.click('[data-pk="selesai"]'); await p.waitForSelector('.pk-result');
  ok('hasil: dihentikan', (await txt(p, '.pk-title')).includes('dihentikan'));
  ok('hasil: tidak ada rekor palsu', !(await p.locator('.pk-new').count()));
  ok('hasil: tanpa overflow', !(await overflow(p)));
  // latihan A1
  await p.click('[data-pk="home"]'); await p.click('[data-pk="latihan"]'); await p.waitForSelector('[data-pk-canvas]');
  ok('latihan: tanpa HUD lap', (await p.locator('[data-pk-lap]').count()) === 0);
  await p.clock.runFor(1000); ok('latihan: berjalan', Number(await txt(p, '[data-pk-speed]')) > 20);
  // keluar dengan guard
  await p.click('[data-exit]'); await p.waitForSelector('.modal');
  ok('keluar: guard konfirmasi muncul', true);
  await p.click('.modal button:has-text("Batal"), .modal [data-i="0"]').catch(() => {});
  await p.waitForTimeout(100);
  ok('tanpa error konsol/halaman', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); console.log(`${fails.length} GAGAL`); process.exit(1); }
  console.log(`${log.length} OK`);
})().catch((e) => { console.error(e); process.exit(1); });
