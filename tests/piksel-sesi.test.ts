// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { makeCfg } from '../src/games/piksel/config';
import { Sesi, LAP_TOTAL } from '../src/games/piksel/sesi';
import * as T from '../src/games/piksel/tracks';

const baru = (trackId: string, gasManual = false) => new Sesi({ trackId, cfg: makeCfg(), mobilId: 'seimbang', tuning: { mesin: 3, ban: 3, rem: 3, turbo: 3 }, gasManual, halus: true });
/** Letakkan mobil di garis tengah pada jarak s lalu jalankan satu langkah. */
function teleport(s: Sesi, jarak: number): void {
  const tr = s.track; const m = ((jarak % tr.panjang) + tr.panjang) % tr.panjang;
  let i = tr.samples.findIndex((p, k) => p.s <= m && (k === tr.samples.length - 1 || tr.samples[k + 1].s > m));
  if (i < 0) i = 0;
  s.mobil = { ...s.mobil, x: tr.samples[i].x, y: tr.samples[i].y, vx: 0, vy: 0 };
  s.step(1 / 60);
}

describe('Sesi', () => {
  it('3 lap penuh lewat semua checkpoint selesai tepat setelah lap ke-3', () => {
    const s = baru('sawah'); const P = s.track.panjang;
    expect(s.balapan.total).toBe(6);
    for (let lap = 0; lap < LAP_TOTAL; lap++) {
      for (let f = 0.02; f <= 0.98; f += 0.02) { teleport(s, f * P); }
      expect(s.selesai).toBe(false);
      teleport(s, 0.995 * P); teleport(s, 0.005 * P);
      expect(s.balapan.lap).toBe(lap + 2);
    }
    expect(s.selesai).toBe(true);
    expect(s.balapan.lap).toBe(LAP_TOTAL + 1);
  });
  it('mundur melewati garis tidak menambah lap', () => {
    const s = baru('sawah'); const P = s.track.panjang;
    teleport(s, 0.5 * P); teleport(s, 0.1 * P); teleport(s, 0.97 * P); teleport(s, 0.03 * P);
    expect(s.balapan.lap).toBeLessThanOrEqual(2);
  });
  it('latihan tidak punya lap/finish', () => {
    const s = baru('latihan'); for (let i = 0; i < 600; i++) s.step(1 / 60);
    expect(s.latihan).toBe(true); expect(s.selesai).toBe(false); expect(s.balapan.lap).toBe(1);
  });
  it('gas otomatis; Gas Manual diam bila tidak ditekan', () => {
    const a = baru('sawah'); for (let i = 0; i < 120; i++) a.step(1 / 60);
    expect(a.waktu.jarak).toBeGreaterThan(50);
    const b = baru('sawah', true); for (let i = 0; i < 120; i++) b.step(1 / 60);
    expect(b.waktu.jarak).toBe(0);
  });
  it('reset(true) menambah penalti 3s dan menaruh mobil di garis tengah, kecepatan 0', () => {
    const s = baru('kota'); for (let i = 0; i < 90; i++) s.step(1 / 60);
    s.mobil = { ...s.mobil, x: s.mobil.x + 30, y: s.mobil.y + 30 };
    s.reset(true);
    expect(s.waktu.penalti).toBe(3); expect(T.nearest(s.mobil.x, s.mobil.y, s.track).d).toBeLessThan(0.01);
    expect(Math.hypot(s.mobil.vx, s.mobil.vy)).toBe(0);
  });
  it('diam > 4 detik mereset otomatis tanpa penalti', () => {
    const s = baru('sawah', true);
    for (let i = 0; i < 60 * 5; i++) s.step(1 / 60);
    expect(s.waktu.penalti).toBe(0); expect(s.diamDetik).toBeLessThan(1);
  });
  it('tabrakan dihitung per peristiwa, bukan per frame', () => {
    const s = baru('sawah'); s.input.kanan = true;
    for (let i = 0; i < 60 * 6; i++) s.step(1 / 60);
    expect(s.waktu.tabrakan).toBeLessThan(40);
  });
  it('tick: maksimal 6 langkah/frame, alpha di 0..1', () => {
    const s = baru('sawah'); const a = s.tick(1);
    expect(s.waktu.total).toBeCloseTo(6 / 60, 5); expect(a).toBe(0);
    const b = s.tick(1 / 120); expect(b).toBeGreaterThan(0.4); expect(b).toBeLessThan(0.6);
  });
});
