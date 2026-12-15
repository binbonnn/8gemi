import { store } from '../../core/store';
import { esc } from '../../core/util';

export const fmtMs = (v: number): string => `${Math.round(Number(v) || 0).toLocaleString('id-ID')} ms`;
export const fmtInt = (v: number): string => Math.round(Number(v) || 0).toLocaleString('id-ID');
export const num = (v: unknown, d = 0): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };

export const prefs = () => {
  const p = store.refleks();
  return { colorBlind: !!p.colorBlind, haptics: !!p.haptics, debug: !!p.debug, calibration: num(p.calibration), bestT1: num(p.bestT1), practiced: !!p.practiced };
};
export const putPrefs = (patch: Record<string, unknown>): void => store.setRefleks(patch);
export const haptic = (ms: number): void => { try { if (prefs().haptics && navigator.vibrate) navigator.vibrate(ms); } catch { /* abaikan */ } };

export function shell(inner: string, sub = ''): string {
  const cb = prefs().colorBlind ? ' rf--colorblind' : '';
  return `<div class="game-shell rf-shell${cb}" data-game="refleks">
  <header class="game-bar">
    <button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button>
    <h1><span aria-hidden="true">⚡</span> Duel Refleks${sub ? ` <small class="muted">${esc(sub)}</small>` : ''}</h1>
  </header>
  <div class="rf-content" data-rf-content>${inner}</div></div>`;
}


export const arenaShell = (inner: string, extra = ''): string =>
  `<div class="rf-play ${extra}"><div class="rf-hud" data-rf-hud aria-live="off"></div>
  <div class="rf-arena rf-arena--wait" data-rf-arena tabindex="-1">${inner}</div>
  <p class="rf-foot tiny muted" data-rf-foot role="status" aria-live="polite"></p></div>`;

