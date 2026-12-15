/* Piksel Prix: 10 sirkuit + arena latihan. Spline Catmull-Rom tertutup. Port 1:1 dari piksel-tracks.js. */
import { makeCfg, type Cfg } from './config';
import { pantulDinding, toNumber, type Car, type Surface } from './core';

interface Harmonik { k: number; a: number; p: number }
interface Bentuk { n: number; r: number; elipsX: number; elipsY: number; rot: number; harmonik: Harmonik[] }
export interface TrackDef {
  id: string; nama: string; tema: string; kesulitan: number; target: number; gerbang: number;
  bentuk: Bentuk; latihan?: boolean; titik?: [number, number][]; subdiv?: number; lebar?: number; dindingLuar?: number; rumputLebar?: number;
}
export interface Sample { x: number; y: number; s: number }
export interface Segmen { ax: number; ay: number; dx: number; dy: number; len2: number; panjang: number; tx: number; ty: number; nx: number; ny: number; s0: number }
export interface Track {
  id: string; nama: string; tema: string; kesulitan: number; latihan: boolean;
  lebar: number; dindingLuar: number; rumput: number;
  samples: Sample[]; segmen: Segmen[]; panjang: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  gerbangS: number[]; start: { x: number; y: number; theta: number };
}
export interface Near { d2: number; d: number; index: number; t: number; x: number; y: number; s: number; tx: number; ty: number; nx: number; ny: number }

const H = (k: number, a: number, p: number): Harmonik => ({ k, a, p });
const B = (n: number, r: number, elipsX: number, elipsY: number, rot: number, harmonik: Harmonik[]): Bentuk => ({ n, r, elipsX, elipsY, rot, harmonik });
const D = (id: string, nama: string, tema: string, kesulitan: number, target: number, gerbang: number, bentuk: Bentuk): TrackDef => ({ id, nama, tema, kesulitan, target, gerbang, bentuk });

export const DAFTAR: TrackDef[] = [
  D('sawah', 'Sawah Terasering', 'sawah', 1, 2400, 6, B(16, 400, 1.25, 0.85, 0.25, [H(3, 0.16, 0.4), H(5, 0.07, 1.3)])),
  D('pesisir', 'Pesisir Senja', 'pesisir', 1, 2550, 6, B(18, 420, 1.35, 0.8, 0.7, [H(2, 0.22, 0.2), H(7, 0.06, 2.0)])),
  D('teh', 'Ladang Teh', 'sawah', 2, 2600, 6, B(18, 410, 1.3, 0.9, 1.1, [H(4, 0.14, 0.6), H(7, 0.09, 2.2)])),
  D('kota', 'Kota Lama', 'kota', 2, 2700, 7, B(20, 430, 1.0, 1.15, 0.4, [H(4, 0.20, 0.8), H(9, 0.05, 0.1)])),
  D('pelabuhan', 'Pelabuhan Kapal', 'kota', 2, 2750, 7, B(20, 440, 1.2, 0.85, 1.6, [H(2, 0.18, 1.4), H(6, 0.12, 0.2)])),
  D('bromo', 'Kaldera Bromo', 'bromo', 2, 2850, 7, B(20, 450, 1.1, 0.95, 0.9, [H(3, 0.25, 1.1), H(6, 0.10, 0.5)])),
  D('pasar', 'Pasar Malam', 'kota', 3, 2900, 8, B(22, 450, 1.0, 1.05, 0.2, [H(3, 0.20, 0.9), H(9, 0.08, 1.5)])),
  D('hutan', 'Hutan Hujan', 'sawah', 3, 3000, 8, B(22, 460, 0.9, 1.2, 1.3, [H(5, 0.18, 0.3), H(8, 0.07, 1.7)])),
  D('kopi', 'Bukit Kopi', 'bromo', 3, 3150, 8, B(24, 470, 1.15, 1.0, 0.6, [H(4, 0.22, 0.2), H(7, 0.10, 2.6)])),
  D('garam', 'Gurun Garam', 'pesisir', 4, 3400, 9, B(24, 500, 1.25, 0.95, 1.9, [H(5, 0.20, 1.2), H(11, 0.06, 0.4)]))
];
export const LATIHAN: TrackDef = { id: 'latihan', nama: 'Arena Latihan A1', tema: 'sawah', kesulitan: 0, target: 0, gerbang: 0, latihan: true, bentuk: B(16, 150, 1, 1, 0, []) };

