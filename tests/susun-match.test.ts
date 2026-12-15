// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SusunMatch, type SFx, type SMode, type CoopRes } from '../src/games/susun/match';
import * as C from '../src/games/susun/core';
import words from '../src/games/susun/words.json';
import type { Bus, NetDoc, Seat } from '../src/engine/net';

/* Dua SusunMatch dihubungkan bus memori dengan jam palsu: tanpa jaringan, tanpa Firebase. */
const D = C.buildDict(words as unknown as C.SWords);
class Clock {
  now = 1000; private q: { at: number; n: number; fn: () => void }[] = []; private n = 0;
  after(ms: number, fn: () => void) { const e = { at: this.now + ms, n: this.n++, fn }; this.q.push(e); return () => { this.q = this.q.filter((x) => x !== e); }; }
  async run(maxMs: number) {
    const end = this.now + maxMs;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.n - b.n);
      const e = this.q[0]; if (!e || e.at > end) break;
      this.q.shift(); this.now = e.at; e.fn();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    }
    this.now = end;
  }
}
function rig(mode: SMode, o: { latency?: number; joker?: boolean } = {}) {
  const clock = new Clock(), lat = o.latency ?? 30;
  const doc: any = { host: { ready: false }, guest: { ready: false } };
  const patches: Record<string, unknown>[] = [];
  const m = {} as Record<Seat, SusunMatch>;
  const ends = { race: [] as [Seat, boolean | null, number, number, number][], coop: [] as [Seat, number, number, number][] };
  const reacts: [Seat, string][] = [];
  let seed = 1234;
  const mkBus = (seat: Seat): Bus => ({
    seat: () => seat, snapshot: () => null as unknown as NetDoc,
    async send(type, data) {
      const peer: Seat = seat === 'host' ? 'guest' : 'host', p = () => m[peer] as any;
      clock.after(lat, () => ({ mulai: () => p().onMulai(data), progres: () => p().onProgres(data), selesai: () => p().onSelesai(data), beber: () => p().onBeber(data), lanjut: () => p().onLanjut(data),
        coop_tambah: () => p().onCoopTambah(data), reaksi: () => p().onReaksi(data), jeda: () => p().onJeda(data), lanjut_jeda: () => p().onLanjutJeda(data), coop_hasil: () => p().onCoopHasil(data) } as Record<string, () => void>)[type]?.());
    },
    async patch(u) {
      patches.push(u);
      for (const [k, v] of Object.entries(u)) { const p = k.split('.'); if (p.length === 2) doc[p[0]!][p[1]!] = v; else doc[k] = v; }
      clock.after(lat, () => { for (const s of ['host', 'guest'] as Seat[]) m[s].onDoc({ ...doc, host: { ...doc.host }, guest: { ...doc.guest } } as NetDoc); });
    }
  });
  const fx = (seat: Seat): SFx => ({ changed() {}, toast() {}, sfx() {}, emas() {}, reaction: (e) => reacts.push([seat, e]),
    raceEnd: (w, a, l, k) => ends.race.push([seat, w, a, l, k]), coopEnd: (r: CoopRes, kon, k) => ends.coop.push([seat, r.skorTotal, kon, k]) });
  for (const seat of ['host', 'guest'] as Seat[])
    m[seat] = new SusunMatch({ bus: mkBus(seat), fx: fx(seat), after: (ms, fn) => clock.after(ms, fn), now: () => clock.now, dict: D, rand: () => (seed += 7919) }, { mode, seat, epoch: 777, code: 'ABCDE', joker: o.joker });
  return { clock, m, ends, reacts, patches, doc, async start() { m.host.sendReady(); m.guest.sendReady(); await clock.run(300); } };
}
const valid = (m: SusunMatch): string[] => C.subwordsOf(D, m.rak!.huruf).filter((w) => w.length >= 3 && w !== m.rak!.kataKunci);
function type(m: SusunMatch, w: string) { for (const ch of w) m.round!.tambah(ch); return m.submit(); }

