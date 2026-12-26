// Akun: username unik, password, cooldown ganti nama, ganti akun, klaim profil lama. Firebase palsu (port 4181).
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
let gagal = 0;
const ok = (n, c, x = '') => { if (!c) gagal++; console.log(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`); };
const get = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const errText = async (p) => (await p.locator('.modal [data-err]:not([hidden])').innerText({ timeout: 5000 }));
const open = async (p) => { await p.click('[data-profile].chip'); await p.waitForSelector('.modal input[name="name"]'); };
const simpan = (p) => p.click('.modal [data-i="1"]');
const closeModal = async (p) => { await p.click('.modal [data-i="0"]'); await p.waitForTimeout(400); };
const chip = (p, n) => p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), n, { timeout: 8000 });
async function daftar(p, name, pw, pw2 = pw) {
  await p.fill('.modal input[name="name"]', name); await p.fill('.modal input[name="password"]', pw); await p.fill('.modal input[name="password2"]', pw2); await simpan(p);
}
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 375, height: 700 } });
  await ctx.route(/firebase|gstatic|googleapis/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector('[data-profile].chip');

  await open(p);
  await daftar(p, 'bin tang', 'rahasia1'); ok('spasi ditolak', /huruf dan angka/.test(await errText(p)));
  await daftar(p, 'ab', 'rahasia1'); ok('2 karakter ditolak', /3–16/.test(await errText(p)));
  ok('maxlength 16', (await p.getAttribute('.modal input[name="name"]', 'maxlength')) === '16');
  await daftar(p, 'Bintang', '123'); ok('password pendek ditolak', /Password 6/.test(await errText(p)));
  await daftar(p, 'Bintang', 'rahasia1', 'rahasia2'); ok('ulangan beda ditolak', /tidak sama/.test(await errText(p)));
  await daftar(p, 'Bintang', 'rahasia1'); await chip(p, 'Bintang');
  const n1 = await get(p, 'usernames/bintang');
  ok('nama dipesan huruf kecil + akun', !!n1 && (await get(p, 'accounts/' + n1.uid)).username === 'Bintang');
  ok('password tidak ada di Firestore', !(await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:') && k !== 'fakefs:__auth').some((k) => localStorage.getItem(k).includes('rahasia1')))));

  await open(p); ok('pertama kali boleh ganti', !(await p.getAttribute('.modal input[name="name"]', 'readonly')));
  await p.click('.modal [data-switch]'); await p.waitForSelector('.modal input[name="password"]');
  await closeModal(p); ok('Batal ganti akun: tetap masuk', /Bintang/.test(await p.locator('.chip').first().innerText()));
  await p.reload(); await chip(p, 'Bintang'); await open(p); ok('setelah muat ulang masih akun yang sama', (await p.locator('.modal [data-switch]').count()) === 1);
  await p.click('.modal [data-switch]'); await p.waitForSelector('.modal input[name="password"]'); await p.click('.modal [data-mode="create"]');
  await daftar(p, 'BINTANG', 'rahasia1'); ok('kembar beda huruf besar ditolak', /sudah dipakai/.test(await errText(p)));
  await daftar(p, 'Teman1', 'rahasia2'); await chip(p, 'Teman1');
  ok('dua username dalam satu perangkat', !!(await get(p, 'usernames/teman1')) && (await get(p, 'usernames/teman1')).uid !== n1.uid);

  await open(p); await p.click('.modal [data-switch]'); await p.waitForSelector('.modal input[name="password"]'); await p.click('.modal [data-mode="login"]');
  ok('mode Masuk menyembunyikan ulangi password & avatar', !(await p.isVisible('.modal input[name="password2"]')) && !(await p.isVisible('.modal .avatars')));
  await p.fill('.modal input[name="name"]', 'bintang'); await p.fill('.modal input[name="password"]', 'salah99'); await simpan(p);
  ok('password salah ditolak', /salah/.test(await errText(p)));
  await p.fill('.modal input[name="password"]', 'rahasia1'); await simpan(p); await chip(p, 'Bintang');
  ok('masuk tidak peka huruf besar', true);
  await p.reload(); await chip(p, 'Bintang'); ok('tetap masuk setelah muat ulang', true);

  // Papan lama (nama lama) harus ikut nama & avatar baru.
  await p.evaluate((uid) => {
    localStorage.setItem('fakefs:knowledge_records/x1', JSON.stringify({ name: 'Bintang', avatar: '🦊', uid, score: 9, correct: 9, hints: 0, burned: 0 }));
    localStorage.setItem('fakefs:kata_duel_wins/bintang', JSON.stringify({ name: 'Bintang', avatar: '🦊', uid, wins: 3, updatedAt: 1 }));
  }, n1.uid);
  await open(p); await p.fill('.modal input[name="name"]', 'Bintang2'); await p.click('.modal [data-av="🐼"]'); await simpan(p); await chip(p, 'Bintang2');
  ok('nama lama dibebaskan, nama baru dipesan', !(await get(p, 'usernames/bintang')) && (await get(p, 'usernames/bintang2')).uid === n1.uid);
  await p.waitForFunction(() => document.querySelector('.hub-champs')?.textContent.includes('Bintang2'), null, { timeout: 8000 }).catch(() => {});
  ok('Juara Duel ikut nama baru', /Bintang2/.test(await p.locator('.hub-champs').innerText()));

  await open(p); await p.waitForSelector('.modal [data-cool]:not([hidden])');
  ok('cooldown: username terkunci + tanggal', (await p.getAttribute('.modal input[name="name"]', 'readonly')) !== null && /bisa diganti lagi/.test(await p.locator('.modal [data-cool]').innerText()));
  await p.click('.modal [data-av="🐯"]'); await simpan(p); await p.waitForTimeout(500);
  ok('avatar bebas diganti saat cooldown', (await get(p, 'accounts/' + n1.uid)).avatar === '🐯');
  await p.evaluate((uid) => { const k = 'fakefs:accounts/' + uid, a = JSON.parse(localStorage.getItem(k)); a.changedAt = Date.now() - 3 * 864e5 - 1000; localStorage.setItem(k, JSON.stringify(a)); }, n1.uid);
  await open(p); await p.waitForTimeout(300); ok('setelah 3 hari terbuka lagi', (await p.getAttribute('.modal input[name="name"]', 'readonly')) === null); await closeModal(p);

  // Baris lama tanpa uid: avatar ikut akun dengan username sama.
  await p.evaluate(() => localStorage.setItem('fakefs:records_10/lama', JSON.stringify({ name: 'bintang2', avatar: '🐸', time: 5, mistakes: 0 })));
  await p.goto(URL + '#/multiply'); await p.click('[data-count="10"].leaderboard-tab'); await p.waitForFunction(() => document.body.innerText.includes('bintang2'), null, { timeout: 8000 }).catch(() => {});
  const papan = await p.evaluate(() => document.body.innerHTML);
  ok('papan game: baris lama ikut avatar terbaru', papan.includes('bintang2') && !papan.includes('🐸'));
  await p.goto(URL); await p.waitForSelector('[data-profile].chip');

  // Klaim profil lama: sesi anonim + players/{uid} tanpa akun.
  const q = await ctx.newPage(); q.on('pageerror', (e) => errs.push(e.message));
  await q.addInitScript(() => { if (!sessionStorage.getItem('seed')) { sessionStorage.setItem('seed', '1'); sessionStorage.setItem('fakeauth:uid', 'uid_lama'); localStorage.setItem('fakefs:players/uid_lama', JSON.stringify({ uid: 'uid_lama', name: 'Lama Sekali!', avatar: '🐸', createdAt: 1 })); } });
  await q.goto(URL); await q.waitForSelector('.modal input[name="password"]', { timeout: 8000 });
  ok('klaim muncul otomatis + saran nama bersih', (await q.inputValue('.modal input[name="name"]')) === 'LamaSekali');
  await q.fill('.modal input[name="password"]', 'rahasia3'); await q.fill('.modal input[name="password2"]', 'rahasia3'); await simpan(q); await chip(q, 'LamaSekali');
  ok('klaim memakai uid lama (data tetap)', (await get(q, 'usernames/lamasekali')).uid === 'uid_lama');
  ok('tanpa galat skrip', !errs.length, errs.join(' | '));
  await b.close();
  console.log(gagal ? `GAGAL ${gagal}` : 'LULUS'); process.exit(gagal ? 1 : 0);
})().catch((e) => { console.log('GALAT SKRIP', e.message); process.exit(1); });
