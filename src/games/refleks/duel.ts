import { audio } from '../../core/audio';
import { enabled as cloudEnabled } from '../../core/cloud';
import { store } from '../../core/store';
import { toast } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import { qoCountdown } from '../quiz/qo';
import { DuelModals, btn, resultBody, resultCard, roomCodeBlock, spinner } from '../../core/duelui';
import { MsgRoom, normalizeCode, CODE_RE, type NetDoc, type Seat } from '../../engine/net';
import { arenaShell, fmtMs, haptic, prefs, putPrefs } from './layout';
import { CARD_IDS, CARD_INFO, Match, encodeSeed, type CardId, type Mode, type Plan, type RoundPayload, type MatchUi } from './match';
import { TYPE_NAMES, type TrialCfg, type TrialResult } from './trial';


/* Duel online Refleks: tampilan + pengendali jaringan di atas Match (match.ts) dan MsgRoom (engine/net.ts). */

export interface DuelHost {
  host: HTMLElement; ac: AbortController; isDead(): boolean;
  paint(html: string): void; foot(m: string): void; later(ms: number, fn: () => void): void;
  addCleanup(f: () => void): () => void;
  runTrial(cfg: TrialCfg, onDone: (r: TrialResult) => void): void;
  cancelTrial(): void; guard(on: boolean): void; home(): void;
}

const COLL = 'refleks_duels';
const MODE_INFO: Record<Mode, { name: string; desc: string }> = {
  klasik: { name: 'Klasik', desc: 'Hanya T1 Sinyal' },
  campur: { name: 'Campur', desc: 'Tantangan dari benih' },
  taktis: { name: 'Taktis', desc: 'Campur + 4 kartu rahasia' }
};
const bound = new WeakSet<AbortController>();

