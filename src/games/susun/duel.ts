import { enabled as cloudEnabled } from '../../core/cloud';
import { store } from '../../core/store';
import { toast } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import { MsgRoom, CODE_RE, type NetDoc, type Seat } from '../../engine/net';
import * as S from './solo';
import { barsHTML, boardHTML, clock, controlsHTML, entryHTML, foundHTML, jokerPickHTML, putStats, susunPrefs, terlewatHTML } from './render';
import { EMOJI, SusunMatch, RONDE_N, type CoopRes, type Label, type SMode } from './match';
import type { SusunHost } from './host';

/* Duel online Susun Kata: tampilan + pengendali jaringan di atas SusunMatch (match.ts) dan MsgRoom (engine/net.ts). */

const COLL = 'susun_rooms';
const NAME: Record<SMode, string> = { race: 'Race Unik', coop: 'Co-op Bersama' };
const bound = new WeakSet<AbortController>();
const active = new WeakMap<AbortController, DuelCtl>();
const extra = (mode: SMode, epoch: number, joker: boolean): Record<string, unknown> => ({
  game: 'susun', phase: 'lobby', epoch, ronde: 0, joker, skor: { host: 0, guest: 0 }, selesai: {}, progres: {}, beber: {}, hasil: {}, kata: { host: [], guest: [] }, durasiMs: mode === 'race' ? 90000 : 120000
});

export function susunDuel(h: SusunHost, mode: SMode, code?: string, ukuran?: number): void {
  const kembali = '<div class="su-actions"><button class="btn btn--ghost" type="button" data-su="home">Kembali</button></div>';
  if (!store.isRegistered()) {
    h.paint(`<section class="su-result"><p class="kicker">Duel online</p><h2>Profil diperlukan</h2><p>Buat profil pemain di Beranda dulu. Mode solo tetap bisa dimainkan sebagai tamu.</p>${kembali}</section>`); return;
  }
  if (!cloudEnabled()) {
    h.paint(`<section class="su-result"><p class="kicker">Duel online</p><h2>Server belum dikonfigurasi</h2><p>Duel online butuh koneksi server. Server belum dikonfigurasi di build ini.</p>${kembali}</section>`); return;
  }
  active.get(h.ac)?.destroy(false);
  const c = new DuelCtl(h, mode, ukuran);
  if (code) void c.join(code); else if (ukuran) void c.create(); else c.picker();
}

class DuelCtl {
  private room: MsgRoom | null = null;
  private m: SusunMatch | null = null;
  private left = false; private rematching = false; private pendingSeat: Seat | null = null;
  private iv: ReturnType<typeof setInterval> | null = null;
  private sig = ''; private quiet = false; private unInput: (() => void) | null = null;
  private msg = ''; private msgTipe = ''; private aksi: { kata: string; alasan: string } | null = null; private flash = false; private shake = false; private bump = 0;

  constructor(private h: SusunHost, private mode: SMode, private ukuran = 7) {
    h.addCleanup(() => this.destroy(true));
    if (!bound.has(h.ac)) { bound.add(h.ac); h.host.addEventListener('click', (e) => active.get(h.ac)?.onClick(e), { signal: h.ac.signal }); }
    active.set(h.ac, this);
  }
  destroy(leave: boolean): void {
    if (this.iv) clearInterval(this.iv); this.iv = null;
    this.unInput?.(); this.unInput = null;
    this.m?.dispose(); this.m = null;
    const r = this.room; this.room = null;
    if (r) { if (leave && !this.left) { this.left = true; void r.leave().finally(() => r.close()); } else r.close(); }
    this.h.guard(false);
  }
  private netError = (e: unknown): void => { toast({ type: 'error', title: 'Duel online', msg: (e as Error)?.message || 'Gagal terhubung ke room.' }); };

