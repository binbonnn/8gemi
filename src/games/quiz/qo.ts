/* Helper UI versi pertama (G1–3): modal, hitung mundur, konfeti, avatar, podium. Tanpa Bootstrap. */
import { audio } from '../../core/audio';
import { esc, reducedMotion } from '../../core/util';
import type { BoardRow } from '../../engine/rank';
import { boardConfig } from '../../engine/rank';

import '../../styles/qo.generated.css';
import '../../styles/qo-extra.css';
import '../../styles/qo-arcade.css';

export const AVATARS = ['😀', '😎', '🥳', '🤠', '🐱', '🐶', '🦊', '🐼', '🦁', '🐸', '🐵', '🤖'];

/* ---------------------------- Modal ---------------------------- */
export interface QoModal { root: HTMLElement; el: HTMLElement; close(): void; closed: Promise<void> }
export interface QoModalOpts {
  id?: string; title: string; body: string; footer?: string; cls?: string; dialogCls?: string; footerCls?: string; bodyCls?: string;
  static?: boolean; closeButton?: boolean; onMount?: (m: QoModal) => void; onClose?: () => void;
}

let modalSeq = 0;
export function qoModal(o: QoModalOpts): QoModal {
  const prev = document.activeElement as HTMLElement | null;
  const root = document.createElement('div');
  root.className = 'qo qo-layer';
  const tid = `qoT${++modalSeq}`;
  root.innerHTML = `<div class="modal-backdrop show"></div>
    <div class="modal fade show"${o.id ? ` id="${o.id}"` : ''} tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="${tid}">
      <div class="modal-dialog modal-dialog-centered ${o.dialogCls ?? ''}"><div class="modal-content playful-modal ${o.cls ?? ''}">
        <div class="modal-header"><h1 class="modal-title fs-5" id="${tid}">${o.title}</h1>${o.closeButton === false ? '' : '<button type="button" class="btn-close" data-dismiss aria-label="Tutup"></button>'}</div>
        <div class="modal-body ${o.bodyCls ?? ''}">${o.body}</div>
        ${o.footer ? `<div class="modal-footer ${o.footerCls ?? ''}">${o.footer}</div>` : ''}
      </div></div></div>`;
  document.body.appendChild(root);
  document.body.classList.add('qo-modal-open');
  const el = root.querySelector<HTMLElement>('.modal')!;
  let done!: () => void;
  const closed = new Promise<void>((r) => { done = r; });
  let isClosed = false;
  const m: QoModal = {
    root, el, closed,
    close() {
      if (isClosed) return;
      isClosed = true;
      document.removeEventListener('keydown', onKey, true);
      root.remove();
      if (!document.querySelector('.qo-layer .modal')) document.body.classList.remove('qo-modal-open');
      prev?.focus?.();
      o.onClose?.();
      done();
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !o.static) { e.preventDefault(); e.stopPropagation(); m.close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...el.querySelectorAll<HTMLElement>('button,input,[href],select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
    if (!f.length) return;
    const first = f[0]!, last = f[f.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-dismiss]')) { m.close(); return; }
    if (t === el && !o.static) m.close();
  });
  o.onMount?.(m);
  const first = el.querySelector<HTMLElement>('input,button.btn-playful,button.count-option-button') ?? el;
  first.focus();
  return m;
}

/** Dialog konfirmasi bergaya asli. Resolve true bila "ya". */
export function qoConfirm(o: { title: string; body: string; yes: string; no?: string; aman?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const m = qoModal({
      title: o.title, body: o.body,
      footer: `<button type="button" class="btn-playful btn-playful-outline" data-dismiss>${esc(o.no ?? 'Batal')}</button>
               <button type="button" class="btn-playful btn-playful-${o.aman ? 'success' : 'danger'}" data-yes>${esc(o.yes)}</button>`,
      onClose: () => resolve(answer)
    });
    m.el.querySelector('[data-yes]')!.addEventListener('click', () => { answer = true; m.close(); });
  });
}

