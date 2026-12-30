/* Duel online Memo, dua tab, Firebase palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const { answer } = require('./memo-helpers.cjs');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
async function playAll(p, rs, wrongAt) {
  for (let i = 0; i < rs.length; i++) {
    await p.waitForSelector('.memo-stage.is-recall, [data-mini]', { timeout: 40000 });
    if (rs[i].mini && (await p.locator('[data-mini]').count())) { await p.click(`[data-mini="${rs[i].mini.answer}"]`); await p.waitForSelector('.memo-stage.is-recall', { timeout: 15000 }); }
    await answer(p, rs[i], wrongAt.includes(i));
    await p.waitForSelector('.memo-stage.is-feedback', { timeout: 5000 });
    await p.click('[data-next]');
  }
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(/googleapis|gstatic/, (r) => r.abort());
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.goto(URL); await p.waitForSelector('.cards'); }
  await profile(A, 'Anto'); await profile(B, 'Budi');
  const uidA = await A.evaluate(() => sessionStorage.getItem('fakeauth:uid')), uidB = await B.evaluate(() => sessionStorage.getItem('fakeauth:uid'));
  for (const p of [A, B]) { await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-lobby-root]'); }
  await A.click('[data-mode="sequence"]'); await A.click('[data-diff="easy"]'); await A.waitForSelector('[data-lobby-root]');
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.click('[data-duel-create]'); await A.waitForSelector('#duelRoomCodeDisplay');
  const code = (await A.locator('#duelRoomCodeDisplay').innerText()).trim(); ok('kode room 5 karakter', /^[A-Z0-9]{5}$/.test(code), code);
  const d0 = await ls(A, 'memo_duels/' + code);
  ok('dokumen room sesuai skema', d0.status === 'waiting' && d0.count === 10 && d0.questions.length === 10 && d0.guest === null && Object.keys(d0.host).sort().join() === 'avatar,bestCombo,correct,finishedAt,lastSeen,mistakes,name,progress,score,uid');
  ok('ronde dari pengaturan tuan room', d0.questions.every((r) => r.mode === 'sequence' && r.diff === 'easy'));
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#mmKode', 'x'); await B.click('[data-duel-join]');
  ok('kode tidak valid ditolak', /Kode room harus/.test(await B.locator('body').innerText()));
  await B.fill('#mmKode', code.toLowerCase()); await B.click('[data-duel-join]');
  await A.waitForSelector('.countdown', { timeout: 8000 }); await B.waitForSelector('.countdown', { timeout: 8000 });
  ok('hitung mundur duel tidak bisa dilewati', (await A.locator('.countdown[role=button]').count()) === 0);
  await A.waitForSelector('.memo-stage', { timeout: 10000 }); await B.waitForSelector('.memo-stage', { timeout: 10000 });
  ok('duel: tanpa nyawa & tanpa tombol petunjuk', (await A.locator('[data-lives]').count()) === 0 && (await A.locator('[data-hint]').count()) === 0);
  const rs = d0.questions;
  const pa = playAll(A, rs, []), pb = playAll(B, rs, [0, 1]);
  await A.waitForTimeout(2500);
  ok('progres lawan terlihat saat bermain', /Budi/.test(await A.locator('[data-opp]').innerText()), await A.locator('[data-opp]').innerText());
  await Promise.all([pa, pb]);
  await A.waitForSelector('.modal .duel-winner-banner', { timeout: 20000 }); await B.waitForSelector('.modal .duel-winner-banner', { timeout: 20000 });
  const ta = await A.locator('.modal .duel-winner-banner').innerText(), tb = await B.locator('.modal .duel-winner-banner').innerText();
  ok('A menang, B melihat A menang', /Kamu menang/i.test(ta) && /Kamu kalah/i.test(tb), `${ta} | ${tb}`);
  const fin = await ls(A, 'memo_duels/' + code);
  ok('room finished, winner host', fin.status === 'finished' && fin.winner === 'host');
  ok('slot: skor bulat, A > B, B salah 2', Number.isInteger(fin.host.score) && fin.host.score > fin.guest.score && fin.guest.mistakes === 2 && fin.host.mistakes === 0 && fin.host.progress === 10, JSON.stringify([fin.host.score, fin.guest.score]));
  await A.waitForFunction(() => /tersimpan/i.test(document.querySelector('[data-save]')?.textContent || ''), null, { timeout: 8000 });
  await B.waitForFunction(() => /tersimpan/i.test(document.querySelector('[data-save]')?.textContent || ''), null, { timeout: 8000 });
  const pA = await ls(A, 'memo_profiles/' + uidA), pB = await ls(A, 'memo_profiles/' + uidB);
  ok('profil A: duels=1, duelWins=1, ach duelwin', pA.st.duels === 1 && pA.st.duelWins === 1 && !!pA.ach.duelwin, JSON.stringify(pA.st).slice(0, 100));
  ok('profil B: duels=1, duelWins=0, tanpa duelwin', pB.st.duels === 1 && pB.st.duelWins === 0 && !pB.ach.duelwin);
  ok('A melihat pencapaian Pemenang Duel', /Pemenang Duel/.test(await A.locator('.modal').innerText()));
  /* main lagi: ditolak, lalu diterima */
  await A.click('.modal [data-ulang]'); await B.waitForSelector('.modal button:has-text("Nggak dulu")'); await B.click('.modal button:has-text("Nggak dulu")');
  await A.waitForSelector('.modal .duel-winner-banner', { timeout: 8000 }); ok('ajakan ditolak -> kembali ke hasil', true);
  await B.click('.modal [data-ulang]'); await A.waitForSelector('.modal button:has-text("Setuju")'); await A.click('.modal button:has-text("Setuju")');
  await A.waitForSelector('.memo-stage', { timeout: 20000 }); await B.waitForSelector('.memo-stage', { timeout: 20000 });
  const d9 = await ls(A, 'memo_duels/' + code); ok('main lagi Memo: ronde baru di room yang sama', d9.status === 'playing' && d9.rematch === null && d9.host.score === 0);
  await Promise.all([playAll(A, d9.questions, []), playAll(B, d9.questions, [0])]);
  await A.waitForSelector('.modal .duel-winner-banner', { timeout: 20000 }); await B.waitForSelector('.modal .duel-winner-banner', { timeout: 20000 });
  ok('main lagi Memo: hasil kedua tampil', true);
  await A.click('[data-back]'); await A.waitForSelector('[data-lobby-root]'); await B.click('[data-back]'); await B.waitForSelector('[data-lobby-root]');
  ok('kembali ke menu Memo', true);

  /* batal oleh tuan room */
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.click('[data-duel-create]'); await A.waitForSelector('#duelRoomCodeDisplay'); const c2 = (await A.locator('#duelRoomCodeDisplay').innerText()).trim();
  await A.click('[data-cancel]'); await A.waitForSelector('[data-lobby-root]'); await A.waitForTimeout(300);
  ok('host keluar dari lobby menandai abandoned', (await ls(A, 'memo_duels/' + c2)).status === 'abandoned');
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#mmKode', c2); await B.click('[data-duel-join]');
  await B.waitForFunction(() => /tidak menerima/.test(document.body.innerText), null, { timeout: 5000 });
  ok('gabung room yang sudah ditutup ditolak', true);
  ok('tanpa error konsol', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close(); console.log(log.join('\n')); console.log(fails.length ? '\nGAGAL:\n' + fails.join('\n') : '\nSEMUA OK (' + log.length + ' cek)'); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log(log.join('\n')); console.log(fails.join('\n')); console.log('CRASH', e.message.split('\n').slice(0, 5).join(' ')); process.exit(2); });
