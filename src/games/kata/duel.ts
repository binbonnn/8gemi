import { enabled as cloudEnabled } from '../../core/cloud';
import { store } from '../../core/store';
import { DuelModals, btn, resultBody, resultCard, roomCodeBlock, spinner } from '../../core/duelui';
import { toast } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import { MsgRoom, CODE_RE, type NetDoc, type Seat } from '../../engine/net';
import * as K from './core';
import * as S from './solo';
import { EMOJI, clock, entryHTML, liveHTML, noticeText, gridHTML, kataPrefs, keyboardHTML, putKata, putStats } from './render';
import { KataMatch, type KMode } from './match';
import { hitungSkor, skorProyeksi } from './skor';
import type { KataHost } from './host';

/* Duel online Tebak Kata: tampilan + pengendali jaringan di atas KataMatch (match.ts) dan MsgRoom (engine/net.ts). */

const COLL = 'kata_duels';
const NAME: Record<KMode, string> = { sandi: 'Balapan Sandi', coop: 'Co-op Bergantian' };
const bound = new WeakSet<AbortController>();
const active = new WeakMap<AbortController, DuelCtl>();

export function kataDuel(h: KataHost, mode: KMode, code?: string, panjang?: number): void {
  if (!store.isRegistered()) {
    h.paint(`<section class="panel ka-result"><p class="kicker">Duel online</p><h2>Profil diperlukan</h2><p>Buat profil pemain di Beranda dulu. Mode solo tetap bisa dimainkan sebagai tamu.</p>
      <div class="ka-actions"><button class="btn btn--ghost" type="button" data-ka="home">Kembali</button></div></section>`);
    return;
  }
  if (!cloudEnabled()) {
    h.paint(`<section class="panel ka-result"><p class="kicker">Duel online</p><h2>Duel online sedang tidak tersedia</h2>
      <div class="ka-actions"><button class="btn btn--ghost" type="button" data-ka="home">Kembali</button></div></section>`);
    return;
  }
  active.get(h.ac)?.destroy(false);
  const c = new DuelCtl(h, mode, panjang);
  if (code) void c.join(code); else if (panjang) void c.create(); else c.picker();
}

class DuelCtl {
  private room: MsgRoom | null = null;
  private m: KataMatch | null = null;
  private left = false; private rematching = false; private pendingSeat: Seat | null = null;
  private iv: ReturnType<typeof setInterval> | null = null;
  private dm: DuelModals;
  private pesan = ''; private salahRonde = 0; private sig = ''; private quiet = false; private unType: (() => void) | null = null;

  constructor(private h: KataHost, private mode: KMode, private panjang = 5) {
    this.dm = new DuelModals(h.host);
    h.addCleanup(() => this.destroy(true));
    if (!bound.has(h.ac)) { bound.add(h.ac); h.host.addEventListener('click', (e) => active.get(h.ac)?.onClick(e), { signal: h.ac.signal }); }
    active.set(h.ac, this);
  }

  destroy(leave: boolean): void {
    this.dm.hide();
    if (this.iv) clearInterval(this.iv); this.iv = null;
    this.unType?.(); this.unType = null;
    this.m?.dispose(); this.m = null;
    const r = this.room; this.room = null;
    if (r) { if (leave && !this.left) { this.left = true; void r.leave().finally(() => r.close()); } else r.close(); }
    this.h.guard(false);
  }
  private netError = (e: unknown): void => { toast({ type: 'error', title: 'Duel online', msg: (e as Error)?.message || 'Gagal terhubung ke room.' }); };

