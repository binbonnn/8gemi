import { invalidateChampions } from '../../core/hubboard';
import { router } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { enabled as cloudEnabled } from '../../core/cloud';
import { abandonRoom, answerRematch, createRoom, requestRematch, restartRoom, finishRoom, joinRoom, patchSlot, startRoom, watchRoom, RoomError, type RoomDoc } from '../../core/room';
import { confetti, toast } from '../../core/ui';
import { qoModal, type QoModal } from '../quiz/qo';
import { btn, cancelLabel, duelBanner, resultBody, resultCard, spinner, tanyaMainLagi, waitingBody, waitingTitle } from '../../core/duelui';
import { copyText, esc } from '../../core/util';
import { normalizeCode, opponentGone, resultFromSlot, validCode, winnerSide, type DuelResult, type Side } from '../../engine/duel';
import { ACH } from './data';
import { saveSession, type MemoSave } from './cloud';
import { formatScore, shell } from './layout';
import { buildDuelRounds, makeCfg } from './session';
import * as Core from './core';
import type { Round, Session } from './types';

/* Duel online Memo: ronde identik dibuat tuan room (seed tetap), skor tertinggi menang, seri bila sama. */

export interface MemoDuelCtx {
  questions: Round[]; startAt: number; count: number; mode: string; diff: string; seed: string;
  sync(patch: Record<string, number | null>, force?: boolean): void;
  opp(): string;
  /** Kirim hasil akhir + sesi lokal (disimpan setelah pemenang diketahui). */
  finish(patch: Record<string, number | null>, session: Session): void;
  leave(): void;
}
export interface MemoDuelHost { host: HTMLElement; ac: AbortController; dead: boolean; cleanups: Set<() => void> }
export interface MemoDuelDeps { prefs(): { mode: string; diff: string; rounds: number }; play(ctx: MemoDuelCtx): void; back(): void }

export function duelSection(): string {
  const ready = cloudEnabled() && store.isRegistered();
  const why = !cloudEnabled() ? 'Duel online sedang tidak tersedia.'
    : !store.isRegistered() ? 'Buat profil di Beranda dulu untuk bermain duel online.' : '';
  return `<section class="panel"><h2>Duel online 1 lawan 1</h2>
    <p>Dua pemain mendapat ronde yang sama (mode, kesulitan, dan jumlah ronde dari pengaturan tuan room). Tanpa petunjuk dan tanpa nyawa. Skor tertinggi menang.</p>
    ${why ? `<p class="note" role="note">${esc(why)}</p>` : ''}
    <div class="row">
      <button class="btn btn--primary" type="button" data-duel-create ${ready ? '' : 'disabled'}>Buat room</button>
      <button class="btn btn--ghost" type="button" data-duel-join ${ready ? '' : 'disabled'}>Gabung room</button>
    </div></section>`;
}

export function handleDuelClick(t: HTMLElement, c: MemoDuelHost, deps: MemoDuelDeps): boolean {
  if (t.closest('[data-duel-create]')) { void create(c, deps); return true; }
  if (t.closest('[data-duel-join]')) { void join(c, deps); return true; }
  return false;
}

const msg = (e: unknown): string => (e instanceof RoomError ? e.message : String(e));

async function create(c: MemoDuelHost, deps: MemoDuelDeps): Promise<void> {
  try {
    const { mode, diff, rounds } = deps.prefs();
    const cfg = makeCfg('duel', { mode, diff, rounds, seed: `memo-duel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` });
    const doc = await createRoom('memo', buildDuelRounds(cfg, rounds), rounds);
    if (!c.dead) new MemoDuel(c, deps, 'host', doc).run();
  } catch (e) { toast({ title: 'Gagal membuat room', msg: msg(e), type: 'error', ms: 5000 }); }
}

