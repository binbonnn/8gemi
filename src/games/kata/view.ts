import { gloomWatch, setGloom } from '../../core/gloom';
import { fetchBoard } from '../../core/cloud';
import { endScreen } from '../../core/endscreen';
import { qoCountdown } from '../quiz/qo';
import { GUEST_NOTE } from '../../core/leaderboard';
import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { toast, modal } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import * as K from './core';
import { clockUp, rincianHTML } from './render';
import { hitungSkor, skorProyeksi, tinjau } from './skor';
import * as S from './solo';
import { loadWords } from './words';
import { KEY_ROWS, clock, entryHTML, liveHTML, noticeText, gridHTML, kataPrefs, keyboardHTML, progressHTML, putKata, putStats, reviewHTML, shareGrid } from './render';
import { kataDuel } from './duel';
import type { LbOpts } from '../../core/leaderboard';
import { exitGame, lobbyBind, lobbyHtml, optBtn, type LobbyOpts } from '../../core/lobby';
import { enabled as cloudEnabled, fetchDuelWins } from '../../core/cloud';
import type { KataHost } from './host';

/* Katakunci: Latihan Bebas, Misi Harian, Ekspedisi, Statistik. Duel (Balapan Sandi, Co-op) di duel.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean }

export function kataRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Katakunci',
    render(host, params) { if (ctl && !ctl.dead) dispose(ctl); ctl = { host, ac: new AbortController(), cleanups: new Set(), dead: false }; mount(ctl, params?.code); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; }
  };
}
function dispose(c: Ctl): void {
  c.dead = true;
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear(); c.ac.abort(); router.clearGuard();
}

interface Game {
  mode: 'latihan' | 'harian' | 'ekspedisi'; panjang: number; maks: number; kata: string; rows: K.Row[]; input: string;
  mulai: number; playing: boolean; hard: boolean; keyOrder: string | null; invalid: boolean; harianKey: string;
  exp: S.Expedition | null; deadline: number; shake: boolean; review: K.Review | null; recorded: boolean;
  pesan: string; lamaMs: number;
}
const MODE_NAME = { latihan: 'Latihan Bebas', harian: 'Misi Harian', ekspedisi: 'Ekspedisi' } as const;

function mount(c: Ctl, code?: string): void {
  const signal = c.ac.signal;
  let W: K.Words | null = null;
  let g: Game | null = null;
  let typing: { letter(ch: string): void; back(): void; enter(): void } | null = null;

  const later = (ms: number, fn: () => void): (() => void) => {
    const h = setTimeout(() => { c.cleanups.delete(cancel); if (!c.dead) fn(); }, ms);
    const cancel = () => clearTimeout(h);
    c.cleanups.add(cancel);
    return () => { clearTimeout(h); c.cleanups.delete(cancel); };
  };
  const stopTimers = (): void => { c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } }); c.cleanups.clear(); };
  const shell = (inner: string, sub = ''): string => `<div class="game-shell ka-shell" data-game="kata">
    <header class="game-bar"><button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button>
    <h1><span aria-hidden="true">🚀</span> Katakunci${sub ? ` <small class="muted">${esc(sub)}</small>` : ''}</h1></header>
    <div class="ka-content" data-ka-content>${inner}</div></div>`;
  const paint = (inner: string, sub = ''): void => { c.host.innerHTML = shell(inner, sub); };
  const guard = (on: boolean): void => {
    if (on) router.setGuard({ title: 'Hentikan sesi?', body: 'Permainan yang sedang berjalan tidak disimpan.', confirmLabel: 'Hentikan', onAbort: () => stopTimers() });
    else router.clearGuard();
  };
  const sfx = (n: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void => audio[n]();
  const haptic = (ms: number): void => { try { if (kataPrefs().haptics && navigator.vibrate) navigator.vibrate(ms); } catch { /* abaikan */ } };
  const home = (): void => { stopTimers(); guard(false); g = null; typing = null; renderHome(); };

  /* ---------------- Lobi (seragam semua game) ---------------- */
  const lenBtn = (act: string, n: number): string => optBtn(`data-ka="${act}" data-v="${n}"`, '', `${n} Huruf`, '');
  function renderHome(): void {
    const fmtT = (ms: number): string => { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} menit` : `${s} detik`; };
    const lb: LbOpts = {
      title: 'Penebak terbaik', hint: 'Skor tertinggi per jumlah huruf; skor sama ditentukan waktu. Papan duel menghitung kemenangan.', globalOn: cloudEnabled(),
      tabs: [4, 5, 6].map((n) => ({ key: 'kata:t:' + n, label: n + ' Huruf', fetch: () => fetchBoard('kata:t:' + n) })),
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchDuelWins('kata') },
      value: (r) => `${r.score ?? 0} poin`, sub: (r) => fmtT(r.timeMs ?? 0)
    };
    const o: LobbyOpts = {
      gameId: 'kata', title: 'Katakunci', desc: 'Tebak kata rahasia dari petunjuk warna.',
      note: store.isRegistered() ? undefined : GUEST_NOTE, lb,
      rules: { title: 'Aturan permainan', goal: 'Find More Words, Get More Points!', html: `<ul><li>Percobaan: 5, 6, atau 7 untuk 4, 5, atau 6 huruf.</li><li>Hijau: huruf benar di tempat benar. Kuning: huruf ada tapi salah tempat. Abu-abu: tidak ada.</li><li>Tebakan harus kata yang ada di daftar. Tebakan tidak valid tidak memakai percobaan.</li><li>Skor hanya untuk kata yang tertebak: dasar 200, +100 per percobaan tersisa, kecepatan 300 (−2 per detik).</li><li>Ketajaman tebakan (rata-rata): Tajam 200, Cukup 100, Boros 0. Tajam = memangkas minimal 70% kandidat, Boros = di bawah 30%.</li><li>Bonus Konsisten +50: semua petunjuk selalu dipakai. Bonus Bersih +50: tanpa kata di luar daftar.</li><li>Peringkat: skor tertinggi per jumlah huruf; skor sama ditentukan waktu tercepat.</li><li>Duel 1v1: tiga ronde, rumus skor yang sama.</li></ul>` },
      help: { title: 'Cara bermain', html: `<ol><li>Tekan Main Solo, pilih jumlah huruf.</li><li>Ketik tebakan dengan keyboard layar atau keyboard perangkat, lalu Enter.</li><li>Pakai petunjuk warna untuk menebak kata berikutnya.</li><li>Duel 1v1: Buat Room lalu bagikan kode, atau Gabung Room dengan kode lawan.</li></ol>` },
      solo: () => ({ title: 'Pilih Jumlah', list: true, html: [4, 5, 6].map((n) => lenBtn('mulai', n)).join('') }),
      duelCreate: () => ({ title: 'Pilih Jumlah', list: true, html: [4, 5, 6].map((n) => lenBtn('buat', n)).join('') }),
      duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode 5 karakter dari lawan.', html: `<label class="su-formlabel" for="kaKodeL">Kode room<input id="kaKodeL" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE"></label><div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="gabung">Gabung</button></div>` })
    };
    paint(lobbyHtml(o));
    lobbyBind(c.host, o, () => !c.dead);
  }

  /* ---------------- Permainan ---------------- */
  const sectorOf = (): K.Sector | null => (g?.exp ? g.exp.sector : null);
  function renderPlay(extra = ''): void {
    if (!g) return;
    const ex = g.exp, mod = ex?.sector.modifier, info = mod ? S.MOD_INFO[mod] : null, hidePartial = mod === 'Sinyal Lemah';
    const top = `<div class="ka-playhead"><div><p class="kicker">${MODE_NAME[g.mode]}</p><h2>${ex ? `Sektor ${ex.sector.sektor} dari 5` : 'Orbitkan kata rahasia'}</h2></div>
      <div class="ka-playhead__badges">${ex ? '' : liveHTML(skorKini(), waktuKini())}${ex ? `<span class="ka-pill">Integritas ${ex.integritas}/3</span><span class="ka-pill">Energi ${ex.energi}/8</span>` : ''}${g.hard && !hidePartial ? '<span class="ka-pill">Mode Sulit</span>' : ''}</div></div>`;
    const timer = mod === 'Waktu Kritis' ? `<span class="ka-timer" data-ka-timer>${clock(Math.max(0, g.deadline - Date.now()))}</span>` : g.mode === 'harian' ? `<span class="ka-timer">Misi ${esc(g.harianKey)}</span>` : '';
    const status = `<div class="ka-status">${progressHTML(g.rows.length, g.maks)}${timer}</div>`;
    let modBar = '';
    if (ex && info) {
      modBar = `<div class="ka-modifier"><span class="ka-modifier__icon" aria-hidden="true">${info.icon}</span><div><strong>${esc(mod!)}</strong><small>${esc(info.desc)}</small></div></div><div class="ka-modules">${(Object.keys(S.MODULES) as S.ModKey[]).map((k) => {
        const m = S.MODULES[k], used = !!ex.modul[k], can = ex.energi >= m.cost;
        return `<button class="ka-module${used ? ' is-used' : ''}" type="button" data-ka="modul" data-v="${k}"${used || !can || !g!.playing ? ' disabled' : ''} title="${esc(m.desc)}"><span aria-hidden="true">${m.icon}</span><strong>${esc(m.name)}</strong><small>${m.cost} Energi${used ? ' · terpakai' : ''}</small></button>`;
      }).join('')}</div>`;
    }
    paint(top + status + modBar + gridHTML({ rows: g.rows, maks: g.maks, panjang: g.panjang, input: g.input, shake: g.shake, hidePartial }) + entryHTML(g.input, g.panjang, g.pesan) +
      keyboardHTML(g.rows, g.keyOrder, hidePartial) + extra);
    g.shake = false;
  }
  /* Skor langsung = nilai yang didapat bila tebakan berikutnya benar; setelah selesai = skor akhir. */
  const waktuKini = (): number => (!g ? 0 : g.playing ? Date.now() - g.mulai : g.lamaMs);
  const jawaban = (): string[] => W?.jawaban[g?.panjang ?? 5] ?? [];
  const skorKini = (): number => (g ? skorProyeksi(g.rows, jawaban(), g.maks, waktuKini(), !g.invalid) : 0);
  function tickLive(): void {
    const w = c.host.querySelector('[data-ka-time]'); if (w) w.textContent = clockUp(waktuKini());
    const s = c.host.querySelector('[data-ka-score]'); if (s) s.textContent = String(skorKini());
  }
  /** Perbarui huruf yang diketik tanpa menggambar ulang. */
  function refreshTyping(): void {
    if (!g) return;
    const row = c.host.querySelectorAll('.ka-board .ka-row')[g.rows.length];
    row?.querySelectorAll('.ka-tile__letter').forEach((el, i) => { const ch = g!.input.charAt(i); if (el.textContent !== ch) el.textContent = ch; });
    const w = c.host.querySelector('.ka-entry__word'); if (w) w.textContent = g.input.toUpperCase();
    noticeText(c.host, g.input, g.panjang, g.pesan);
  }

  function newGame(mode: Game['mode'], panjang: number, kata: string, maks: number, hard: boolean): Game {
    return { mode, panjang, maks, kata, rows: [], input: '', mulai: Date.now(), playing: true, hard, keyOrder: null, invalid: false, harianKey: '', exp: null, deadline: 0, shake: false, review: null, recorded: false, pesan: '', lamaMs: 0 };
  }

  function startSolo(mode: 'latihan' | 'harian'): void {
    if (!W) return;
    stopTimers();
    const p = kataPrefs(), panjang = p.panjang, maks = K.maxTries(panjang);
    let key = '', kata: string | null;
    if (mode === 'harian') {
      key = K.wibDateKey(new Date());
      kata = K.pickDailyWord(key, W, panjang) || K.pickWord({ length: panjang, seed: key, words: W });
    } else kata = K.pickWord({ length: panjang, seed: Date.now() + Math.random(), salt: 'latihan', words: W });
    if (!kata) { toast({ type: 'warning', title: 'Daftar kata kosong', msg: 'Tidak ada kata untuk panjang ini.' }); return; }
    g = newGame(mode, panjang, kata, maks, p.hard); g.harianKey = key;
    // Sekali per hari: ditandai begitu dimulai (sumber baru menandai saat selesai → muat ulang di tengah permainan membuka percobaan kedua).
    if (mode === 'harian') store.markDaily('kata-' + key, 0);
    guard(true);
    const gm = g; g.playing = false; renderPlay();
    const cd = qoCountdown(); c.cleanups.add(cd.cancel);
    void cd.done.then((ok) => { c.cleanups.delete(cd.cancel); if (!ok || c.dead || g !== gm) return; gm.playing = true; gm.mulai = Date.now(); renderPlay(); wireTyping();
      const jam = setInterval(() => { if (g !== gm || !gm.playing) { henti(); return; } tickLive(); }, 250);
      const henti = (): void => { clearInterval(jam); c.cleanups.delete(henti); };
      c.cleanups.add(henti);
      if (gm.mode !== 'latihan') return;
      // Suram bila menang sekarang pun tak lagi masuk papan (skor dulu, lalu waktu).
      const nilai = (skor: number, ms: number): number => skor * 1e9 - ms;
      const gl = gloomWatch(() => fetchBoard('kata:t:' + gm.panjang), (r) => nilai(r.score ?? 0, r.timeMs ?? 0), false);
      const id = setInterval(() => { if (g !== gm || !gm.playing) { stop(); return; } gl.check(nilai(skorKini(), Date.now() - gm.mulai)); }, 500);
      const stop = (): void => { clearInterval(id); gl.stop(); c.cleanups.delete(stop); };
      c.cleanups.add(stop); });
  }

  function wireTyping(): void {
    typing = { letter, back, enter: submit };
  }
  function letter(ch: string): void {
    if (!g || !g.playing) return;
    ch = ch.toLowerCase();
    if (!/^[a-z]$/.test(ch) || g.input.length >= g.panjang) return;
    g.input += ch; g.pesan = ''; audio.click(); refreshTyping();
  }
  function back(): void {
    if (!g || !g.playing || !g.input.length) return;
    g.input = g.input.slice(0, -1); g.pesan = ''; audio.click(); refreshTyping();
  }

  function validate(w: string): boolean {
    if (!g || !W) return false;
    // Peringatan tampil di baris petunjuk (di atas keyboard), bukan toast yang menutupi tombol.
    const tolak = (msg: string): false => { g!.pesan = msg; g!.shake = true; renderPlay(); sfx('wrong'); return false; };
    if (w.length !== g.panjang) return tolak(`Belum lengkap: isi ${g.panjang} huruf.`);
    if (!K.isValidGuess(w, g.panjang, W)) { g.invalid = true; return tolak('Kata tidak ada di daftar.'); }
    if (g.hard && !K.hardModeValid(g.rows, w)) return tolak('Pakai petunjuk yang sudah ditemukan.');
    return true;
  }

  function submit(): void {
    if (!g || !g.playing || !W) return;
    const w = g.input.toLowerCase();
    if (!validate(w)) return;
    const status = K.gradeGuess(g.kata, w);
    g.rows.push({ kata: w, status }); g.input = ''; g.pesan = ''; g.lamaMs = Date.now() - g.mulai;
    const won = status.every((s) => s === 'H'), exhausted = g.rows.length >= g.maks;
    status.forEach((s, i) => later(i * 90, () => (s === 'A' ? audio.click() : audio.hint())));
    if (sectorOf()?.modifier === 'Gravitasi Nol' && !kataPrefs().keyboardFixed) g.keyOrder = K.mulberry32(Date.now() + 'gravitasi').shuffle(KEY_ROWS.join('').split('')).join('');
    if (won || exhausted) {
      const sisaMs = sectorOf()?.modifier === 'Waktu Kritis' ? Math.max(0, g.deadline - Date.now()) : 0;
      g.playing = false; renderPlay();
      const mode = g.mode;
      later(400, () => { if (mode === 'ekspedisi') finishSector(won, sisaMs); else finishSolo(won); });
    } else renderPlay();
  }

  /* ---------------- Selesai solo ---------------- */
  function finishSolo(won: boolean): void {
    if (!g || !W || g.recorded) return;
    g.recorded = true; stopTimers(); guard(false);
    setGloom(false);
    const tries = g.rows.length, ms = g.lamaMs;
    g.review = tinjau(g.rows, W.jawaban[g.panjang] ?? []);
    const nilai = hitungSkor(g.rows, W.jawaban[g.panjang] ?? [], g.maks, ms, !g.invalid), skor = nilai.total;
    const today = K.wibDateKey(new Date());
    const r = S.applySolo(kataPrefs().stats, {
      won, tries, maks: g.maks, panjang: g.panjang, ms, today, firstRowAllH: !!g.rows[0]?.status.every((s) => s === 'H'),
      invalid: g.invalid, mode: g.mode === 'harian' ? 'harian' : 'latihan', harianKey: g.harianKey
    });
    putStats(r.stats);
    const label = g.mode === 'harian' ? 'Misi harian' : 'Latihan bebas';
    store.addScore(g.mode === 'harian' ? 'kata:daily' : 'kata:solo', { score: skor, percobaan: tries, panjang: g.panjang, menang: won, meta: { label } });
    store.recordActivity({ game: 'kata', label: g.mode === 'harian' ? 'Misi Harian' : 'Latihan Bebas', value: `${won ? 'Selesai' : 'Gagal'} · ${tries} percobaan` });
    if (g.mode === 'harian' && today === g.harianKey) store.markDaily('kata-' + g.harianKey, skor);
    const gg = g, bKey = 'kata:t:' + gg.panjang;
    const cand = { timeMs: ms, score: skor, percobaan: tries, panjang: gg.panjang, meta: { label } };
    paint('');
    void endScreen({
      title: won ? '🏁 Selesai!' : '💥 Bahan bakar habis',
      stats: [['🏆', 'Skor', String(skor)], ['⏱️', 'Waktu', Math.round(ms / 1000) + ' dtk'], ['🎯', 'Percobaan', tries + '/' + gg.maks]],
      extra: `<p class="ka-answer">${esc(gg.kata.toUpperCase())}</p>${won ? rincianHTML(nilai) : ''}<div class="ka-tinjauan">${reviewHTML(gg.review)}</div>`,
      boardKey: bKey, cand, unit: 'poin', won, alive: () => !c.dead,
      save: won && gg.mode === 'latihan' ? (name, avatar) => store.addScore(bKey, { ...cand, name, avatar }).saved : undefined,
      again: () => startSolo(gg.mode === 'harian' ? 'harian' : 'latihan'), home
    }).then((m) => { if (m) c.cleanups.add(() => m.close()); });
  }

  /* ---------------- Ekspedisi ---------------- */
  function startExpedition(): void {
    if (!W) return;
    stopTimers();
    const ex = new S.Expedition(String(Date.now()) + '-' + Math.random(), W);
    if (!ex.sectors[0]?.kata) { toast({ type: 'warning', title: 'Daftar kata kosong', msg: 'Ekspedisi tidak bisa dimulai.' }); return; }
    g = newGame('ekspedisi', 5, '', 6, false); g.exp = ex;
    beginSector();
  }
  function beginSector(): void {
    if (!g || !g.exp) return;
    const ex = g.exp, sec = ex.sector;
    if (!sec.kata) { finishExpedition(); return; }
    ex.begin();
    Object.assign(g, { kata: sec.kata, panjang: sec.panjang, maks: ex.maxTries, rows: [], input: '', playing: true, mulai: Date.now(), keyOrder: null, invalid: false,
      hard: kataPrefs().hard && sec.modifier !== 'Sinyal Lemah', deadline: sec.modifier === 'Waktu Kritis' ? Date.now() + 120000 : 0 });
    guard(true); renderPlay(); wireTyping();
    if (sec.modifier === 'Waktu Kritis') {
      const deadline = g.deadline;
      const id = setInterval(() => {
        const left = Math.max(0, deadline - Date.now());
        c.host.querySelectorAll('[data-ka-timer]').forEach((el) => { el.textContent = clock(left); });
        if (left <= 0) { clearInterval(id); c.cleanups.delete(stop); if (g?.playing && g.exp === ex) { g.playing = false; finishSector(false, 0); } }
      }, 250);
      const stop = () => clearInterval(id);
      c.cleanups.add(stop);
    }
  }
  function useModule(key: S.ModKey): void {
    if (!g?.exp || !g.playing) return;
    const r = g.exp.useModule(key, g.kata, g.rows);
    if (!r) return;
    if (key === 'cadangan') g.maks = g.exp.maxTries;
    audio.hint(); renderPlay();
    toast({ type: 'info', title: r.name, msg: r.msg, ms: 4200 });
  }
  function finishSector(won: boolean, sisaMs: number): void {
    if (!g?.exp) return;
    const ex = g.exp;
    g.playing = false; stopTimers();
    const sisa = g.maks - g.rows.length;
    const r = ex.finish(won, sisa, sisaMs);
    if (won) {
      const st = kataPrefs().stats;
      if (ex.tanpaModulBadge) { const o: S.BadgeId[] = []; const s2 = { ...st, badges: [...st.badges] }; S.grant(s2, 'tanpamodul', o); if (o.length) { putStats(s2); toast({ type: 'success', title: 'Lencana diraih', msg: 'Tanpa Modul' }); } }
      audio.win();
    } else audio.lose();
    haptic(won ? 30 : 80);
    const over = ex.over, last = ex.last;
    paint(`<section class="panel ka-result"><p class="kicker">Sektor ${ex.idx + 1} dari 5</p><h2>${won ? 'Orbit tercapai' : 'Sektor gagal'}</h2><p class="ka-answer">${esc(g.kata.toUpperCase())}</p>
      <p class="muted">${won ? `Skor sektor ${r.nilai}${r.bonus ? ` termasuk bonus rantai +${Math.round(r.bonus * 100)}%` : ''}.` : `Integritas tersisa ${ex.integritas}. Kamu mendapat 1 Energi hiburan.`}</p>
      <div class="stats"><div class="stat"><span>Integritas</span><strong>${ex.integritas}/3</strong></div><div class="stat"><span>Energi</span><strong>${ex.energi}/8</strong></div><div class="stat"><span>Total skor</span><strong>${ex.skor}</strong></div></div>
      <div class="ka-actions">${over || last ? '<button class="btn btn--primary" type="button" data-ka="finish-exp">Lihat hasil Ekspedisi</button>' : '<button class="btn btn--primary" type="button" data-ka="next-sector">Lanjut ke sektor berikutnya →</button>'}<button class="btn btn--ghost" type="button" data-ka="home">Kembali</button></div></section>`);
  }
  function finishExpedition(): void {
    if (!g?.exp || !W || g.recorded) return;
    g.recorded = true; guard(false);
    const ex = g.exp, skor = Math.min(2000, ex.skor), ok = ex.successes;
    g.review = K.reviewCandidates(g.rows, W.jawaban[g.panjang] ?? []);
    const r = S.applyExpedition(kataPrefs().stats, skor, ok);
    putStats(r.stats);
    store.addScore('kata:ekspedisi', { score: skor, percobaan: ok, panjang: 5, menang: ok === 5, meta: { label: `Ekspedisi · ${ok}/5 sektor` } });
    store.recordActivity({ game: 'kata', label: 'Ekspedisi', value: `${skor} poin · ${ok}/5 sektor` });
    audio.finish(ok >= 3 ? 'win' : 'lose');
    paint(`<section class="panel ka-result"><p class="kicker">Ekspedisi selesai</p><h2>${skor} poin</h2><p class="muted">${ok} dari 5 sektor berhasil. Rekor terbaik: ${r.stats.bestExpedition}.</p>
      <div class="ka-tinjauan">${reviewHTML(g.review)}</div><div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="ekspedisi">Ekspedisi lagi</button><button class="btn btn--ghost" type="button" data-ka="home">Beranda game</button></div></section>`);
  }

  /* ---------------- Duel ---------------- */
  const kh = (): KataHost => ({
    host: c.host, ac: c.ac, words: W!, isDead: () => c.dead, paint: (h) => paint(h), shell, later,
    addCleanup: (f) => { c.cleanups.add(f); return () => c.cleanups.delete(f); }, guard, home, sfx,
    onType: (h) => { typing = h; return () => { if (typing === h) typing = null; }; }
  });

  /* ---------------- Event ---------------- */
  c.host.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, [data-ka]');
    if (!t || !c.host.contains(t) || (t as HTMLButtonElement).disabled) return;
    if (t.hasAttribute('data-exit')) { void exitGame(c.host, home); return; }
    const a = t.dataset.ka, v = t.dataset.v ?? '';
    if (!a) return;
    if (a === 'home') return home();
    if (a === 'key') return typing?.letter(v);
    if (a === 'backspace') return typing?.back();
    if (a === 'submit') return typing?.enter();
    if (a === 'panjang') { putKata({ panjang: Number(v) }); c.host.querySelectorAll<HTMLElement>('[data-ka="panjang"]').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); }); return; }
    if (a === 'mulai') { putKata({ panjang: Number(v) }); return startSolo('latihan'); }
    if (a === 'buat') { if (W) kataDuel(kh(), 'sandi', undefined, Number(v)); return; }
    if (a === 'gabung') {
      const raw = (c.host.querySelector<HTMLInputElement>('#kaKodeL')?.value ?? '').toUpperCase().trim();
      if (!/^[A-Z0-9]{5}$/.test(raw)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return; }
      if (W) kataDuel(kh(), 'sandi', raw); return;
    }
    if (a === 'latihan') return startSolo('latihan');
    if (a === 'harian') {
      if (store.getDaily('kata-' + K.wibDateKey(new Date()))) { toast({ type: 'info', title: 'Misi harian sudah dimainkan', msg: 'Kata baru tersedia besok (WIB).' }); return; }
      return startSolo('harian');
    }
    if (a === 'ekspedisi') return startExpedition();
    if (a === 'modul') return useModule(v as S.ModKey);
    if (a === 'next-sector') { g?.exp?.advance(); return beginSector(); }
    if (a === 'finish-exp') return finishExpedition();
    if (a === 'again') return startSolo('latihan');
    if (a === 'share' && g) {
      const text = shareGrid(g.rows, 'Katakunci' + (g.mode === 'harian' ? ' ' + g.harianKey : ''), g.maks);
      void copyText(text).then(() => toast({ type: 'success', title: 'Hasil disalin', msg: 'Grid emoji siap dibagikan tanpa membocorkan kata.' }))
        .catch(() => void modal({ title: 'Bagikan hasil', body: `<pre>${esc(text)}</pre>`, actions: [{ label: 'Tutup', value: null, variant: 'primary' }] }));
      return;
    }
    if (a === 'sandi' || a === 'coop') { if (W) kataDuel(kh(), a); return; }
  }, { signal });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !typing) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'Backspace') { e.preventDefault(); typing.back(); }
    else if (e.key === 'Enter') { e.preventDefault(); typing.enter(); }
    else if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); typing.letter(e.key); }
  }, { signal });

  document.addEventListener('visibilitychange', () => { /* solo tidak menghentikan jam: Waktu Kritis memakai batas waktu nyata */ }, { signal });

  paint('<section class="panel"><p class="muted" role="status">Memuat daftar kata…</p></section>');
  void loadWords().then((w) => {
    if (c.dead) return;
    W = w;
    renderHome();
    if (code) kataDuel(kh(), 'sandi', code);
  }).catch(() => { if (!c.dead) paint('<section class="panel"><p class="note">Daftar kata gagal dimuat. Periksa koneksi lalu muat ulang.</p></section>'); });
}
