import { router } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { enabled as cloudEnabled } from '../../core/cloud';
import {
  abandonRoom, answerRematch, createRoom, finishRoom, joinRoom, patchSlot, requestRematch, restartRoom, startRoom, watchRoom,
  RoomError, type RoomDoc
} from '../../core/room';
import { copyText, esc } from '../../core/util';
import { opponentGone, resultFromSlot, winnerSide, normalizeCode, validCode, type DuelGame, type DuelResult, type Side } from '../../engine/duel';
import { formatDuration, formatScore } from '../../engine/scoring';
import type { QuizConfig } from './config';
import { qoConfetti, qoModal, qoToast, type QoModal } from './qo';

export interface OppInfo { avatar: string; name: string; pct: number; label: string; gone: boolean }

export interface DuelCtx {
  questions: unknown[];
  startAt: number;
  /** Kirim progres ke lawan (dibatasi 1 kali/detik kecuali force). */
  sync(patch: Record<string, number | null>, force?: boolean): void;
  /** Keadaan lawan untuk bilah lawan di layar main. */
  opp(): OppInfo | null;
  /** Kirim hasil akhir, lalu tunggu lawan selesai. */
  finish(patch: Record<string, number | null>): void;
  /** Dipanggil saat pemain keluar lewat dialog konfirmasi. */
  leave(): void;
}

export interface DuelHost { host: HTMLElement; ac: AbortController; dead: boolean; cleanups: Set<() => void> }
export interface DuelDeps {
  makeQuestions(count: number): Promise<unknown[]>;
  play(ctx: DuelCtx, count: number): void;
  back(): void;
}

type Track = (m: QoModal) => QoModal;
const msg = (e: unknown) => (e instanceof RoomError ? e.message : String(e));
const COUNT_INFO: Record<number, [string, string]> = { 10: ['🟢', 'Mudah'], 20: ['🟡', 'Sedang'], 30: ['🔴', 'Sulit'] };

/** Menu Duel 1v1 gaya asli: pilih Buat Room atau Gabung Room. */
export function openDuelMenu(cfg: QuizConfig, c: DuelHost, deps: DuelDeps, count: number, track: Track): void {
  const ready = cloudEnabled() && store.isRegistered();
  const why = !cloudEnabled() ? 'Duel online butuh koneksi server. Server belum dikonfigurasi di build ini.'
    : !store.isRegistered() ? 'Buat profil di Beranda dulu untuk bermain duel online.' : '';
  const dis = ready ? '' : ' disabled';
  const m = track(qoModal({
    title: '⚔️ Duel 1v1', bodyCls: 'count-option-list',
    body: `${why ? `<p class="duel-waiting-text" role="note">${esc(why)}</p>` : ''}
      <button type="button" class="count-option-button" data-duel-create${dis}><span class="count-option-emoji">🆕</span><span class="count-option-text"><strong>Buat Room</strong><small>Dapat kode, lalu kirim ke temanmu</small></span></button>
      <button type="button" class="count-option-button" data-duel-join${dis}><span class="count-option-emoji">🔑</span><span class="count-option-text"><strong>Gabung Room</strong><small>Udah punya kode dari temanmu? Masuk lewat sini</small></span></button>`
  }));
  m.el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-duel-create]')) { m.close(); if (cfg.kind === 'rapid') void create(cfg, c, deps, 0, track); else createPicker(cfg, c, deps, count, track); }
    else if (t.closest('[data-duel-join]')) { m.close(); join(cfg, c, deps, track); }
  });
}

function createPicker(cfg: QuizConfig, c: DuelHost, deps: DuelDeps, count: number, track: Track): void {
  const m = track(qoModal({
    title: '🆕 Buat Room Duel',
    body: `<label class="save-record-label">Jumlah Soal</label><div class="count-option-list">${cfg.counts.map((n) =>
      `<button type="button" class="count-option-button${n === count ? ' is-selected' : ''}" data-count="${n}"><span class="count-option-emoji">${COUNT_INFO[n]![0]}</span><span class="count-option-text"><strong>${n} Soal</strong><small>${COUNT_INFO[n]![1]}</small></span></button>`).join('')}</div>`
  }));
  m.el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-count]'); if (!b) return;
    m.close(); void create(cfg, c, deps, Number(b.dataset.count), track);
  });
}