  picker(): void {
    this.destroy(false); this.left = false; this.rematching = false;
    this.h.paint(`<section class="panel ka-lobby"><p class="kicker">${NAME[this.mode]}</p><h2>Mainkan berdua</h2>
      <p class="muted">Dua perangkat, satu kode room 5 karakter. Kata dipilih tuan rumah dan dikirim lewat jaringan.</p>
      ${this.mode === 'coop' ? `<div class="ka-setting"><span>Sandi Diam (tanpa Usul)</span><button class="chip${kataPrefs().diam ? ' is-active' : ''}" type="button" data-ka="diam" aria-pressed="${kataPrefs().diam}">${kataPrefs().diam ? 'Aktif' : 'Mati'}</button></div>` : ''}
      <div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="buat-room">Buat room</button></div>
      <div class="ka-join"><label for="kaKode">Kode room</label><input id="kaKode" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="AB12C"><button class="btn btn--ghost" type="button" data-ka="gabung-room">Gabung</button></div>
      <div class="ka-actions"><button class="btn btn--ghost" type="button" data-ka="home">Kembali</button></div></section>`);
  }
  async create(): Promise<void> {
    try {
      const room = new MsgRoom(COLL), epoch = Date.now();
      const doc = await room.createRoom({ mode: this.mode, seed: Math.floor(Math.random() * 0x7fffffff), extra: { game: 'kata', phase: 'lobby', epoch, ronde: 0, papan: {}, skor: { host: 0, guest: 0 }, selesai: {}, usul: [], reaksi: [], diam: this.mode === 'coop' && kataPrefs().diam } });
      this.enter(room, doc);
      toast({ type: 'success', title: 'Room dibuat', msg: `Bagikan kode ${doc.code} ke pasanganmu.` });
    } catch (e) { this.netError(e); }
  }
  async join(raw: string): Promise<void> {
    try { const room = new MsgRoom(COLL); const doc = await room.joinRoom(raw); this.enter(room, doc); }
    catch (e) { this.netError(e); if (!this.room) this.picker(); }
  }

  private words(n: number, salt: string): string[] {
    const out: string[] = [], seed = salt + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    for (let i = 0; i < n; i++) { const w = K.pickWord({ length: this.panjang, seed: seed + '-' + i, salt, words: this.h.words, avoid: out }); if (w) out.push(w); }
    return out;
  }
  private enter(room: MsgRoom, doc: NetDoc): void {
    this.destroy(false); this.left = false; this.rematching = false; this.sig = ''; this.quiet = false; this.salahRonde = 0; this.pesan = '';
    this.room = room;
    if (doc.mode === 'sandi' || doc.mode === 'coop') this.mode = doc.mode;
    const d = doc as NetDoc & { epoch?: number; diam?: boolean };
    const m = new KataMatch({
      skorRonde: (rows, maks, ms) => hitungSkor(rows, this.jawaban(rows[0]!.kata.length), maks, ms, this.salahRonde !== this.m?.ronde).total,
      bus: room, after: (ms, fn) => this.h.later(ms, fn), now: () => Date.now(), pickWords: (n, salt) => this.words(n, salt),
      fx: {
        changed: () => this.render(), toast: (k, msg) => toast({ type: k, title: 'Duel', msg }), reaction: (e) => this.float(e), sfx: (n) => this.h.sfx(n),
        sandiEnd: (win, skor) => this.endSandi(win, skor), coopEnd: (b, t, k) => this.endCoop(b, t, k)
      }
    }, { mode: this.mode, seat: room.seat() as Seat, epoch: Number(d.epoch) || Date.now(), code: doc.code, diam: !!d.diam });
    this.m = m;
    room.on('doc', (x: NetDoc | null) => m.onDoc(x));
    room.on('kata', (x) => m.onKata(x)); room.on('tebakan', (x) => m.onTebakan(x)); room.on('selesai', (x) => m.onSelesai(x)); room.on('lanjut', (x) => m.onLanjut(x));
    room.on('giliran', (x) => m.onGiliran(x)); room.on('ketik', (x) => m.onKetik(x)); room.on('usul', (x) => m.onUsul(x)); room.on('reaksi', (x) => m.onReaksi(x));
    room.on('leave', () => m.onPeerLeft()); room.on('gone', () => m.onPeerLeft());
    room.on('rematch', (x) => this.onRematch(x)); room.on('error', this.netError);
    this.unType = this.h.onType({
      letter: (ch) => { const mm = this.m; if (!mm || mm.layar !== 'play' || !mm.isMyTurn || mm.input.length >= mm.panjang) return; this.pesan = ''; mm.typing(mm.input + ch.toLowerCase()); this.h.sfx('click'); this.typed(); },
      back: () => { const mm = this.m; if (!mm || mm.layar !== 'play' || !mm.isMyTurn || !mm.input) return; this.pesan = ''; mm.typing(mm.input.slice(0, -1)); this.typed(); },
      enter: () => this.submit()
    });
    this.iv = setInterval(() => { const q = !!this.m && this.m.layar === 'play' && (this.room?.peerQuietMs() ?? 0) > 20000; if (q !== this.quiet) { this.quiet = q; this.sig = ''; this.render(); } }, 1000);
    this.h.guard(true);
    this.render();
  }

