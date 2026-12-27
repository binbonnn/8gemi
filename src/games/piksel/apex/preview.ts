/** Gambar mini bentuk sirkuit (SVG) untuk pemilih di lobi. */
import type { TrackData } from './tracks';

export function trackSvg(cfg: TrackData): string {
  const xs = cfg.pts.map((p) => p[0]), zs = cfg.pts.map((p) => p[1]);
  const minX = Math.min(...xs), minZ = Math.min(...zs);
  const w = Math.max(1, Math.max(...xs) - minX), h = Math.max(1, Math.max(...zs) - minZ);
  const pad = 12, vbW = 140, vbH = 72;
  const sc = Math.min((vbW - pad * 2) / w, (vbH - pad * 2) / h);
  const ox = (vbW - w * sc) / 2 - minX * sc, oy = (vbH - h * sc) / 2 - minZ * sc;
  const c = cfg.pts.map(([x, z]) => [x * sc + ox, z * sc + oy]);
  const n = c.length, f = (v: number): string => v.toFixed(1);
  const mid = (a: number[], b: number[]): number[] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(c[n - 1], c[0]);
  let d = `M ${f(start[0])} ${f(start[1])}`;
  c.forEach((p, i) => { const m = mid(p, c[(i + 1) % n]); d += ` Q ${f(p[0])} ${f(p[1])} ${f(m[0])} ${f(m[1])}`; });
  d += ' Z';
  const line = (stroke: string, sw: number): string => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<svg viewBox="0 0 ${vbW} ${vbH}" aria-hidden="true">${line(cfg.isNight ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.28)', 8)}${line(cfg.accent, 4.2)}<circle cx="${f(c[0][0])}" cy="${f(c[0][1])}" r="4.2" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/></svg>`;
}
