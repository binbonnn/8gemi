/* Duel online Susun Kata (Race Unik + Co-op Bersama), dua tab, Firebase palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const C = require('./.score.cjs');
const W = require('../../src/games/susun/words.json');
const D = C.buildDict(W);
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const keys = (p, pre) => p.evaluate((pre) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + pre)), pre);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const rack = (p) => p.$$eval('.su-tile', (t) => t.map((x) => x.firstChild.textContent.trim().toLowerCase()));
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
const typeWord = async (p, w) => { await p.keyboard.type(w); await p.keyboard.press('Enter'); await p.waitForTimeout(120); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.clock.install(); await p.goto(URL); await p.waitForSelector('.cards'); }
  await profile(A, 'Anto'); await profile(B, 'Budi');
  const open = async (mode) => { for (const p of [A, B]) { await p.click('a[data-go="susun"]'); await p.waitForSelector('[data-v="' + mode + '"]'); await p.click('[data-v="' + mode + '"]'); await p.waitForSelector('[data-su="net-buat"]'); } };
  const lobby = async () => {
    await A.click('[data-su="net-buat"]'); await A.waitForSelector('.su-code');
    const code = (await A.locator('.su-code').innerText()).trim(); ok('kode room 5 karakter', /^[A-Z0-9]{5}$/.test(code), code);
    await B.fill('#suKode', 'x'); await B.click('[data-su="net-gabung"]');
    ok('kode tidak valid ditolak', (await B.locator('[data-su="net-gabung"]').count()) === 1);
    await B.fill('#suKode', code.toLowerCase()); await B.click('[data-su="net-gabung"]');
    await A.waitForFunction(() => !/Menunggu pasangan bergabung/.test(document.querySelector('.su-lobby h2')?.textContent || 'x') && !!document.querySelector('[data-su="net-siap"]:not([disabled])'), null, { timeout: 8000 });
    await A.click('[data-su="net-siap"]'); await B.waitForSelector('[data-su="net-siap"]:not([disabled])'); await B.click('[data-su="net-siap"]');
    return code;
  };
  const ff = async (ms) => { await A.clock.fastForward(ms); await B.clock.fastForward(ms); };

  /* ===== Race Unik ===== */
  await open('race');
  ok('hub Race tanpa overflow', !(await overflow(A)));
  const code = await lobby();
  const d0 = await ls(A, 'susun_rooms/' + code);
  ok('dokumen room sesuai skema', d0.game === 'susun' && d0.mode === 'race' && d0.v === 1 && d0.phase !== undefined && Number.isInteger(d0.epoch));
  await A.waitForSelector('.su-board', { timeout: 10000 }); await B.waitForSelector('.su-board', { timeout: 10000 });
  const rA = await rack(A), rB = await rack(B);
  ok('rak sama di kedua sisi', rA.join('') === rB.join('') && rA.length === 7, rA.join(''));
  ok('Race: rival box tanpa daftar kata', (await A.locator('.su-rival').count()) === 1);
  ok('Race: tanpa overflow (main)', !(await overflow(A)) && !(await overflow(B)));
  const v = C.subwordsOf(D, rA).filter((w) => w.length >= 4).sort((x, y) => y.length - x.length), key = (await ls(A, 'susun_rooms/' + code)).kataKunci;
  const pool = v.filter((w) => w !== key);
  const [w0, w1, w2] = [pool[0], pool[1], pool[2]];
  await A.waitForTimeout(1100);
  for (const w of [w0, w1, w2]) await typeWord(A, w);
  await typeWord(B, w1);
  await B.waitForFunction(() => /\d/.test(document.querySelector('.su-rival__row:nth-child(3) strong')?.textContent || ''), null, { timeout: 5000 });
  await A.waitForFunction(() => /[1-9] kata/.test(document.querySelector('.su-rival')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  await ff(95000);
  for (const p of [A, B]) await p.waitForFunction(() => /Pembeberan/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 15000 });
  const txtA = await A.locator('.su-result').innerText(), txtB = await B.locator('.su-result').innerText();
  ok('beber: Unik dan Bersama tampil', /Unik/.test(txtA) && /Bersama/.test(txtA) && txtA.toUpperCase().includes(w1.toUpperCase()));
  const chipB = await B.locator('.su-chip--bersama').allInnerTexts();
  ok('beber B: kata bersama = w1', chipB.some((t) => t.startsWith(w1.toUpperCase())), chipB.join(','));
  const scoreOf = async (p) => (await p.locator('.stats .stat strong').allInnerTexts()).map(Number);
  const sA = await scoreOf(A), sB = await scoreOf(B);
  ok('beber: skor konsisten (A=[a,b] B=[b,a])', sA[0] === sB[1] && sA[1] === sB[0] && sA[0] > sA[1], `${sA} | ${sB}`);
  ok('beber: hitungan ulang cocok di tamu', /Hitungan ulang cocok/.test(txtB));
  ok('beber: tamu tanpa tombol lanjut', (await B.locator('[data-su="net-lanjut"]').count()) === 0);
  ok('beber: tanpa overflow', !(await overflow(A)) && !(await overflow(B)));
  for (let r = 1; r <= 3; r++) {
    if (r > 1) { for (const p of [A, B]) await p.waitForFunction((r) => new RegExp('ronde ' + r + ' dari 3').test(document.body.innerText), r, { timeout: 10000 }); await ff(95000); for (const p of [A, B]) await p.waitForFunction((r) => new RegExp('ronde ' + r).test(document.querySelector('.su-result .kicker')?.textContent || ''), r, { timeout: 15000 }); }
    await A.click('[data-su="net-lanjut"]');
    if (r < 3) await A.waitForFunction(() => document.querySelector('.su-board'), null, { timeout: 8000 });
  }
  for (const p of [A, B]) await p.waitForFunction(() => /Race selesai/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 10000 });
  ok('final: A menang, B kalah', /Kamu menang/.test(await A.locator('.su-result h2').innerText()) && /Lawan menang/.test(await B.locator('.su-result h2').innerText()));
  await A.waitForTimeout(900);
  const rec = await keys(A, 'susun_records/'), docs = await Promise.all(rec.map((k) => ls(A, k.slice(7))));
  ok('susun_records: 2 dokumen Race Unik (A dan B)', docs.filter((d) => d.mode === 'Race Unik').length === 2 && docs.every((d) => d.score <= 10000), JSON.stringify(docs.map((d) => [d.name, d.score, d.mode])));
  const wins = await keys(A, 'susun_duel_wins/');
  ok('hanya pemenang mencatat susun_duel_wins', wins.length === 1, String(wins.length));
  const wd = wins.length ? await ls(A, wins[0].slice(7)) : null; ok('susun_duel_wins: wins=1 nama lawan', !!wd && wd.wins === 1 && wd.name === 'Budi', JSON.stringify(wd));
  ok('final tanpa overflow', !(await overflow(A)) && !(await overflow(B)));
  await A.click('[data-su="net-rematch"]');
  await A.waitForSelector('.su-lobby .su-code'); await B.waitForFunction((c) => { const e = document.querySelector('.su-code'); return e && e.textContent.trim() !== c; }, code, { timeout: 10000 });
  ok('rematch: B pindah ke room baru', true);

  /* ===== Co-op ===== */
  for (const p of [A, B]) { await p.click('[data-su="home"]'); await p.waitForSelector('[data-v="bebas"]'); await p.click('[data-exit]'); await p.waitForSelector('.cards'); }
  await open('coop');
  const c2 = await lobby();
  const dc = await ls(A, 'susun_rooms/' + c2); ok('Co-op: skema room', dc.mode === 'coop' && dc.game === 'susun');
  await A.waitForSelector('.su-board', { timeout: 10000 }); await B.waitForSelector('.su-board', { timeout: 10000 });
  const rc = await rack(A); ok('Co-op: rak sama, tanpa petunjuk', rc.join('') === (await rack(B)).join('') && (await A.locator('[data-su="petunjuk"]').count()) === 0);
  const kc = (await ls(A, 'susun_rooms/' + c2)).kataKunci;
  const vc = C.subwordsOf(D, rc).filter((w) => w.length >= 4 && w !== kc).sort((x, y) => y.length - x.length);
  await A.waitForTimeout(1100);
  await typeWord(A, vc[0]);
  await B.waitForFunction((w) => [...document.querySelectorAll('.su-chip--partner')].some((c) => c.textContent.startsWith(w)), vc[0].toUpperCase(), { timeout: 6000 });
  ok('Co-op: kata A tampil di B sebagai pasangan', true);
  await typeWord(B, vc[0]); await B.waitForTimeout(100);
  ok('Co-op: kata yang sama tidak dihitung ulang', /sudah ditemukan/i.test(await B.locator('.su-note[aria-live]').innerText()));
  await typeWord(B, vc[1]);
  await A.waitForFunction((w) => [...document.querySelectorAll('.su-chip--partner')].some((c) => c.textContent.startsWith(w)), vc[1].toUpperCase(), { timeout: 6000 });
  const tA = (await A.locator('.su-playhead .stat strong').first().innerText()), tB = (await B.locator('.su-playhead .stat strong').first().innerText());
  ok('Co-op: skor bersama sama di kedua sisi', tA === tB && Number(tA) > 0, `${tA}|${tB}`);
  await B.click('[data-su="reaksi"][data-v="🔥"]'); await A.waitForSelector('.su-react-float', { timeout: 4000 }); ok('reaksi emoji tampil di pasangan', true);
  ok('Co-op: tombol reaksi >= 44px', await B.evaluate(() => [...document.querySelectorAll('.su-react')].every((e) => { const r = e.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })));
  ok('Co-op: tanpa overflow (main)', !(await overflow(A)) && !(await overflow(B)));
  await ff(125000);
  for (const p of [A, B]) await p.waitForFunction(() => /Co-op selesai/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 15000 });
  const sa = await A.locator('.su-stars').getAttribute('aria-label'), sb = await B.locator('.su-stars').getAttribute('aria-label');
  const gA = await A.locator('.stats .stat strong').first().innerText(), gB = await B.locator('.stats .stat strong').first().innerText();
  ok('Co-op: bintang & skor gabungan sama', sa === sb && gA === gB && gA === tA, `${sa}|${sb} ${gA}|${gB}`);
  await A.waitForTimeout(900);
  const rec2 = await keys(A, 'susun_records/'), docs2 = await Promise.all(rec2.map((k) => ls(A, k.slice(7))));
  const co = docs2.filter((d) => d.mode === 'Co-op Bersama');
  ok('susun_records: 2 dokumen Co-op Bersama', co.length === 2 && co.every((d) => d.score === Number(gA) && d.bintang >= 0 && d.bintang <= 3), JSON.stringify(co.map((d) => [d.name, d.score, d.kata, d.bintang])));
  ok('Co-op: tanpa overflow (hasil)', !(await overflow(A)) && !(await overflow(B)));
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 400));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  console.log(`${log.length} OK, ${fails.length} FAIL`); await b.close(); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log(log.join('\n')); console.log(fails.join('\n')); console.error('CRASH', e.message.slice(0, 600)); process.exit(2); });