  picker(): void {
    this.destroy(false); this.left = false; this.rematching = false;
    const race = this.mode === 'race';
    this.h.paint(`<section class="su-lobby"><p class="kicker">Multiplayer</p><h2>${race ? 'Race Unik, tiga ronde.' : 'Co-op Bersama, satu rak untuk berdua.'}</h2>
      <p class="su-note">${race
        ? 'Kata yang sama dengan lawan disebut Bersama dan tidak mendapat pengali ×1,5. Kata Unik memakai skor akhir ×1,5; bonus kata kunci tidak dikalikan. Kata lawan baru terlihat saat pembeberan.'
        : '120 detik. Kata yang ditemukan salah satu langsung tercoret di daftar bersama dan tidak bisa dihitung ulang. Bintang dari skor gabungan terhadap dua kali skor maksimum rak. Joker dan Petunjuk tidak tersedia. Jika pasangan putus, ronde dijeda sampai tuan rumah melanjutkan.'}</p>
      <div class="su-actions"><button class="btn btn--primary" type="button" data-su="net-buat">Buat room</button></div>
      <label class="su-formlabel" for="suKode">Kode room<input id="suKode" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE"></label>
      <div class="su-actions"><button class="btn btn--ghost" type="button" data-su="net-gabung">Gabung</button><button class="btn btn--ghost" type="button" data-su="home">← Kembali</button></div></section>`);
  }
  async create(): Promise<void> {
    try {
      const room = new MsgRoom(COLL), epoch = Date.now();
      const doc = await room.createRoom({ mode: this.mode, seed: Math.floor(Math.random() * 0x7fffffff), extra: extra(this.mode, epoch, false) });
      this.enter(room, doc);
      toast({ type: 'success', title: 'Room dibuat', msg: `Bagikan kode ${doc.code} ke pasanganmu.` });
    } catch (e) { this.netError(e); }
  }
  async join(raw: string): Promise<void> {
    try { const room = new MsgRoom(COLL); const doc = await room.joinRoom(raw); this.enter(room, doc); }
    catch (e) { this.netError(e); if (!this.room) this.picker(); }
  }

  private enter(room: MsgRoom, doc: NetDoc): void {
    this.destroy(false); this.left = false; this.rematching = false; this.sig = ''; this.quiet = false;
    this.msg = ''; this.msgTipe = ''; this.aksi = null;
    this.room = room;
    if (doc.mode === 'race' || doc.mode === 'coop') this.mode = doc.mode;
    const d = doc as NetDoc & { epoch?: number; joker?: boolean };
    const m = new SusunMatch({
      bus: room, after: (ms, fn) => this.h.later(ms, fn), now: () => Date.now(), dict: this.h.dict, rand: () => Math.floor(Math.random() * 0x7fffffff),
      fx: {
        changed: () => this.render(), toast: (k, msg) => toast({ type: k, title: 'Duel', msg }), sfx: (n) => this.h.sfx(n), reaction: (e) => this.float(e),
        emas: (idx) => { this.flash = true; this.bump++; this.render(); this.h.later(750, () => { this.flash = false; this.bump++; this.render(); }); toast({ type: 'info', title: 'Huruf Emas berpindah', msg: `Sekarang ubin ke-${idx.map((i) => i + 1).join(', ')} bernilai ganda.`, ms: 2400 }); this.h.haptic(30); },
        raceEnd: (win, aku, lawan, kata) => this.endRace(win, aku, lawan, kata), coopEnd: (res, kon, kata) => this.endCoop(res, kon, kata)
      }
    }, { mode: this.mode, seat: room.seat() as Seat, epoch: Number(d.epoch) || Date.now(), code: doc.code, joker: !!d.joker, ukuran: this.ukuran });
    this.m = m;
    room.on('doc', (x: NetDoc | null) => m.onDoc(x));
    room.on('mulai', (x) => m.onMulai(x)); room.on('progres', (x) => m.onProgres(x)); room.on('selesai', (x) => m.onSelesai(x)); room.on('beber', (x) => m.onBeber(x)); room.on('lanjut', (x) => m.onLanjut(x));
    room.on('coop_tambah', (x) => m.onCoopTambah(x)); room.on('reaksi', (x) => m.onReaksi(x)); room.on('jeda', (x) => m.onJeda(x)); room.on('lanjut_jeda', (x) => m.onLanjutJeda(x)); room.on('coop_hasil', (x) => m.onCoopHasil(x));
    room.on('leave', () => m.onPeerLeft()); room.on('gone', () => m.onPeerLeft());
    room.on('rematch', (x) => this.onRematch(x)); room.on('error', this.netError);
    const ok = (): boolean => !!this.m && this.m.layar === 'play' && this.m.playing && !this.m.jeda && !!this.m.round;
    this.unInput = this.h.onInput({
      tile: (i) => { if (ok() && this.m!.round!.tambah(this.m!.round!.huruf[i]!, i)) { this.clearMsg(); this.refreshEntry(); this.h.haptic(8); } },
      letter: (ch) => { if (ok() && this.m!.round!.tambah(ch)) { this.clearMsg(); this.refreshEntry(); this.h.haptic(8); } },
      back: () => { if (ok() && this.m!.round!.hapus()) this.refreshEntry(); },
      joker: (ch) => { if (ok()) { this.m!.round!.setJoker(ch); this.refreshEntry(); } },
      shuffle: () => { if (ok()) { this.m!.shuffle(); this.bump++; this.msg = 'Ubin diacak ulang. Posisi Huruf Emas ikut berpindah.'; this.msgTipe = ''; this.render(); this.h.sfx('click'); } },
      hint: () => {},
      enter: () => this.submit()
    });
    this.iv = setInterval(() => { const q = !!this.m && this.m.layar === 'play' && (this.room?.peerQuietMs() ?? 0) > 20000; if (q !== this.quiet) { this.quiet = q; this.sig = ''; this.render(); } }, 1000);
    this.h.guard(true);
    this.render();
  }
  private clearMsg(): void { this.msg = ''; this.msgTipe = ''; this.aksi = null; }

