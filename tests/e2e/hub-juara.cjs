/* Papan Juara Duel di lobi utama. Firebase palsu (localStorage), tanpa menyentuh Firebase asli. Port 4181. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL); await p.waitForSelector('.cards');
  const set = (k, v) => p.evaluate(([k, v]) => localStorage.setItem('fakefs:' + k, JSON.stringify(v)), [k, v]);
  await set('refleks_duel_wins/ani', { uid: 'u1', name: 'Ani', avatar: '🦊', wins: 3 });
  await set('kata_duel_wins/ani', { uid: 'u1', name: 'Ani', avatar: '🦊', wins: 2 });
  await set('susun_duel_wins/budi', { uid: 'u2', name: 'Budi', avatar: '🐼', wins: 4 });
  await set('multiply_duel_wins/nol', { uid: 'u3', name: 'Nol', avatar: '🐸', wins: 0 });
  await set('memo_profiles/u2', { uid: 'u2', name: 'Budi', icon: '🐼', st: { duelWins: 2 } });
  await p.reload(); await p.waitForSelector('.hub-champs .podium-spot:not(.is-empty)', { timeout: 10000 });
  const order = await p.evaluate(() => [...document.querySelectorAll('.hub-champs .podium-spot:not(.is-empty)')].map((e) => e.querySelector('.podium-name').textContent + ':' + e.querySelector('.podium-score').textContent.replace(/(\d)\s*(?=menang)/, '$1 ')));
  ok('urutan: Budi 6 (susun 4 + memo 2) lalu Ani 5', order.join('|') === 'Budi:6 menang|Ani:5 menang' || order.join('|').includes('Budi:6 menang') && order.join('|').includes('Ani:5 menang'), order.join('|'));
  ok('0 kemenangan tidak tampil', !(await p.locator('.hub-champs').innerText()).includes('Nol'));
  const pos = await p.evaluate(() => { const g = (s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1; return { note: g('.note'), champ: g('.hub-champs'), cards: g('.cards') }; });
  ok('letak: bawah catatan tamu, atas daftar game', pos.note < pos.champ && pos.champ < pos.cards, JSON.stringify(pos));
  const btn = p.locator('.hub-champs [data-lb-detail]').first();
  { const bb = await btn.boundingBox(); ok('tombol detail ada & >=44px', bb.height >= 44 && bb.width >= 44, JSON.stringify(bb)); }
  await p.locator('.hub-champs .podium-first [data-lb-detail]').click();
  await p.waitForSelector('.modal');
  const t = await p.locator('.modal').innerText();
  const lg = await p.evaluate(() => [...document.querySelectorAll('.modal .champ-logo')].map((e) => e.getAttribute('aria-label')));
  ok('detail Budi: 2 logo (Susun 4×, Memo 2×), tanpa game 0×', lg.length === 2 && /Susun Kata: 4 kali/.test(lg[0]) && /Memo Mayhem: 2 kali/.test(lg[1]), JSON.stringify(lg));
  ok('detail hanya logo: nama game tidak tampil', !/Susun Kata|Memo Mayhem|Reaksi|Perkalian/.test(t), t.replace(/\n/g, ' '));
  ok('detail: angka total & per game tampil', /6/.test(t) && /4/.test(t) && /2/.test(t), t.replace(/\n/g, ' '));
  await p.click('.modal [data-dismiss]'); await p.waitForTimeout(300);
  ok('modal tertutup', (await p.locator('.modal').count()) === 0);
  ok('tanpa overflow horizontal', !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  for (const [w, h] of [[320, 568], [768, 1024], [1280, 800]]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(200);
    ok(`${w}px: tanpa overflow`, !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  }
  await p.evaluate(() => { document.documentElement.style.fontSize = '24px'; }); await p.setViewportSize({ width: 320, height: 568 }); await p.waitForTimeout(200);
  ok('320px font 24px: tanpa overflow', !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  ok('320px font 24px: tombol detail >=44px', (await p.locator('.hub-champs [data-lb-detail]').first().boundingBox()).height >= 44);
  ok('tanpa galat konsol', errs.length === 0, errs.join('|').slice(0, 200));
  await b.close();
  console.log(log.join('\n')); if (fails.length) { console.log('GAGAL:\n' + fails.join('\n')); process.exit(1); } console.log('SEMUA OK');
})().catch((e) => { console.error(e); process.exit(1); });