async function join(c: MemoDuelHost, deps: MemoDuelDeps): Promise<void> {
  const input = c.host.querySelector<HTMLInputElement>('#mmKode');
  const code = normalizeCode(input?.value ?? '');
  if (!validCode(code)) { toast({ title: 'Kode room harus 4–6 huruf/angka.', type: 'warning' }); input?.focus(); return; }
  try {
    const doc = await joinRoom('memo', code);
    if (!c.dead) new MemoDuel(c, deps, 'guest', doc).run();
  } catch (e) { toast({ title: 'Gagal bergabung', msg: msg(e), type: 'error', ms: 5000 }); }
}

class MemoDuel {
  private last: RoomDoc;
  private started = false;
  private playing = false;
  private awaiting = false;
  private finalized = false;
  private lastSync = 0;
  private mine: Session | null = null;
  private stop: (() => void) | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private readonly count: number;
  private hasil: { side: Side | null; dnf: boolean; iWon: boolean } | null = null;
  private saved = '';
  private seen = '';
  private restarting = false;
  private mod: QoModal | null = null;
  private msig = '';

  constructor(private c: MemoDuelHost, private deps: MemoDuelDeps, private side: Side, doc: RoomDoc) {
    this.last = doc;
    this.count = doc.count ?? doc.questions.length;
  }
  private other(): Side { return this.side === 'host' ? 'guest' : 'host'; }

