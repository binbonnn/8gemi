/* Duel online Tebak Kata (Sandi + Co-op), dua tab, Firebase palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const keys = (p, pre) => p.evaluate((pre) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + pre)), pre);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const word = async (p, code, type, pick) => { // baca kata dari dokumen room palsu (hanya untuk tes)
  const d = await ls(p, 'kata_rooms/' + code); const ms = (d.messages || []).filter((m) => m.type === type); return pick(ms.map((m) => m.data));
};
const typeWord = async (p, w) => { await p.keyboard.type(w); await p.keyboard.press('Enter'); };
const WRONG = ['abadi', 'abaka', 'abang', 'abdul', 'abjad', 'abses'];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ':' + e)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ':' + m.text())); await p.goto(URL); await p.waitForSelector('.cards'); }
  await profile(A, 'Anto'); await profile(B, 'Budi');
  const open = async (mode) => { for (const p of [A, B]) { await p.click('[data-ka="home"]').catch(() => {}); if (!(await p.locator(`[data-ka="${mode}"]`).count())) { await p.click('a[data-go="kata"]'); } await p.waitForSelector(`[data-ka="${mode}"]`); await p.click(`[data-ka="${mode}"]`); await p.waitForSelector('[data-ka="buat-room"]'); } };
  const lobby = async () => {
    await A.click('[data-ka="buat-room"]'); await A.waitForSelector('.ka-code');
    const code = (await A.locator('.ka-code').innerText()).trim(); ok('kode room 5 karakter', /^[A-Z0-9]{5}$/.test(code), code);
    await B.fill('#kaKode', 'x'); await B.click('[data-ka="gabung-room"]');
    ok('kode tidak valid ditolak', (await B.locator('[data-ka="gabung-room"]').count()) === 1);
    await B.fill('#kaKode', code.toLowerCase()); await B.click('[data-ka="gabung-room"]');
    await A.waitForFunction(() => /bergabung|siap/i.test(document.querySelector('.ka-lobby h2')?.textContent || '') && !/Menunggu pasangan bergabung/.test(document.querySelector('.ka-lobby h2').textContent), null, { timeout: 8000 });
    await A.click('[data-ka="siap"]'); await B.waitForSelector('[data-ka="siap"]:not([disabled])'); await B.click('[data-ka="siap"]');
    return code;
  };

  /* ===== Balapan Sandi ===== */
  await A.click('a[data-go="kata"]'); await B.click('a[data-go="kata"]');
  for (const p of [A, B]) { await p.waitForSelector('[data-ka="sandi"]'); await p.click('[data-ka="sandi"]'); await p.waitForSelector('[data-ka="buat-room"]'); }
  const code = await lobby();
  const d0 = await ls(A, 'kata_rooms/' + code);
  ok('dokumen room sesuai skema', d0.game === 'kata' && d0.mode === 'sandi' && d0.v === 1 && Number.isInteger(d0.epoch) && d0.guest !== undefined);
  await A.waitForSelector('.ka-board--main', { timeout: 8000 }); await B.waitForSelector('.ka-board--main', { timeout: 8000 });
  ok('Sandi: papan lawan kecil tanpa overflow', (await A.locator('.ka-opponent .ka-board--small').count()) === 1 && !(await overflow(A)) && !(await overflow(B)));
  let finalA = '';
  for (let r = 1; r <= 3; r++) {
    await A.waitForSelector('.ka-board--main'); await B.waitForSelector('.ka-board--main');
    await A.waitForFunction((r) => new RegExp('ronde ' + r + ' dari 3').test(document.body.innerText), r, { timeout: 8000 });
    await B.waitForFunction((r) => new RegExp('ronde ' + r + ' dari 3').test(document.body.innerText), r, { timeout: 8000 });
    const ans = await word(A, code, 'kata', (l) => l.find((x) => x.ronde === r).kata);
    if (r === 1) { await typeWord(B, 'zzzzz'); await B.waitForTimeout(200); ok('kata tidak valid tidak memakai percobaan', (await B.locator('.ka-board--main .ka-tile.is-A').count()) === 0); for (let i = 0; i < 5; i++) await B.keyboard.press('Backspace'); }
    await typeWord(A, ans);
    await B.waitForFunction(() => document.querySelectorAll('.ka-opponent .ka-tile.is-H').length >= 5, null, { timeout: 6000 });
    ok(`ronde ${r}: B melihat status A (tanpa huruf)`, (await B.locator('.ka-opponent .ka-tile__letter').allInnerTexts()).every((t) => t === ''));
    for (const w of WRONG.filter((x) => x !== ans)) { await typeWord(B, w); await B.waitForTimeout(80); }
    await A.waitForFunction(() => /Ronde \d|Hasil akhir/.test(document.querySelector('.ka-result .kicker')?.textContent || ''), null, { timeout: 10000 });
    await B.waitForFunction(() => /Ronde \d|Hasil akhir/.test(document.querySelector('.ka-result .kicker')?.textContent || ''), null, { timeout: 10000 });
    if (r < 3) { ok(`ronde ${r}: kata belum dibuka`, !/[A-Z]{5}/.test(await A.locator('.ka-answer').innerText().catch(() => ''))); await A.click('[data-ka="lanjut-ronde"]'); }
    else finalA = await A.locator('.ka-result h2').innerText();
  }
  const tb = await B.locator('.ka-result h2').innerText();
  ok('hasil akhir konsisten: A menang, B kalah', /Kamu menang/.test(finalA) && /Kamu kalah/.test(tb), `${finalA} | ${tb}`);
  ok('kata terakhir dibuka di kedua sisi', /^[A-Z]{5}$/.test((await A.locator('.ka-answer').innerText()).trim()) && (await A.locator('.ka-answer').innerText()) === (await B.locator('.ka-answer').innerText()));
  await A.waitForTimeout(800);
  const wins = await keys(A, 'kata_duel_wins/');
  ok('hanya pemenang mencatat kata_duel_wins', wins.length === 1 && (await keys(B, 'kata_duel_wins/')).length === 1, String(wins.length));
  const w = await ls(A, wins[0].slice(7)); ok('kata_duel_wins: wins=1, nama lawan', w.wins === 1 && w.name === 'Budi', JSON.stringify(w));
  ok('hasil Sandi tanpa overflow', !(await overflow(A)) && !(await overflow(B)));
  // rematch
  await A.click('[data-ka="rematch"]');
  await A.waitForSelector('.ka-lobby .ka-code'); await B.waitForFunction((c) => { const e = document.querySelector('.ka-code'); return e && e.textContent.trim() !== c; }, code, { timeout: 10000 });
  ok('rematch: B pindah ke room baru', true);

  /* ===== Co-op ===== */
  await A.click('[data-ka="home"]'); await B.click('[data-ka="home"]');
  for (const p of [A, B]) { await p.waitForSelector('[data-ka="coop"]'); await p.click('[data-ka="coop"]'); await p.waitForSelector('[data-ka="buat-room"]'); }
  const c2 = await lobby();
  await A.waitForFunction(() => /Giliranmu/.test(document.body.innerText), null, { timeout: 8000 });
  await B.waitForFunction(() => /Giliran pasangan/.test(document.body.innerText), null, { timeout: 8000 });
  ok('Co-op: A giliran pertama, B menonton', true);
  await A.keyboard.type('ab'); await B.waitForFunction(() => /AB/.test(document.querySelector('[data-ka-opponent-typed]')?.textContent || ''), null, { timeout: 5000 });
  ok('pratinjau ketikan sampai ke pasangan', true);
  await A.keyboard.press('Backspace'); await A.keyboard.press('Backspace');
  await B.fill('#kaUsul', 'abadi'); await B.click('[data-ka="usul"]');
  await A.waitForSelector('[data-ka="terima"]', { timeout: 5000 }); ok('usul tiba di pemegang giliran', true);
  await A.click('[data-ka="terima"]'); await A.waitForTimeout(150);
  ok('usul diterima mengisi input', /ABADI/.test(await A.locator('.ka-entry__word').innerText()));
  await B.click('[data-ka="reaksi"][data-v="🚀"]'); await A.waitForSelector('.ka-float-emoji', { timeout: 4000 }); ok('reaksi emoji tampil di pasangan', true);
  const ans0 = await word(A, c2, 'giliran', (l) => l.find((x) => x.index === 0).kata);
  const guess = ans0 === 'abadi' ? 'abaka' : 'abadi';
  await A.keyboard.press('Backspace'); await A.keyboard.press('Backspace'); await A.keyboard.press('Backspace'); await A.keyboard.press('Backspace'); await A.keyboard.press('Backspace');
  await typeWord(A, guess);
  await B.waitForFunction(() => /Giliranmu/.test(document.body.innerText), null, { timeout: 6000 });
  ok('tebakan salah langsung mengoper giliran (tanpa tunggu 45 dtk)', true);
  await typeWord(B, ans0);
  for (let k = 1; k < 3; k++) {
    await Promise.all([A, B].map((p) => p.waitForFunction((k) => new RegExp('kata ' + (k + 1) + ' dari 3').test(document.body.innerText), k, { timeout: 8000 })));
    const a = await word(A, c2, 'giliran', (l) => l.filter((x) => x.index === k).pop().kata);
    const turn = await word(A, c2, 'giliran', (l) => l.filter((x) => x.index === k).pop().giliran);
    await typeWord(turn === 'host' ? A : B, a);
  }
  await A.waitForSelector('.ka-result', { timeout: 10000 }); await B.waitForSelector('.ka-result', { timeout: 10000 });
  const sa = await A.locator('.ka-result h2').innerText(), sb = await B.locator('.ka-result h2').innerText();
  ok('Co-op: bintang sama di kedua sisi', sa === sb && /★/.test(sa), sa + ' | ' + sb);
  ok('Co-op: tanpa overflow', !(await overflow(A)) && !(await overflow(B)));
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 400));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  console.log(`${log.length} OK, ${fails.length} FAIL`); await b.close(); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log(log.join('\n')); console.log(fails.join('\n')); console.error('CRASH', e.message); process.exit(2); });
