import { audio } from '../../core/audio';
import { esc } from '../../core/util';
import { haptic } from './layout';
import { Trial, type Scene, type TrialCfg, type TrialResult } from './trial';

/* ===================== Arena ===================== */
function shapeHtml(s: { shape: string; color: string; decoy?: boolean }, big: boolean): string {
  const label = (s.color === 'hijau' ? 'H' : 'M') + (s.shape === 'lingkaran' ? '○' : '□');
  return `<span class="rf-shape rf-shape--${s.shape} rf-shape--${s.color}${big ? ' is-big' : ''}" aria-hidden="true"><b class="rf-cb">${label}</b></span>`;
}

export function drawScene(node: HTMLElement, sc: Scene, challenge: any): void {
  if (sc.k === 'wait') {
    node.className = 'rf-arena rf-arena--wait';
    node.innerHTML = `<span class="rf-wait">${esc(sc.label)}</span>`;
  } else if (sc.k === 't1') {
    node.className = `rf-arena ${sc.green ? 'rf-arena--go' : 'rf-arena--wait'}`;
    node.innerHTML = `<span class="rf-signal${sc.fake ? ' is-fake' : ''}">${sc.green ? 'TAP!' : sc.fake ? 'HIJAU PALSU' : 'TUNGGU'}</span><span class="rf-signal-mark" aria-hidden="true">${sc.green ? '✓' : '✕'}</span>`;
  } else if (sc.k === 't2') {
    const d = (challenge.diameter || 96) / 16;
    const tgt = (x: number, y: number, extra: string, attr = '') =>
      `<span class="rf-target${extra}" ${attr} style="--x:${Math.max(0, Math.min(100, x))};--y:${Math.max(0, Math.min(100, y))};--d:${d}rem"><b class="rf-cb">O</b></span>`;
    let html = '';
    if (sc.decoys) html += tgt(challenge.x - 16, challenge.y + 14, ' rf-target--decoy') + tgt(challenge.x + 14, challenge.y - 16, ' rf-target--decoy');
    html += tgt(challenge.x, challenge.y, '', 'data-rf-target');
    node.className = 'rf-arena rf-arena--target';
    node.innerHTML = html;
  } else if (sc.k === 't3') {
    const s = sc.stim[sc.idx] ?? { shape: 'lingkaran', color: 'hijau' };
    node.className = 'rf-arena rf-arena--go';
    node.innerHTML = `<div class="rf-instr">${esc(sc.instruction)}</div>${shapeHtml(s, true)}<div class="rf-seq" aria-hidden="true">${sc.stim.map((it, i) => `<i class="${i === sc.idx ? 'is-current' : ''}${it.decoy ? ' is-decoy' : ''}"></i>`).join('')}</div>`;
  } else {
    const lit = challenge.color || 'biru', other = lit === 'biru' ? 'kuning' : 'biru';
    const second = (challenge.targetIndex + 1) % 4;
    let html = challenge.twoTargets ? `<div class="rf-instr">Ketuk yang ${esc(String(lit).toUpperCase())}</div>` : '';
    for (let i = 0; i < 4; i++) {
      const isT = i === challenge.targetIndex, isS = challenge.twoTargets && i === second;
      const cls = (isT ? ` is-lit rf-box--${lit}` : '') + (isS ? ` rf-box--${other}${sc.fake ? ' is-fake' : ' is-lit'}` : '');
      html += `<button class="rf-box${cls}" type="button" data-box="${i}" aria-label="Kotak ${i + 1}"><b class="rf-cb">${isT ? String(lit).toUpperCase() : isS ? String(other).toUpperCase() : '—'}</b></button>`;
    }
    node.className = 'rf-arena rf-arena--grid';
    node.innerHTML = html;
  }
}

/** Jalankan satu percobaan di `node`. Mengembalikan fungsi pembatal. */
export function runTrial(node: HTMLElement, cfg: TrialCfg, foot: (m: string) => void, onDone: (r: TrialResult) => void): () => void {
  let raf = 0, over = false;
  const cleanup = () => {
    over = true; cancelAnimationFrame(raf);
    node.removeEventListener('pointerdown', onPointer);
    node.removeEventListener('keydown', onKey);
  };
  let ch: any = {};
  const trial = new Trial(cfg, {
    draw: (sc) => drawScene(node, sc, ch),
    foot, sfx: () => audio.wrong(), haptic,
    done: (r) => { cleanup(); onDone(r); }
  });
  ch = trial.challenge;
  const loop = (ts: number) => { if (over) return; trial.frame(ts); if (!trial.finished) raf = requestAnimationFrame(loop); };
  function onPointer(ev: PointerEvent): void {
    if (over) return;
    if (ev.cancelable) ev.preventDefault();
    const tgt = node.querySelector<HTMLElement>('[data-rf-target]');
    let hit: { dist: number; radius: number } | null = null;
    if (tgt) {
      const r = tgt.getBoundingClientRect();
      hit = { dist: Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2)), radius: r.width / 2 };
    }
    const box = (ev.target as HTMLElement | null)?.closest?.('[data-box]') as HTMLElement | null;
    trial.pointer({ ts: ev.timeStamp, hit, box: box ? Number(box.dataset.box) : undefined });
  }
  function onKey(ev: KeyboardEvent): void {
    if (over || cfg.type !== 'T4' || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    const box = (ev.target as HTMLElement | null)?.closest?.('[data-box]') as HTMLElement | null;
    if (!box) return;
    ev.preventDefault();
    trial.pointer({ ts: performance.now(), box: Number(box.dataset.box) });
  }
  node.addEventListener('pointerdown', onPointer, { passive: false });
  node.addEventListener('keydown', onKey);
  raf = requestAnimationFrame(loop);
  return () => { trial.cancel(); cleanup(); };
}

