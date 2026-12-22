/* Audit kontras teks (WCAG AA) pada lobi utama dan lobi tiap game, per palet. Latar dihitung dengan menumpuk warna latar leluhur (gradien/gambar diabaikan). Port 4181. */
const { chromium } = require('playwright');
const IDS = ['hub', 'multiply', 'knowledge', 'advmath', 'memo', 'refleks', 'kata', 'susun', 'piksel'];
const MIN = Number(process.env.MIN || 4.5);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); let total = 0;
  for (const id of IDS) {
    await p.goto('http://localhost:4181/#/' + (id === 'hub' ? '' : id)); await p.reload(); await p.waitForSelector(id === 'hub' ? '.cards' : '.glogo-hero'); await p.waitForTimeout(900);
    const bad = await p.evaluate((MIN) => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] === undefined ? 1 : v[3] }; };
      const lum = (c) => { const f = [c.r, c.g, c.b].map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
      const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
      const gradAbove = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (getComputedStyle(e).backgroundImage !== 'none') return true; if (c && c.a >= 1) return false; } return false; };
      const bgOf = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { chain.push(c); if (c.a >= 1) break; } } let base = { r: 245, g: 246, b: 250, a: 1 }; for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base); return base; };
      const out = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('svg')) continue;
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0); if (!own) continue;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
        const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
        if (el.closest('.modal, .modal-overlay, [aria-hidden="true"]')) continue;
        if (cs.backgroundImage !== 'none' || (el.parentElement && getComputedStyle(el.parentElement).backgroundImage !== 'none' && !parse(cs.backgroundColor))) { /* gradien: dilewati */ if (cs.backgroundImage !== 'none') continue; }
        if (gradAbove(el)) continue; let tc = parse(cs.color); if (!tc) continue; const bg = bgOf(el); tc = over(tc, bg);
        const L1 = lum(tc), L2 = lum(bg); const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
        const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const large = size >= 24 || (size >= 18.66 && bold); const need = large ? 3 : MIN;
        if (ratio < need) out.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 28)}" <${el.tagName.toLowerCase()}.${(el.className + '').split(' ')[0]}>`);
      }
      return out;
    }, MIN);
    total += bad.length; console.log(`${id.padEnd(9)} ${bad.length ? 'KURANG ' + bad.length : 'OK'}`); bad.slice(0, 12).forEach((x) => console.log('   ' + x));
  }
  console.log(total ? `TOTAL kurang kontras: ${total}` : 'SEMUA OK'); await b.close(); process.exit(total ? 1 : 0);
})();
