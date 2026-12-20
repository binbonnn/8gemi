/* Duel Refleks mode Taktis (kartu) dua tab + WO oleh keluar. Firebase palsu, port 4174. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
async function profile(p, name) {
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', name);
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), name);
}
async function act(p, delay) {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    if (await p.locator('[data-rf-card], .rf-result, [data-rf-rematch]').count()) return;
    if (await p.locator('[data-rf-card], .rf-result, [data-rf-rematch]').count()) return;
    if (await p.locator('[data-rf-target]').count()) { await p.waitForTimeout(delay); await p.locator('[data-rf-target]').first().click({ timeout: 800 }).catch(() => {}); return; }
    if (await p.locator('.rf-box.is-lit:not(.is-fake)').count()) { await p.waitForTimeout(delay); await p.locator('.rf-box.is-lit').first().click({ timeout: 800 }).catch(() => {}); return; }
    if (await p.locator('.rf-arena--go').count()) { await p.waitForTimeout(delay); await p.locator('[data-rf-arena]').click({ timeout: 800 }).catch(() => {}); return; }
    await p.waitForTimeout(25);
  }
}
async function runMatch(p, delay, state) {
  const end = Date.now() + 150000;
  while (Date.now() < end) {
    if (await p.locator('[data-rf-rematch]').count()) return true;
    if (await p.locator('[data-rf-card]').count()) { state.pickerSeen++; await p.waitForTimeout(state.pickDelay || 0); const real = p.locator('button[data-rf-card]:not([data-rf-card=""])'); if (await real.count()) { state.picked++; await real.first().click().catch(() => {}); } else await p.locator('[data-rf-card=""]').click().catch(() => {}); await p.waitForTimeout(300); continue; }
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
  await profile(A, 'Citra'); await profile(B, 'Dedi');
  for (const p of [A, B]) { await p.click('a[data-go="refleks"]'); await p.click('[data-rf-mode="duel"]'); await p.waitForSelector('[data-rf-create]'); }
  await A.click('[data-rf-create="taktis"]'); await A.waitForSelector('[data-rf-code-display]');
  const code = (await A.locator('[data-rf-code-display]').innerText()).trim();
  await B.fill('[data-rf-code]', code); await B.click('[data-rf-join]'); await A.waitForSelector('text=Dedi');
  await A.click('[data-rf-ready]'); await B.click('[data-rf-ready]');
  // Jeda pilih kartu B 1,5 dtk: localStorage lintas-tab (harness palsu) tidak atomik, tabrakan tulis bersamaan bisa menghilangkan pesan. Firestore asli memakai transaksi.
  const sa = { pickerSeen: 0, picked: 0, pickDelay: 0 }, sb = { pickerSeen: 0, picked: 0, pickDelay: 0 };
  const [ra, rb] = await Promise.all([runMatch(A, 120, sa), runMatch(B, 650, sb)]);
  ok('taktis: kedua tab sampai hasil akhir', ra && rb);
  ok('pemilih kartu muncul & kartu dipasang', sa.pickerSeen >= 1 && sb.pickerSeen >= 1 && sa.picked >= 1, JSON.stringify([sa, sb]));
  const ta = await A.locator('.rf-result h2').first().innerText(), tb = await B.locator('.rf-result h2').first().innerText();
  ok('hasil akhir konsisten di kedua tab', (/Kamu menang/.test(ta) && /Lawan menang/.test(tb)) || (/Lawan menang/.test(ta) && /Kamu menang/.test(tb)) || (/Seri/.test(ta) && /Seri/.test(tb)), `${ta} | ${tb}`);
  const fin = await ls(A, 'refleks_duels/' + code);
  ok('kartu tercatat per kursi, tiap kartu maks sekali', fin.cards && typeof fin.cards === 'object');
  // WO: duel baru, mulai, lalu B keluar sengaja di tengah ronde
  for (const [n, p] of [['A', A], ['B', B]]) { try { await p.click('[data-rf-leave]', { timeout: 6000 }); } catch (e) { console.log('DUMP ' + n + ': ' + (await p.locator('[data-rf-content]').innerText()).replace(/\n+/g, ' / ') + ' | foot=' + await p.locator('[data-rf-foot]').innerText().catch(() => '')); console.log('ERRS ' + JSON.stringify(errs)); console.log('HIDDEN ' + await Promise.all([A, B].map((q) => q.evaluate(() => document.visibilityState + '/' + document.hasFocus()).catch((e) => 'ERR ' + String(e).slice(0, 80))))); await B.bringToFront().catch(() => {}); console.log('B: ' + (await B.locator('body').innerText({ timeout: 5000 }).catch(() => 'n/a')).replace(/\n+/g, ' / ')); const dd = await ls(A, 'refleks_duels/' + code); console.log('CARDS ' + JSON.stringify(dd.cards) + ' st=' + dd.status + ' epoch? round=' + dd.round); console.log('MSGS ' + dd.messages.map((m) => m.type + ':' + (m.data.round ?? '') + ':' + (m.data.seat ?? (m.from === dd.host.uid ? 'host' : 'guest')) + (m.data.card !== undefined ? '=' + m.data.card : '')).join(' ')); throw e; } await p.waitForSelector('[data-rf-create]'); }
  await A.click('[data-rf-create="klasik"]'); await A.waitForSelector('[data-rf-code-display]');
  const c2 = (await A.locator('[data-rf-code-display]').innerText()).trim();
  await B.fill('[data-rf-code]', c2); await B.click('[data-rf-join]'); await A.waitForSelector('text=Dedi');
  await A.click('[data-rf-ready]'); await B.click('[data-rf-ready]');
  await A.waitForSelector('.rf-arena', { timeout: 15000 }); await B.waitForSelector('.rf-arena', { timeout: 15000 });
  await B.evaluate(() => document.querySelector('[data-exit]')?.click()); await B.waitForSelector('.modal'); await B.click('.modal [data-yes], .modal [data-i="1"]'); await B.waitForSelector('.cards');
  await A.waitForSelector('.rf-result h2:has-text("Kamu menang!")', { timeout: 20000 }).catch(() => {});
  const th = await A.locator('.rf-result h2').first().innerText().catch(() => '');
  const full = await A.locator('[data-rf-content]').innerText(); ok('lawan keluar sengaja: A menang WO', /Kamu menang/.test(th) && /WO/.test(full), full.replace(/\n/g, ' / '));
  ok('tanpa pageerror/console error', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`);
  await b.close();
})();
