/* Logo SVG tiap game: kartu lobi utama, lobi tiap game, detail kemenangan. Firebase palsu, port 4181. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const IDS = ['multiply', 'knowledge', 'advmath', 'memo', 'refleks', 'kata', 'susun', 'piksel'];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL); await p.waitForSelector('.cards');
  const ids = await p.evaluate(() => [...document.querySelectorAll('a.card .glogo')].map((e) => e.dataset.gameLogo));
  ok('hub: 8 kartu pakai logo SVG masing-masing', ids.join() === IDS.join(), ids.join());
  const sz = await p.evaluate(() => [...document.querySelectorAll('a.card .glogo')].map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }));
  ok('hub: logo ukuran seragam >=48px', sz.every((s) => s === sz[0] && parseInt(s) >= 48), sz.join());
  ok('hub: tanpa glyph teks lama di kartu', (await p.evaluate(() => [...document.querySelectorAll('a.card .card__glyph')].every((g) => g.children.length === 1 && g.firstElementChild.tagName.toLowerCase() === 'svg' && ![...g.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())))));
  const uniq = await p.evaluate(() => { const ids = [...document.querySelectorAll('svg [id]')].map((e) => e.id); return ids.length === new Set(ids).size; });
  ok('id gradien SVG unik (tanpa tabrakan)', uniq);
  for (const id of IDS) {
    await p.goto(URL + '#/' + id); await p.reload(); await p.waitForSelector('.glogo-hero .glogo', { timeout: 8000 }).catch(() => {});
    ok(`lobi ${id}: logo di samping judul`, (await p.locator(`.glogo-hero .glogo[data-game-logo="${id}"]`).count()) === 1);
    ok(`lobi ${id}: tanpa overflow horizontal`, !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  }
  await p.goto(URL); await p.waitForSelector('.cards');
  const set = (k, v) => p.evaluate(([k, v]) => localStorage.setItem('fakefs:' + k, JSON.stringify(v)), [k, v]);
  await set('knowledge_duel_wins/sakti', { uid: 'u9', name: 'sakti', avatar: '🦊', wins: 6 });
  await set('kata_duel_wins/sakti', { uid: 'u9', name: 'sakti', avatar: '🦊', wins: 1 });
  await p.reload(); await p.waitForSelector('.hub-champs .podium-spot:not(.is-empty)');
  await p.locator('.hub-champs [data-lb-detail]').first().click(); await p.waitForSelector('.modal .champ-logo');
  const lg = await p.evaluate(() => [...document.querySelectorAll('.modal .champ-logo .glogo')].map((e) => e.dataset.gameLogo));
  ok('detail kemenangan: logo SVG knowledge lalu kata', lg.join() === 'knowledge,kata', lg.join());
  ok('detail: tanpa tanda tanya teks', !/\?/.test(await p.locator('.modal .champ-logos').innerText()));
  ok('tanpa galat', errs.length === 0, errs.join('|'));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('SEMUA OK'); await b.close();
})();
