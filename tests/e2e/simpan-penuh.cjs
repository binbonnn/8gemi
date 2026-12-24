/* Papan penuh (7) + hasil di bawah peringkat 7 → tombol Simpan tidak ada; papan 6 → tombol ada. Build Firebase-palsu, port 4181. */
const { chromium } = require('playwright');
const { playTrial } = require('./refleks-helpers.cjs');
const URL = process.env.URL || 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const n of [6, 7]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 740 } }); await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(URL); await p.waitForSelector('.cards');
    await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina'); await p.click('.modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
    const seed = (path, row) => p.evaluate(([path, n, row]) => { for (let i = 0; i < n; i++) localStorage.setItem(`fakefs:${path}/a${i}`, JSON.stringify({ name: 'P' + i, avatar: '🦊', icon: '🦊', ...row })); }, [path, n, row]);
    const open = async (id) => { await p.goto(URL + '#/' + id); await p.reload(); await p.waitForTimeout(350); };
    const full = n === 7;
    const check = async (name) => {
      await p.waitForSelector('[data-again]', { timeout: 8000 }).catch(async (e) => { await p.screenshot({ path: '/tmp/claude-0/-home-claude/701cfc98-4a37-5e13-8a5b-4e37c3e79abd/scratchpad/fail.png' }); throw e; }); await p.waitForTimeout(300);
      const save = await p.locator('.modal [data-save], .modal [data-profile]').count();
      ok(`${name}: papan ${n} → tombol simpan ${full ? 'tidak ada' : 'ada'}`, full ? save === 0 : save === 1, String(save));
    };
    /* kuis: perkalian 10 soal, lawan waktu 0,01 dtk */
    await seed('records_10', { time: 0.01, mistakes: 0 });
    await open('multiply'); await p.click('[data-solo]'); await p.click('[data-pick="10"]');
    await p.waitForFunction(() => /\d+ x \d+/.test(document.querySelector("#question")?.textContent || ""), null, { timeout: 15000 }); await p.waitForTimeout(4500);
    for (let i = 0; i < 10; i++) { const [a, c] = (await p.locator('#question').innerText()).match(/(\d+) x (\d+)/).slice(1).map(Number); await p.keyboard.type(String(a * c)); await p.keyboard.press('Enter'); await p.waitForTimeout(120); }
    await check('Perkalian');
    /* layar akhir bersama: Reaksi 8 soal */
    await seed('category_boards/refleks_n_8/entries', { v: 1, timeMs: 1, score: 0 });
    await open('refleks'); await p.click('[data-lobby="solo"]'); await p.click('[data-rf-n="8"]');
    for (let i = 0; i < 8; i++) { await playTrial(p, { wait: 150, timeout: 30000 }); await p.locator("[data-rf-next]").click(); }
    await check('Reaksi');
    /* Memo 5 ronde: semua waktu habis → 3 nyawa habis, skor 0 */
    await seed('memo_boards/std_snapshot_normal_5/entries', { score: 900, accP: 900, total: 5 });
    await open('memo'); await p.click('[data-lobby="solo"]'); await p.click('[data-mode="snapshot"]'); await p.click('[data-diff="normal"]'); await p.click('[data-rounds="5"]'); await p.click('[data-start="standard"]');
    for (let i = 0; i < 120 && !(await p.locator('[data-again]').count()); i++) { await p.waitForTimeout(800); await p.locator('[data-next]').click({ timeout: 100 }).catch(() => {}); }
    await check('Memo');
    if (full) {
      await p.waitForTimeout(400);
      const prof = await p.evaluate(() => Object.keys(localStorage).filter((k) => /^fakefs:memo_profiles\/[^/]+\/sessions\//.test(k)).length);
      ok('Memo: statistik profil tetap tersimpan walau tombol disembunyikan', prof === 1, String(prof));
    }
    await ctx.close();
  }
  await b.close();
  ok('tanpa galat halaman', !errs.length, errs.join(' | '));
  console.log(log.concat(fails).join('\n')); if (fails.length) process.exit(1); console.log('SEMUA OK');
})();