async function create(cfg: QuizConfig, c: DuelHost, deps: DuelDeps, count: number, track: Track): Promise<void> {
  try {
    const n = cfg.kind === 'rapid' ? 80 : count;
    const qs = await deps.makeQuestions(n);
    const doc = await createRoom(cfg.id as DuelGame, qs, cfg.kind === 'rapid' ? undefined : count);
    if (!c.dead) new Duel(cfg, c, deps, 'host', doc, track).run();
  } catch (e) { qoToast('danger', `Gagal membuat room: ${msg(e)}`, 5000); }
}

function join(cfg: QuizConfig, c: DuelHost, deps: DuelDeps, track: Track): void {
  const m = track(qoModal({
    title: '🔑 Gabung Room',
    body: `<label for="duelJoinCode" class="save-record-label">Kode Room</label>
      <input type="text" id="duelJoinCode" class="form-control playful-input duel-code-input" placeholder="K7Q2" maxlength="6" autocomplete="off" autocapitalize="characters">
      <p class="duel-waiting-text" data-err role="alert" hidden></p>`,
    footer: '<button type="button" class="btn-playful btn-playful-success" data-go>Gabung</button>'
  }));
  const input = m.el.querySelector<HTMLInputElement>('#duelJoinCode')!;
  const err = m.el.querySelector<HTMLElement>('[data-err]')!;
  const btn = m.el.querySelector<HTMLButtonElement>('[data-go]')!;
  const go = async () => {
    const code = normalizeCode(input.value);
    if (!validCode(code)) { err.hidden = false; err.textContent = 'Kode room harus 4–6 huruf/angka.'; input.focus(); return; }
    err.hidden = true; btn.disabled = true; btn.textContent = 'Menggabung...';
    try {
      const doc = await joinRoom(cfg.id as DuelGame, code);
      m.close();
      if (!c.dead) new Duel(cfg, c, deps, 'guest', doc, track).run();
    } catch (e) { btn.disabled = false; btn.textContent = 'Gabung'; err.hidden = false; err.textContent = msg(e); }
  };
  btn.addEventListener('click', () => { void go(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void go(); } });
}

class Duel {
  private last: RoomDoc;
  private started = false;
  private playing = false;
  private awaiting = false;
  private finalized = false;
  private restarting = false;
  private lastSync = 0;
  private stop: (() => void) | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private count: number;
  private modal: QoModal | null = null;
  private rematchModal: QoModal | null = null;
  private seenRematch = '';

  constructor(private cfg: QuizConfig, private c: DuelHost, private deps: DuelDeps, private side: Side, doc: RoomDoc, private track: Track) {
    this.last = doc;
    this.count = doc.count ?? doc.questions.length;
  }

  private get game(): DuelGame { return this.cfg.id as DuelGame; }
  private other(): Side { return this.side === 'host' ? 'guest' : 'host'; }
  private rapid(): boolean { return this.cfg.kind === 'rapid'; }