  /* ---------- aksi ---------- */
  private submit(): void {
    const m = this.m; if (!m || m.layar !== 'play' || !m.isMyTurn) return;
    const w = m.input.toLowerCase();
    const salah = w.length !== m.panjang ? `Belum lengkap: isi ${m.panjang} huruf.` : !K.isValidGuess(w, m.panjang, this.h.words) ? 'Kata tidak ada di daftar.' : '';
    if (salah) { if (w.length === m.panjang) this.salahRonde = m.ronde; this.pesan = salah; noticeText(this.h.host, m.input, m.panjang, salah); this.h.sfx('wrong'); return; }
    this.pesan = '';
    this.sig = ''; m.guess(w);
  }
  private onClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-ka]'); const m = this.m;
    if (!t || (t as HTMLButtonElement).disabled) return;
    const a = t.dataset.ka, v = t.dataset.v ?? '';
    if (a === 'home') { this.destroy(true); return; }
    if (a === 'diam') { const on = !kataPrefs().diam; putKata({ diam: on }); t.classList.toggle('is-active', on); t.setAttribute('aria-pressed', String(on)); t.textContent = on ? 'Aktif' : 'Mati'; return; }
    if (a === 'buat-room') { void this.create(); return; }
    if (a === 'gabung-room') { const raw = (this.h.host.querySelector<HTMLInputElement>('#kaKode')?.value ?? '').toUpperCase().trim(); if (!CODE_RE.test(raw)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return; } void this.join(raw); return; }
    if (!m) return;
    if (a === 'siap') m.sendReady();
    else if (a === 'lanjut-ronde') m.nextRound();
    else if (a === 'rematch') void this.rematch();
    else if (a === 'reaksi') m.react(v);
    else if (a === 'terima') m.accept(v);
    else if (a === 'abaikan') m.ignore(v);
    else if (a === 'usul') { const inp = this.h.host.querySelector<HTMLInputElement>('#kaUsul'); const w = (inp?.value ?? '').toLowerCase().trim(); if (!K.isValidGuess(w, m.panjang, this.h.words)) { toast({ type: 'warning', title: 'Usul tidak valid', msg: 'Usul harus kata valid dengan panjang yang sama.' }); return; } if (m.suggest(w) && inp) inp.value = ''; }
    else if (a === 'salin') void copyText(m.code).then(() => toast({ type: 'success', title: 'Kode disalin', msg: m.code }));
  }
  private async rematch(): Promise<void> {
    const m = this.m, old = this.room; if (!m || !old || this.rematching) return;
    this.rematching = true;
    try {
      const fresh = new MsgRoom(COLL), epoch = Date.now();
      const doc = await fresh.createRoom({ mode: m.mode, seed: Math.floor(Math.random() * 0x7fffffff), extra: { game: 'kata', phase: 'lobby', epoch, ronde: 0, papan: {}, skor: { host: 0, guest: 0 }, selesai: {}, usul: [], reaksi: [], diam: m.diam } });
      await old.sendRaw(m.code, 'rematch', { code: doc.code, mode: m.mode, seat: m.seat }).catch(() => {});
      const seat = m.seat; this.enter(fresh, doc); this.rematching = true; this.pendingSeat = seat;
      toast({ type: 'info', title: 'Rematch', msg: `Room baru ${doc.code}. Menunggu pasangan bergabung.` });
    } catch (e) { this.rematching = false; this.netError(e); }
  }
  private onRematch(d: { code?: string }): void {
    const cur = this.m;
    if (!cur || !d.code || d.code === cur.code || !CODE_RE.test(String(d.code))) return;
    if (this.rematching && this.pendingSeat === 'host') return;
    void this.join(String(d.code));
  }

  /* ---------- hasil → statistik ---------- */
  private endSandi(win: boolean, skor: Record<Seat, number>): void {
    const st = { ...kataPrefs().stats, badges: [...kataPrefs().stats.badges] }, out: S.BadgeId[] = [];
    if (win) {
      const doc = this.room?.snapshot(), m = this.m, o = doc && m ? (m.seat === 'host' ? doc.guest : doc.host) : null;
      void store.addDuelWin('kata', o?.name || 'Pemain', o?.avatar || '🦊');
      st.sandiWins += 1; st.xp += 60;
      if (st.sandiWins >= 3) S.grant(st, 'komandan', out);
      if (K.rankPilot(st.xp) === 'Laksamana Angkasa') S.grant(st, 'laksamana', out);
      putStats(st);
      out.forEach((id) => toast({ type: 'success', title: 'Lencana diraih', msg: S.BADGES.find((b) => b.id === id)!.name }));
    }
    store.recordActivity({ game: 'kata', label: 'Balapan Sandi', value: `${skor.host}–${skor.guest}` });
  }
  private endCoop(bintang: number, total: number, kata: number): void {
    const st = { ...kataPrefs().stats, badges: [...kataPrefs().stats.badges] }, out: S.BadgeId[] = [];
    st.coopWords += kata; st.xp += bintang * 25; st.played += 1;
    if (st.coopWords >= 5) S.grant(st, 'duet', out);
    if (K.rankPilot(st.xp) === 'Laksamana Angkasa') S.grant(st, 'laksamana', out);
    putStats(st);
    out.forEach((id) => toast({ type: 'success', title: 'Lencana diraih', msg: S.BADGES.find((b) => b.id === id)!.name }));
    store.recordActivity({ game: 'kata', label: 'Co-op Bergantian', value: `${bintang} bintang · ${total} percobaan` });
  }

  /* ---------- tampilan ---------- */
  private float(emoji: string): void {
    const b = document.createElement('div'); b.className = 'ka-float-emoji'; b.textContent = emoji; b.setAttribute('aria-hidden', 'true');
    this.h.host.appendChild(b); this.h.later(1200, () => b.remove());
  }
  private who(seat: Seat): string { const d = this.room?.snapshot(); const s = d ? d[seat] : null; return s ? `${s.avatar ?? ''} ${s.name}`.trim() : seat === 'host' ? 'Tuan rumah' : 'Tamu'; }
  /** Balapan Sandi: total skor + nilai ronde ini bila tebakan berikutnya benar. */
  private skorKini(m: KataMatch): number {
    const selesai = m.selesai[m.seat];
    if (m.sandiRes) return m.skor[m.seat];
    if (selesai) return m.skor[m.seat] + selesai.skor;
    const ronde = m.playing ? skorProyeksi(m.rows, this.jawaban(m.panjang), m.maks, Date.now() - m.mulai, this.salahRonde !== m.ronde) : 0;
    return m.skor[m.seat] + ronde;
  }
  private jawaban(n: number): string[] { return this.h.words.jawaban[n] ?? []; }
  private typed(): void {
    const m = this.m; if (!m) return;
    const row = this.h.host.querySelectorAll('.ka-board--main .ka-row')[m.rows.length];
    row?.querySelectorAll('.ka-tile__letter').forEach((el, i) => { const ch = m.input.charAt(i); if (el.textContent !== ch) el.textContent = ch; });
    const w = this.h.host.querySelector('.ka-entry__word'); if (w) w.textContent = m.input.toUpperCase();
    noticeText(this.h.host, m.input, m.panjang, this.pesan);
  }
  private timerText(m: KataMatch): string {
    const left = clock(Math.max(0, m.deadline - Date.now()));
    return m.mode === 'coop' ? (m.isMyTurn ? 'Giliranmu · ' : 'Giliran ' + this.who(m.opp) + ' · ') + left : left;
  }
  private render(): void {
    const m = this.m; if (!m || this.h.isDead()) return;
    const sig = JSON.stringify([m.layar, m.ronde, m.index, m.giliran, m.rows.length, m.oppRows.length, m.usul.length, m.usulKirim, m.ready, m.hasGuest, m.playing, m.sandiRes?.ronde, m.coopRes?.total, this.quiet, m.input.length === 0 ? '' : m.mode === 'coop' && !m.isMyTurn ? '' : 'x']);
    if (sig === this.sig) {
      this.h.host.querySelectorAll('[data-ka-timer]').forEach((el) => { el.textContent = this.timerText(m); });
      const sk = this.h.host.querySelector('[data-ka-score]'); if (sk) sk.textContent = String(this.skorKini(m));
      const ty = this.h.host.querySelector('[data-ka-opponent-typed]'); if (ty) ty.textContent = m.typed.toUpperCase();
      return;
    }
    this.sig = sig;
    if (m.layar === 'lobby' || m.layar === 'gone' || m.layar === 'result') { this.h.paint(''); return this.modal(m); }
    this.dm.hide();
    if (m.layar === 'wait') return this.h.paint(`${this.playHTML(m)}<p class="note ka-wait" role="status">Menunggu ${esc(this.who(m.opp))} menyelesaikan ronde…</p>`);
    this.h.paint(this.playHTML(m) + (this.quiet ? '<p class="note ka-wait" role="status">Pasangan tidak merespons lebih dari 20 detik. Kamu bisa menunggu atau keluar.</p>' : ''));
    this.typed();
  }
  private modal(m: KataMatch): void {
    const me = store.profile();
    if (m.layar === 'gone') {
      this.dm.show({ sig: 'gone', title: '🚪 Lawan Keluar', body: `<p>Pasangan keluar dari room. Duel dihentikan.</p>`, footer: btn('🏠 Lobi', 'data-ka="home"', 'success') });
      return;
    }
    if (m.layar === 'lobby') {
      const both = m.ready.host && m.ready.guest;
      const text = both ? 'Kedua pemain siap' : m.hasGuest ? (m.ready[m.seat] ? 'Menunggu pasangan siap' : 'Pasangan sudah bergabung') : 'Menunggu pasangan bergabung';
      const opp = m.hasGuest || m.seat === 'guest';
      this.dm.show({
        sig: `lobby:${m.code}:${opp}:${m.ready.host}:${m.ready.guest}:${m.diam}`,
        title: m.seat === 'host' ? '⚔️ Room Dibuat!' : `⚔️ Room ${esc(m.code)}`,
        body: `${m.seat === 'host' ? roomCodeBlock(m.code) : ''}
          <p>${esc(NAME[m.mode])}</p>
          <div class="rf-versus"><div><span>Kamu</span><strong>${esc(me.avatar)} ${esc(me.name)}</strong></div><span class="rf-vs" aria-hidden="true">VS</span><div><span>Pasangan</span><strong>${opp ? esc(this.who(m.opp)) : '—'}</strong></div></div>
          ${m.mode === 'coop' ? `<p class="tiny muted">${m.diam ? 'Sandi Diam aktif: tanpa Usul.' : 'Pasangan bisa mengusulkan kata saat giliranmu.'}</p>` : ''}
          ${spinner(text + (both ? '. Segera dimulai...' : '...'))}`,
        footer: `${btn(m.ready[m.seat] ? 'Siap ✓' : 'Siap', `data-ka="siap"${m.hasGuest && !m.ready[m.seat] ? '' : ' disabled'}`, 'success')}${btn(m.seat === 'host' ? 'Batal' : 'Keluar', 'data-ka="home"', 'danger')}`
      });
      return;
    }
    if (m.mode === 'sandi') {
      const r = m.sandiRes!, iw = r.skor[m.seat] > r.skor[m.opp], draw = r.skor.host === r.skor.guest;
      const banner = r.final ? (draw ? '🤝 Seri!' : iw ? '🏆 Kamu Menang!' : '😅 Kamu Kalah') : `Ronde ${r.ronde} selesai`;
      this.dm.show({
        sig: `sandi:${r.ronde}:${r.final}:${r.skor.host}:${r.skor.guest}`,
        title: r.final ? '⚔️ Hasil Duel' : `⚔️ Ronde ${r.ronde}`,
        finish: r.final ? (draw ? 'draw' : iw ? 'win' : 'lose') : undefined,
        body: resultBody(banner, iw && !draw, resultCard(me.avatar, me.name, 'Kamu', `${r.skor[m.seat]} poin`, iw && !draw), resultCard('👤', this.who(m.opp), 'Pasangan', `${r.skor[m.opp]} poin`, !iw && !draw))
          + (r.final && r.kata ? `<p class="ka-answer">${esc(r.kata.toUpperCase())}</p>` : '<p class="muted">Kata rahasia dibuka setelah ronde terakhir.</p>'),
        footer: r.final ? `${btn('🔁 Main Lagi', 'data-ka="rematch"', 'success')}${btn('🏠 Lobi', 'data-ka="home"')}`
          : `${m.seat === 'host' ? btn(`Lanjut ronde ${r.ronde + 1}`, 'data-ka="lanjut-ronde"', 'success') : btn('Menunggu tuan rumah…', 'disabled', 'secondary')}${btn('🏠 Lobi', 'data-ka="home"')}`
      });
      return;
    }
    const r = m.coopRes!;
    this.dm.show({
      sig: `coop:${r.total}:${r.bintang}`, title: '🤝 Hasil Co-op', finish: r.bintang >= 2 ? 'win' : 'lose',
      body: `<div class="duel-winner-banner is-win" aria-label="${r.bintang} dari 3 bintang">${'★'.repeat(r.bintang)}${'☆'.repeat(3 - r.bintang)}</div><p>Total ${r.total} percobaan untuk 3 kata.${r.gagal ? ' Ada kata yang tidak selesai.' : ''}</p>`,
      footer: `${btn('🔁 Main Lagi', 'data-ka="rematch"', 'success')}${btn('🏠 Lobi', 'data-ka="home"')}`
    });
  }
  private miniBoard(m: KataMatch, rows: K.Mark[][], label: string): string {
    return gridHTML({ rows: rows.map((s) => ({ kata: '', status: s })), maks: m.maks, panjang: m.panjang, input: '', small: true, hideLetters: true, label });
  }
  private playHTML(m: KataMatch): string {
    const mine = m.mode === 'coop' ? m.isMyTurn : m.layar === 'play';
    const head = `<div class="ka-playhead"><div><p class="kicker">${NAME[m.mode]}${m.mode === 'sandi' ? ` · ronde ${m.ronde} dari 3` : ` · kata ${m.index + 1} dari 3`}</p><h2>${m.mode === 'coop' ? (m.isMyTurn ? 'Giliranmu' : 'Giliran pasangan') : 'Balapan sandi'}</h2></div><div class="ka-playhead__badges">${m.mode === 'sandi' ? liveHTML(this.skorKini(m), null) : ''}<span class="ka-live"><small>Sisa waktu</small><strong class="ka-timer" data-ka-timer>${esc(this.timerText(m))}</strong></span></div></div>`;
    let board = `<div class="ka-board--main">${gridHTML({ rows: m.rows, maks: m.maks, panjang: m.panjang, input: m.isMyTurn || m.mode === 'sandi' ? m.input : '' })}</div>`;
    let side = '';
    if (m.mode === 'sandi') side = `<div class="ka-opponent"><div class="ka-opponent__head"><strong>Papan ${esc(this.who(m.opp))}</strong><span>Orbit Tepat terbanyak: ${m.progress}</span></div>${this.miniBoard(m, m.oppRows, 'Papan lawan, hanya status')}</div>`;
    else {
      side = `<div class="ka-opponent__typed">Sedang mengetik: <strong data-ka-opponent-typed>${esc(m.typed.toUpperCase())}</strong></div>
        <div class="ka-reactions" role="group" aria-label="Reaksi">${EMOJI.map((e) => `<button class="ka-react" type="button" data-ka="reaksi" data-v="${e}" aria-label="Reaksi ${e}">${e}</button>`).join('')}</div>`;
      if (!m.isMyTurn && !m.diam) side += `<div class="ka-suggest"><label for="kaUsul">Usul kata (maksimal 2, sisa ${2 - m.usulKirim})</label><input id="kaUsul" maxlength="${m.panjang}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done"><button class="btn btn--ghost" type="button" data-ka="usul">Kirim usul</button></div>`;
      if (m.isMyTurn && m.usul.length) side += `<div class="ka-suggest__list">${m.usul.map((u) => `<div class="ka-suggest__item"><strong>${esc(u.kata.toUpperCase())}</strong><button class="btn btn--ghost" type="button" data-ka="terima" data-v="${esc(u.id)}">Terima</button><button class="btn btn--ghost" type="button" data-ka="abaikan" data-v="${esc(u.id)}">Abaikan</button></div>`).join('')}</div>`;
    }
    return head + board + (mine ? entryHTML(m.input, m.panjang, this.pesan) + keyboardHTML(m.rows, null, false) : '') + side;
  }
}
