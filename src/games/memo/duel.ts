import { router } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { enabled as cloudEnabled } from '../../core/cloud';
import { abandonRoom, createRoom, finishRoom, joinRoom, patchSlot, startRoom, watchRoom, RoomError, type RoomDoc } from '../../core/room';
import { confetti, modal, toast } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import { normalizeCode, opponentGone, resultFromSlot, validCode, winnerSide, type DuelResult, type Side } from '../../engine/duel';
import { ACH } from './data';
import { saveSession, type MemoSave } from './cloud';
import { formatScore, shell } from './layout';
import { buildDuelRounds, makeCfg } from './session';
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
  const why = !cloudEnabled() ? 'Duel online butuh koneksi server. Server belum dikonfigurasi di build ini.'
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
  const body = document.createElement('form');
  body.noValidate = true;
  body.innerHTML = `<label class="field">Kode room (4–6 karakter)
    <input name="code" maxlength="6" autocomplete="off" autocapitalize="characters" inputmode="text" required></label>
    <p class="field__err" data-err role="alert" hidden></p>`;
  await modal({
    title: 'Gabung room', body,
    actions: [{ label: 'Batal', value: false, variant: 'ghost' }, { label: 'Gabung', value: true, variant: 'primary' }],
    onMount: (root, close) => {
      const btn = root.querySelector<HTMLButtonElement>('[data-i="1"]')!;
      const input = body.querySelector<HTMLInputElement>('input')!;
      const err = body.querySelector<HTMLElement>('[data-err]')!;
      input.focus();
      const go = async () => {
        const code = normalizeCode(input.value);
        if (!validCode(code)) { err.hidden = false; err.textContent = 'Kode room harus 4–6 huruf/angka.'; input.focus(); return; }
        err.hidden = true; btn.disabled = true; btn.textContent = 'Menggabung…';
        try {
          const doc = await joinRoom('memo', code);
          close(true);
          if (!c.dead) new MemoDuel(c, deps, 'guest', doc).run();
        } catch (e) { btn.disabled = false; btn.textContent = 'Gabung'; err.hidden = false; err.textContent = msg(e); }
      };
      btn.addEventListener('click', (e) => { e.stopImmediatePropagation(); void go(); }, true);
      body.addEventListener('submit', (e) => { e.preventDefault(); void go(); });
    }
  });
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

  constructor(private c: MemoDuelHost, private deps: MemoDuelDeps, private side: Side, doc: RoomDoc) {
    this.last = doc;
    this.count = doc.count ?? doc.questions.length;
  }
  private other(): Side { return this.side === 'host' ? 'guest' : 'host'; }

  run(): void {
    this.c.cleanups.add(() => this.close());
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
  private leave(): void {
    this.close();
    if (this.side === 'host' && !this.finalized) void abandonRoom('memo', this.last.code);
  }

  private onDoc(d: RoomDoc | null): void {
    if (this.c.dead || !d || this.finalized) return;
    this.last = d;
    if (d.status === 'abandoned') {
      toast({ title: 'Room dibatalkan', msg: 'Tuan room menutup pertandingan.', type: 'warning' });
      this.close(); router.clearGuard(); this.deps.back(); return;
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
    this.deps.play(ctx);
  }

  /* ---- layar ---- */
  private bind(handler: (t: HTMLElement) => void): void {
    this.c.ac.abort(); this.c.ac = new AbortController();
    this.c.host.addEventListener('click', (e) => handler(e.target as HTMLElement), { signal: this.c.ac.signal });
  }
  private lobby(): void {
    const d = this.last;
    this.c.host.innerHTML = shell(`
      <section class="panel hero center">
        <p class="kicker">Duel online</p>
        ${this.side === 'host' ? `<h2>Bagikan kode ini ke lawan</h2>
          <p class="code" aria-label="Kode room ${esc(d.code.split('').join(' '))}">${esc(d.code)}</p>
          <div class="row" style="justify-content:center"><button class="btn btn--ghost" type="button" data-copy>Salin kode</button></div>`
        : `<h2>Terhubung ke room ${esc(d.code)}</h2>`}
        <p role="status">${d.guest ? `Lawan: ${esc(this.opponentName())}. Pertandingan segera dimulai…` : 'Menunggu lawan bergabung…'}</p>
        <p class="tiny muted">${d.questions.length} ronde · ${esc(String((d.questions[0] as Round | undefined)?.mode ?? ''))}</p>
        <button class="btn btn--ghost" type="button" data-cancel>${this.side === 'host' ? 'Batalkan room' : 'Keluar'}</button>
      </section>`, 'Duel');
    this.bind((t) => {
      if (t.closest('[data-exit]') || t.closest('[data-cancel]')) { void router.go('hub'); return; }
      if (t.closest('[data-copy]')) void copyText(d.code).then(() => toast({ title: 'Kode disalin', type: 'success' }), () => toast({ title: 'Tidak bisa menyalin', msg: `Catat kodenya: ${d.code}`, type: 'warning' }));
    });
  }
  private opponentName(): string { const o = this.last[this.other()]; return o ? `${o.avatar} ${o.name}` : ''; }

  private waitingScreen(): void {
    if (this.finalized) return;
    this.c.host.innerHTML = shell(`<section class="panel hero center"><p class="kicker">Hasilmu terkirim</p><h2>Menunggu lawan selesai…</h2><p role="status" data-oppline></p></section>`, 'Duel');
    this.bind((t) => { if (t.closest('[data-exit]')) void router.go('hub'); });
    this.waitingUpdate();
  }
  private waitingUpdate(): void {
    const el = this.c.host.querySelector('[data-oppline]');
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
    this.close(); router.clearGuard();
    const win = side ? (side === 'host' ? a : b) : null;
    store.recordActivity({ game: 'memo', label: `Duel online Memo · ${a.name} vs ${b.name}`, value: dnf ? 'Lawan terputus' : win ? `${win.name} menang` : 'Seri' });
    const iWon = side === this.side;
    if (side) { audio[iWon ? 'win' : 'lose'](); if (iWon) confetti(['#9d8cff', '#6cf5c8', '#ffd479', '#ff79c6']); }
    this.resultScreen(a, b, side, dnf, iWon);
  }

  private resultScreen(a: DuelResult, b: DuelResult, side: Side | null, dnf: boolean, iWon: boolean): void {
    const row = (r: DuelResult, s: Side) => `<li class="${side === s ? 'is-mine' : ''}">
      <span class="board__rank">${side === s ? '🏆' : ''}</span>
      <span class="board__who"><span aria-hidden="true">${esc(r.avatar)}</span> ${esc(r.name)}${s === this.side ? ' (kamu)' : ''}</span>
      <strong>${formatScore(r.score)} poin</strong>
      <small>${r.correct} benar · ${r.mistakes} salah · kombo ${r.bestCombo}× · ronde ${Math.min(r.progress, this.count)}/${this.count}</small></li>`;
    const title = dnf ? 'Lawan terputus. Kamu menang.' : side ? (iWon ? 'Kamu menang!' : `${(side === 'host' ? a : b).name} menang`) : 'Seri';
    this.c.host.innerHTML = shell(`
      <section class="panel result"><p class="kicker">Duel selesai</p><h2>${esc(title)}</h2>
        <ol class="board">${row(a, 'host')}${row(b, 'guest')}</ol>
        <div data-save role="status"><p class="tiny muted">Menyimpan sesi ke profil Memo…</p></div>
        <div class="row"><button class="btn btn--primary" type="button" data-back>Kembali ke menu</button>
        <button class="btn btn--ghost" type="button" data-exit>Beranda</button></div></section>`, 'Duel');
    const box = this.c.host.querySelector<HTMLElement>('[data-save]')!;
    const upload = (): void => {
      if (!this.mine) { box.innerHTML = '<p class="tiny muted">Sesi tidak tersedia untuk disimpan.</p>'; return; }
      box.innerHTML = '<p class="tiny muted">Menyimpan sesi ke profil Memo…</p>';
      const p = store.profile();
      void saveSession(this.mine, { uid: p.uid!, name: p.name, avatar: p.avatar, won: iWon }).then((res) => { if (box.isConnected) box.innerHTML = saveHtml(res); });
    };
    upload();
    this.bind((t) => {
      if (t.closest('[data-exit]')) { void router.go('hub'); return; }
      if (t.closest('[data-retry]')) { upload(); return; }
      if (t.closest('[data-back]')) this.deps.back();
    });
  }
}

function saveHtml(res: MemoSave): string {
  if (!res.ok) return res.skipped ? `<p class="tiny muted">${esc(res.reason)}</p>`
    : `<p class="warn" role="alert">Sesi belum tersimpan: ${esc(res.reason)} <button class="link" type="button" data-retry>Coba lagi</button></p>`;
  const got = ACH.filter((x) => res.newAch.includes(x.id));
  return `<p class="tiny muted">${res.duplicate ? 'Sesi ini sudah tersimpan sebelumnya.' : 'Duel tersimpan di profil Memo.'}</p>` +
    (got.length ? `<div class="row" aria-label="Pencapaian baru">${got.map((x) => `<span class="badge" title="${esc(x.desc)}">${x.icon} ${esc(x.name)}</span>`).join('')}</div>` : '');
}
