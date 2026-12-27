/* Piksel Prix (APEX 3D): lobi, pilih sirkuit, balapan tamu, jeda, ulang, keluar, dan ukuran layar. Pakai _lobi.cjs. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
let fail = 0, pass = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'OK   ' : 'FAIL ') + n + ' ' + x); };
const GL = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const b = await chromium.launch({ args: GL });
  const buka = async (w, h, touch, font = 16) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    await c.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const p = await c.newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(URL); await p.waitForSelector('.cards'); await p.goto(URL + '#/piksel'); await p.waitForSelector('[data-lobby="solo"]');
    if (font !== 16) await p.addStyleTag({ content: `html{font-size:${font}px}` });
    return { c, p, errs };
  };
  const mulai = async (p) => { await p.click('[data-lobby="solo"]'); await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-apx-canvas]', { timeout: 90000 }); };
  const waktu = (p) => p.innerText('#hudTime');

  {
    const { c, p, errs } = await buka(844, 390, true);
    await p.click('[data-lobby="solo"]');
    ok('12 sirkuit', (await p.locator('[data-pk="pilih"]').count()) === 12);
    await p.click('[data-pk="pilih"][data-val="metro"]'); await p.click('[data-pk="diff"][data-val="ace"]'); await p.click('[data-pk="laps"][data-val="5"]');
    await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-apx-canvas]', { timeout: 90000 });
    ok('lap sesuai pilihan', (await p.innerText('#hudLap')) === '1/5');
    ok('sirkuit malam', await p.locator('.apx.night-mode').count() === 1);
    await p.waitForFunction(() => document.querySelector('#hudTime').textContent !== '00:00.0', null, { timeout: 60000 });
    await p.click('#pauseBtn'); const t1 = await waktu(p); await p.waitForTimeout(1500);
    ok('jeda menghentikan waktu', t1 === (await waktu(p)), t1);
    await p.click('[data-apx="resume"]'); await p.waitForTimeout(2000);
    ok('lanjut menjalankan waktu', t1 !== (await waktu(p)));
    await p.click('#pauseBtn'); await p.click('[data-apx="restart"]'); await p.waitForSelector('[data-apx-canvas]');
    ok('ulangi: hanya satu lapisan', (await p.locator('.apx').count()) === 1);
    ok('ulangi: waktu nol', (await waktu(p)) === '00:00.0');
    await p.waitForTimeout(5000);
    await p.click('#pauseBtn'); await p.click('.apx-pause [data-apx="quit"]'); await p.waitForSelector('.pk-standings');
    ok('hentikan: klasemen 6 mobil', (await p.locator('.pk-standings li').count()) === 6);
    ok('hentikan: lapisan 3D dilepas', (await p.locator('.apx').count()) === 0);
    ok('5 lap tidak masuk papan', /tidak masuk papan/.test(await p.innerText('.qo-layer .modal')));
    await p.locator('.qo-layer .modal button', { hasText: 'Lobi' }).click(); await p.waitForSelector('[data-lobby-root]');
    await mulai(p);
    await p.waitForTimeout(4500);
    await p.goBack(); await p.locator('.modal button', { hasText: 'Keluar' }).click();
    await p.waitForSelector('.cards'); ok('keluar: lapisan 3D dilepas', (await p.locator('.apx').count()) === 0);
    ok('tanpa galat konsol', !errs.length, errs.slice(0, 3).join(' | '));
    await c.close();
  }
  for (const [w, h, touch, font] of [[320, 568, true], [375, 667, true], [768, 1024, true], [1024, 768, true], [1280, 633, false], [568, 320, true], [375, 667, true, 24]]) {
    const { c, p, errs } = await buka(w, h, touch, font);
    await mulai(p); await p.waitForTimeout(800);
    const buruk = await p.evaluate(() => {
      const vis = [...document.querySelectorAll('.apx button, .apx .hud-chip, .apx .telemetry-card, .apx .minimap-wrap')].filter((e) => e.getClientRects().length);
      const box = vis.map((e) => ({ n: e.id || e.className.split(' ')[0], btn: e.tagName === 'BUTTON', r: e.getBoundingClientRect() }));
      const out = [];
      for (const x of box) {
        if (x.btn && (x.r.width < 43.5 || x.r.height < 43.5)) out.push('kecil ' + x.n);
        if (x.r.left < -0.5 || x.r.top < -0.5 || x.r.right > innerWidth + 0.5 || x.r.bottom > innerHeight + 0.5) out.push('luar ' + x.n);
      }
      for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) {
        const a = box[i].r, z = box[j].r;
        if (Math.min(a.right, z.right) - Math.max(a.left, z.left) > 1 && Math.min(a.bottom, z.bottom) - Math.max(a.top, z.top) > 1) out.push('tumpuk ' + box[i].n + '/' + box[j].n);
      }
      return out;
    });
    ok(`HUD ${w}x${h}${font ? ' font ' + font : ''}`, !buruk.length, buruk.slice(0, 6).join(', '));
    if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/hud-${w}x${h}-${font || 16}.png` });
    ok(`${w}x${h} tanpa galat`, !errs.length, errs[0] || '');
    await c.close();
  }
  console.log(`${pass} OK, ${fail} FAIL`); await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
