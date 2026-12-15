/* Jawab satu ronde Memo lewat UI (benar atau sengaja salah). */
async function answer(p, r, wrong) {
  const rc = r.recall;
  if (rc.type === 'choice') {
    let i = r.answer; if (wrong) i = rc.options.findIndex((_, k) => k !== r.answer);
    await p.click(`[data-choice="${i}"]`);
  } else if (rc.type === 'cells') {
    let cells = r.answer.slice();
    if (wrong) { const other = Array.from({ length: rc.cols * rc.rows }, (_, k) => k).filter((k) => !cells.includes(k)); cells[0] = other[0]; }
    for (const c of cells) await p.click(`[data-cell="${c}"]`);
    await p.click('[data-submit-cell]');
  } else if (rc.type === 'seq') {
    let ids = r.answer.slice();
    if (wrong) { const other = rc.pool.map((x) => x.id).find((id) => id !== ids[0]); ids[0] = other; }
    for (const id of ids) await p.click(`[data-sym="${id}"]`);
    if (rc.need !== 1 && (await p.locator('.memo-stage.is-recall').count())) await p.click('[data-submit-seq]').catch(() => {});
  } else {
    await p.evaluate(async ([iv, bad]) => {
      const el = document.querySelector('[data-tap]');
      const fire = () => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      fire(); for (const d of iv) { await new Promise((r) => setTimeout(r, bad ? d * 3 : d)); fire(); }
    }, [rc.intervals, !!wrong]);
  }
}
module.exports = { answer };