  run(): void {
    this.c.cleanups.add(() => { this.close(); this.hideModal(); });
    router.setGuard({ title: 'Tinggalkan duel?', body: 'Duel akan dibatalkan dan lawan diberi tahu.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
    this.stop = watchRoom('memo', this.last.code, (d) => this.onDoc(d), (e) => toast({ title: 'Room terputus', msg: e.message, type: 'error', ms: 5000 }));
    this.poll = setInterval(() => this.checkGone(), 3000);
    this.lobby();
  }
  private close(): void {
    this.stop?.(); this.stop = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }
  private hideModal(): void { this.mod?.close(); this.mod = null; this.msig = ''; }
  private showModal(sig: string, title: string, body: string, footer: string, on: (t: HTMLElement) => void): void {
    if (this.mod && this.msig === sig) return;
    this.hideModal(); this.msig = sig;
    const m = qoModal({ title, body, footer, closeButton: false, static: true } as never);
    m.el.addEventListener('click', (e) => on(e.target as HTMLElement));
    this.mod = m;
  }
  private leave(): void {
    this.close();
    if (this.side === 'host' && !this.finalized) void abandonRoom('memo', this.last.code);
  }

  private onDoc(d: RoomDoc | null): void {
    if (this.c.dead || !d) return;
    this.last = d;
    if (this.finalized) { this.onAfterResult(d); return; }
    if (d.status === 'abandoned') {
      toast({ title: 'Room dibatalkan', msg: 'Tuan room menutup pertandingan.', type: 'warning' });
      this.close(); this.hideModal(); router.clearGuard(); this.deps.back(); return;
    }
    if (d.status === 'countdown' && d.guest && this.side === 'host' && !this.started) {
      this.started = true;
      startRoom('memo', d.code, Date.now() + 3000).catch((e: unknown) => { this.started = false; toast({ title: 'Gagal memulai', msg: msg(e), type: 'error' }); });
      return;
    }
    if (d.status === 'playing' && d.startAtMillis && !this.playing) { this.playing = true; this.start(d); return; }
    if (this.awaiting) { this.maybeFinalize(); this.waitingUpdate(); return; }
    if (!this.playing) this.lobby();
  }

  private start(d: RoomDoc): void {
    router.clearGuard();
    const qs = d.questions as Round[];
    const ctx: MemoDuelCtx = {
      questions: qs, startAt: d.startAtMillis!, count: this.count, mode: qs[0]?.mode ?? 'snapshot', diff: qs[0]?.diff ?? 'normal', seed: `memo-room-${d.code}`,
      sync: (patch, force = false) => {
        const now = Date.now();
        if (!force && now - this.lastSync < 1000) return;
        this.lastSync = now;
        patchSlot('memo', d.code, this.side, patch).catch(() => { /* tidak fatal; sinkron berikutnya menyusul */ });
      },
      opp: () => {
        const o = this.last[this.other()];
        if (!o) return '';
        const r = resultFromSlot(o);
        return `${o.avatar} ${o.name}: ${o.finishedAt ? 'selesai · ' : ''}ronde ${Math.min(r.progress, this.count)}/${this.count} · ${formatScore(r.score)} poin`;
      },
      finish: (patch, session) => {
        this.mine = session;
        this.awaiting = true;
        router.setGuard({ title: 'Tinggalkan duel?', body: 'Hasilmu sudah terkirim, tetapi pemenang belum ditentukan.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
        this.waitingScreen();
        patchSlot('memo', d.code, this.side, { ...patch, finishedAt: Date.now() }).then(() => this.maybeFinalize())
          .catch((e: unknown) => toast({ title: 'Hasil belum terkirim', msg: msg(e), type: 'error', ms: 6000 }));
      },
      leave: () => this.leave()
    };
    this.hideModal();
    this.deps.play(ctx);
  }

  /* ---- layar ---- */
  private bind(handler: (t: HTMLElement) => void): void {
    this.c.ac.abort(); this.c.ac = new AbortController();
    this.c.host.addEventListener('click', (e) => handler(e.target as HTMLElement), { signal: this.c.ac.signal });
  }
  private lobby(): void {
    const d = this.last, me = store.profile();
    this.c.host.innerHTML = shell('', 'Duel');
    const opp = d.guest ? this.opponentName() : '', host = this.side === 'host';
    const mode = String((d.questions[0] as Round | undefined)?.mode ?? '');
    this.showModal(`lobby:${d.code}:${!!d.guest}`, waitingTitle(host, d.code),
      waitingBody({ code: d.code, host, info: `${d.questions.length} ronde · ${((n) => n.charAt(0) + n.slice(1).toLowerCase())((Core.MODE_INFO as Record<string, { name: string }>)[mode]?.name ?? mode)}`, me: `${me.avatar} ${me.name}`, opp }),
      btn(cancelLabel(host), 'data-cancel', 'danger'),
      (t) => {
        if (t.closest('[data-cancel]')) { router.clearGuard(); this.leave(); this.hideModal(); this.deps.back(); return; }
        if (t.closest('[data-copy]')) void copyText(d.code).then(() => toast({ title: 'Kode disalin', type: 'success' }), () => toast({ title: 'Tidak bisa menyalin', msg: `Catat kodenya: ${d.code}`, type: 'warning' }));
      });
    this.bind((t) => { if (t.closest('[data-exit]')) { this.leave(); void router.go('hub'); } });
  }
  private opponentName(): string { const o = this.last[this.other()]; return o ? `${o.avatar} ${o.name}` : ''; }

  private waitingScreen(): void {
    if (this.finalized) return;
    this.c.host.innerHTML = shell('', 'Duel');
    this.showModal('wait', '⏳ Menunggu Lawan', `<p>Hasilmu terkirim.</p><p role="status" data-oppline></p>${spinner('Menunggu lawan selesai...')}`, btn('Keluar', 'data-cancel', 'danger'),
      (t) => { if (t.closest('[data-cancel]')) void router.go('hub'); });
    this.bind((t) => { if (t.closest('[data-exit]')) { this.leave(); void router.go('hub'); } });
    this.waitingUpdate();
  }
  private waitingUpdate(): void {
    const el = this.mod?.el.querySelector('[data-oppline]');
    const o = this.last[this.other()];
    if (!el || !o) return;
    const r = resultFromSlot(o);
    el.textContent = `${o.avatar} ${o.name}: ronde ${Math.min(r.progress, this.count)}/${this.count} · ${formatScore(r.score)} poin`;
  }

  private checkGone(): void {
    if (!this.awaiting || this.finalized) return;
    if (opponentGone(this.last[this.other()], Date.now())) this.finalize(true);
  }
  private maybeFinalize(): void {
    const { host, guest } = this.last;
    if (host?.finishedAt && guest?.finishedAt) this.finalize(false);
  }

  private finalize(dnf: boolean): void {
    if (this.finalized) return;
    this.finalized = true;
    const a = resultFromSlot(this.last.host);
    const b = resultFromSlot(this.last.guest);
    const side: Side | null = dnf ? this.side : winnerSide('memo', a, b);
    if (this.side === 'host') void finishRoom('memo', this.last.code, side ?? 'draw').catch(() => {});
    if (this.poll) clearInterval(this.poll); this.poll = null;
    router.clearGuard();
    this.hasil = { side, dnf, iWon: side === this.side };
    this.saved = '';
    const win = side ? (side === 'host' ? a : b) : null;
    store.recordActivity({ game: 'memo', label: `Duel online Memo · ${a.name} vs ${b.name}`, value: dnf ? 'Lawan terputus' : win ? `${win.name} menang` : 'Seri' });
    const iWon = side === this.side;
    audio.finish(!side ? 'draw' : iWon ? 'win' : 'lose');
    if (side && iWon) confetti(['#9d8cff', '#6cf5c8', '#ffd479', '#ff79c6']);
    this.resultScreen(a, b, side, dnf, iWon);
  }

  private resultScreen(a: DuelResult, b: DuelResult, side: Side | null, dnf: boolean, iWon: boolean): void {
    const me = this.side === 'host' ? a : b, op = this.side === 'host' ? b : a;
    const draw = !side;
    const banner = duelBanner(draw ? 'draw' : iWon ? 'win' : 'lose', dnf);
    const det = (r: DuelResult) => `${formatScore(r.score)} poin · ${r.correct} benar`;
    this.c.host.innerHTML = shell('', 'Duel');
    this.hideModal();
    this.showModal('result', '⚔️ Hasil Duel',
      resultBody(banner, iWon, resultCard(me.avatar, me.name, 'Kamu', det(me), iWon), resultCard(op.avatar, op.name, 'Lawan', det(op), !iWon && !draw)) + '<div data-save role="status"></div>',
      `${btn('🔁 Main Lagi', `data-ulang${dnf ? ' disabled' : ''}`, 'secondary')}${btn('🏠 Lobi', 'data-back')}`,
      (t) => {
        if (t.closest('[data-retry]')) upload();
        else if (t.closest('[data-ulang]:not([disabled])')) void requestRematch('memo', this.last.code, this.side).then(() => this.rematchWaiting(), (e: unknown) => toast({ title: 'Ajakan gagal terkirim', msg: msg(e), type: 'error', ms: 5000 }));
        else if (t.closest('[data-back]')) { this.close(); this.hideModal(); this.deps.back(); }
      });
    const box = this.mod!.el.querySelector<HTMLElement>('[data-save]')!;
    const upload = (): void => {
      if (!this.mine) { box.innerHTML = '<p class="tiny muted">Sesi tidak tersedia untuk disimpan.</p>'; return; }
      box.innerHTML = '<p class="tiny muted">Menyimpan sesi ke profil Memo…</p>';
      const p = store.profile();
      void saveSession(this.mine, { uid: p.uid!, name: p.name, avatar: p.avatar, won: iWon }).then((res) => { if (res.ok && iWon) invalidateChampions(); const html = saveHtml(res); if (res.ok) this.saved = html; if (box.isConnected) box.innerHTML = html; });
    };
    if (this.saved) box.innerHTML = this.saved; else upload();
    this.bind((t) => { if (t.closest('[data-exit]')) { this.close(); this.hideModal(); void router.go('hub'); } });
  }

  /* ---- main lagi ---- */
  private showResult(): void {
    const h = this.hasil; if (!h) return;
    this.resultScreen(resultFromSlot(this.last.host), resultFromSlot(this.last.guest), h.side, h.dnf, h.iWon);
  }
  private rematchWaiting(): void {
    this.showModal('ajak', '🔁 Ngajak main lagi...', spinner('Menunggu lawan setuju...'), btn('Batal', 'data-cancel'), (t) => {
      if (!t.closest('[data-cancel]')) return;
      void answerRematch('memo', this.last.code, 'declined', this.side).catch(() => {});
      this.showResult();
    });
  }
  private onAfterResult(d: RoomDoc): void {
    const r = d.rematch;
    if (d.status === 'countdown' && !r) { this.restartLocal(d); return; }
    const key = r ? `${r.requestedBy}:${r.status}` : '';
    if (key === this.seen) return;
    this.seen = key;
    if (!r) return;
    if (r.status === 'pending' && r.requestedBy !== this.side) void this.ditanya(r.requestedBy);
    else if (r.status === 'accepted' && this.side === 'host') void this.hostRestart();
    else if (r.status === 'declined' && r.requestedBy === this.side) { toast({ title: 'Lawan belum mau main lagi.', type: 'warning' }); this.showResult(); }
  }
  private async ditanya(by: Side): Promise<void> {
    const ya = await tanyaMainLagi(this.opponentName());
    if (this.c.dead || !this.stop) return;
    if (!ya) { void answerRematch('memo', this.last.code, 'declined', by).catch(() => {}); return; }
    if (this.side === 'host') { void this.hostRestart(); return; }
    void answerRematch('memo', this.last.code, 'accepted', by).catch((e: unknown) => toast({ title: 'Gagal menyetujui', msg: msg(e), type: 'error' }));
    this.showModal('siapkan', '🔁 Menyiapkan duel...', spinner('Tuan room menyiapkan ronde baru...'), btn('Keluar', 'data-cancel', 'danger'), (t) => {
      if (t.closest('[data-cancel]')) { this.close(); this.hideModal(); this.deps.back(); }
    });
  }
  private async hostRestart(): Promise<void> {
    if (this.restarting || !this.last.guest) return;
    this.restarting = true;
    try {
      const q = this.last.questions[0] as Round;
      const rounds = this.count;
      const cfg = makeCfg('duel', { mode: q.mode, diff: q.diff, rounds, seed: `memo-duel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` });
      await restartRoom('memo', this.last.code, buildDuelRounds(cfg, rounds), this.last.host, this.last.guest);
    } catch (e) { this.restarting = false; toast({ title: 'Gagal main lagi', msg: msg(e), type: 'error', ms: 5000 }); }
  }
  private restartLocal(d: RoomDoc): void {
    this.finalized = false; this.playing = false; this.awaiting = false; this.started = false; this.restarting = false;
    this.seen = ''; this.mine = null; this.hasil = null; this.saved = '';
    this.hideModal();
    router.setGuard({ title: 'Tinggalkan duel?', body: 'Duel akan dibatalkan dan lawan diberi tahu.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
    this.poll ??= setInterval(() => this.checkGone(), 3000);
    this.onDoc(d);
  }
}

function saveHtml(res: MemoSave): string {
  if (!res.ok) return res.skipped ? `<p class="tiny muted">${esc(res.reason)}</p>`
    : `<p class="warn" role="alert">Sesi belum tersimpan: ${esc(res.reason)} <button class="link" type="button" data-retry>Coba lagi</button></p>`;
  const got = ACH.filter((x) => res.newAch.includes(x.id));
  return `<p class="tiny muted">${res.duplicate ? 'Sesi ini sudah tersimpan sebelumnya.' : 'Duel tersimpan di profil Memo.'}</p>` +
    (got.length ? `<div class="row" aria-label="Pencapaian baru">${got.map((x) => `<span class="badge" title="${esc(x.desc)}">${x.icon} ${esc(x.name)}</span>`).join('')}</div>` : '');
}
