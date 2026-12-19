import { describe, expect, it } from 'vitest';
import { Match, type CardId, type MatchUi, type Mode, type Plan, type RoundPayload } from '../src/games/refleks/match';
import type { Bus, NetDoc, Seat } from '../src/engine/net';
import type { TrialResult } from '../src/games/refleks/trial';

/* Dua Match dihubungkan bus memori dengan jam palsu: tidak ada jaringan, tidak ada Firebase. */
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
interface Script { ms: (round: number, seat: Seat, plan: Plan) => Partial<TrialResult> & { ms: number }; card?: (round: number, seat: Seat) => CardId | null }
function rig(mode: Mode, script: Script, o: { latency?: number; echo?: boolean } = {}) {
  const clock = new Clock(); const lat = o.latency ?? 30;
  const log: Record<Seat, { rounds: RoundPayload[]; finals: any[]; plans: Plan[]; pickers: number[]; foots: string[]; notes: string[]; lobby: number }> = {
    host: { rounds: [], finals: [], plans: [], pickers: [], foots: [], notes: [], lobby: 0 }, guest: { rounds: [], finals: [], plans: [], pickers: [], foots: [], notes: [], lobby: 0 }
  };
  const matches = {} as Record<Seat, Match>;
  const mkBus = (seat: Seat): Bus => ({
    seat: () => seat, snapshot: () => null as unknown as NetDoc,
    async send(type, data) { const peer = seat === 'host' ? 'guest' : 'host'; clock.after(lat, () => dispatch(matches[peer], type, { ...data, from: seat })); },
    async patch(u) { if (o.echo) matches[seat].onDoc({ status: u.status, winner: u.winner } as NetDoc); }
  });
  const dispatch = (m: Match, type: string, d: any) => {
    ({ ready: () => m.onReady(d), 'cards-phase': () => m.onCardsPhase(d), card: () => m.onCard(d), start: () => m.onStart(d), result: () => m.onResult(d), 'round-end': () => m.onRoundEnd(d), finish: () => m.onFinish(d), leave: () => m.onPeerLeft('leave') } as Record<string, () => void>)[type]?.();
  };
  const mkUi = (seat: Seat): MatchUi => ({
    lobby: () => { log[seat].lobby++; }, practice: (done) => { clock.after(100, done); },
    cardPicker: (_u, round, pick) => { log[seat].pickers.push(round); const c = script.card?.(round, seat) ?? null; clock.after(200, () => pick(c)); },
    cardWait: () => {}, play: (plan, o2) => {
      log[seat].plans.push(plan);
      const r = script.ms(plan.round, seat, plan);
      clock.after(plan.delay + 50 + (r.ms || 0), () => o2.onDone({ falseStart: false, missed: false, penalty: 0, precisionBonus: 0, effective: r.ms, ...r } as TrialResult));
    }, cancelPlay: () => {}, waiting: () => {}, roundResult: (p) => { log[seat].rounds.push(p); },
    final: (w, i) => { log[seat].finals.push({ w, ...i }); }, foot: (m) => { log[seat].foots.push(m); }, notify: (_k, t, m) => { log[seat].notes.push(t + ':' + m); },
    leftLobby: () => {}, guard: () => {}
  });
  for (const seat of ['host', 'guest'] as Seat[]) matches[seat] = new Match({ bus: mkBus(seat), ui: mkUi(seat), after: (ms, fn) => clock.after(ms, fn), practiced: true, markPracticed() {} }, { mode, seed: 12345, seat, code: 'ABCDE' });
  return { clock, log, matches, start() { matches.host.sendReady(); matches.guest.sendReady(); } };
}
const hostFast: Script = { ms: (_r, seat) => ({ ms: seat === 'host' ? 200 : 260 }) };