const cache: Record<string, Track> = {};
const catmull = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
const jarak = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);

function titikBentuk(b: Bentuk): { x: number; y: number }[] {
  const n = Math.max(6, toNumber(b.n, 16)), out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const th = 2 * Math.PI * i / n + toNumber(b.rot, 0);
    let r = toNumber(b.r, 400);
    for (const h of b.harmonik || []) r *= (1 + toNumber(h.a, 0) * Math.sin(toNumber(h.k, 1) * th + toNumber(h.p, 0)));
    out.push({ x: Math.cos(th) * r * toNumber(b.elipsX, 1), y: Math.sin(th) * r * toNumber(b.elipsY, 1) });
  }
  return out;
}
function panjangPolyline(pts: { x: number; y: number }[], tutup: boolean): number {
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) total += jarak(pts[i], pts[i + 1]);
  if (tutup && pts.length > 2) total += jarak(pts[pts.length - 1], pts[0]);
  return total;
}

export function buildTrack(d: TrackDef, cfg?: Cfg): Track {
  const source = cfg || makeCfg(), F = source.fisika;
  const ctrl = d.titik ? d.titik.map((p) => ({ x: p[0], y: p[1] })) : titikBentuk(d.bentuk);
  const n = ctrl.length, subdiv = Math.max(4, toNumber(d.subdiv, 10));
  const raw: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let j = 0; j < subdiv; j++) {
      const t = j / subdiv;
      raw.push({ x: catmull(p0.x, p1.x, p2.x, p3.x, t), y: catmull(p0.y, p1.y, p2.y, p3.y, t) });
    }
  }
  const target = toNumber(d.target, 0);
  if (target > 0) {
    const f = target / panjangPolyline(raw, true);
    for (const p of raw) { p.x *= f; p.y *= f; }
  }
  const samples: Sample[] = [];
  let total = 0;
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of raw) {
    bounds.minX = Math.min(bounds.minX, p.x); bounds.maxX = Math.max(bounds.maxX, p.x);
    bounds.minY = Math.min(bounds.minY, p.y); bounds.maxY = Math.max(bounds.maxY, p.y);
    samples.push({ x: p.x, y: p.y, s: total });
  }
  samples[0].s = 0;
  for (let k = 0; k < raw.length - 1; k++) { total += jarak(raw[k], raw[k + 1]); samples[k + 1].s = total; }
  total += jarak(raw[raw.length - 1], raw[0]);

  const segmen: Segmen[] = [];
  for (let m = 0; m < samples.length; m++) {
    const s1 = samples[m], s2 = samples[(m + 1) % samples.length];
    const dx = s2.x - s1.x, dy = s2.y - s1.y;
    const panjang = Math.sqrt(dx * dx + dy * dy) || 1;
    segmen.push({ ax: s1.x, ay: s1.y, dx, dy, len2: dx * dx + dy * dy, panjang, tx: dx / panjang, ty: dy / panjang, nx: -dy / panjang, ny: dx / panjang, s0: s1.s });
  }
  const lebar = Math.min(F.jalanLebarMaks || 72, Math.max(F.jalanLebarMin || 56, toNumber(d.lebar, 64)));
  const gerbang = Math.max(0, toNumber(d.gerbang, 0));
  const gerbangS: number[] = [];
  for (let g = 0; g < gerbang; g++) gerbangS.push(total * g / gerbang);
  const awal = samples[0], seg0 = segmen[0];
  return {
    id: d.id, nama: d.nama, tema: d.tema || 'sawah', kesulitan: toNumber(d.kesulitan, 1), latihan: !!d.latihan,
    lebar, dindingLuar: toNumber(d.dindingLuar, 12), rumput: toNumber(d.rumputLebar, 14),
    samples, segmen, panjang: total, bounds, gerbangS, start: { x: awal.x, y: awal.y, theta: Math.atan2(seg0.ty, seg0.tx) }
  };
}

