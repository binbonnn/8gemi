import { describe, expect, it } from 'vitest';
import { KataMatch, type KFx, type KMode } from '../src/games/kata/match';
import type { Bus, NetDoc, Seat } from '../src/engine/net';

/* Dua KataMatch dihubungkan bus memori dengan jam palsu: tanpa jaringan, tanpa Firebase. */
class Clock {
  now = 0; private q: { at: number; n: number; fn: () => void }[] = []; private n = 0;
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
const WORDS = ['halus', 'mawar', 'kapal'];
function rig(mode: KMode, o: { diam?: boolean; latency?: number } = {}) {
  const clock = new Clock(), lat = o.latency ?? 30;
  const doc: any = { host: { ready: false }, guest: { ready: false } };
  const ends = { sandi: [] as [Seat, boolean][], coop: [] as [Seat, number, number, number][] };
  const reacts: [Seat, string][] = [];
  const m = {} as Record<Seat, KataMatch>;
  const mkBus = (seat: Seat): Bus => ({
    seat: () => seat, snapshot: () => null as unknown as NetDoc,
    async send(type, data) {
      const peer: Seat = seat === 'host' ? 'guest' : 'host';
      clock.after(lat, () => ({ kata: () => m[peer].onKata(data), tebakan: () => m[peer].onTebakan(data), selesai: () => m[peer].onSelesai(data), lanjut: () => m[peer].onLanjut(data as any),
        giliran: () => m[peer].onGiliran(data), ketik: () => m[peer].onKetik(data), usul: () => m[peer].onUsul(data), reaksi: () => m[peer].onReaksi(data) } as Record<string, () => void>)[type]?.());
    },
    async patch(u) {
      for (const [k, v] of Object.entries(u)) { const p = k.split('.'); if (p.length === 2) doc[p[0]!][p[1]!] = v; }
      clock.after(lat, () => { m.host.onDoc({ ...doc, host: { ...doc.host }, guest: { ...doc.guest } } as NetDoc); m.guest.onDoc({ ...doc, host: { ...doc.host }, guest: { ...doc.guest } } as NetDoc); });
    }
  });
  const fx = (seat: Seat): KFx => ({ changed() {}, toast() {}, reaction: (e) => reacts.push([seat, e]), sfx() {}, sandiEnd: (w) => ends.sandi.push([seat, w]), coopEnd: (b, t, k) => ends.coop.push([seat, b, t, k]) });
  for (const seat of ['host', 'guest'] as Seat[])
    m[seat] = new KataMatch({ bus: mkBus(seat), fx: fx(seat), after: (ms, fn) => clock.after(ms, fn), now: () => clock.now, pickWords: () => WORDS.slice() }, { mode, seat, epoch: 777, code: 'ABCDE', diam: !!o.diam });
  return { clock, m, ends, reacts, async start() { m.host.sendReady(); m.guest.sendReady(); await clock.run(500); } };
}

describe('Balapan Sandi: protokol dua sisi', () => {
  it('3 ronde: host menang tiap ronde; kedua sisi sepakat; kata baru terbuka di akhir; papan lawan hanya status', async () => {
    const t = rig('sandi'); await t.start();
    for (let r = 1; r <= 3; r++) {
      expect(t.m.host.layar).toBe('play'); expect(t.m.guest.layar).toBe('play');
      expect(t.m.host.kata).toBe(WORDS[r - 1]); expect(t.m.guest.kata).toBe(WORDS[r - 1]);
      t.m.host.guess(WORDS[r - 1]!);
      for (let i = 0; i < 6; i++) t.m.guest.guess('zzzzz');
      await t.clock.run(2000);
      expect(t.m.host.layar).toBe('result'); expect(t.m.guest.layar).toBe('result');
      expect(t.m.guest.sandiRes!.final).toBe(r === 3);
      expect(t.m.host.sandiRes!.skor).toEqual(t.m.guest.sandiRes!.skor);
      if (r < 3) { expect(t.m.guest.sandiRes!.kata).toBeNull(); t.m.host.nextRound(); await t.clock.run(500); }
    }
    expect(t.m.host.skor.guest).toBe(0); expect(t.m.host.skor.host).toBeGreaterThan(0);
    expect(t.m.guest.sandiRes!.kata).toBe(WORDS[2]);
    expect(t.ends.sandi.sort()).toEqual([['guest', false], ['host', true]]);
    expect(t.m.guest.oppRows).toEqual([['H', 'H', 'H', 'H', 'H']]); // ronde 3: satu tebakan host, hanya status
  });
  it('papan lawan menerima status saja', async () => {
    const t = rig('sandi'); await t.start();
    t.m.host.guess('zzzzz'); await t.clock.run(200);
    expect(t.m.guest.oppRows).toEqual([['A', 'A', 'A', 'A', 'A']]);
    expect(JSON.stringify(t.m.guest.oppRows)).not.toMatch(/z/);
  });
  it('waktu 4 menit habis: kedua sisi selesai skor 0 dan sepakat', async () => {
    const t = rig('sandi'); await t.start();
    await t.clock.run(241000);
    expect(t.m.host.layar).toBe('result'); expect(t.m.guest.layar).toBe('result');
    expect(t.m.host.sandiRes!.skor).toEqual({ host: 0, guest: 0 });
  });
  it('seri: tidak ada pemenang yang dicatat', async () => {
    const t = rig('sandi'); await t.start();
    for (let r = 1; r <= 3; r++) { await t.clock.run(241000); if (r < 3) { t.m.host.nextRound(); await t.clock.run(100); } }
    expect(t.ends.sandi.every(([, w]) => !w)).toBe(true);
  });
  it('pesan epoch lain diabaikan', async () => {
    const t = rig('sandi'); await t.start();
    t.m.guest.onTebakan({ epoch: 1, ronde: 1, status: ['H', 'H', 'H', 'H', 'H'] });
    expect(t.m.guest.oppRows.length).toBe(0);
  });
});

describe('Co-op Bergantian: protokol dua sisi', () => {
  it('giliran bergantian, tebakan salah mengembalikan giliran segera, 3 kata selesai, bintang sama di kedua sisi', async () => {
    const t = rig('coop'); await t.start();
    expect(t.m.host.giliran).toBe('host'); expect(t.m.guest.giliran).toBe('host');
    t.m.host.guess('zzzzz'); await t.clock.run(200);
    expect(t.m.guest.giliran).toBe('guest'); expect(t.m.guest.rows.length).toBe(1); // PERBAIKAN: tak perlu menunggu 45 dtk
    t.m.guest.guess('halus'); await t.clock.run(300);
    expect(t.m.host.index).toBe(1); expect(t.m.guest.index).toBe(1);
    expect(t.m.guest.rows.length).toBe(0);
    for (let k = 1; k < 3; k++) {
      const who = t.m.host.giliran === 'host' ? t.m.host : t.m.guest;
      who.guess(WORDS[k]!); await t.clock.run(300);
    }
    expect(t.m.host.layar).toBe('result'); expect(t.m.guest.layar).toBe('result');
    expect(t.m.host.coopRes).toEqual(t.m.guest.coopRes);
    expect(t.m.host.coopRes!.total).toBe(4);
    expect(t.ends.coop.length).toBe(2); expect(t.ends.coop[0]![3]).toBe(3);
  });
  it('waktu 45 dtk habis: giliran dioper oleh host', async () => {
    const t = rig('coop'); await t.start();
    await t.clock.run(45200);
    expect(t.m.host.giliran).toBe('guest'); expect(t.m.guest.giliran).toBe('guest');
    expect(t.m.guest.isMyTurn).toBe(true); expect(t.m.host.isMyTurn).toBe(false);
  });
  it('bukan giliranmu: tebakan ditolak', async () => {
    const t = rig('coop'); await t.start();
    expect(t.m.guest.guess('halus')).toBeNull();
  });
  it('usul: maks 2, diterima mengisi input, Sandi Diam menolak', async () => {
    const t = rig('coop'); await t.start();
    expect(t.m.guest.suggest('mawar')).toBe(true); expect(t.m.guest.suggest('kapal')).toBe(true); expect(t.m.guest.suggest('halus')).toBe(false);
    await t.clock.run(200);
    expect(t.m.host.usul.length).toBe(2);
    t.m.host.accept(t.m.host.usul[0]!.id); expect(t.m.host.input).toBe('mawar'); expect(t.m.host.usul.length).toBe(1);
    t.m.host.ignore(t.m.host.usul[0]!.id); expect(t.m.host.usul.length).toBe(0);
    const d = rig('coop', { diam: true }); await d.start();
    expect(d.m.guest.suggest('mawar')).toBe(false);
  });
  it('pratinjau ketik dan reaksi sampai ke pasangan', async () => {
    const t = rig('coop'); await t.start();
    t.m.host.typing('h'); t.m.host.typing('ha'); await t.clock.run(300);
    expect(t.m.guest.typed).toBe('ha'); // ketikan cepat: teks terakhir tetap sampai
    t.m.guest.react('🚀'); await t.clock.run(100);
    expect(t.reacts).toContainEqual(['host', '🚀']);
  });
  it('pasangan keluar saat main: layar gone; setelah hasil tidak berubah', async () => {
    const t = rig('coop'); await t.start();
    t.m.guest.onPeerLeft(); expect(t.m.guest.layar).toBe('gone');
    const s = rig('sandi'); await s.start(); await s.clock.run(241000);
    s.m.host.onPeerLeft(); expect(s.m.host.layar).toBe('result');
  });
});