/* ---------------------------- Hitung mundur ---------------------------- */
export const COUNTDOWN_STEPS = [
  { text: '3', label: 'Siap-siap dulu...' },
  { text: '2', label: 'Fokus...' },
  { text: '1', label: 'Lock in!' },
  { text: 'Mulai!', label: 'Go, jawab secepat mungkin!' }
];
const STEP_MS = 800, END_MS = 650;
export const COUNTDOWN_TOTAL_MS = COUNTDOWN_STEPS.length * STEP_MS + END_MS;

export interface QoCountdown { done: Promise<boolean>; cancel(): void }
/** Overlay hitung mundur asli. `startAt` (duel) menyelaraskan akhir hitungan dengan waktu mulai bersama. */
export function qoCountdown(o: { startAt?: number; bening?: boolean } = {}): QoCountdown {
  const root = document.createElement('div');
  root.className = 'qo qo-layer';
  root.innerHTML = `<div class="countdown-overlay is-visible" id="countdownOverlay" aria-live="assertive" role="status">
    <div class="countdown-content"><div class="countdown-number" id="countdownNumber">${COUNTDOWN_STEPS[0]!.text}</div><div class="countdown-label" id="countdownLabel">${COUNTDOWN_STEPS[0]!.label}</div></div></div>`;
  // Balapan: lapisan tembus pandang supaya mobil dan sirkuit sudah terlihat saat hitung mundur.
  if (o.bening) root.querySelector('#countdownOverlay')!.classList.add('countdown-bening');
  document.body.appendChild(root);
  const num = root.querySelector<HTMLElement>('#countdownNumber')!;
  const lab = root.querySelector<HTMLElement>('#countdownLabel')!;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let finished = false;
  let resolve!: (v: boolean) => void;
  const done = new Promise<boolean>((r) => { resolve = r; });
  const end = (ok: boolean) => { if (finished) return; finished = true; timers.forEach(clearTimeout); root.remove(); resolve(ok); };
  const show = (i: number) => {
    if (finished) return;
    const s = COUNTDOWN_STEPS[i]!;
    num.textContent = s.text; lab.textContent = s.label;
    if (i === COUNTDOWN_STEPS.length - 1) audio.countGo(); else audio.countTick();
    num.classList.remove('countdown-pop'); lab.style.animation = 'none'; void num.offsetWidth; num.classList.add('countdown-pop'); lab.style.animation = '';
    if (i + 1 < COUNTDOWN_STEPS.length) timers.push(setTimeout(() => show(i + 1), STEP_MS));
    else timers.push(setTimeout(() => end(true), END_MS));
  };
  const wait = o.startAt ? Math.max(0, o.startAt - Date.now() - COUNTDOWN_TOTAL_MS) : 0;
  timers.push(setTimeout(() => show(0), wait));
  return { done, cancel: () => end(false) };
}

