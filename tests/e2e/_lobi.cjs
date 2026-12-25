// Preload tes: lobi baru menyembunyikan tombol mode di dalam lembar (Main Solo / Duel / Setting).
// Sebelum click/fill pada selektor yang tidak terlihat, buka lembar yang memuatnya. Pakai: node -r ./tests/e2e/_lobi.cjs <tes>
const { chromium } = require('playwright');
let patched = false;
async function ensure(page, sel) {
  if (typeof sel !== 'string') return;
  const loc = page.locator(sel).first();
  const vis = async () => (await loc.count()) > 0 && (await loc.isVisible());
  if (await vis()) {
    // terlihat tetapi mungkin tertutup lembar lain
    if (!(await page.locator('.lobby-sheet').count()) || (await page.locator('.lobby-sheet ' + sel).count())) return;
  }
  const close = async () => { if (await page.locator('.lobby-sheet').count()) await page.locator('.lobby-sheet__bar [data-lobby-close]').first().click().catch(() => {}); };
  if (!(await page.locator('[data-lobby-root]').count())) return;
  await close();
  if (await vis()) return;
  for (const seq of [['solo'], ['settings'], ['help'], ['duel'], ['duel', 'create'], ['duel', 'join']]) {
    for (const k of seq) {
      const btn = page.locator(`[data-lobby="${k}"]`).first();
      if (!(await btn.count())) break;
      await btn.click().catch(() => {});
      await page.waitForTimeout(40);
    }
    if (await vis()) return;
    await close();
  }
}
const origLaunch = chromium.launch.bind(chromium);
chromium.launch = async (...a) => {
  const br = await origLaunch(...a);
  const nc = br.newContext.bind(br);
  br.newContext = async (...b) => {
    const ctx = await nc(...b);
    const np = ctx.newPage.bind(ctx);
    ctx.newPage = async (...c) => {
      const p = await np(...c);
      if (!patched) {
        patched = true;
        const proto = Object.getPrototypeOf(p);
        const ow = proto.waitForSelector;
        proto.waitForSelector = async function (sel, o) {
          if (o && o.state && o.state !== 'visible' && o.state !== 'attached') return ow.call(this, sel, o);
          const limit = (o && o.timeout) || 30000, t0 = Date.now();
          let last;
          while (Date.now() - t0 < limit) {
            try { return await ow.call(this, sel, { ...(o || {}), timeout: 400 }); } catch (e) { last = e; }
            await ensure(this, sel).catch(() => {});
          }
          throw last;
        };
        for (const m of ['click', 'fill', 'check', 'press']) {
          const o = proto[m];
          proto[m] = async function (sel, ...r) {
            await ensure(this, sel);
            const out = await o.call(this, sel, ...r);
            // Tes lama hanya mengisi nama: lengkapi password akun baru bila kolomnya ada.
            if (m === 'fill' && /input\[name="?name"?\]|\.modal input$|\.field input/.test(sel)) {
              for (const n of ['password', 'password2']) {
                const pw = this.locator(`.modal input[name="${n}"]`);
                if ((await pw.count()) && (await pw.isVisible())) await o.call(this, `.modal input[name="${n}"]`, 'rahasia1');
              }
            }
            return out;
          };
        }
      }
      return p;
    };
    return ctx;
  };
  return br;
};