  /* ---------- aksi ---------- */
  private submit(): void {
    const m = this.m; if (!m || m.layar !== 'play' || !m.playing || m.jeda || !m.round) return;
    const rect = this.h.host.querySelector('[data-su-entry]')?.getBoundingClientRect() ?? null;
    const s = m.submit();
    this.aksi = null;
    if (s.t === 'kosong') return;
    if (s.t === 'joker') { this.msg = 'Pilih huruf pengganti Joker dulu.'; this.msgTipe = 'su-note--bad'; }
    else if (s.t === 'dobel') { this.msg = m.mode === 'coop' ? `${s.kata.toUpperCase()} sudah ditemukan (kamu atau pasangan). Tidak dihitung ulang.` : `${s.kata.toUpperCase()} sudah ditemukan. Tidak menambah skor.`; this.msgTipe = 'su-note--good'; }
    else if (s.t === 'tolak') { this.msg = `${s.kata.toUpperCase()} ${s.label}. Kombo terputus, skor tidak berkurang.`; this.msgTipe = 'su-note--bad'; this.aksi = { kata: s.kata, alasan: s.label }; this.shake = true; this.h.sfx('wrong'); this.h.haptic(30); }
    else { const e = s.entry; this.msg = `${e.kata.toUpperCase()} +${e.skor}${e.keyword ? ' · kata kunci!' : e.emas ? ' · Emas ×2!' : ''}`; this.msgTipe = 'su-note--good'; this.h.sfx('correct'); this.h.haptic(12); this.floatScore(rect, e.skor); }
    this.bump++; this.render();
  }
  private onClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-su]'); const m = this.m;
    if (!t || (t as HTMLButtonElement).disabled) return;
    const a = t.dataset.su ?? '', v = t.dataset.v ?? '';
    if (a === 'net-buat') { void this.create(); return; }
    if (a === 'net-gabung') { const raw = (this.h.host.querySelector<HTMLInputElement>('#suKode')?.value ?? '').toUpperCase().trim(); if (!CODE_RE.test(raw)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return; } void this.join(raw); return; }
    if (!m) return;
    if (a === 'net-siap') m.sendReady();
    else if (a === 'net-joker') m.setJoker(!m.joker);
    else if (a === 'net-lanjut') m.nextRound();
    else if (a === 'net-rematch') void this.rematch();
    else if (a === 'net-jeda') m.lanjutJeda();
    else if (a === 'net-lapor' && this.aksi) this.h.report(this.aksi.kata, this.aksi.alasan, m.rak?.huruf.join('') ?? '');
    else if (a === 'reaksi') m.react(v);
    else if (a === 'net-salin') void copyText(m.code).then(() => toast({ type: 'success', title: 'Kode disalin', msg: m.code }));
  }
  private async rematch(): Promise<void> {
    const m = this.m, old = this.room; if (!m || !old || this.rematching || m.peerGone) return;
    this.rematching = true;
    try {
      const fresh = new MsgRoom(COLL), epoch = Date.now();
      const doc = await fresh.createRoom({ mode: m.mode, seed: Math.floor(Math.random() * 0x7fffffff), extra: extra(m.mode, epoch, m.joker) });
      await old.sendRaw(m.code, 'rematch', { code: doc.code, mode: m.mode }).catch(() => {});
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
  private badges(ids: string[]): void { ids.forEach((id) => toast({ type: 'success', title: 'Lencana diraih', msg: S.BADGES.find((b) => b.id === id)!.nama })); }
  private endRace(win: boolean | null, aku: number, lawan: number, kata: number): void {
    const m = this.m; if (!m) return;
    const mine = (m.beber?.label ?? []).filter((x: Label) => x.pemilik === m.seat && x.status !== 'ditolak').map((x) => ({ kata: x.kata, keyword: x.keyword }));
    const r = S.applyRound(susunPrefs().stats, { mode: 'race', skor: aku, bintang: 0, persen: 0, maks: 0, total: 0, kata: mine });
    if (win) r.stats.raceWins += 1;
    putStats(r.stats); this.badges(r.newBadges);
    store.addScore('susun:race', { score: aku, kata, bintang: 0, meta: { label: 'Race Unik' } });
    if (win) { const doc = this.room?.snapshot(), o = doc ? (m.seat === 'host' ? doc.guest : doc.host) : null; void store.addDuelWin('susun', o?.name || 'Pemain', o?.avatar || '🦊'); }
    store.recordActivity({ game: 'susun', label: 'Race Unik', value: `${aku}–${lawan}` });
  }
  private endCoop(res: CoopRes, kon: number, kata: number): void {
    const m = this.m; if (!m) return;
    const mine = res.kataCoop[m.seat].map((x) => ({ kata: x.kata, keyword: x.keyword }));
    const r = S.applyRound(susunPrefs().stats, { mode: 'coop', skor: kon, bintang: res.bintang, persen: 0, maks: res.maks, total: 0, kata: mine });
    putStats(r.stats); this.badges(r.newBadges);
    store.addScore('susun:coop', { score: res.skorTotal, kata: res.kata, bintang: res.bintang, meta: { label: 'Co-op Bersama' } });
    store.recordActivity({ game: 'susun', label: 'Co-op Bersama', value: `${res.skorTotal} poin · ${res.kata} kata · ${res.bintang} bintang` });
    void kata;
  }

  /* ---------- tampilan ---------- */
  private float(emoji: string): void {
    const b = document.createElement('div'); b.className = 'su-react-float'; b.textContent = emoji; b.setAttribute('aria-hidden', 'true');
    b.style.left = `${10 + Math.round(Math.random() * 70)}%`;
    document.body.appendChild(b); this.h.later(1400, () => b.remove());
  }
  private floatScore(rect: DOMRect | null, skor: number): void {
    if (!rect) return;
    const el = document.createElement('div'); el.className = 'su-float'; el.textContent = '+' + skor; el.setAttribute('aria-hidden', 'true');
    el.style.left = Math.round(rect.left + rect.width / 2) + 'px'; el.style.top = Math.round(rect.top) + 'px';
    document.body.appendChild(el); this.h.later(950, () => el.remove());
  }
  private who(seat: Seat): string { const d = this.room?.snapshot(); const s = d ? d[seat] : null; return s ? `${s.avatar ?? ''} ${s.name}`.trim() : seat === 'host' ? 'Tuan rumah' : 'Tamu'; }
  private refreshEntry(): void {
    const m = this.m, r = m?.round; if (!m || !r) return;
    const e = this.h.host.querySelector('[data-su-entry]'); if (e) e.innerHTML = entryHTML(r);
    this.h.host.querySelectorAll('[data-su-board] .su-tile').forEach((t, i) => t.classList.toggle('is-selected', r.pilih.includes(i)));
    const pick = this.h.host.querySelector('.su-jokerpick'), butuh = jokerPickHTML(r);
    if (butuh && !pick && e) e.insertAdjacentHTML('afterend', butuh);
    else if (!butuh && pick) pick.remove();
    else if (pick) pick.querySelectorAll('[data-su="joker"]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.v === r.jokerHuruf)));
    const note = this.h.host.querySelector('.su-note[aria-live]'); if (note) { note.textContent = this.msg; note.className = 'su-note ' + this.msgTipe; }
    this.h.host.querySelector('.su-report')?.remove();
    (this.h.host.querySelector('[data-su="hapus"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', !r.input);
    (this.h.host.querySelector('[data-su="kirim"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', r.input.length < 3);
  }
  private render(): void {
    const m = this.m; if (!m || this.h.isDead()) return;
    const r = m.round;
    const sig = JSON.stringify([m.layar, m.ronde, r?.kata.length, m.partner.length, r?.emas, m.lawan, m.ready, m.hasGuest, m.joker, m.jeda, m.reaksi.length, m.beber?.ronde, m.coopRes?.skorTotal, m.peerGone, this.quiet, this.bump, r?.skor, r?.streak]);
    if (sig === this.sig) { this.h.host.querySelectorAll('[data-su-time]').forEach((el) => { el.textContent = clock(m.sisaMs); el.classList.toggle('is-warning', m.sisaMs <= 10000); }); return; }
    this.sig = sig;
    switch (m.layar) {
      case 'lobby': this.h.paint(this.lobbyHTML(m)); break;
      case 'gone': this.h.paint(`<section class="su-result"><p class="kicker">${NAME[m.mode]}</p><h2>Duel dihentikan</h2><p>${esc(m.pesan || 'Pasangan keluar dari room.')}</p><div class="su-actions"><button class="btn btn--primary" type="button" data-su="home">Kembali</button></div></section>`); break;
      case 'beber': this.h.paint(this.beberHTML(m)); break;
      case 'final': this.h.paint(this.finalHTML(m)); break;
      case 'hasil': this.h.paint(this.hasilHTML(m)); break;
      case 'wait': this.h.paint(`<div class="su-wait" role="status"><span class="su-wait__spin" aria-hidden="true">◷</span><p>${m.mode === 'race' && m.selesai[m.seat] ? `Ronde ${m.ronde} selesai. Menunggu ${esc(this.who(m.opp))}…` : m.mode === 'coop' ? 'Ronde selesai. Menunggu hasil tuan rumah…' : 'Ronde berikutnya segera dimulai…'}</p></div>`); break;
      default: this.h.paint(this.playHTML(m) + (this.quiet ? '<p class="su-note" role="status">Pasangan tidak merespons lebih dari 20 detik. Kamu bisa menunggu atau keluar.</p>' : '')); this.shake = false;
    }
  }
  private lobbyHTML(m: SusunMatch): string {
    const me = store.profile(), both = m.ready.host && m.ready.guest;
    const text = both ? 'Kedua pemain siap' : m.hasGuest ? (m.ready[m.seat] ? 'Menunggu pasangan siap' : 'Pasangan sudah bergabung') : 'Menunggu pasangan bergabung';
    return `<section class="su-lobby"><p class="kicker">Room ${esc(m.code)} · ${NAME[m.mode]}</p><h2 role="status">${esc(text)}</h2>
      <div class="su-code" aria-label="Kode room ${esc(m.code.split('').join(' '))}">${esc(m.code)}</div>
      <button class="btn btn--ghost" type="button" data-su="net-salin">Salin kode</button>
      <div class="su-seats"><div class="stat"><span>${m.seat === 'host' ? 'Kamu (tuan rumah)' : 'Kamu (tamu)'}</span><strong>${esc(me.avatar)} ${esc(me.name)}</strong></div><div class="stat"><span>Pasangan</span><strong>${m.hasGuest || m.seat === 'guest' ? esc(this.who(m.opp)) : '—'}</strong></div></div>
      ${m.mode === 'race' ? (m.isHost ? `<button class="su-toggle" type="button" data-su="net-joker" aria-pressed="${m.joker}">Joker di rak (satu ubin pengganti)</button>` : `<p class="su-note">Joker: ${m.joker ? 'aktif' : 'mati'} (diatur tuan rumah)</p>`) : '<p class="su-note">Tanpa Joker dan Petunjuk.</p>'}
      <div class="su-actions"><button class="btn btn--primary" type="button" data-su="net-siap"${m.hasGuest && !m.ready[m.seat] ? '' : ' disabled'}>${m.ready[m.seat] ? 'Siap ✓' : 'Siap bermain'}</button><button class="btn btn--ghost" type="button" data-su="home">Keluar</button></div></section>`;
  }
  private playHTML(m: SusunMatch): string {
    const r = m.round!, coop = m.mode === 'coop';
    const head = `<section class="su-playhead"><div class="stat"><span>${coop ? 'Skor bersama' : 'Skor'}</span><strong>${coop ? m.total : r.skor}</strong></div><div class="stat su-stat--time"><span>Sisa waktu</span><strong data-su-time class="${m.sisaMs <= 10000 ? 'is-warning' : ''}">${clock(m.sisaMs)}</strong></div><div class="stat"><span>Kata</span><strong>${r.dihitung.length + (coop ? m.partner.length : 0)}</strong></div></section>`;
    const bars = barsHTML(r, m.durasi, m.sisaMs, coop ? 'Co-op Bersama' : `Race Unik · ronde ${m.ronde} dari ${RONDE_N}${m.joker ? ' · Joker' : ''}`);
    let side = '';
    if (coop) {
      const semua = r.dihitung.map((x) => ({ ...x, pemilik: m.seat })).concat(m.partner.map((x) => ({ ...x, abaikan: false }))).sort((a, b) => a.waktu - b.waktu).slice(-12).reverse();
      side = `<section class="su-found"><div class="su-found__title"><span>Daftar bersama</span><span>Kunci: ${esc(m.rak!.kataKunci.toUpperCase())}</span></div><div class="su-found__group">${semua.length ? semua.map((x) => `<span class="su-chip ${x.pemilik === m.seat ? 'su-chip--self' : 'su-chip--partner'}" title="${esc(this.who(x.pemilik as Seat))}">${esc(x.kata.toUpperCase())} <small>+${x.skor}</small></span>`).join('') : '<p class="su-empty">Belum ada kata. Coba yang pendek dulu.</p>'}</div></section>
        <div class="su-reactions" role="group" aria-label="Reaksi">${EMOJI.map((e) => `<button class="su-react" type="button" data-su="reaksi" data-v="${e}" aria-label="Reaksi ${e}">${e}</button>`).join('')}</div>`;
    } else {
      side = `<div class="su-rival"><div class="su-rival__head"><span>Ronde ${m.ronde} / ${RONDE_N}</span><span>${esc(this.who(m.opp))}</span></div><div class="su-rival__row"><span>Skor kamu</span><strong>${r.skor}</strong></div><div class="su-rival__row"><span>Progres ${esc(this.who(m.opp))}</span><strong>${m.lawan.kata} kata · ${m.lawan.skor} poin</strong></div><p class="su-note">Daftar kata lawan dirahasiakan sampai pembeberan.</p></div>
        <section class="su-found"><div class="su-found__title"><span>Kata kamu</span><span>Kunci: ${esc(m.rak!.kataKunci.toUpperCase())}</span></div>${foundHTML(r.kata)}</section>`;
    }
    const jeda = m.jeda
      ? `<div class="su-jeda" role="status"><strong>Ronde dijeda</strong><p>${m.isHost ? 'Pasangan terputus. Waktu berhenti. Lanjutkan sendiri atau keluar.' : 'Tuan rumah menjeda ronde. Menunggu tuan rumah melanjutkan.'}</p>${m.isHost ? '<button class="btn btn--primary" type="button" data-su="net-jeda">Lanjutkan ronde</button>' : ''}</div>`
      : '';
    return head + bars + side + jeda + `<div class="su-entry" data-su-entry>${entryHTML(r)}</div>${jokerPickHTML(r)}<p class="su-note ${this.msgTipe}" aria-live="polite">${esc(this.msg || m.pesan)}</p>` +
      (this.aksi ? '<div class="su-report"><span>Kata ditolak menurut kamus?</span><button class="btn btn--ghost" type="button" data-su="net-lapor">Laporkan kata</button></div>' : '') +
      boardHTML(r, this.flash, this.shake) + controlsHTML(r, m.jeda);
  }
  private grup(list: Label[]): string {
    const nama = { unik: 'Unik ×1,5', bersama: 'Bersama', ditolak: 'Ditolak' } as const;
    return (['unik', 'bersama', 'ditolak'] as const).map((st) => { const it = list.filter((x) => x.status === st); return it.length ? `<div class="su-found__group"><span class="su-found__label">${nama[st]}</span>${it.map((x) => `<span class="su-chip su-chip--${st}">${esc(x.kata.toUpperCase())} <small>${x.status === 'ditolak' ? '0' : '+' + x.skorAkhir}</small></span>`).join('')}</div>` : ''; }).join('');
  }
  private beberHTML(m: SusunMatch): string {
    const b = m.beber!;
    const saya = b.label.filter((x) => x.pemilik === m.seat), lawan = b.label.filter((x) => x.pemilik !== m.seat);
    return `<section class="su-result"><p class="kicker">Pembeberan · ronde ${b.ronde} dari ${RONDE_N}</p><h2>${b.wo ? 'Lawan keluar dari room.' : 'Kata-kata terbeber.'}</h2>
      <p class="su-note">Kunci: ${esc(b.kunci.toUpperCase())} · ${m.beberSah ? 'Hitungan ulang cocok.' : 'Hitungan memakai hasil tuan rumah.'}</p>
      <div class="stats"><div class="stat"><span>${esc(this.who(m.seat))}</span><strong>${m.skor[m.seat]}</strong></div><div class="stat"><span>${esc(this.who(m.opp))}</span><strong>${m.skor[m.opp]}</strong></div></div>
      <h3>Kata kamu</h3>${this.grup(saya) || '<p class="su-empty">Tidak ada kata yang dikirim.</p>'}
      <h3>Kata lawan</h3>${this.grup(lawan) || '<p class="su-empty">Lawan tidak mengirim kata.</p>'}
      <div class="su-actions">${m.isHost ? `<button class="btn btn--primary" type="button" data-su="net-lanjut">${b.final ? 'Lihat hasil akhir' : 'Lanjut ke ronde ' + (b.ronde + 1)}</button>` : '<span class="su-note">Menunggu tuan rumah melanjutkan…</span>'}</div></section>`;
  }
  private finalHTML(m: SusunMatch): string {
    const aku = m.skor[m.seat], lawan = m.skor[m.opp], menang = aku > lawan;
    return `<section class="su-result"><p class="kicker">Race selesai</p><h2>${menang ? 'Kamu menang!' : aku === lawan ? 'Hasil imbang.' : 'Lawan menang.'}</h2>
      <div class="stats"><div class="stat"><span>${esc(this.who(m.seat))}</span><strong>${aku}</strong></div><div class="stat"><span>${esc(this.who(m.opp))}</span><strong>${lawan}</strong></div><div class="stat"><span>Kata valid kamu</span><strong>${m.kataTotal[m.seat]}</strong></div><div class="stat"><span>Total menang</span><strong>${susunPrefs().stats.raceWins}</strong></div></div>
      <div class="su-actions"><button class="btn btn--primary" type="button" data-su="net-rematch"${m.peerGone ? ' disabled' : ''}>Rematch · rak baru</button><button class="btn btn--ghost" type="button" data-su="usul">Usul kata</button><button class="btn btn--ghost" type="button" data-su="home">Kembali ke beranda</button></div></section>`;
  }
  private hasilHTML(m: SusunMatch): string {
    const r = m.coopRes!, b = r.bintang;
    return `<section class="su-result"><p class="kicker">Co-op selesai</p><h2>${b === 3 ? 'Rak taklukan bersama!' : b ? 'Hasil bersama yang solid.' : 'Masih ada kata tersembunyi.'}</h2>
      <div class="su-stars" role="img" aria-label="${b} dari 3 bintang">${'★'.repeat(b)}${'☆'.repeat(3 - b)}</div>
      <p class="su-note">Kunci: ${esc(r.kunci.toUpperCase())} · Bintang dari ${r.skorTotal} / ${2 * r.maks} poin.</p>
      <div class="stats"><div class="stat"><span>Skor gabungan</span><strong>${r.skorTotal}</strong></div><div class="stat"><span>Kata bersama</span><strong>${r.kata}</strong></div><div class="stat"><span>Kata terpanjang</span><strong>${esc(r.terpanjang.toUpperCase())}</strong></div><div class="stat"><span>Kontribusi kamu</span><strong>${r.skor[m.seat]}</strong></div></div>
      <h3>Kata terlewat terbaik</h3>${terlewatHTML(r.terlewat)}
      <div class="su-actions"><button class="btn btn--primary" type="button" data-su="net-rematch"${m.peerGone ? ' disabled' : ''}>Main lagi · rak baru</button><button class="btn btn--ghost" type="button" data-su="usul">Usul kata</button><button class="btn btn--ghost" type="button" data-su="home">Kembali ke beranda</button></div></section>`;
  }
}
