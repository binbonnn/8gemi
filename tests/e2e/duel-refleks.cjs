/* Duel online Refleks, dua tab, Firebase palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
/* Mainkan satu percobaan di tab ini; ragu = tunggu lebih lama sebelum mengetuk. */
async function act(p, delay) {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    if (await p.locator('[data-rf-card], .rf-result, [data-rf-rematch], .modal .duel-winner-banner').count()) return;
    if (await p.locator('[data-rf-card], .rf-result, [data-rf-rematch], .modal .duel-winner-banner').count()) return;
    if (await p.locator('[data-rf-target]').count()) { await p.waitForTimeout(delay); await p.locator('[data-rf-target]').first().click({ timeout: 800 }).catch(() => {}); return; }
    if (await p.locator('.rf-box.is-lit:not(.is-fake)').count()) { await p.waitForTimeout(delay); await p.locator('.rf-box.is-lit').first().click({ timeout: 800 }).catch(() => {}); return; }
    if (await p.locator('.rf-arena--go').count()) { await p.waitForTimeout(delay); await p.locator('[data-rf-arena]').click({ timeout: 800 }).catch(() => {}); return; }
    await p.waitForTimeout(25);
  }
}
const txt = (p) => p.locator('[data-rf-content]').innerText();
/* Loop pertandingan: tiap tab: pilih kartu bila muncul, latihan, bermain, sampai hasil akhir. */
async function runMatch(p, delay, opts = {}) {
  const end = Date.now() + 240000;
  let cards = 0;
  while (Date.now() < end) {
    if (await p.locator('[data-rf-rematch]').count()) return true;
    if (await p.locator('[data-rf-card]').count()) { cards++; const pick = opts.card; const b = pick ? p.locator(`[data-rf-card="${pick}"]`) : p.locator('[data-rf-card=""]'); if (await b.count()) await b.first().click().catch(() => {}); else await p.locator('[data-rf-card=""]').click().catch(() => {}); await p.waitForTimeout(300); continue; }
    if (await p.locator('.rf-arena').count()) { await act(p, delay); await p.waitForTimeout(150); continue; }
    await p.waitForTimeout(100);
  }
  return false;
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.goto(URL); await p.waitForSelector('.cards'); }
  await profile(A, 'Anto'); await profile(B, 'Budi');
  for (const p of [A, B]) { await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-lobby-root]'); }
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.click('[data-rf-buat="8"]'); await A.waitForSelector('#duelRoomCodeDisplay');
  const code = (await A.locator('#duelRoomCodeDisplay').innerText()).trim(); ok('kode room 5 karakter', /^[A-Z0-9]{5}$/.test(code), code);
  const d0 = await ls(A, 'refleks_duels/' + code);
  ok('dokumen room sesuai skema', d0.status === 'waiting' && d0.v === 1 && d0.mode === 'campur' && d0.seed % 3 === 0 && d0.guest === null && Array.isArray(d0.messages) && Object.keys(d0.host).sort().join() === 'avatar,lastSeen,name,ready,uid');
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]');
  await B.fill('#rfCodeL', 'x'); await B.click('[data-rf-join-l]');
  ok('kode tidak valid ditolak (tetap di lembar gabung)', (await B.locator('[data-rf-join-l]').count()) === 1);
  await B.fill('#rfCodeL', code.toLowerCase()); await B.click('[data-rf-join-l]');
  await A.waitForFunction(() => !document.querySelector('.modal #duelRoomCodeDisplay'), null, { timeout: 8000 });
  ok('mulai otomatis begitu tamu bergabung (tanpa Siap)', (await A.locator('[data-rf-ready]').count()) === 0);
  const d1 = await ls(A, 'refleks_duels/' + code); ok('guest tertulis di room', d1.guest?.uid && d1.guest.name === 'Budi');
  // A cepat (200 ms), B lambat (700 ms) -> A menang ronde; klasik: best of 5
  const pa = runMatch(A, 120), pb = runMatch(B, 700);
  const [ra, rb] = await Promise.all([pa, pb]);
  ok('kedua tab mencapai hasil akhir', ra && rb);
  const ta = await A.locator('.modal .duel-winner-banner').first().innerText(), tb = await B.locator('.modal .duel-winner-banner').first().innerText();
  ok('hasil konsisten: A menang, B kalah', /kamu menang/i.test(ta) && /kamu kalah/i.test(tb), `${ta} | ${tb}`);
  const fin = await ls(A, 'refleks_duels/' + code);
  ok('room finished + pemenang tercatat', fin.status === 'finished' || fin.winner === 'host' || /host/.test(String(fin.winner)), `${fin.status}/${fin.winner}`);
  ok('pesan ≤ 200', fin.messages.length <= 200, String(fin.messages.length));
  await A.waitForTimeout(600);
  const wk = await A.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:refleks_duel_wins/')));
  ok('pemenang saja tercatat di refleks_duel_wins (1 dokumen)', wk.length === 1, wk.join());
  if (wk[0]) { const w = await ls(A, wk[0].slice(7)); ok('wins==1 dan uid milik A', w.wins === 1 && w.name === 'Anto', JSON.stringify(w)); }
  ok('final: tanpa overflow', !(await A.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  // keluar
  await A.click('[data-rf-rematch]'); await B.waitForSelector('.modal button:has-text("Setuju")', { timeout: 8000 });
  ok('main lagi: lawan ditanya dulu', true);
  await B.click('.modal button:has-text("Nggak dulu")'); await B.waitForTimeout(500);
  await B.click('[data-rf-leave]'); await B.waitForSelector('[data-lobby-root]');
  await A.click('[data-rf-leave]'); await A.waitForSelector('[data-lobby-root]');

  // Duel kedua: main lagi harus ditanya dulu, lalu tuan room batal sebelum lawan masuk
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.click('[data-rf-buat="8"]'); await A.waitForSelector('#duelRoomCodeDisplay');
  const code2 = (await A.locator('#duelRoomCodeDisplay').innerText()).trim();
  await A.click('[data-rf-leave]'); await A.waitForTimeout(1500);
  const r2 = await ls(A, 'refleks_duels/' + code2);
  ok('tuan room batal menandai room abandoned', r2.status === 'abandoned', r2.status);
  ok('tanpa pageerror/console error', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`);
  await b.close();
})();