export function duelHome(h: DuelHost, code?: string, total?: number): void {
  if (!store.isRegistered()) {
    h.paint(`<section class="panel rf-result"><p class="kicker">Duel online</p><h2>Profil diperlukan</h2>
      <p>Buat profil pemain di Beranda dulu. Mode solo tetap bisa dimainkan sebagai tamu.</p>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
    return;
  }
  if (!cloudEnabled()) {
    h.paint(`<section class="panel rf-result"><p class="kicker">Duel online</p><h2>Server belum dikonfigurasi</h2>
      <p>Duel online butuh koneksi server. Server belum dikonfigurasi di build ini.</p>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
    return;
  }
  const ctl = new DuelCtl(h);
  if (code) void ctl.join(code); else if (total) void ctl.create(total); else ctl.picker();
}

class DuelCtl {
  private room: MsgRoom | null = null;
  private match: Match | null = null;
  private pick: ((c: CardId | null) => void) | null = null;
  private rematching = false;
  private left = false;
  private tickIv: ReturnType<typeof setInterval> | null = null;
  private winNote = '';
  private dm: DuelModals;

  constructor(private h: DuelHost) {
    this.dm = new DuelModals(h.host);
    h.addCleanup(() => this.destroy(true));
    if (!bound.has(h.ac)) { bound.add(h.ac); h.host.addEventListener('click', (e) => activeCtl.get(h.ac)?.onClick(e), { signal: h.ac.signal }); }
    document.addEventListener('visibilitychange', this.onVis, { signal: h.ac.signal });
    activeCtl.set(h.ac, this);
  }

  /* ---------- siklus ---------- */
  private destroy(leave: boolean): void {
    if (this.tickIv) clearInterval(this.tickIv);
    this.tickIv = null;
    this.match?.dispose(); this.match = null;
    const r = this.room; this.room = null;
    if (r) { if (leave && !this.left) { this.left = true; void r.leave().finally(() => r.close()); } else r.close(); }
    this.h.guard(false);
    this.dm.hide();
  }
  private onVis = (): void => {
    if (!document.hidden || !this.match) return;
    if (this.match.forfeitTrial()) toast({ type: 'warning', title: 'Tab disembunyikan', msg: 'Percobaan dihitung tidak menekan.' });
  };
  private netError = (e: unknown): void => { toast({ type: 'error', title: 'Duel online', msg: (e as Error)?.message || 'Gagal terhubung ke room.' }); };

  picker(): void {
    this.dm.hide();
    this.destroy(false); this.left = false; this.rematching = false;
    try { history.replaceState(history.state, '', '#/refleks'); } catch { /* abaikan */ }
    this.h.paint(`<section class="panel rf-result"><p class="kicker">Duel online</p><h2>Pilih format</h2>
      <p>Kode room 5 karakter. Pembuat room menjadi host. Pemain putus ditunggu 20 detik.</p>
      <div class="rf-formats">${[8, 16, 24].map((n) => `<button class="rf-format" type="button" data-rf-create="${n}"><strong>${n} soal</strong><small>Sinyal, Bidik, Pilih, Kotak bergantian</small></button>`).join('')}</div>
      <div class="rf-join"><label for="rfCode">Kode room</label>
        <input id="rfCode" data-rf-code maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE">
        <button class="btn btn--primary" type="button" data-rf-join>Gabung</button></div>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }

  async create(total: number): Promise<void> {
    try {
      const room = new MsgRoom(COLL);
      const doc = await room.createRoom({ mode: 'campur' as Mode, seed: encodeSeed(total) });
      this.enter(room, doc);
      toast({ type: 'success', title: 'Room dibuat', msg: `Bagikan kode ${doc.code} ke lawanmu.` });
    } catch (e) { this.netError(e); }
  }
  async join(raw: string): Promise<void> {
    try {
      const room = new MsgRoom(COLL);
      const doc = await room.joinRoom(raw);
      this.enter(room, doc);
    } catch (e) { this.netError(e); if (!this.room) this.picker(); }
  }

  private enter(room: MsgRoom, doc: NetDoc): void {
    this.destroy(false); this.left = false; this.rematching = false; this.winNote = '';
    this.room = room;
    const seat = room.seat() as Seat;
    try { history.replaceState(history.state, '', '#/refleks?code=' + doc.code); } catch { /* abaikan */ }
    const m = new Match({ bus: room, ui: this.ui(), after: (ms, fn) => { let on = true; this.h.later(ms, () => { if (on) fn(); }); return () => { on = false; }; }, practiced: prefs().practiced, markPracticed: () => putPrefs({ practiced: true }) },
      { mode: doc.mode as Mode, seed: doc.seed, seat, code: doc.code });
    this.match = m;
    room.on('doc', (d: NetDoc | null) => m.onDoc(d));
    room.on('ready', (d) => m.onReady(d));
    room.on('cards-phase', (d) => m.onCardsPhase(d));
    room.on('card', (d) => m.onCard(d));
    room.on('start', (d) => m.onStart(d));
    room.on('result', (d) => m.onResult(d));
    room.on('round-end', (d) => m.onRoundEnd(d));
    room.on('finish', (d) => m.onFinish(d));
    room.on('leave', () => m.onPeerLeft('leave'));
    room.on('gone', (d: { reason: string }) => m.onPeerLeft(d.reason === 'abandoned' ? 'abandoned' : 'deleted'));
    room.on('rematch', (d) => this.onRematch(d));
    room.on('error', this.netError);
    this.tickIv = setInterval(() => m.tick(room.peerQuietMs()), 1000);
    this.ui().lobby();
  }

  /* ---------- rematch ---------- */
  async rematch(): Promise<void> {
    const m = this.match, old = this.room;
    if (!m || !old || this.rematching) return;
    this.rematching = true;
    try {
      const fresh = new MsgRoom(COLL);
      const doc = await fresh.createRoom({ mode: m.mode, seed: encodeSeed(m.total) });
      await old.sendRaw(m.code, 'rematch', { code: doc.code, seed: doc.seed, mode: m.mode, seat: m.seat }).catch(() => {});
      const oldSeat = m.seat;
      this.enter(fresh, doc);
      this.rematching = true; this.pendingSeat = oldSeat;
      toast({ type: 'info', title: 'Rematch', msg: `Room baru ${doc.code}. Menunggu lawan bergabung.` });
    } catch (e) { this.rematching = false; this.netError(e); }
  }
  private pendingSeat: Seat | null = null;
  private onRematch(d: { code?: string }): void {
    const cur = this.match;
    if (!cur || !d.code || d.code === cur.code || !CODE_RE.test(String(d.code))) return;
    if (this.rematching && this.pendingSeat === 'host') return; // dua-duanya menekan: host lama menang
    void this.join(String(d.code));
  }

  /* ---------- UI Match ---------- */
  private oppName(): string {
    const d = this.room?.snapshot(); const m = this.match;
    const side = d && m ? (m.seat === 'host' ? d.guest : d.host) : null;
    return side?.name ?? 'Lawan';
  }
  private usedIcons(): string {
    const m = this.match; if (!m) return '';
    const row = (s: Seat, label: string) => `<div class="rf-used" aria-label="Kartu terpakai ${label}"><span class="tiny muted">${label}</span>${CARD_IDS.map((k) => `<i class="${m.used[s].includes(k) ? 'is-used' : ''}" title="${esc(CARD_INFO[k].name)}">${CARD_INFO[k].icon}</i>`).join('')}</div>`;
    return `<div class="rf-usedrow">${row(m.seat, 'Kamu')}${row(m.opp, 'Lawan')}</div>`;
  }
  private ui(): MatchUi {
    const self = this;
    const h = { ...this.h, paint: (html: string): void => { self.dm.hide(); this.h.paint(html); }, foot: this.h.foot, host: this.h.host } as DuelHost;
    const raw = this.h;
    return {
      lobby() {
        const m = self.match, doc = self.room?.snapshot();
        if (!m || !doc) return;
        const opp = m.seat === 'host' ? doc.guest : doc.host;
        const me = store.profile();
        const bestT1 = prefs().bestT1;
        const text = m.ready.host && m.ready.guest ? 'Kedua pemain siap' : opp ? (m.ready[m.seat] ? 'Menunggu lawan siap' : 'Lawan sudah bergabung') : 'Menunggu lawan bergabung';
        raw.paint('');
        const both = m.ready.host && m.ready.guest;
        self.dm.show({
          sig: `lobby:${m.code}:${!!opp}:${m.ready.host}:${m.ready.guest}`,
          title: m.seat === 'host' ? '⚔️ Room Dibuat!' : `⚔️ Room ${esc(m.code)}`,
          body: `${m.seat === 'host' ? roomCodeBlock(m.code) : ''}
            <div class="rf-versus"><div><span>Kamu</span><strong>${esc(me.avatar)} ${esc(me.name)}</strong><small>${bestT1 ? fmtMs(bestT1) + ' rata-rata T1' : 'Belum ada rekor'}</small></div>
            <span class="rf-vs" aria-hidden="true">VS</span>
            <div><span>Lawan</span><strong>${esc(opp ? (opp.avatar ?? '') + ' ' + opp.name : '—')}</strong><small>${opp ? 'Bergabung' : 'Belum bergabung'}</small></div></div>
            ${spinner(text + (both ? '. Segera dimulai...' : '...'))}`,
          footer: `${btn(m.ready[m.seat] ? 'Siap ✓' : 'Siap', `data-rf-ready${opp && !m.ready[m.seat] ? '' : ' disabled'}`, 'success')}${btn(m.seat === 'host' ? 'Batal' : 'Keluar', 'data-rf-leave', 'danger')}`
        });
      },
      practice(done) {
        h.paint('');
        const cd = qoCountdown(); raw.addCleanup(() => cd.cancel());
        void cd.done.then((ok) => {
          if (!ok || self.left) return;
          h.paint(`<section class="panel rf-result"><p class="kicker">Latihan sebelum duel pertama</p><h2>Satu percobaan, tidak dihitung</h2></section>${arenaShell('<span class="rf-wait">TUNGGU</span>')}`);
          h.runTrial({ type: 'T1', round: 1, seed: 'latihan', offset: prefs().calibration }, () => done());
        });
      },
      cardPicker(used, round, pick) {
        self.pick = pick;
        const avail = CARD_IDS.filter((k) => !used.includes(k));
        h.paint(`<section class="panel rf-cards"><p class="kicker">Ronde ${round} · pasang kartu</p><h2>Pilih satu kartu dalam 5 detik</h2>
          <div class="rf-card-grid">${avail.map((k) => `<button class="rf-card" type="button" data-rf-card="${k}"><span aria-hidden="true">${CARD_INFO[k].icon}</span><strong>${CARD_INFO[k].name}</strong><small>${esc(CARD_INFO[k].desc)}</small></button>`).join('')}</div>
          <button class="btn btn--ghost" type="button" data-rf-card="">Tanpa kartu</button>${self.usedIcons()}
          <p class="tiny muted">Kartu terpakai tampil redup. Ronde 1 dan ronde penentu tanpa kartu.</p></section>`);
      },
      cardWait(round, left) {
        h.paint(`<section class="panel rf-result"><p class="kicker">Ronde ${round}</p><h2>Kartu dipasang</h2><p>Kartu tersisa: ${left} · menunggu lawan</p></section>`);
      },
      play(plan: Plan, o) {
        h.paint(arenaShell('<span class="rf-wait">Siap · ronde ' + plan.round + '</span>', 'rf--duel'));
        const m = self.match!;
        h.foot(`REFLEKS ${TYPE_NAMES[plan.type].toUpperCase()} · soal ${plan.round}${plan.round > m.total ? ' (penentu)' : ` dari ${m.total}`}`);
        h.runTrial({ type: plan.type, round: plan.round, seed: plan.seed, delay: plan.delay, fog: o.fog, shield: o.shield, count: plan.type === 'T3' ? 4 : null, offset: prefs().calibration }, (r) => { audio[r.falseStart || r.missed ? 'wrong' : 'correct'](); haptic(20); o.onDone(r); });
      },
      cancelPlay() { h.cancelTrial(); },
      waiting(round, eff) {
        h.paint(`<section class="panel rf-result"><p class="kicker">Ronde ${round}</p><h2>Menunggu hasil lawan…</h2><p>Waktu efektifmu: ${fmtMs(eff)}</p></section>`);
      },
      roundResult(p: RoundPayload) {
        const m = self.match!;
        const mine = m.seat === 'host' ? p.effectiveHost : p.effectiveGuest, theirs = m.seat === 'host' ? p.effectiveGuest : p.effectiveHost;
        const won = m.seat === 'host' ? p.awardA > p.awardB : p.awardB > p.awardA;
        const max = Math.max(mine, theirs, 1);
        const reason = p.reason.replace(/\bA\b/g, m.seat === 'host' ? 'Kamu' : 'Lawan').replace(/\bB\b/g, m.seat === 'host' ? 'Lawan' : 'Kamu');
        h.paint(`<section class="panel rf-result rf-round"><p class="kicker">Ronde ${p.round}${p.replay ? ' · diulang' : ''}</p><h2>${esc(reason || (won ? 'Kamu menang ronde ini' : 'Ronde selesai'))}</h2>
          <div class="rf-bars2"><div><span>Kamu · ${fmtMs(mine)}</span><i><b style="width:${Math.round(100 * mine / max)}%"></b></i></div><div><span>Lawan · ${fmtMs(theirs)}</span><i><b style="width:${Math.round(100 * theirs / max)}%"></b></i></div></div>
          <p>Poin: kamu ${m.seat === 'host' ? p.scores.host : p.scores.guest} – ${m.seat === 'host' ? p.scores.guest : p.scores.host} lawan</p>${self.usedIcons()}
          <p class="tiny muted">Ronde berikutnya dimulai otomatis.</p></section>`);
        haptic(35);
      },
      final(winner, info) {
        const m = self.match!;
        const won = winner === m.seat;
        const me = store.profile();
        if (won) {
          void store.addDuelWin('refleks', me.name, me.avatar).then((s) => { self.winNote = s.ok ? 'Kemenangan tercatat di papan duel.' : s.skipped ? '' : `Kemenangan tersimpan lokal. Papan global gagal: ${s.reason}`; const n = document.querySelector('[data-rf-winnote]'); if (n) n.textContent = self.winNote; });
        }
        const mine = m.seat === 'host' ? m.scores.host : m.scores.guest, theirs = m.seat === 'host' ? m.scores.guest : m.scores.host;
        store.recordActivity({ game: 'refleks', label: 'Duel ' + MODE_INFO[m.mode].name, value: `${mine} – ${theirs}` });
        raw.paint('');
        const iw = winner === m.seat;
        const banner = info.wo ? '🏆 Lawan terputus, kamu menang' : winner === 'draw' ? '🤝 Seri' : iw ? '🏆 GG, kamu menang' : `😅 ${self.oppName()} Menang`;
        self.dm.show({
          sig: `final:${m.code}`, title: '⚔️ Hasil Duel', finish: info.wo || iw ? 'win' : winner === 'draw' ? 'draw' : 'lose',
          body: resultBody(banner, iw, resultCard(me.avatar, me.name, 'Kamu', `${mine} ronde`, iw), resultCard('👤', self.oppName(), 'Lawan', `${theirs} ronde`, !iw && winner !== 'draw')) + '<p class="duel-waiting-text" data-rf-winnote role="status"></p>',
          footer: `${btn('🔁 Main Lagi', `data-rf-rematch${info.wo ? ' disabled' : ''}`, 'secondary')}${btn('🏠 Lobi', 'data-rf-leave')}`
        });
      },
      foot: (msg) => h.foot(msg),
      notify: (kind, title, msg) => toast({ type: kind === 'info' ? 'info' : kind === 'error' ? 'error' : 'warning', title, msg }),
      leftLobby() { self.picker(); },
      guard: (on) => { if (on) h.guard(true); else h.guard(false); }
    };
  }

  /* ---------- klik ---------- */
  private onClick(e: Event): void {
    if (activeCtl.get(this.h.ac) !== this) return;
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t || !this.h.host.contains(t)) return;
    if (t.dataset.rfCreate) { void this.create(Number(t.dataset.rfCreate)); return; }
    if (t.hasAttribute('data-rf-join')) {
      const input = this.h.host.querySelector<HTMLInputElement>('[data-rf-code]');
      const code = normalizeCode(input?.value);
      if (!CODE_RE.test(code)) { toast({ type: 'warning', title: 'Kode tidak valid', msg: 'Kode room harus 5 karakter huruf atau angka.' }); input?.focus(); return; }
      void this.join(code); return;
    }
    if (t.hasAttribute('data-rf-copy')) { const c = this.match?.code; if (c) void copyText(c).then(() => toast({ type: 'success', title: 'Kode disalin', msg: c })).catch(() => toast({ type: 'info', title: 'Kode room', msg: c })); return; }
    if (t.hasAttribute('data-rf-ready')) { this.match?.sendReady(); return; }
    if (t.hasAttribute('data-rf-card')) { const f = this.pick; if (f) { this.pick = null; f((t.dataset.rfCard || null) as CardId | null); } return; }
    if (t.hasAttribute('data-rf-rematch')) { void this.rematch(); return; }
    if (t.hasAttribute('data-rf-leave')) { this.destroy(true); const hb = document.createElement('button'); hb.setAttribute('data-rf-home', ''); hb.hidden = true; this.h.host.appendChild(hb); hb.click(); hb.remove(); return; }
  }
}
const activeCtl = new WeakMap<AbortController, DuelCtl>();
