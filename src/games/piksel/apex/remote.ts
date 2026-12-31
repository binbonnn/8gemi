// @ts-nocheck
/** Mobil yang digerakkan perangkat lain (duel): kemas keadaan, perkiraan posisi, label nama. */
import * as THREE from 'three';
import { GLOW } from './realism';
import { LAJU, S } from './state';

/** Jumlah angka per mobil. Array datar: Firestore tidak menerima array di dalam array. */
export const PANJANG = 10;
const bulat = (v: number): number => Math.round(v * 100) / 100;

export function kemas(c): number[] {
  return [bulat(c.x), bulat(c.z), bulat(c.angle), bulat(c.speed), c.sampleIdx, c.lap, c.maxSec, Math.round(c.totalProg * 1e4) / 1e4,
    (c.boosting ? 1 : 0) + (c.braking ? 2 : 0), c.finishTimeMs === null ? -1 : Math.round(c.finishTimeMs)];
}

/** Terapkan data `d` berumur `umur` detik: maju mengikuti lintasan lalu dihaluskan. */
export function terapkan(car, d: number[], umur: number, dt: number): void {
  const [x, z, angle, speed, idx, lap, maxSec, prog, flag, finis] = d;
  const s = S.trackData.samples, n = s.length, a = s[((idx % n) + n) % n], b = s[(((idx + 1) % n) + n) % n];
  if (!a) return;
  const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const lat = (x - a.x) * a.nx + (z - a.z) * a.nz;
  const maju = finis >= 0 ? 0 : speed * Math.min(umur, 1.2) * LAJU;
  const k = ((x - a.x) * a.tx + (z - a.z) * a.tz + maju) / L, i = Math.floor(k), f = k - i;
  const p = s[(((idx + i) % n) + n) % n], q = s[(((idx + i + 1) % n) + n) % n];
  const tx = p.x + (q.x - p.x) * f + p.nx * lat, tz = p.z + (q.z - p.z) * f + p.nz * lat;
  // Lompat langsung bila terlalu jauh (mis. setelah sinyal putus).
  const h = Math.hypot(tx - car.x, tz - car.z) > 30 ? 1 : 1 - Math.exp(-dt * 8);
  car.x += (tx - car.x) * h; car.z += (tz - car.z) * h;
  const putar = angle + (p.angle - a.angle) - car.angle;
  car.angle += Math.atan2(Math.sin(putar), Math.cos(putar)) * h;
  car.speed = speed; car.vx = Math.sin(car.angle) * speed; car.vz = Math.cos(car.angle) * speed;
  car.sampleIdx = car.prevIdx = (((idx + i) % n) + n) % n;
  car.lap = lap; car.maxSec = maxSec; car.totalProg = prog + maju / L / n;
  car.boosting = (flag & 1) > 0; car.braking = (flag & 2) > 0;
  if (finis >= 0) { car.finished = true; car.finishTimeMs = finis; }
  car.visual.group.position.set(car.x, 0.08, car.z);
  car.visual.group.rotation.y = car.angle;
  car.visual.tailMat.color.setHex(car.braking ? 0xff0033 : 0xaa1122).convertSRGBToLinear().multiplyScalar(car.braking ? GLOW : 1.3);
  car.visual.flames[0].visible = car.visual.flames[1].visible = car.boosting;
}

/** Nama lawan melayang di atas mobilnya. */
export function labelNama(car, nama: string): void {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(248, g.measureText(nama).width + 32);
  g.fillStyle = 'rgba(6,78,59,.88)'; g.fillRect((256 - w) / 2, 8, w, 48);
  g.fillStyle = '#fff'; g.fillText(nama, 128, 33, 232);
  const map = new THREE.CanvasTexture(c); map.encoding = THREE.sRGBEncoding;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, fog: false }));
  sp.scale.set(5, 1.25, 1); sp.position.y = 3.6; sp.renderOrder = 10;
  car.visual.group.add(sp);
}