  run(): void {
    this.c.cleanups.add(() => this.close());
    router.setGuard({ title: 'Tinggalkan duel?', body: 'Duel akan dibatalkan dan lawan diberi tahu.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
    this.stop = watchRoom(this.game, this.last.code, (d) => this.onDoc(d),
      (e) => qoToast('danger', `Room terputus: ${e.message}`, 5000));
    this.poll = setInterval(() => this.checkGone(), 3000);
    this.waiting();
  }

  private close(): void {
    this.stop?.(); this.stop = null;
    if (this.poll) clearInterval(this.poll); this.poll = null;
    this.modal?.close(); this.rematchModal?.close();
  }

  private leave(): void {
    this.close();
    if (this.side === 'host' && !this.finalized) void abandonRoom(this.game, this.last.code);
  }

  /* ---------------- Dokumen room ---------------- */
  private onDoc(d: RoomDoc | null): void {
    if (this.c.dead || !d) return;
    this.last = d;
    if (d.status === 'abandoned') {
      qoToast('danger', 'Room dibatalkan: tuan room menutup pertandingan.', 4000);
      this.close(); router.clearGuard(); this.deps.back(); return;
    }
    if (this.finalized) { this.onAfterResult(d); return; }
    if (d.status === 'countdown' && d.guest && this.side === 'host' && !this.started) {
      this.started = true;
      startRoom(this.game, d.code, Date.now() + 3000).catch((e: unknown) => {
        this.started = false; qoToast('danger', `Gagal memulai: ${msg(e)}`);
      });
      return;
    }
    if (d.status === 'playing' && d.startAtMillis && !this.playing) { this.playing = true; this.modal?.close(); this.start(d); return; }
    if (this.awaiting) { this.maybeFinalize(); this.waitingUpdate(); return; }
    if (!this.playing) this.waiting();
  }

  /** Setelah hasil tampil: tangani rematch. */
  private onAfterResult(d: RoomDoc): void {
    const r = d.rematch;
    const key = r ? `${r.requestedBy}:${r.status}` : 'none';
    if (d.status === 'countdown' && !r) { this.restartLocal(d); return; }
    if (key === this.seenRematch) return;
    this.seenRematch = key;
    if (!r) return;
    if (r.status === 'pending' && r.requestedBy !== this.side) this.rematchRequest(r.requestedBy);
    else if (r.status === 'accepted' && this.side === 'host' && r.requestedBy) void this.hostRestart();
    else if (r.status === 'declined') {
      this.rematchModal?.close();
      if (r.requestedBy === this.side) { qoToast('danger', 'Lawan menolak main lagi.', 3500); this.result(); }
    }
  }

  private async hostRestart(): Promise<void> {
    if (this.restarting) return;
    this.restarting = true;
    try {
      const qs = await this.deps.makeQuestions(this.rapid() ? 80 : this.count);
      await restartRoom(this.game, this.last.code, qs, this.last.host, this.last.guest!);
    } catch (e) { this.restarting = false; qoToast('danger', `Rematch gagal: ${msg(e)}`, 5000); }
  }

  private restartLocal(d: RoomDoc): void {
    this.finalized = false; this.playing = false; this.awaiting = false; this.started = false; this.restarting = false; this.seenRematch = '';
    this.count = d.count ?? d.questions.length;
    this.modal?.close(); this.rematchModal?.close();
    router.setGuard({ title: 'Tinggalkan duel?', body: 'Duel akan dibatalkan dan lawan diberi tahu.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
    this.poll ??= setInterval(() => this.checkGone(), 3000);
    this.onDoc(d);
  }

  private start(d: RoomDoc): void {
    router.clearGuard();
    const ctx: DuelCtx = {
      questions: d.questions,
      startAt: d.startAtMillis!,
      sync: (patch, force = false) => {
        const now = Date.now();
        if (!force && now - this.lastSync < 1000) return;
        this.lastSync = now;
        patchSlot(this.game, d.code, this.side, patch).catch(() => { /* tidak fatal; sinkron berikutnya menyusul */ });
      },
      opp: () => {
        const o = this.last[this.other()];
        if (!o) return null;
        const r = resultFromSlot(o);
        return {
          avatar: String(o.avatar ?? '👤'), name: String(o.name ?? 'Lawan'), gone: opponentGone(o, Date.now()),
          pct: this.rapid() ? Math.min(100, Math.max(0, r.score) * 4) : (Math.min(r.progress, this.count) / this.count) * 100,
          label: this.rapid() ? `${formatScore(r.score)} poin` : `${Math.min(r.progress, this.count)}/${this.count}`
        };
      },
      finish: (patch) => {
        this.awaiting = true;
        router.setGuard({ title: 'Tinggalkan duel?', body: 'Hasilmu sudah terkirim, tetapi pemenang belum ditentukan.', confirmLabel: 'Ya, keluar', onAbort: () => this.leave() });
        this.waiting(true);
        patchSlot(this.game, d.code, this.side, { ...patch, finishedAt: Date.now() }).then(() => this.maybeFinalize())
          .catch((e: unknown) => qoToast('danger', `Hasil belum terkirim: ${msg(e)}`, 6000));
      },
      leave: () => this.leave()
    };
    this.deps.play(ctx, this.count);
  }

  /* ---------------- Modal ---------------- */
  private open(o: Parameters<typeof qoModal>[0]): QoModal {
    this.modal?.close();
    const m = this.track(qoModal({ ...o, static: true, closeButton: false }));
    this.modal = m; return m;
  }

  private waiting(done = false): void {
    if (this.finalized) return;
    const d = this.last, guestIn = !!d.guest;
    if (done) {
      const m = this.open({ title: '⏳ Hasilmu terkirim', cls: 'text-center',
        body: '<p>Nunggu lawan selesai...</p><p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span><span data-oppline></span></p>',
        footer: '<button type="button" class="btn-playful btn-playful-danger" data-cancel>Keluar</button>' });
      m.el.querySelector('[data-cancel]')!.addEventListener('click', () => { void router.go('hub'); });
      this.waitingUpdate(); return;
    }
    if (this.modal?.el.isConnected && this.modal.el.dataset.lobby === `${d.code}:${guestIn}`) return;
    const m = this.open({
      title: this.side === 'host' ? '⚔️ Room Dibuat!' : `⚔️ Room ${esc(d.code)}`, cls: 'text-center',
      body: this.side === 'host'
        ? `<p>Kirim kode ini ke temanmu:</p><div class="duel-room-code" id="duelRoomCodeDisplay">${esc(d.code)}</div>
           <button type="button" class="btn-playful btn-playful-outline" data-copy>📋 Salin Kode</button>
           <p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span>${guestIn ? `Lawan: ${esc(this.oppName())}. Segera dimulai...` : 'Nunggu lawan join...'}</p>`
        : `<p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span>Terhubung. Lawan: ${esc(this.oppName())}. Segera dimulai...</p>`,
      footer: `<button type="button" class="btn-playful btn-playful-danger" data-cancel>${this.side === 'host' ? 'Batal' : 'Keluar'}</button>`
    });
    m.el.dataset.lobby = `${d.code}:${guestIn}`;
    m.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-cancel]')) { void router.go('hub'); return; }
      if (t.closest('[data-copy]')) void copyText(d.code).then(() => qoToast('success', 'Kode disalin 📋'), () => qoToast('danger', `Catat kodenya: ${d.code}`));
    });
  }

  private oppName(): string { const o = this.last[this.other()]; return o ? `${o.avatar} ${o.name}` : ''; }

  private waitingUpdate(): void {
    const el = this.modal?.el.querySelector('[data-oppline]'); if (!el) return;
    const o = this.last[this.other()]; if (!o) return;
    const r = resultFromSlot(o);
    el.textContent = `${o.avatar} ${o.name}: ${this.rapid() ? `${formatScore(r.score)} poin` : `soal ${Math.min(r.progress, this.count)}/${this.count}`}`;
  }

  private checkGone(): void {
    if (!this.awaiting || this.finalized) return;
    if (opponentGone(this.last[this.other()], Date.now())) this.finalize(true);
  }

  private maybeFinalize(): void {
    const { host, guest } = this.last;
    if (host?.finishedAt && guest?.finishedAt) this.finalize(false);
  }

  private winSide: Side | null = null;
  private dnf = false;

  private finalize(dnf: boolean): void {
    if (this.finalized) return;
    this.finalized = true; this.dnf = dnf; this.restarting = false; this.seenRematch = '';
    const a = resultFromSlot(this.last.host), b = resultFromSlot(this.last.guest);
    const side: Side | null = dnf ? this.side : winnerSide(this.game, a, b);
    this.winSide = side;
    if (this.side === 'host') void finishRoom(this.game, this.last.code, side ?? 'draw').catch(() => {});
    if (this.poll) clearInterval(this.poll); this.poll = null;
    router.clearGuard();
    const win = side ? (side === 'host' ? a : b) : null;
    store.recordActivity({ game: this.cfg.id, label: `Duel online · ${a.name} vs ${b.name}`, value: dnf ? 'Lawan terputus' : win ? `${win.name} menang` : 'Seri' });
    const iWon = side === this.side;
    if (side) { audio[iWon ? 'win' : 'lose'](); if (iWon) qoConfetti(); }
    this.result();
  }

  private result(): void {
    const a = resultFromSlot(this.last.host), b = resultFromSlot(this.last.guest);
    const side = this.winSide, iWon = side === this.side;
    const banner = this.dnf ? '🏆 Lawan terputus, kamu menang' : side ? (iWon ? '🏆 GG, kamu menang' : `😅 ${(side === 'host' ? a : b).name} Menang`) : '🤝 Seri';
    const card = (r: DuelResult, s: Side) => {
      const stat = this.rapid() ? `${formatScore(r.score)} poin · ${r.correct} benar`
        : `${formatDuration(r.totalMs / 1000)} · ${r.mistakes} salah${this.cfg.id === 'advmath' ? ` · ${r.burned} hangus` : ''}`;
      return `<div class="duel-result-card ${side === s ? 'is-winner' : ''}"><div class="duel-result-avatar">${esc(r.avatar)}</div>
        <div class="duel-result-name">${esc(r.name)}</div><div class="duel-result-label">${s === this.side ? 'Kamu' : 'Lawan'}</div><div class="duel-result-stat">${esc(stat)}</div></div>`;
    };
    const mine = this.side === 'host' ? 'host' : 'guest';
    const m = this.open({
      title: '⚔️ Hasil Duel',
      body: `<div class="duel-winner-banner ${iWon ? 'is-win' : 'is-lose'}">${esc(banner)}</div><div class="duel-result-grid">${card(mine === 'host' ? a : b, mine)}${card(mine === 'host' ? b : a, this.other())}</div>`,
      footer: '<button type="button" class="btn-playful btn-playful-secondary" data-rematch>🔁 Main Lagi</button><button type="button" class="btn-playful btn-playful-outline" data-dash>🏠 Dashboard</button>',
      footerCls: 'flex-wrap justify-content-center gap-2'
    });
    m.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-dash]')) { this.close(); this.deps.back(); return; }
      if (t.closest('[data-rematch]')) {
        void requestRematch(this.game, this.last.code, this.side).then(() => this.rematchWaiting(),
          (err: unknown) => qoToast('danger', `Ajakan rematch gagal terkirim: ${msg(err)}`, 5000));
      }
    });
  }

  private rematchWaiting(): void {
    this.modal?.close();
    const m = this.track(qoModal({ title: '🔁 Ngajak main lagi...', static: true, closeButton: false, cls: 'text-center',
      body: '<p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span>Nunggu lawan setuju...</p>',
      footer: '<button type="button" class="btn-playful btn-playful-outline" data-cancel>Batal</button>' }));
    this.rematchModal = m;
    m.el.querySelector('[data-cancel]')!.addEventListener('click', () => {
      void answerRematch(this.game, this.last.code, 'declined', this.side).catch(() => {});
      m.close(); this.result();
    });
  }

  private rematchRequest(by: Side): void {
    this.modal?.close(); this.rematchModal?.close();
    const m = this.track(qoModal({ title: '🔁 Diajak main lagi!', static: true, closeButton: false, cls: 'text-center',
      body: `<p>${esc(this.oppName())} ngajak duel lagi. Gas?</p>`,
      footer: '<button type="button" class="btn-playful btn-playful-outline" data-no>Nggak dulu</button><button type="button" class="btn-playful btn-playful-success" data-yes>Setuju</button>' }));
    this.rematchModal = m;
    m.el.querySelector('[data-no]')!.addEventListener('click', () => { void answerRematch(this.game, this.last.code, 'declined', by).catch(() => {}); m.close(); this.result(); });
    m.el.querySelector('[data-yes]')!.addEventListener('click', () => {
      m.close();
      if (this.side === 'host') { void this.hostRestart(); return; }
      void answerRematch(this.game, this.last.code, 'accepted', by).catch((e: unknown) => qoToast('danger', `Gagal menyetujui: ${msg(e)}`));
      this.waitingRestart();
    });
  }

  private waitingRestart(): void {
    this.rematchModal = this.track(qoModal({ title: '🔁 Menyiapkan duel...', static: true, closeButton: false, cls: 'text-center',
      body: '<p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span>Tuan room menyiapkan soal baru...</p>' }));
  }
}