export function byId(id?: string | null, cfg?: Cfg): Track {
  const k = id || DAFTAR[0].id;
  if (!cache[k]) {
    const d = k === LATIHAN.id ? LATIHAN : (DAFTAR.find((x) => x.id === k) || DAFTAR[0]);
    cache[k] = buildTrack(d, cfg);
  }
  return cache[k];
}
/** Buang cache (dipakai bila F2 mengubah lebar jalan). */
export function resetCache(): void { for (const k of Object.keys(cache)) delete cache[k]; }
export const semua = (cfg?: Cfg): Track[] => DAFTAR.map((d) => byId(d.id, cfg));

export function nearest(x: number, y: number, track: Track, hint?: number): Near {
  const segs = track.segmen;
  let terbaik: Near = { d2: Infinity, d: 0, index: 0, t: 0, x: 0, y: 0, s: 0, tx: 1, ty: 0, nx: 0, ny: 1 };
  const m = toNumber(hint, -1);
  const urut: number[] = [];
  const sudah = new Uint8Array(segs.length);
  if (m >= 0) for (let d = -24; d <= 24; d++) {
    const idx = (m + d + segs.length) % segs.length;
    if (!sudah[idx]) { sudah[idx] = 1; urut.push(idx); }
  }
  for (let q = 0; q < segs.length; q++) if (!sudah[q]) urut.push(q);
  for (const idx of urut) {
    const sg = segs[idx];
    let t = ((x - sg.ax) * sg.dx + (y - sg.ay) * sg.dy) / sg.len2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const cx = sg.ax + sg.dx * t, cy = sg.ay + sg.dy * t;
    const d2 = (x - cx) ** 2 + (y - cy) ** 2;
    if (d2 < terbaik.d2) terbaik = { d2, d: 0, index: idx, t, x: cx, y: cy, s: sg.s0 + sg.panjang * t, tx: sg.tx, ty: sg.ty, nx: sg.nx, ny: sg.ny };
  }
  terbaik.d = Math.sqrt(terbaik.d2);
  return terbaik;
}

export function surfaceAt(x: number, y: number, track?: Track | null, cfg?: Cfg, hint?: number): Surface & { jarak: number; s: number; indeks: number } {
  const source = cfg || makeCfg(), F = source.fisika, P = source.permukaan;
  const tr = track || byId('latihan', source);
  const near = nearest(x, y, tr, hint);
  const setengah = tr.lebar / 2;
  const jenis = near.d <= setengah ? 'aspal' : (near.d <= setengah + tr.rumput ? 'rumput' : 'dinding');
  const data = P[jenis] || { batas: 1, k: F.selipK.aspal, getar: 0 };
  return {
    jenis, jarak: near.d, batas: data.batas,
    k: F.selipK[jenis === 'rumput' ? 'rumput' : 'aspal'] || data.k || 9,
    getar: data.getar || 0, s: near.s, indeks: near.index
  };
}

export function collideWall(car: Car, track?: Track | null, cfg?: Cfg, hint?: number): { car: Car; kena: boolean } {
  const source = cfg || makeCfg();
  const tr = track || byId('latihan', source);
  const near = nearest(car.x, car.y, tr, hint);
  const batas = tr.lebar / 2 + tr.dindingLuar;
  if (near.d <= batas || near.d === 0) return { car, kena: false };
  const nx = (car.x - near.x) / near.d, ny = (car.y - near.y) / near.d;
  return { car: pantulDinding(car, nx, ny, near.x + nx * batas, near.y + ny * batas, source), kena: true };
}

export function startCar(track?: Track | null, cfg?: Cfg): Car {
  const source = cfg || makeCfg();
  const tr = track || byId('latihan', source);
  return { x: tr.start.x, y: tr.start.y, theta: tr.start.theta, vx: 0, vy: 0, steer: 0, omega: 0, nitro: source.fisika.nitro.kapasitas || 100, nitroAktif: false, slipDerajat: 0, permukaan: 'aspal' };
}
export const progress = (car: Car, track: Track, hint?: number): number => nearest(car.x, car.y, track, hint).s;
