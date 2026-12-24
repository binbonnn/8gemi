import { audio } from './audio';
import { esc, reducedMotion } from './util';

/* ---------- Toast ---------- */
export type ToastType = 'success' | 'error' | 'info' | 'warning';
const ICON: Record<ToastType, string> = { success: '✓', error: '✕', info: 'ℹ', warning: '!' };

export function toast(o: { title: string; msg?: string; type?: ToastType; ms?: number }): void {
  const type = o.type ?? 'info';
  let host = document.getElementById('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.innerHTML = `<span class="toast__icon" aria-hidden="true">${ICON[type]}</span><div><strong>${esc(o.title)}</strong>${o.msg ? `<p>${esc(o.msg)}</p>` : ''}</div>`;
  host.appendChild(el);
  setTimeout(() => el.remove(), o.ms ?? 3200);
}

/* ---------- Modal (fokus terkunci, Esc menutup) ---------- */
export interface ModalAction { label: string; value: unknown; variant?: 'primary' | 'ghost' | 'danger' }
export interface ModalOpts {
  title: string; subtitle?: string; body?: string | Node; actions?: ModalAction[]; wide?: boolean;
  onMount?: (root: HTMLElement, close: (v?: unknown) => void) => void;
}

export function modal(o: ModalOpts): Promise<unknown> {
  return new Promise((resolve) => {
    const prev = document.activeElement as HTMLElement | null;
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="modal__panel${o.wide ? ' is-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mTitle">
      <header><h2 id="mTitle">${esc(o.title)}</h2>${o.subtitle ? `<p class="muted">${esc(o.subtitle)}</p>` : ''}</header>
      <div class="modal__body"></div>
      <footer>${(o.actions ?? [{ label: 'Tutup', value: null, variant: 'ghost' }]).map((a, i) =>
        `<button class="btn btn--${a.variant ?? 'ghost'}" type="button" data-i="${i}">${esc(a.label)}</button>`).join('')}</footer></div>`;
    const body = wrap.querySelector<HTMLElement>('.modal__body')!;
    if (typeof o.body === 'string') body.innerHTML = o.body; else if (o.body) body.appendChild(o.body);
    const actions = o.actions ?? [{ label: 'Tutup', value: null }];
    let closed = false;
    const close = (v: unknown = null) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      prev?.focus?.();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
      if (e.key !== 'Tab') return;
      const f = [...wrap.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) { close(null); return; }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (b) close(actions[Number(b.dataset.i)]?.value ?? null);
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(wrap);
    (wrap.querySelector<HTMLElement>('[data-i]:last-child') ?? wrap).focus();
    o.onMount?.(wrap, close);
  });
}

export function confirmDialog(o: { title: string; body: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean> {
  return modal({
    title: o.title, body: `<p>${esc(o.body)}</p>`,
    actions: [
      { label: o.cancelLabel ?? 'Lanjut bermain', value: false, variant: 'ghost' },
      { label: o.confirmLabel ?? 'Ya, keluar', value: true, variant: o.danger ? 'danger' : 'primary' }
    ]
  }).then((v) => v === true);
}

/* ---------- Hitung mundur: 3 detik, bisa dilewati (Enter/Spasi/ketuk) ---------- */
export interface Countdown { done: Promise<boolean>; cancel(): void }

export function countdown(host: HTMLElement, o: { from?: number; hint?: string; finalLabel?: string; skippable?: boolean } = {}): Countdown {
  let cancel = () => {};
  const done = new Promise<boolean>((resolve) => {
    const from = o.from ?? 3;
    const el = document.createElement('div');
    el.className = 'countdown';
    const skip = o.skippable !== false;
    if (skip) {
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.setAttribute('aria-label', 'Hitung mundur. Ketuk atau tekan Enter untuk langsung mulai.');
    }
    el.innerHTML = `<strong class="countdown__n" aria-live="assertive"></strong><span>${esc(o.hint ?? 'Mulai…')}</span>${skip ? '<small>Ketuk untuk lewati</small>' : ''}`;
    const num = el.querySelector('strong')!;
    host.appendChild(el);
    if (skip) el.focus();
    let n = from;
    let timer: ReturnType<typeof setInterval> | undefined;
    const end = (ok: boolean) => { if (timer) clearInterval(timer); document.removeEventListener('keydown', onKey, true); el.remove(); resolve(ok); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); end(true); } };
    const step = () => {
      if (n <= 0) { audio.countGo(); num.textContent = o.finalLabel ?? 'Mulai!'; setTimeout(() => end(true), reducedMotion() ? 0 : 350); if (timer) clearInterval(timer); return; }
      audio.countTick(); num.textContent = String(n--);
    };
    if (skip) {
      el.addEventListener('click', () => end(true));
      document.addEventListener('keydown', onKey, true);
    }
    cancel = () => end(false);
    step();
    timer = setInterval(step, 800);
  });
  return { done, cancel: () => cancel() };
}

export function confetti(colors: string[] = ['#ffd479', '#5de0c2', '#ff8c5b', '#b18cff']): void {
  if (reducedMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 28; i++) {
    const p = document.createElement('i');
    p.style.setProperty('--x', `${Math.random() * 100}%`);
    p.style.setProperty('--d', `${0.9 + Math.random() * 0.9}s`);
    p.style.setProperty('--c', colors[i % colors.length]!);
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 2200);
}

export function pulse(el: Element | null, cls: string, ms = 400): void {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}
