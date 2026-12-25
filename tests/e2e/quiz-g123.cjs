/* Uji G1–G3 bergaya versi pertama (gelap): solo, hasil, simpan, duel + rematch. Build sederhana Firebase-palsu, port 4181. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const room = (p, coll, code) => p.evaluate(([c, k]) => JSON.parse(localStorage.getItem('fakefs:' + c + '/' + k) || 'null'), [coll, code]);
const wins = (p, coll) => p.evaluate((c) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + c + '/')).map((k) => ({ id: k.split('/')[1], ...JSON.parse(localStorage.getItem(k)) })), coll);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
(async () => {
  const b = await chromium.launch();
  const errs = [];
  /* ======================= SOLO (jam palsu) ======================= */
  {
    const ctx = await b.newContext({ viewport: { width: 375, height: 667 } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const p = await ctx.newPage(); await p.clock.install();
    p.on('pageerror', (e) => errs.push('solo:' + e)); p.on('console', (m) => m.type() === 'error' && errs.push('solo:' + m.text()));
    const open = async (id) => { await p.goto(URL + '#/' + id); await p.reload(); await p.waitForSelector('.qo-page'); };
    const run = async (ms) => { await p.clock.runFor(ms); await p.waitForTimeout(80); };
    await p.goto(URL); await p.waitForSelector('.cards'); await profile(p, 'Rina');

    /* ---- G1 */
    await open('multiply');
    ok('G1 dashboard: judul, tab, CTA', (await p.locator('h1').innerText()).includes('Kuis Perkalian') && (await p.locator('.leaderboard-tab').count()) === 5 && (await p.locator('[data-solo]').count()) === 1 && (await p.locator('[data-duel]').count()) === 1);
    ok('G1 dashboard: tema glass (judul biru sesuai logo)', await p.evaluate(() => { const c = getComputedStyle(document.querySelector('h1')).color.match(/\d+/g).map(Number); return c[2] > 180 && c[0] < 80; }));
    await p.click('.leaderboard-tab[data-count="10"]'); ok('G1 tab 10 aktif', (await p.locator('.leaderboard-tab.is-active').innerText()).includes('10'));
    await p.click('[data-help]'); await p.waitForSelector('.help-list'); await p.click('[data-dismiss] >> nth=-1'); await p.waitForTimeout(100);
    ok('G1 modal bantuan buka-tutup', (await p.locator('.qo-layer .modal').count()) === 0);
    await p.click('[data-solo]'); await p.click('[data-pick="10"]');
    await p.waitForSelector('#countdownOverlay.is-visible'); ok('G1 countdown overlay tampil', true);
    await run(4200);
    ok('G1 layar main: soal, keypad, topbar', /\d+ x \d+/.test(await p.locator('#question').innerText()) && (await p.locator('.keypad-btn').count()) === 12 && (await p.locator('#stopwatch').count()) === 1);
    await p.click('.buttonStart'); ok('G1 jawaban kosong: toast', (await p.locator('.toast-alert').innerText()).includes('masih kosong'));
    await p.click('.buttonKeypad >> nth=0'); await p.click('.buttonStart');
    const wrongVal = await p.locator('.answer-input').inputValue();
    ok('G1 salah: input dikosongkan + wiggle', wrongVal === '' && (await p.locator('.answer-input.wiggle-animation').count()) === 1);
    await p.click('#buttonHint'); await p.waitForSelector('#hintModal .multiplication-cell');
    ok('G1 tombol ? menampilkan tabel perkalian 10x10', (await p.locator('#hintModal .multiplication-cell').count()) === 10 && (await p.locator('#hintModal .multiplication-line').count()) === 100);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    for (let i = 0; i < 10; i++) {
      const t = await p.locator('#question').innerText(); const [a, c] = t.match(/(\d+) x (\d+)/).slice(1).map(Number);
      await p.keyboard.type(String(a * c)); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
    }
    await p.waitForSelector('.end-game-stat'); ok('G1 modal selesai: waktu, salah, insight', (await p.locator('.end-game-stat').count()) === 2 && (await p.locator('.rank-insight').count()) === 1);
    await p.click('[data-save]'); await p.waitForTimeout(500);
    ok('G1 simpan langsung dengan profil (tanpa isi nama lagi)', (await p.locator('#playerName').count()) === 0);
    ok('G1 skor tersimpan', /Tersimpan/.test(await p.locator('[data-save]').innerText()));
    await p.click('[data-dash]'); await p.waitForSelector('[data-solo]'); await p.waitForTimeout(400);
    ok('G1 papan menampilkan skor baru', /Rina/.test(await p.locator('.leaderboard-panel').innerText()));

    /* ---- G2 */
    await open('knowledge');
    ok('G2 dashboard: aturan skor + CTA', (await p.locator('.score-rule').count()) === 8 && (await p.locator('[data-solo]').count()) === 1);
    await p.click('[data-solo]'); await p.waitForSelector('#countdownOverlay.is-visible'); await run(4200);
    ok('G2 layar main: 4 opsi + hint', (await p.locator('.knowledge-option-btn:not([disabled])').count()) === 4 && (await p.locator('#knowledgeHintButton:not([disabled])').count()) === 1);
    await p.click('#knowledgeHintButton'); ok('G2 hint menyembunyikan 2 opsi', (await p.locator('.knowledge-option-btn[disabled]').count()) === 2);
    let gotCorrect = false;
    for (let i = 0; i < 4 && !gotCorrect; i++) { const o = p.locator('.knowledge-option-btn:not([disabled]):not(.is-wrong)').first(); if (!(await o.count())) break; await o.click(); await p.waitForTimeout(80); gotCorrect = (await p.locator('.knowledge-option-btn.is-correct').count()) > 0; }
    ok('G2 menemukan jawaban benar -> chip poin', gotCorrect && (await p.locator('#knowledgeGainChip.is-visible').count()) === 1, await p.locator('#knowledgeGainChip').innerText());
    await run(62000);
    await p.waitForSelector('.end-game-stat'); ok("G2 waktu habis -> modal Time's up", (await p.locator('.modal-title').innerText()).includes("Time's up") && (await p.locator('.end-game-stat').count()) === 4);
    await p.click('[data-dash]'); await p.waitForSelector('[data-solo]');

    /* ---- G3 */
    await open('advmath');
    ok('G3 dashboard: aturan penalti', (await p.locator('.score-rule').count()) === 6);
    await p.click('[data-solo]'); await p.click('[data-pick="10"]'); await p.waitForSelector('#countdownOverlay.is-visible'); await run(4200);
    ok('G3 layar main: 4 opsi + 3 hint', (await p.locator('.advmath-option-btn:not([disabled])').count()) === 4 && (await p.locator('.advmath-hint-btn').count()) === 3);
    await p.click('.advmath-hint-btn[data-level="1"]'); await p.waitForSelector('.advmath-hint-modal');
    ok('G3 hint 1: modal clue + penalti +100', (await p.locator('.advmath-hint-clue').count()) === 1 && /\+100/.test(await p.locator('#advmathPenaltyChip').innerText()));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    await p.locator('.advmath-option-btn').nth(0).click(); await p.waitForTimeout(100);
    ok('G3 jawaban salah/benar memberi status', (await p.locator('.advmath-option-btn.is-wrong, .advmath-option-btn.is-correct').count()) >= 1);
    for (let i = 0; i < 40; i++) {
      if (await p.locator('.end-game-stat').count()) break;
      if (await p.locator('#advmathBurnBanner:visible').count()) { await p.click('[data-next]'); await p.waitForTimeout(100); continue; }
      const o = p.locator('.advmath-option-btn:not([disabled]):not(.is-wrong)').first();
      if (await o.count()) { await o.click({ timeout: 2000 }).catch(() => {}); }
      await run(600);
    }
    await p.waitForSelector('.end-game-stat', { timeout: 5000 }); ok('G3 modal selesai: 6 statistik', (await p.locator('.end-game-stat').count()) === 6);
    await ctx.close();
  }

  /* ======================= DUEL (jam nyata) ======================= */
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const A = await ctx.newPage(), B = await ctx.newPage();
    for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.goto(URL); await p.waitForSelector('.cards'); }
    await profile(A, 'Anto'); await profile(B, 'Budi');
    async function lobby(game, coll, count) {
      await A.goto(URL + '#/' + game); await B.goto(URL + '#/' + game);
      await A.waitForSelector('[data-duel]'); await B.waitForSelector('[data-duel]');
      await A.click('[data-duel]'); await A.click('[data-duel-create]');
      if (count) await A.click(`.qo-layer [data-count="${count}"]`);
      await A.waitForSelector('#duelRoomCodeDisplay'); const code = (await A.locator('#duelRoomCodeDisplay').innerText()).trim();
      await B.click('[data-duel]'); await B.click('[data-duel-join]'); await B.fill('#duelJoinCode', code.toLowerCase()); await B.click('[data-go]');
      await A.waitForSelector('#countdownOverlay', { timeout: 8000 }); await B.waitForSelector('#countdownOverlay', { timeout: 8000 });
      return code;
    }
    /* ---- G1 duel + rematch */
    const code = await lobby('multiply', 'duels', 10);
    ok('G1 duel: kode room valid', /^[A-Z0-9]{4,6}$/.test(code), code);
    await A.waitForSelector('.keypad-btn:not([disabled])', { timeout: 9000 }); await B.waitForSelector('.keypad-btn:not([disabled])', { timeout: 9000 });
    await A.waitForFunction(() => document.querySelector('#question')?.textContent.includes('x'), null, { timeout: 5000 });
    await A.waitForTimeout(1500);
    ok('G1 duel: bilah lawan tampil', (await A.locator('[data-opp-bar]:visible').count()) === 1 && /Budi/.test(await A.locator('[data-opp-name]').innerText()));
    const qs = (await room(A, 'duels', code)).questions;
    const solve = async (p, n) => { for (let i = 0; i < n; i++) { for (const d of String(qs[i].answer)) await p.click(`.buttonKeypad[data-digit="${d}"]`); await p.click('.buttonStart'); await p.waitForTimeout(80); } };
    await solve(A, 10); await solve(B, 10);
    try { await A.waitForSelector('.duel-winner-banner', { timeout: 12000 }); await B.waitForSelector('.duel-winner-banner', { timeout: 12000 }); }
    catch (e) { const d = await room(A, 'duels', code); console.log('DEBUG ERRS', errs.join(' | '), 'DEBUG', JSON.stringify({ st: d.status, h: d.host, g: d.guest }), '\nA:', (await A.locator('body').innerText()).slice(0, 300), '\nB:', (await B.locator('body').innerText()).slice(0, 300)); throw e; }
    const ta = await A.locator('.duel-winner-banner').innerText(), tb = await B.locator('.duel-winner-banner').innerText();
    ok('G1 duel: A (selesai lebih dulu) menang', /kamu menang/.test(ta) && /Anto Menang/i.test(tb), `${ta} | ${tb}`);
    ok('G1 duel: status finished', (await room(A, 'duels', code)).status === 'finished');
    await A.waitForTimeout(600);
    const w1 = await wins(A, 'multiply_duel_wins');
    ok('G1 duel: hanya pemenang tercatat di papan duel', w1.length === 1 && w1[0].name === 'Anto' && w1[0].wins === 1 && (await wins(B, 'multiply_duel_wins')).length === 1, JSON.stringify(w1));
    await A.click('[data-rematch]'); await B.waitForSelector('[data-yes]', { timeout: 8000 });
    ok('rematch: lawan menerima ajakan', /Diajak main lagi/.test(await B.locator('.modal-title').innerText()));
    await B.click('[data-yes]');
    await A.waitForSelector('#countdownOverlay', { timeout: 10000 }); await B.waitForSelector('#countdownOverlay', { timeout: 10000 });
    await A.waitForSelector('.keypad-btn:not([disabled])', { timeout: 10000 }); await B.waitForSelector('.keypad-btn:not([disabled])', { timeout: 10000 });
    const d2 = await room(A, 'duels', code);
    ok('rematch: duel baru berjalan di room yang sama', d2.status === 'playing' && d2.rematch === null && d2.host.finishedAt === null);
    await A.click('[data-back]'); await A.waitForSelector('[data-yes]'); await A.click('[data-yes]'); await A.waitForSelector('[data-solo]');
    ok('keluar lewat ← memberi konfirmasi lalu ke dashboard', true);
    await B.waitForSelector('[data-opp-banner], .toast-alert, [data-solo]', { timeout: 8000 });

    /* ---- G2 duel: A menjawab satu soal benar, B diam; tunggu waktu habis */
    const c2 = await lobby('knowledge', 'knowledge_duels');
    await A.waitForSelector('.knowledge-option-btn:not([disabled])', { timeout: 9000 });
    for (let i = 0; i < 4; i++) { const o = A.locator('.knowledge-option-btn:not([disabled]):not(.is-wrong)').first(); await o.click().catch(() => {}); await A.waitForTimeout(80); if (await A.locator('.knowledge-option-btn.is-correct').count()) break; }
    await A.waitForSelector('.duel-winner-banner', { timeout: 90000 }); await A.waitForTimeout(800);
    const w2 = await wins(A, 'knowledge_duel_wins');
    const juara = (await room(A, 'knowledge_duels', c2)).winner === 'host' ? 'Anto' : 'Budi';
    ok('G2 duel: pemenang tercatat', w2.length === 1 && w2[0].name === juara && w2[0].wins === 1, juara + ' ' + JSON.stringify(w2));
    await A.click('[data-dash]'); await B.click('[data-dash]'); await A.waitForSelector('[data-solo]'); await B.waitForSelector('[data-solo]');

    /* ---- G3 duel (dokumen nama yang sama milik uid lain sudah ada) */
    await A.evaluate(() => localStorage.setItem('fakefs:advmath_duel_wins/anto', JSON.stringify({ name: 'Anto', avatar: '🦊', wins: 4, updatedAt: 1, uid: 'orang-lain' })));
    const c3 = await lobby('advmath', 'advmath_duels', 10);
    await A.waitForSelector('.advmath-option-btn:not([disabled])', { timeout: 9000 }); await B.waitForSelector('.advmath-option-btn:not([disabled])', { timeout: 9000 });
    const q3 = (await room(A, 'advmath_duels', c3)).questions;
    for (let i = 0; i < 10; i++) {
      if (i === 0) { await B.click('.advmath-hint-btn[data-level="1"]'); await B.keyboard.press('Escape'); }
      await A.locator('.advmath-option-btn').nth(q3[i].correctIndex).click(); await B.locator('.advmath-option-btn').nth(q3[i].correctIndex).click();
      await A.waitForTimeout(560); await B.waitForTimeout(560);
    }
    await A.waitForSelector('.duel-winner-banner', { timeout: 12000 });
    const f3 = await room(A, 'advmath_duels', c3);
    ok('G3 duel: A menang (B kena penalti hint)', /kamu menang/.test(await A.locator('.duel-winner-banner').innerText()) && f3.winner === 'host' && f3.guest.penaltySec === 100, `winner=${f3.winner} pen=${f3.guest.penaltySec}`);
    await A.waitForTimeout(800);
    const w3 = await wins(A, 'advmath_duel_wins'), lama = w3.find((x) => x.id === 'anto'), baru = w3.find((x) => x.id !== 'anto');
    ok('G3 duel: dokumen orang lain utuh, pemenang dapat dokumen sendiri', w3.length === 2 && lama.wins === 4 && lama.uid === 'orang-lain' && baru.name === 'Anto' && baru.wins === 1, JSON.stringify(w3));
    await A.click('[data-dash]'); await B.click('[data-dash]'); await A.waitForSelector('[data-solo]'); await B.waitForSelector('[data-solo]');
    await A.goto(URL); await A.waitForSelector('.hub-champs'); await A.waitForTimeout(1200);
    ok('lobi utama: Juara Duel memuat pemenang', /Anto/.test(await A.locator('.hub-champs').innerText()));
    await A.goto(URL + '#/advmath'); await A.waitForSelector('[data-duel]'); await B.goto(URL + '#/advmath'); await B.waitForSelector('[data-duel]');

    /* ---- Host batal sebelum lawan masuk */
    await A.click('[data-duel]'); await A.click('[data-duel-create]'); await A.click('.qo-layer [data-count="10"]'); await A.waitForSelector('#duelRoomCodeDisplay');
    const c4 = (await A.locator('#duelRoomCodeDisplay').innerText()).trim();
    await A.click('[data-cancel]'); await A.waitForSelector('.modal [data-yes]'); await A.click('.modal [data-yes]'); await A.waitForTimeout(500);
    ok('host batal -> room abandoned', (await room(A, 'advmath_duels', c4)).status === 'abandoned');
    await B.click('[data-duel]'); await B.click('[data-duel-join]'); await B.fill('#duelJoinCode', c4); await B.click('[data-go]');
    await B.waitForSelector('[data-err]:not([hidden])'); ok('gabung room tertutup ditolak', /tidak menerima/.test(await B.locator('[data-err]').innerText()));
    await ctx.close();
  }
  await b.close();
  ok('tanpa galat konsol/halaman', errs.length === 0, errs.slice(0, 4).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('semua lulus');
})().catch((e) => { console.log(log.join('\n')); console.log('GALAT SKRIP', e); process.exit(1); });