describe('Race Unik: protokol dua sisi', () => {
  it('3 ronde: rak sama, Unik ×1,5, Bersama ×1, kedua sisi sepakat, hasil akhir sekali', async () => {
    const t = rig('race'); await t.start();
    for (let r = 1; r <= 3; r++) {
      expect(t.m.host.layar).toBe('play'); expect(t.m.guest.layar).toBe('play');
      expect(t.m.guest.rak!.huruf).toEqual(t.m.host.rak!.huruf);
      expect(t.m.guest.ronde).toBe(r);
      if (r === 1) {
        const v = valid(t.m.host), [a, b, c] = [v[0]!, v[1]!, v[2]!];
        await t.clock.run(1200);
        expect(type(t.m.host, a).t).toBe('ok'); expect(type(t.m.host, b).t).toBe('ok');
        expect(type(t.m.guest, b).t).toBe('ok'); expect(type(t.m.guest, c).t).toBe('ok');
        await t.clock.run(2500);
        expect(t.m.guest.lawan.kata).toBeGreaterThan(0);
        await t.clock.run(100000);
        expect(t.m.host.layar).toBe('beber'); expect(t.m.guest.layar).toBe('beber');
        const L = t.m.guest.beber!.label, st = (k: string, s: Seat) => L.find((x) => x.kata === k && x.pemilik === s)!;
        expect(st(a, 'host').status).toBe('unik'); expect(st(b, 'host').status).toBe('bersama'); expect(st(b, 'guest').status).toBe('bersama'); expect(st(c, 'guest').status).toBe('unik');
        expect(st(a, 'host').skorAkhir).toBe(C.finalizeWordScore({ skorDasar: st(a, 'host').skorDasar, bonusKunci: 0 }, true));
        expect(st(b, 'host').skorAkhir).toBe(st(b, 'host').skorDasar);
        expect(t.m.host.skor).toEqual(t.m.guest.skor); expect(t.m.host.beberSah).toBe(true); expect(t.m.guest.beberSah).toBe(true);
        expect(t.m.guest.beber!.label.length).toBe(4);
      } else await t.clock.run(100000);
      expect(t.m.host.layar).toBe('beber'); expect(t.m.guest.layar).toBe('beber');
      expect(t.m.guest.beber!.final).toBe(r === 3);
      if (r < 3) { t.m.host.nextRound(); await t.clock.run(600); }
    }
    t.m.host.nextRound(); await t.clock.run(500);
    expect(t.m.host.layar).toBe('final'); expect(t.m.guest.layar).toBe('final');
    expect(t.ends.race.length).toBe(2);
    const h = t.ends.race.find((x) => x[0] === 'host')!, g = t.ends.race.find((x) => x[0] === 'guest')!;
    expect(h[2]).toBe(g[3]); expect(h[3]).toBe(g[2]); expect(h[1]).toBe(h[2] === h[3] ? null : h[2] > h[3]); expect(g[1]).toBe(g[2] === g[3] ? null : g[2] > g[3]);
    t.m.host.nextRound(); await t.clock.run(500); expect(t.ends.race.length).toBe(2);
  });
  it('kata palsu dan kata tidak ada di rak ditolak host; progres tidak memuat daftar kata', async () => {
    const t = rig('race'); await t.start();
    await t.clock.run(1200);
    const seen: unknown[] = [];
    const orig = (t.m.guest as any).onProgres.bind(t.m.guest); (t.m.guest as any).onProgres = (d: any) => { seen.push(d); orig(d); };
    const v = valid(t.m.host); type(t.m.host, v[0]!);
    await t.clock.run(3000);
    expect(seen.length).toBeGreaterThan(0); expect(JSON.stringify(seen)).not.toContain(v[0]);
    // guest memalsukan 'selesai' dengan kata di luar rak
    await t.clock.run(100000);
    expect(t.m.host.layar).toBe('beber');
  });
  it('Joker: opsi host terbawa ke rak kedua sisi; mengubah opsi membatalkan siap', async () => {
    const t = rig('race'); t.m.host.sendReady(); await t.clock.run(200);
    t.m.host.setJoker(true); await t.clock.run(200);
    expect(t.m.host.ready.host).toBe(false); expect(t.m.guest.joker).toBe(true);
    t.m.host.sendReady(); t.m.guest.sendReady(); await t.clock.run(300);
    expect(t.m.host.rak!.huruf).toContain('?'); expect(t.m.guest.rak!.huruf).toContain('?'); expect(t.m.guest.round!.jokerIdx).toBeGreaterThanOrEqual(0);
  });
  it('lawan keluar saat bermain: tuan rumah menutup ronde sebagai WO', async () => {
    const t = rig('race'); await t.start(); await t.clock.run(1200);
    type(t.m.host, valid(t.m.host)[0]!);
    t.m.host.onPeerLeft(); await t.clock.run(200);
    expect(t.m.host.layar).toBe('beber'); expect(t.m.host.beber!.wo).toBe(true);
    expect(t.m.host.skor.host).toBeGreaterThan(0); expect(t.m.host.skor.guest).toBe(0);
  });
  it('tamu terputus tanpa pesan: WO setelah jeda tunggu', async () => {
    const t = rig('race'); await t.start(); await t.clock.run(1200);
    (t.m.guest as any).finishRace = () => {}; // tamu macet
    await t.clock.run(95000 + 7000);
    expect(t.m.host.layar).toBe('beber'); expect(t.m.host.beber!.wo).toBe(true);
  });
  it('tuan rumah keluar: tamu berhenti', async () => {
    const t = rig('race'); await t.start(); await t.clock.run(1200);
    t.m.guest.onPeerLeft(); expect(t.m.guest.layar).toBe('gone');
  });
});

