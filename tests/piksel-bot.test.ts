// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { makeCfg } from '../src/games/piksel/config';
import { Sesi } from '../src/games/piksel/sesi';
import { DAFTAR } from '../src/games/piksel/tracks';

/** Bot pure-pursuit: membuktikan tiap sirkuit BISA diselesaikan 3 lap dengan kemudi + rem saja. Bukan penilaian rasa kemudi. */
function jalankan(id: string) {
  const s = new Sesi({ trackId: id, cfg: makeCfg(), mobilId: 'seimbang', tuning: { mesin: 3, ban: 3, rem: 3, turbo: 3 }, gasManual: false, halus: false });
  const tr = s.track, n = tr.samples.length;
  let langkah = 0;
  while (!s.selesai && langkah < 60 * 600) {
    const m = s.mobil, i = s.balapan.indeks;
    const jauh = 6 + Math.hypot(m.vx, m.vy) / 12; // titik bidik di depan
    let j = i, acc = 0; while (acc < jauh) { const a = tr.samples[j % n], b = tr.samples[(j + 1) % n]; acc += Math.hypot(b.x - a.x, b.y - a.y); j++; }
    const t = tr.samples[j % n];
    let d = Math.atan2(t.y - m.y, t.x - m.x) - m.theta; d = Math.atan2(Math.sin(d), Math.cos(d));
    s.input.kiri = d < -0.04; s.input.kanan = d > 0.04;
    s.input.rem = Math.abs(d) > 0.45 && Math.hypot(m.vx, m.vy) > 55;
    s.step(1 / 60); langkah++;
  }
  return { selesai: s.selesai, detik: s.waktuAkhir, tab: s.waktu.tabrakan, lap: s.balapan.lap };
}
describe('bot menyelesaikan sirkuit', () => {
  for (const d of DAFTAR) it(d.nama, () => {
    const r = jalankan(d.id);
    expect(r.selesai, JSON.stringify(r)).toBe(true);
    expect(r.detik).toBeGreaterThan(d.target * 3 / 200); // tak lebih cepat dari 200 px/s
  });
});
