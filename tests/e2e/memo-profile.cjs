/* Profil Memo + status harian. Firebase palsu (4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const { answer } = require('./memo-helpers.cjs');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const reg = async (p, name) => { await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name); await p.click('.modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(/googleapis|gstatic|firebase/, (r) => r.abort());
  const errs = [];
  const mk = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); await p.goto(URL); await p.waitForSelector('.cards'); return p; };
  const A = await mk();
  // tamu
  await A.click('a[data-go="memo"]'); await A.waitForSelector('[data-memo-prof]');
  ok('tamu: panel profil memberi tahu mode tamu', /Mode tamu/.test(await A.locator('[data-memo-prof]').innerText()));
  ok('status harian: belum dimainkan', /Belum dimainkan/.test(await A.locator('[data-daily-status]').innerText()));
  await A.click('[data-exit]'); await A.waitForSelector('.cards');
  await reg(A, 'Anto');
  const uid = await A.evaluate(() => sessionStorage.getItem('fakeauth:uid'));
  await A.click('a[data-go="memo"]'); await A.waitForSelector('[data-prof-register]');
  ok('belum ada profil: tombol daftar muncul', true);
  // validasi
  await A.click('[data-prof-register]'); await A.waitForSelector('.modal input');
  await A.fill('.modal input', 'a'); await A.click('.modal [data-i="1"]'); await A.waitForSelector('[data-err]:not([hidden])');
  ok('nama pendek ditolak', /minimal 3/.test(await A.locator('[data-err]').innerText()));
  await A.fill('.modal input', 'Bad😀'); await A.click('.modal [data-i="1"]'); await A.waitForTimeout(300);
  ok('emoji ditolak', /tanpa emoji/.test(await A.locator('[data-err]').innerText()));
  // nama diambil pemain lain
  await A.evaluate(() => localStorage.setItem('fakefs:memo_names/rival', JSON.stringify({ pid: 'orang-lain', owner: 'orang-lain', name: 'Rival' })));
  await A.fill('.modal input', 'Rival'); await A.click('.modal [data-i="1"]'); await A.waitForTimeout(500);
  ok('nama dipakai orang lain ditolak', /sudah dipakai/.test(await A.locator('[data-err]').innerText()));
  ok('tidak ada profil tertulis saat ditolak', (await ls(A, 'memo_profiles/' + uid)) === null);
  // sukses
  await A.fill('.modal input', 'Anto Memo'); await A.click('.modal [data-i="1"]');
  await A.waitForSelector('[data-prof-name]', { timeout: 8000 });
  ok('profil tampil: nama · 0 sesi', /Anto Memo/.test(await A.locator('[data-prof-name]').innerText()) && /0 sesi/.test(await A.locator('[data-memo-prof]').innerText()));
  const prof = await ls(A, 'memo_profiles/' + uid), nm = await ls(A, 'memo_names/anto_memo');
  ok('dokumen profil sesuai skema', prof && prof.v === 1 && prof.name === 'Anto Memo' && prof.nameKey === 'anto_memo' && prof.owner === uid && prof.lastSid === '' && Object.keys(prof).sort().join() === 'ach,createdAt,icon,lastSid,name,nameKey,owner,st,updatedAt,v');
  ok('nama dipesan milik uid', nm && nm.pid === uid && nm.owner === uid);
  ok('12 pencapaian, semua terkunci', (await A.locator('.memo-ach__i').count()) === 12 && (await A.locator('.memo-ach__i.is-on').count()) === 0);
  ok('tombol daftar hilang setelah terdaftar', (await A.locator('[data-prof-register]').count()) === 0);
  await b.close();
  console.log(log.join('\n')); if (errs.length) fails.push('konsol: ' + errs.slice(0, 3).join(' | '));
  if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log(`SEMUA OK (${log.length} cek)`);
})();
