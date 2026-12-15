/* Piksel Prix: fisika murni. Tanpa DOM/Firebase. Port 1:1 dari piksel-core.js. */
import { makeCfg, type Cfg, type Ring, type Tuning } from './config';

export interface Car {
  x: number; y: number; theta: number; vx: number; vy: number;
  steer: number; omega: number; nitro: number; nitroAktif: boolean; slipDerajat: number; permukaan: string;
}
export interface Input { gas?: boolean; rem?: boolean; kiri?: boolean; kanan?: boolean; drift?: boolean; nitro?: boolean; hujan?: boolean }
export interface Surface { jenis: string; batas: number; k: number; jarak?: number; getar?: number; s?: number; indeks?: number }
export interface Stats { nama: string; puncak: number; akselerasi: number; grip: number; rem: number; nitro: number; rumputBatas: number }

let DEF: Cfg | null = null;
const def = (): Cfg => (DEF ??= makeCfg());

export function toNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !isFinite(n)) return fallback;
  return n;
}
export const clamp = (value: unknown, lo: number, hi: number): number => Math.min(hi, Math.max(lo, toNumber(value, lo)));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * clamp(t, 0, 1);

export function mulberry32(seed: number): () => number {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Kecepatan sudut maksimum (L4.1). */
export function steerRate(speed: number, cfg?: Cfg): number {
  const F = (cfg || def()).fisika, b = F.belok;
  const rasio = Math.abs(toNumber(speed, 0)) / F.kecepatanPuncak;
  if (rasio <= b.ambangRendah) return b.rendah;
  if (rasio >= 1) return b.tinggi;
  if (rasio <= b.ambangMenengah) return lerp(b.rendah, b.menengah, (rasio - b.ambangRendah) / (b.ambangMenengah - b.ambangRendah));
  return lerp(b.menengah, b.tinggi, (rasio - b.ambangMenengah) / (1 - b.ambangMenengah));
}

export function tuningMultipliers(tuning?: Partial<Tuning> | null, cfg?: Cfg) {
  const T = (cfg || def()).aturanTuning, t = tuning || {};
  const n = {
    mesin: clamp(t.mesin, T.min, T.maksUpgrade), ban: clamp(t.ban, T.min, T.maksUpgrade),
    rem: clamp(t.rem, T.min, T.maksUpgrade), turbo: clamp(t.turbo, T.min, T.maksUpgrade)
  };
  return {
    puncak: 0.94 + 0.02 * n.mesin,
    akselerasi: 0.88 + 0.04 * n.mesin,
    grip: Math.round((0.90 + 0.033 * n.ban) * 100) / 100,
    rem: 0.88 + 0.04 * n.rem,
    nitro: 0.70 + 0.10 * n.turbo
  };
}

export function validateTuning(tuning: unknown, cfg?: Cfg, maks?: number): boolean {
  const T = (cfg || def()).aturanTuning;
  const batas = clamp(maks === undefined ? T.maks : maks, T.min, T.maksUpgrade);
  const t = (tuning || {}) as Record<string, unknown>;
  let total = 0;
  for (const k of ['mesin', 'ban', 'rem', 'turbo']) {
    const n = Number(t[k]);
    if (!isFinite(n) || n < T.min || n > batas) return false;
    total += n;
  }
  return total === T.total;
}

export function carStats(mobilId: string, tuning?: Partial<Tuning> | null, cfg?: Cfg): Stats {
  const c = cfg || def();
  const dasar = c.mobil[mobilId] || c.mobil.seimbang;
  const m = tuningMultipliers(tuning, c);
  return {
    nama: dasar.nama, puncak: dasar.puncak * m.puncak, akselerasi: dasar.akselerasi * m.akselerasi,
    grip: dasar.grip * m.grip, rem: dasar.rem * m.rem, nitro: m.nitro, rumputBatas: dasar.rumputBatas
  };
}

export function surfaceAt(x: number, y: number, ring?: Ring | null, cfg?: Cfg): Surface & { jarak: number } {
  const c = cfg || def(), F = c.fisika;
  const r = ring || c.ringA1;
  const cx = toNumber(r.cx, 0), cy = toNumber(r.cy, 0), radius = toNumber(r.radius, 150);
  const lebar = clamp(r.lebar, F.jalanLebarMin, F.jalanLebarMaks);
  const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
  const setengah = lebar / 2;
  const dinding = radius + setengah + toNumber(r.dindingLuar, 12);
  const P = c.permukaan;
  if (d > dinding) return { jenis: 'dinding', jarak: d, batas: 0.3, k: F.selipK.aspal, getar: 0 };
  if (Math.abs(d - radius) <= setengah) return { jenis: 'aspal', jarak: d, batas: P.aspal ? P.aspal.batas : 1, k: F.selipK.aspal, getar: 0 };
  return { jenis: 'rumput', jarak: d, batas: P.rumput ? P.rumput.batas : 0.55, k: F.selipK.rumput, getar: 0 };
}

export function freshCar(ring?: Ring | null, cfg?: Cfg): Car {
  const c = cfg || def(), r = ring || c.ringA1;
  return { x: r.cx + r.radius, y: r.cy, theta: -Math.PI / 2, vx: 0, vy: 0, steer: 0, omega: 0, nitro: c.fisika.nitro.kapasitas, nitroAktif: false, slipDerajat: 0, permukaan: 'aspal' };
}

/** Satu langkah fisika tetap; mengembalikan mobil baru. */
export function stepCar(car: Car, input: Input | null, cfg?: Cfg | null, surface?: Surface | null, dt?: number, stats?: Stats | null): Car {
  const source = cfg || def(), F = source.fisika;
  const s = stats || carStats('seimbang', { mesin: 3, ban: 3, rem: 3, turbo: 3 }, source);
  const cmd = input || {};
  const langkah = toNumber(dt, F.langkah);
  const next: Car = Object.assign({}, car);
  const surf = surface || { jenis: 'aspal', batas: 1, k: F.selipK.aspal };

  const targetSteer = (cmd.kanan ? 1 : 0) - (cmd.kiri ? 1 : 0);
  const adem = 1 - Math.exp(-langkah / F.peredamBelok);
  next.steer = (car.steer || 0) + (targetSteer - (car.steer || 0)) * adem;
  next.omega = next.steer * steerRate(Math.sqrt(car.vx * car.vx + car.vy * car.vy), source);
  next.theta = car.theta + next.omega * langkah;

  const fx = Math.cos(next.theta), fy = Math.sin(next.theta), rx = -fy, ry = fx;
  let vf = car.vx * fx + car.vy * fy;
  let vl = car.vx * rx + car.vy * ry;

  let puncak = F.kecepatanPuncak * s.puncak;
  let aksel = F.akselerasi * s.akselerasi;
  const nitroAktif = !!cmd.nitro && (car.nitro || 0) > 0;
  if (nitroAktif) {
    puncak *= F.nitro.puncak;
    aksel *= F.nitro.akselerasi;
    next.nitro = Math.max(0, car.nitro - F.nitro.kuras * langkah);
  } else next.nitro = car.nitro || 0;

  let batas = surf.batas;
  if (surf.jenis === 'rumput' && s.rumputBatas) batas = s.rumputBatas;
  const puncakPermukaan = Math.max(1, puncak * batas);
  const mundurMaks = puncakPermukaan * 0.35;

  if (cmd.gas) vf += aksel * langkah;
  else if (cmd.rem) vf -= F.rem * s.rem * langkah;
  else vf *= Math.exp(-F.redamanLepasGas * langkah);
  vf = clamp(vf, -mundurMaks, puncakPermukaan);

  let k = cmd.drift ? F.selipK.remTangan : toNumber(surf.k, F.selipK.aspal);
  k *= s.grip || 1;
  if (cmd.hujan) k *= F.hujanK;
  vl *= Math.exp(-k * langkah);

  next.vx = fx * vf + rx * vl;
  next.vy = fy * vf + ry * vl;
  next.x = car.x + next.vx * langkah;
  next.y = car.y + next.vy * langkah;

  next.slipDerajat = Math.atan2(Math.abs(vl), Math.abs(vf)) * 180 / Math.PI;
  if (next.slipDerajat > F.ambangSelipDerajat && !cmd.rem) {
    const kapasitas = F.nitro.kapasitas * s.nitro;
    next.nitro = Math.min(kapasitas, next.nitro + F.nitro.drift * langkah * s.nitro);
  }
  next.nitroAktif = nitroAktif;
  next.permukaan = surf.jenis;
  return next;
}

/** Dorong mobil kembali ke batas lalu pantulkan komponen normal. Dipakai ring maupun trek. */
export function pantulDinding(car: Car, nx: number, ny: number, px: number, py: number, cfg: Cfg): Car {
  const F = cfg.fisika;
  const next: Car = Object.assign({}, car, { x: px, y: py });
  const vn = next.vx * nx + next.vy * ny;
  const faktor = 1 - toNumber(F.dinding.pengurangKecepatan, 0.4);
  if (vn > 0) {
    next.vx = (next.vx - (1 + F.dinding.pantul) * vn * nx) * faktor;
    next.vy = (next.vy - (1 + F.dinding.pantul) * vn * ny) * faktor;
  } else { next.vx *= faktor; next.vy *= faktor; }
  return next;
}

export function collideWall(car: Car, ring?: Ring | null, cfg?: Cfg): { car: Car; kena: boolean } {
  const c = cfg || def(), r = ring || c.ringA1;
  const cx = toNumber(r.cx, 0), cy = toNumber(r.cy, 0);
  const batas = r.radius + r.lebar / 2 + toNumber(r.dindingLuar, 12);
  const dx = car.x - cx, dy = car.y - cy;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= batas || d === 0) return { car, kena: false };
  const nx = dx / d, ny = dy / d;
  return { car: pantulDinding(car, nx, ny, cx + nx * batas, cy + ny * batas, c), kena: true };
}

export const kecepatan = (car: Pick<Car, 'vx' | 'vy'>): number => Math.sqrt((car.vx || 0) ** 2 + (car.vy || 0) ** 2);
export const refLap = (panjang: number, cfg?: Cfg): number => toNumber(panjang, 0) / (cfg || def()).render.referensiLapPembagi;
export const ringPanjang = (ring?: Ring | null): number => 2 * Math.PI * toNumber(ring && ring.radius, 150);
