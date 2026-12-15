/* Piksel Prix: satu sesi balapan/latihan. Murni (tanpa DOM): dipakai view dan diuji langsung. */
import type { Cfg } from './config';
import * as C from './core';
import * as T from './tracks';

export const LAP_TOTAL = 3;
export type Aksi = 'gas' | 'rem' | 'kiri' | 'kanan' | 'drift' | 'nitro';
export const AKSI: Aksi[] = ['gas', 'rem', 'kiri', 'kanan', 'drift', 'nitro'];
export interface Balapan { lap: number; nextGate: number; lastS: number; indeks: number; selesai: boolean; total: number }
export interface Waktu { total: number; penalti: number; tabrakan: number; jarak: number; tercepat: number }
export interface SesiOpsi { trackId: string; cfg: Cfg; mobilId: string; tuning: Partial<Record<'mesin' | 'ban' | 'rem' | 'turbo', number>>; gasManual: boolean; halus: boolean }

export class Sesi {
  track: T.Track; cfg: Cfg; stats: C.Stats; gasManual: boolean; halus: boolean;
  mobil: C.Car; prev: C.Car; kamera: { x: number; y: number };
  input: Record<Aksi, boolean> = { gas: false, rem: false, kiri: false, kanan: false, drift: false, nitro: false };
  balapan: Balapan; waktu: Waktu = { total: 0, penalti: 0, tabrakan: 0, jarak: 0, tercepat: 0 };
  diamDetik = 0; dindingKena = false; selesai = false; akum = 0;

  constructor(o: SesiOpsi) {
    this.cfg = o.cfg; this.gasManual = o.gasManual; this.halus = o.halus;
    this.track = T.byId(o.trackId, o.cfg);
    this.stats = C.carStats(o.mobilId, o.tuning, o.cfg);
    this.mobil = T.startCar(this.track, o.cfg);
    this.prev = { ...this.mobil };
    this.kamera = { x: this.mobil.x, y: this.mobil.y };
    this.balapan = { lap: 1, nextGate: 1, lastS: 0, indeks: 0, selesai: false, total: this.track.gerbangS.length };
  }
  get latihan(): boolean { return this.track.latihan; }
  get waktuAkhir(): number { return this.waktu.total + this.waktu.penalti; }
  clearInput(): void { for (const k of AKSI) this.input[k] = false; }

  private gateBerikutnya(s: number): number {
    const g = this.track.gerbangS;
    for (let i = 1; i < g.length; i++) if (g[i] > s) return i;
    return g.length;
  }
  reset(penalti: boolean): void {
    const m = this.mobil;
    const near = T.nearest(m.x, m.y, this.track, this.balapan.indeks);
    m.x = near.x; m.y = near.y; m.theta = Math.atan2(near.ty, near.tx);
    m.vx = 0; m.vy = 0; m.steer = 0; m.omega = 0;
    this.prev = { ...m }; this.diamDetik = 0;
    this.balapan.indeks = near.index; this.balapan.lastS = near.s; this.balapan.nextGate = this.gateBerikutnya(near.s);
    if (penalti) this.waktu.penalti += this.cfg.fisika.resetPenalti;
  }
  private gates(s: number): void {
    const b = this.balapan, tr = this.track;
    if (tr.latihan || b.selesai) return;
    const g = tr.gerbangS, total = tr.panjang;
    if (s - b.lastS < -total / 2) {
      if (b.nextGate >= g.length) { b.lap++; b.nextGate = 1; }
    } else {
      while (b.nextGate < g.length && s >= g[b.nextGate] && b.lastS < g[b.nextGate]) b.nextGate++;
      if (b.nextGate >= g.length && b.lastS > total * 0.8 && s < total * 0.2) { b.lap++; b.nextGate = 1; }
    }
    b.lastS = s;
    if (b.lap > LAP_TOTAL) { b.selesai = true; this.selesai = true; }
  }
  /** Satu langkah tetap. */
  step(dt: number): void {
    if (this.selesai) return;
    const cfg = this.cfg, tr = this.track, hint = this.balapan.indeks;
    this.prev = { ...this.mobil };
    const surf = T.surfaceAt(this.mobil.x, this.mobil.y, tr, cfg, hint);
    const inp = { ...this.input };
    if (!this.gasManual && !inp.rem) inp.gas = true;
    const mobil = C.stepCar(this.mobil, inp, cfg, surf, dt, this.stats);
    const tab = T.collideWall(mobil, tr, cfg, hint);
    this.mobil = tab.car;
    if (tab.kena && !this.dindingKena) this.waktu.tabrakan++;
    this.dindingKena = tab.kena;
    const laju = C.kecepatan(this.mobil);
    this.waktu.jarak += laju * dt; this.waktu.total += dt;
    this.waktu.tercepat = Math.max(this.waktu.tercepat, laju);
    this.diamDetik = laju < 1 ? this.diamDetik + dt : 0;
    if (this.diamDetik > cfg.fisika.diamMaksDetik) this.reset(false);
    const near = T.nearest(this.mobil.x, this.mobil.y, tr, hint);
    this.balapan.indeks = near.index;
    this.gates(near.s);
    const F = cfg.fisika;
    const tx = this.mobil.x + Math.cos(this.mobil.theta) * F.kamera.lookAhead;
    const ty = this.mobil.y + Math.sin(this.mobil.theta) * F.kamera.lookAhead;
    const h = this.halus ? 1 - Math.exp(-dt / F.kamera.peredam) : 1;
    this.kamera.x += (tx - this.kamera.x) * h; this.kamera.y += (ty - this.kamera.y) * h;
  }
  /** Akumulator waktu tetap; mengembalikan fraksi interpolasi 0..1. Maksimum 6 langkah per frame. */
  tick(dt: number): number {
    const langkah = this.cfg.fisika.langkah || 1 / 60;
    this.akum += dt;
    let n = 0;
    while (this.akum >= langkah && n < 6) { this.step(langkah); this.akum -= langkah; n++; if (this.selesai) break; }
    if (n >= 6) this.akum = 0;
    return Math.min(1, Math.max(0, this.akum / langkah));
  }
}