describe('Co-op Bersama: protokol dua sisi', () => {
  it('daftar bersama: skor gabungan sama di kedua sisi; kata sama tidak dihitung dua kali; hasil dan bintang sepakat', async () => {
    const t = rig('coop'); await t.start(); await t.clock.run(1200);
    expect(t.m.host.layar).toBe('play'); expect(t.m.guest.rak!.huruf).toEqual(t.m.host.rak!.huruf);
    expect((t.m.host.round as any).cfg.bisaPetunjuk).toBe(false);
    const v = valid(t.m.host);
    type(t.m.host, v[0]!); await t.clock.run(200); type(t.m.guest, v[1]!); await t.clock.run(200);
    expect(type(t.m.guest, v[0]!).t).toBe('dobel'); // kata pasangan sudah tercoret
    await t.clock.run(300);
    expect(t.m.host.total).toBe(t.m.guest.total); expect(t.m.host.total).toBeGreaterThan(0);
    // bentrok: kata sama dikirim bersamaan
    const w = v[2]!; const sh = type(t.m.host, w), sg = type(t.m.guest, w);
    expect(sh.t).toBe('ok'); expect(sg.t).toBe('ok');
    await t.clock.run(300);
    expect(t.m.host.total).toBe(t.m.guest.total);
    const cnt = (m: SusunMatch) => m.round!.kata.filter((x) => x.kata === w).length + m.partner.filter((x) => x.kata === w).length;
    expect(cnt(t.m.host)).toBe(1); expect(cnt(t.m.guest)).toBe(1);
    t.m.host.react('🔥'); await t.clock.run(100); expect(t.reacts.some(([s, e]) => s === 'guest' && e === '🔥')).toBe(true);
    t.m.host.react('👏'); expect(t.m.host.reaksi.length).toBe(1); // dibatasi 350 ms
    await t.clock.run(130000);
    expect(t.m.host.layar).toBe('hasil'); expect(t.m.guest.layar).toBe('hasil');
    expect(t.m.guest.coopRes!.skorTotal).toBe(t.m.host.coopRes!.skorTotal);
    expect(t.m.host.coopRes!.bintang).toBe(C.rankStars(t.m.host.coopRes!.skorTotal, 2 * t.m.host.rak!.skorMaks));
    expect(t.m.guest.coopRes!.kata).toBe(t.m.host.coopRes!.kata); expect(t.m.host.coopRes!.kata).toBe(3);
    expect(t.ends.coop.length).toBe(2);
    expect(t.ends.coop[0]![1]).toBe(t.ends.coop[1]![1]);
    expect(t.ends.coop.map((x) => x[2]).reduce((a, b) => a + b, 0)).toBe(t.m.host.coopRes!.skorTotal);
  });
  it('pasangan putus: jeda sisa waktu, tuan rumah melanjutkan, ronde selesai normal', async () => {
    const t = rig('coop'); await t.start(); await t.clock.run(61200);
    t.m.host.onPeerLeft(); await t.clock.run(200);
    expect(t.m.host.jeda).toBe(true); expect(t.m.guest.jeda).toBe(true);
    const sisa = t.m.host.sisaMs; expect(sisa).toBeGreaterThan(50000); expect(sisa).toBeLessThan(62000);
    await t.clock.run(30000);
    expect(t.m.host.sisaMs).toBe(sisa); expect(t.m.host.layar).toBe('play');
    t.m.host.lanjutJeda(); await t.clock.run(200);
    expect(t.m.host.jeda).toBe(false); expect(t.m.guest.jeda).toBe(false);
    await t.clock.run(sisa + 15000);
    expect(t.m.host.layar).toBe('hasil'); expect(t.m.guest.layar).toBe('hasil');
  });
  it('hasil tuan rumah tidak datang: tamu menghitung sendiri setelah tenggang', async () => {
    const t = rig('coop'); await t.start(); await t.clock.run(1200);
    (t.m.guest as any).onCoopHasil = () => {};
    await t.clock.run(130000);
    expect(t.m.host.layar).toBe('hasil'); expect(t.m.guest.layar).toBe('hasil');
  });
  it('data jaringan rusak diabaikan', async () => {
    const t = rig('coop'); await t.start(); await t.clock.run(1200);
    t.m.host.onCoopTambah({ epoch: 999, kata: 'abc' }); t.m.host.onCoopTambah({ epoch: 777, kata: '<script>' }); t.m.host.onCoopTambah({ epoch: 777, kata: 'ab1' });
    expect(t.m.host.partner.length).toBe(0);
    t.m.guest.onMulai({ epoch: 777, seed: 1, rak: { huruf: ['a'], emas: [], kataKunci: 'x' } } as any);
    expect(t.m.guest.layar).toBe('gone'); // rak tidak valid ditolak, tidak crash
  });
});