describe('Duel Refleks: protokol dua sisi', () => {
  it('format N-soal (seed%3=0 → 8): host selalu lebih cepat -> menang 8-0 di soal 8; jenis bergantian; kedua sisi sepakat', async () => {
    const t = rig('klasik', hostFast); t.start(); await t.clock.run(120000);
    for (const s of ['host', 'guest'] as Seat[]) {
      expect(t.log[s].finals).toEqual([{ w: 'host', wo: false }]);
      expect(t.log[s].rounds.length).toBe(8);
      expect(t.log[s].rounds.at(-1)!.scores).toEqual({ host: 8, guest: 0 });
      expect(t.log[s].plans.map((p) => p.type).join()).toBe('T1,T2,T3,T4,T1,T2,T3,T4');
    }
    const d = t.log.host.plans.map((p) => p.delay);
    for (let i = 1; i < d.length; i++) expect(Math.abs(d[i]! - d[i - 1]!)).toBeGreaterThanOrEqual(400);
  });

  it('selisih <5 ms: ronde diulang dengan jeda baru, lalu lanjut', async () => {
    let n = 0;
    const t = rig('klasik', { ms: (_r, seat) => (n++ < 2 ? { ms: seat === 'host' ? 200 : 202 } : { ms: seat === 'host' ? 300 : 200 }) });
    t.start(); await t.clock.run(200000);
    const r = t.log.guest.rounds;
    expect(r[0]!.replay).toBe(true);
    expect(r[0]!.round).toBe(1); expect(r[1]!.round).toBe(1);
    expect(t.log.host.plans[0]!.round).toBe(1); expect(t.log.host.plans[1]!.round).toBe(1);
    expect(Math.abs(t.log.host.plans[1]!.delay - t.log.host.plans[0]!.delay)).toBeGreaterThanOrEqual(400);
    expect(t.log.host.finals.length).toBe(1);
  });

  it('false start tanpa perisai = kalah ronde; hasil sama di kedua sisi', async () => {
    const t = rig('klasik', { ms: (_r, seat) => (seat === 'host' ? { ms: 150, falseStart: true } : { ms: 300 }) });
    t.start(); await t.clock.run(200000);
    expect(t.log.guest.rounds[0]).toMatchObject({ awardA: 0, awardB: 1 });
    expect(t.log.guest.finals[0]).toEqual({ w: 'guest', wo: false });
    expect(t.log.host.finals[0]).toEqual({ w: 'guest', wo: false });
  });

  // Kartu dinonaktifkan pada format N-soal (Reaksi); kode kartu tetap ada tetapi tidak dipakai.
  it.skip('taktis: ronde 1 tanpa kartu, ronde 2-5 ada pemilih kartu, ronde penentu tanpa kartu', async () => {
    // 3-3 setelah 5 ronde: R1 H, R2 G, R3 H(gandakan), R4 G, R5 G -> ronde 6 menentukan
    const win: Record<number, Seat> = { 1: 'host', 2: 'guest', 3: 'host', 4: 'guest', 5: 'guest', 6: 'host' };
    const t = rig('taktis', { ms: (r, seat) => ({ ms: win[r] === seat ? 200 : 300 }), card: (r, seat) => (r === 3 && seat === 'host' ? 'double' : null) });
    t.start(); await t.clock.run(400000);
    for (const s of ['host', 'guest'] as Seat[]) {
      expect(t.log[s].pickers).toEqual([2, 3, 4, 5]);
      expect(t.log[s].rounds.map((x) => x.round)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(t.log[s].rounds[4]!.scores).toEqual({ host: 3, guest: 3 });
      expect(t.log[s].rounds[5]!.scores).toEqual({ host: 4, guest: 3 });
      expect(t.log[s].finals).toEqual([{ w: 'host', wo: false }]);
    }
  });

  // Kartu dinonaktifkan pada format N-soal (Reaksi); kode kartu tetap ada tetapi tidak dipakai.
  it.skip('kartu terpakai tercatat sekali per kartu di kedua sisi (bug sumber: ganda di sisi tamu)', async () => {
    const t = rig('taktis', { ms: (_r, seat) => ({ ms: seat === 'host' ? 200 : 300 }), card: (r, seat) => (r === 2 && seat === 'guest' ? 'shield' : r === 3 && seat === 'guest' ? 'fog' : null) });
    t.start(); await t.clock.run(400000);
    const last = (s: Seat) => t.log[s].rounds.at(-1)!;
    expect(last('host').used.guest).toEqual(['shield', 'fog']);
    expect(last('guest').used.guest).toEqual(['shield', 'fog']);
    expect(t.log.guest.plans.find((p) => p.round === 3)!.fogFor).toBe('host');
  });

  // Kartu dinonaktifkan pada format N-soal (Reaksi); kode kartu tetap ada tetapi tidak dipakai.
  it.skip('Gandakan + Pembatal membatalkan dua kartu; Gandakan kalah memberi lawan 2 poin', async () => {
    const t = rig('taktis', { ms: (_r, seat) => ({ ms: seat === 'host' ? 200 : 300 }), card: (r, seat) => (r === 2 && seat === 'host' ? 'double' : r === 2 && seat === 'guest' ? 'cancel' : r === 3 && seat === 'guest' ? 'double' : null) });
    t.start(); await t.clock.run(400000);
    const r = t.log.host.rounds;
    expect(r[1]!.awardA).toBe(1);
    expect(r[2]!.awardA).toBe(2);
    expect(r[2]!.awardB).toBe(0);
  });

  it('lawan tidak berdetak 20 dtk -> yang bertahan menang WO; sisi putus tidak memenangkan apa pun', async () => {
    const t = rig('klasik', { ms: (_r, seat) => ({ ms: seat === 'host' ? 300 : 200 }) });
    t.start(); await t.clock.run(3000);
    t.matches.host.tick(11000);
    expect(t.log.host.foots.at(-1)).toMatch(/Lawan putus/);
    t.matches.host.tick(5000);
    expect(t.log.host.foots.at(-1)).toMatch(/Lawan kembali/);
    t.matches.host.tick(20000);
    expect(t.log.host.finals).toEqual([{ w: 'host', wo: true }]);
    t.matches.host.tick(30000);
    expect(t.log.host.finals.length).toBe(1);
  });

  it('keluar sengaja di tengah pertandingan: WO langsung untuk yang bertahan (tamu menang jika host pergi)', async () => {
    const t = rig('klasik', hostFast); t.start(); await t.clock.run(5000);
    t.matches.guest.onPeerLeft('leave');
    expect(t.log.guest.finals).toEqual([{ w: 'guest', wo: true }]);
  });

  it('WO tetap bertanda WO walau snapshot lokal memantul seketika saat patch (regresi urutan)', async () => {
    const t = rig('klasik', hostFast, { echo: true }); t.start(); await t.clock.run(5000);
    t.matches.guest.onPeerLeft('leave');
    expect(t.log.guest.finals).toEqual([{ w: 'guest', wo: true }]);
  });

  it('pesan palsu dibatasi: ms/penalti di luar rentang tidak merusak keputusan wasit', async () => {
    const t = rig('klasik', hostFast); t.start(); await t.clock.run(1500);
    t.matches.host.onResult({ epoch: 1, round: 1, seat: 'guest', ms: -50, penalty: 1e9, precisionBonus: 1e9, falseStart: false });
    await t.clock.run(60000);
    expect(t.log.host.rounds[0]!.effectiveB).toBeLessThanOrEqual(60000 + 5000);
  });

  it('pesan salah epoch/ronde/pengirim diabaikan', async () => {
    const t = rig('klasik', hostFast); t.start(); await t.clock.run(1500);
    t.matches.host.onResult({ epoch: 9, round: 1, seat: 'guest', ms: 1 });
    t.matches.host.onResult({ epoch: 1, round: 1, seat: 'host', ms: 1 });
    t.matches.guest.onRoundEnd({ epoch: 1, round: 3, scores: { host: 9, guest: 0 } });
    expect(t.log.guest.rounds.length).toBe(0);
  });
});
