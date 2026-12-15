/* Pembantu uji Refleks: bermain satu percobaan apa pun jenisnya. */
async function playTrial(p, { wait = 220, timeout = 20000 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await p.locator('[data-rf-next]').count()) return true;
    if (await p.locator('[data-rf-target]').count()) { await p.waitForTimeout(wait); const t = p.locator('[data-rf-target]'); if (await t.count()) await t.first().click({ timeout: 1000 }).catch(() => {}); }
    else if (await p.locator('.rf-box.is-lit:not(.is-fake)').count()) { await p.waitForTimeout(wait); await p.locator('.rf-box.is-lit').first().click({ timeout: 1000 }).catch(() => {}); }
    else if (await p.locator('.rf-arena--go').count()) { await p.waitForTimeout(wait); await p.locator('[data-rf-arena]').click({ timeout: 1000 }).catch(() => {}); }
    else await p.waitForTimeout(30);
  }
  return false;
}
module.exports = { playTrial };
