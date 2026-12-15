/* Penjadwal fase satu-per-satu (brief → observe → hide/scan/… → recall). Murni: waktu disuntik lewat tick(dt). */

export interface PhaseEvent { at: number; fn: () => void }
export interface PhaseOpts { events?: PhaseEvent[]; onEnd?: () => void }
export interface Phase { name: string; dur: number; t: number }

export class Phases {
  private cur: (Phase & { events: Array<PhaseEvent & { done: boolean }>; onEnd?: () => void }) | null = null;

  get phase(): Phase | null { return this.cur; }
  start(name: string, dur: number, o: PhaseOpts = {}): void {
    this.cur = { name, dur, t: 0, events: (o.events ?? []).map((e) => ({ ...e, done: false })), onEnd: o.onEnd };
  }
  /** Hentikan fase tanpa memanggil onEnd; mengembalikan waktu yang sudah berjalan. */
  stop(): number { const t = this.cur?.t ?? 0; this.cur = null; return t; }
  /** Loncat ke akhir fase (lewati). onEnd dipanggil pada tick berikutnya. */
  skip(): void { if (this.cur) this.cur.t = this.cur.dur; }

  tick(dt: number): void {
    const p = this.cur;
    if (!p) return;
    p.t += dt;
    for (const e of p.events) {
      if (!e.done && p.t >= e.at) { e.done = true; e.fn(); if (this.cur !== p) return; }
    }
    if (p.t >= p.dur) { this.cur = null; p.onEnd?.(); }
  }
}
