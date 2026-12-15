/* Uji duel dua pemain di satu browser memakai Firebase palsu (build dist-fake, port 4174). */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
const room = (p, coll, code) => p.evaluate(([c, k]) => JSON.parse(localStorage.getItem('fakefs:' + c + '/' + k) || 'null'), [coll, code]);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(/googleapis|gstatic/, (r) => r.abort());
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.goto(URL); await p.waitForSelector('.cards'); }
  await profile(A, 'Anto'); await profile(B, 'Budi');
  ok('profil dua tab terpisah', true);

  /* ===== G1 duel 10 soal */
  await A.click('a[data-go="multiply"]'); await A.waitForSelector('[data-duel-create]:not([disabled])');
  await B.click('a[data-go="multiply"]'); await B.waitForSelector('[data-duel-join]:not([disabled])');
  await A.click('[data-count="10"]'); await A.click('[data-duel-create]'); await A.waitForSelector('.code');
  const code = (await A.locator('.code').innerText()).trim(); ok('kode 5 karakter', /^[A-Z0-9]{5}$/.test(code), code);
  const doc0 = await room(A, 'duels', code); ok('dokumen room sesuai skema', doc0.status === 'waiting' && doc0.count === 10 && doc0.questions.length === 10 && doc0.guest === null);
  await B.click('[data-duel-join]'); await B.waitForSelector('.modal input'); await B.fill('.modal input', 'xx'); await B.click('.modal [data-i="1"]');
  ok('kode tidak valid ditolak', (await B.locator('[data-err]:not([hidden])').count()) === 1);
  await B.fill('.modal input', code.toLowerCase()); await B.click('.modal [data-i="1"]');
  await A.waitForSelector('.countdown', { timeout: 8000 }); await B.waitForSelector('.countdown', { timeout: 8000 });
  ok('hitung mundur duel tidak bisa dilewati', (await A.locator('.countdown[role=button]').count()) === 0);
  await A.keyboard.press('Enter'); await A.waitForTimeout(300);
  ok('Enter tidak melewati hitung mundur duel', (await A.locator('.countdown').count()) === 1);
  await A.waitForSelector('.keypad', { timeout: 9000 }); await B.waitForSelector('.keypad', { timeout: 9000 });
  const qs = doc0.questions;
  async function solve(p, i, wrongFirst) {
    const q = qs[i];
    if (wrongFirst) { await p.click('[data-key="1"]'); await p.click('[data-key="enter"]'); }
    for (const d of String(q.answer)) await p.click(`[data-key="${d}"]`);
    await p.click('[data-key="enter"]'); await p.waitForTimeout(560);
  }
  await A.waitForTimeout(1200);
  ok('progres lawan terlihat', /Budi/.test(await A.locator('[data-opp]').innerText()));
  for (let i = 0; i < 10; i++) await solve(A, i, i === 0);   // A selesai lebih dulu, 1 kesalahan
  await A.waitForSelector('text=Menunggu lawan selesai');
  ok('A menunggu lawan', true);
  for (let i = 0; i < 10; i++) await solve(B, i, false);     // B tanpa salah tapi belakangan
  await A.waitForSelector('.result h2', { timeout: 10000 }); await B.waitForSelector('.result h2', { timeout: 10000 });
  const ta = await A.locator('.result h2').innerText(), tb = await B.locator('.result h2').innerText();
  ok('G1: yang lebih dulu selesai menang (A)', /Kamu menang/.test(ta) && /Anto menang/.test(tb), `${ta} | ${tb}`);
  const fin = await room(A, 'duels', code); ok('status room finished, winner host', fin.status === 'finished' && fin.winner === 'host');
  await A.click('[data-back]'); await A.waitForSelector('[data-start]'); ok('kembali ke menu game', true);

  /* ===== G3 duel 10 soal */
  await B.click('[data-back]'); await B.waitForSelector('[data-duel-join]');
  for (const p of [A, B]) { await p.click('[data-exit]'); await p.waitForSelector('.cards'); await p.click('a[data-go="advmath"]'); await p.waitForSelector('[data-duel-join]:not([disabled])'); }
  await A.click('[data-count="10"]'); await A.click('[data-duel-create]'); await A.waitForSelector('.code');
  const c3 = (await A.locator('.code').innerText()).trim();
  await B.click('[data-duel-join]'); await B.waitForSelector('.modal input'); await B.fill('.modal input', c3); await B.click('.modal [data-i="1"]');
  await A.waitForSelector('.countdown', { timeout: 8000 }); await A.waitForSelector('[data-opt]', { timeout: 9000 }); await B.waitForSelector('[data-opt]', { timeout: 9000 });
  const q3 = (await room(A, 'advmath_duels', c3)).questions;
  for (let i = 0; i < 10; i++) {
    if (i === 0) await B.click('[data-hint="1"]'), await B.keyboard.press('Escape');   // B kena penalti 100 dtk
    await A.click(`[data-opt="${q3[i].correctIndex}"]`);
    await B.click(`[data-opt="${q3[i].correctIndex}"]`);
    await A.waitForTimeout(520); await B.waitForTimeout(520);
  }
  await A.waitForSelector('.result h2', { timeout: 12000 });
  const r3 = await A.locator('.result h2').innerText();
  const f3 = await room(A, 'advmath_duels', c3);
  ok('G3: A menang (B kena penalti hint)', /Kamu menang/.test(r3) && f3.winner === 'host', `${r3} winner=${f3.winner} B.pen=${f3.guest.penaltySec}`);
  ok('G3: penalti hint 100 tercatat di slot', f3.guest.penaltySec === 100 && f3.guest.hints === 1);

  /* ===== Host batalkan room */
  await A.click('[data-back]'); await A.waitForSelector('[data-duel-create]'); await B.click('[data-back]'); await B.waitForSelector('[data-duel-join]');
  await A.click('[data-duel-create]'); await A.waitForSelector('.code'); const c4 = (await A.locator('.code').innerText()).trim();
  await A.click('[data-cancel]'); await A.waitForSelector('.modal'); await A.click('.modal [data-i="1"]'); await A.waitForSelector('.cards');
  await A.waitForTimeout(300);
  ok('host keluar dari lobby menandai abandoned', (await room(A, 'advmath_duels', c4)).status === 'abandoned');
  await B.click('[data-duel-join]'); await B.waitForSelector('.modal input'); await B.fill('.modal input', c4); await B.click('.modal [data-i="1"]');
  await B.waitForSelector('.modal [data-err]:not([hidden])');
  ok('gabung room yang sudah ditutup ditolak', /tidak menerima/.test(await B.locator('.modal [data-err]').innerText()));
  ok('tanpa error konsol', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close(); console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
})().catch(async (e) => { console.log(log.join('\n')); console.log(fails.join('\n')); console.log('CRASH', e.message.split('\n').slice(0, 5).join(' ')); process.exit(2); });