/* ---------------------------- Konfeti ---------------------------- */
export function qoConfetti(): void {
  if (reducedMotion()) return;
  const colors = ['#ffd166', '#ff7ad9', '#8b6cff', '#34d399', '#38bdf8'];
  const wrap = document.createElement('div');
  wrap.className = 'qo qo-layer';
  const box = document.createElement('div');
  box.className = 'confetti-container';
  for (let i = 0; i < 60; i++) {
    const p = document.createElement('span');
    p.className = 'confetti-piece';
    p.style.left = `${Math.random() * 100}%`;
    p.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)]!;
    p.style.animationDelay = `${(Math.random() * 0.4).toFixed(2)}s`;
    p.style.animationDuration = `${(2.2 + Math.random() * 1.2).toFixed(2)}s`;
    p.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 140)}px`);
    p.style.setProperty('--rotate', `${Math.round(Math.random() * 720 - 360)}deg`);
    box.appendChild(p);
  }
  wrap.appendChild(box);
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 3800);
}

/* ---------------------------- Avatar ---------------------------- */
export function avatarPicker(host: HTMLElement, selected: string | null, onSelect: (a: string | null) => void): void {
  const opt = (a: string, label: string) =>
    `<button type="button" class="avatar-option${(selected ?? '') === a ? ' is-selected' : ''}" data-avatar="${a}" aria-label="${label}">${a || '👤'}</button>`;
  host.innerHTML = opt('', 'Tanpa foto profil') + AVATARS.map((a) => opt(a, `Avatar ${a}`)).join('');
  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.avatar-option');
    if (!b) return;
    host.querySelectorAll('.avatar-option').forEach((x) => x.classList.remove('is-selected'));
    b.classList.add('is-selected');
    onSelect(b.dataset.avatar || null);
  });
}

/* ---------------------------- Podium + daftar peringkat ---------------------------- */
export interface PodiumFmt { value(r: BoardRow): string; meta(r: BoardRow): string; /** Html tambahan (mis. tombol detail) di bawah nama/baris. */ extra?(r: BoardRow, i: number): string }
const MEDAL: Record<number, string> = { 1: '👑', 2: '🥈', 3: '🥉' };
const glyph = (a?: string) => esc(a || '👤');

/** "1:21 menit" → angka besar + satuan kecil di bawahnya, agar tidak terpotong di podium sempit. */
const scoreHtml = (v: string): string => { const m = /^(.*\d)\s+(\D+)$/.exec(v); return m ? `<span class="podium-score-num">${esc(m[1]!)}</span><span class="podium-score-unit">${esc(m[2]!)}</span>` : esc(v); };

export function renderPodium(rows: BoardRow[], f: PodiumFmt, mine?: string): string {
  return [1, 0, 2].map((idx) => {
    const place = idx + 1, r = rows[idx];
    const cls = place === 1 ? 'podium-first' : place === 2 ? 'podium-second' : 'podium-third';
    const medal = `<div class="podium-medal" aria-hidden="true">${MEDAL[place]}</div>`;
    const base = `<div class="podium-base" aria-hidden="true"><span>${place}</span></div>`;
    if (!r) {
      return `<div class="podium-spot ${cls} is-empty" role="group" aria-label="Peringkat ${place}: masih kosong">${medal}
        <div class="podium-avatar-wrap"><div class="podium-avatar">👤</div></div><div class="podium-name">—</div>
        <div class="podium-score">&nbsp;</div><div class="podium-mistakes">&nbsp;</div>${base}</div>`;
    }
    const you = !!mine && r.id === mine;
    return `<div class="podium-spot ${cls}${you ? ' is-you' : ''}" role="group" aria-label="Peringkat ${place}: ${esc(r.name ?? 'Pemain')}, ${esc(f.value(r))}">${medal}
      <div class="podium-avatar-wrap"><div class="podium-avatar">${glyph(r.avatar)}</div></div>
      <div class="podium-name" title="${esc(r.name ?? '')}">${esc(r.name ?? 'Pemain')}</div>
      <div class="podium-score">${scoreHtml(f.value(r))}</div><div class="podium-mistakes">${esc(f.meta(r))}</div>${f.extra?.(r, idx) ?? ''}
      ${you ? '<div class="you-chip">⭐ Kamu</div>' : ''}${base}</div>`;
  }).join('');
}

export function renderRankList(rows: BoardRow[], key: string, f: PodiumFmt, mine?: string): string {
  if (!rows.length) return '<li class="rank-list-empty">Belum ada yang nongol di sini.<br>Jadi yang pertama nyetor skor 🏁</li>';
  return rows.slice(3, boardConfig(key).max).map((r, i) => {
    const you = !!mine && r.id === mine;
    return `<li class="rank-list-row${you ? ' is-you' : ''}"><span class="rank-list-position">${i + 4}</span>
      <span class="rank-list-avatar">${glyph(r.avatar)}</span>
      <span class="rank-list-name">${esc(r.name ?? 'Pemain')}${you ? ' <span class="you-chip">⭐ Kamu</span>' : ''}</span>
      <span class="rank-list-dots" aria-hidden="true"></span>
      <span class="rank-list-score">${esc(f.value(r))}<small>${esc(f.meta(r))}</small></span>${f.extra?.(r, i + 3) ?? ''}</li>`;
  }).join('');
}

/* ---------------------------- Toast gaya asli ---------------------------- */
export function qoToast(kind: 'success' | 'danger', text: string, ms = 2200): void {
  document.querySelectorAll('.qo-toast').forEach((n) => n.remove());
  const w = document.createElement('div');
  w.className = 'qo qo-layer qo-toast';
  w.setAttribute('role', 'status');
  w.innerHTML = `<div class="toast-alert toast-${kind}">${esc(text)}</div>`;
  document.body.appendChild(w);
  setTimeout(() => w.remove(), ms);
}
