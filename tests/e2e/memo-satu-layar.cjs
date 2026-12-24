/* Memo: layar bermain (semua jenis & tahap) harus muat satu layar tanpa scroll. Build Firebase-palsu, port 4181. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
const SHOT = process.env.SHOT;
const SIZES = (process.env.SIZES || '320x568,360x600,390x660,412x780,768x1024,1280x720,667x375').split(',').map((s) => s.split('x').map(Number));
const MODES = ['snapshot', 'sequence', 'glitch', 'copycat', 'echo', 'mindtrap'];
const log = [], fails = [];
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of SIZES) for (const f of (process.env.FONTS || '16').split(',')) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    await ctx.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
    const p = await ctx.newPage(); await p.clock.install();
    for (const mode of MODES) for (const diff of ['easy', 'expert']) {
      await p.goto(URL + '#/memo'); await p.reload(); await p.waitForSelector('[data-lobby="solo"]');
      await p.click('[data-lobby="solo"]'); await p.click(`[data-mode="${mode}"]`); await p.click(`[data-diff="${diff}"]`); await p.click('[data-rounds="5"]'); await p.click('[data-start="standard"]');
      const worst = {}; let done = 0;
      for (let i = 0; i < 260 && done < 3; i++) {
        const m = await p.evaluate(() => {
          const st = document.querySelector('.memo-stage'); if (!st) return null;
          const stage = [...st.classList].find((c) => c.startsWith('is-')), R = st.getBoundingClientRect();
          const out = [...document.querySelectorAll('.memo-stage button, .memo-stage .memo-cell, .memo-stage h2, .memo-stage .memo-big, .memo-stage .memo-fact, .memo-tools button')].filter((e) => { const r = e.getBoundingClientRect(); if (!r.height) return false; const lim = e.closest('.memo-stage') ? Math.min(R.bottom, innerHeight) : innerHeight; return r.bottom > lim + 1 || r.right > innerWidth + 1; }).length;
          return { stage, page: document.documentElement.scrollHeight - innerHeight, sx: document.documentElement.scrollWidth - innerWidth, inner: st.scrollHeight - st.clientHeight, out };
        });
        if (!m) { if (Object.keys(worst).length) break; await p.clock.runFor(700); continue; }
        const cur = worst[m.stage];
        const score = Math.max(0, m.page) + Math.max(0, m.sx) + Math.max(0, m.inner) + m.out * 100;
        if (!cur || score > cur.score) worst[m.stage] = { ...m, score };
        if (SHOT && !cur) await p.screenshot({ path: `${SHOT}/m-${w}x${h}-${mode}-${diff}-${m.stage}.png` });
        if (m.stage === 'is-feedback') { done++; await p.locator('[data-next]').click({ timeout: 300 }).catch(() => {}); }
        await p.clock.runFor(700);
      }
      for (const [k, m] of Object.entries(worst)) {
        const ok = m.page <= 1 && m.sx <= 1 && m.inner <= 1 && m.out === 0;
        (ok ? log : fails).push(`${ok ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} ${mode}/${diff} ${k} page=${m.page} sx=${m.sx} inner=${m.inner} luar=${m.out}`);
      }
      if (!worst['is-recall']) fails.push(`FAIL ${w}x${h} f${f} ${mode}/${diff} tidak mencapai fase jawab`);
    }
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK, ' + fails.length + ' FAIL'); if (fails.length) { console.log(fails.slice(0, 40).join('\n')); process.exit(1); }
})();
