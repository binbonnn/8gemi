import { router, type Route } from '../../core/router';
import { MODE_LENGKAP } from '../../core/features';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { toast, modal } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import * as K from './core';
import * as S from './solo';
import { loadWords } from './words';
import { KEY_ROWS, clock, entryHTML, gridHTML, kataPrefs, keyboardHTML, progressHTML, putKata, putStats, reviewHTML, shareGrid } from './render';
import { kataDuel } from './duel';
import type { KataHost } from './host';

/* Tebak Kata Angkasa: Latihan Bebas, Misi Harian, Ekspedisi, Statistik. Duel (Balapan Sandi, Co-op) di duel.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean }

export function kataRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Tebak Kata Angkasa',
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
  const shell = (inner: string, sub = ''): string => `<div class="game-shell ka-shell${kataPrefs().colorBlind ? ' ka--colorblind' : ''}" data-game="kata">
    <header class="game-bar"><button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button>
    <h1><span aria-hidden="true">🚀</span> Tebak Kata Angkasa${sub ? ` <small class="muted">${esc(sub)}</small>` : ''}</h1></header>
    <div class="ka-content" data-ka-content>${inner}</div></div>`;
  const paint = (inner: string, sub = ''): void => { c.host.innerHTML = shell(inner, sub); };
  const guard = (on: boolean): void => {
    if (on) router.setGuard({ title: 'Hentikan sesi?', body: 'Permainan yang sedang berjalan tidak disimpan.', confirmLabel: 'Hentikan', onAbort: () => stopTimers() });
    else router.clearGuard();
  };
  const sfx = (n: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void => audio[n]();
  const haptic = (ms: number): void => { try { if (kataPrefs().haptics && navigator.vibrate) navigator.vibrate(ms); } catch { /* abaikan */ } };
  const home = (): void => { stopTimers(); guard(false); g = null; typing = null; renderHome(); };

  /* ---------------- Beranda ---------------- */
  function renderHome(): void {
    const p = kataPrefs(), st = p.stats;
    const mode = (id: string, icon: string, title: string, desc: string) => `<button class="ka-mode" type="button" data-ka="${id}"><span class="ka-mode__icon" aria-hidden="true">${icon}</span><strong>${esc(title)}</strong><small>${esc(desc)}</small></button>`;
    const chip = (k: string, label: string, on: boolean) => `<div class="ka-setting"><span>${label}</span><button class="chip${on ? ' is-active' : ''}" type="button" data-ka="${k}" aria-pressed="${on}">${on ? 'Aktif' : 'Mati'}</button></div>`;
    const done = store.getDaily('kata-' + K.wibDateKey(new Date())), L = MODE_LENGKAP;
    paint(`<section class="panel ka-hero"><p class="kicker">Tebak Kata Angkasa</p><h2>Satu kata, satu orbit yang tepat.</h2>
      <p class="muted">Tebakan adalah peluncuran roket. Setiap huruf memberi petunjuk arah.</p>
      ${store.isRegistered() ? '' : '<p class="note" role="note">Mode tamu: statistik hanya tersimpan selama tab terbuka. Duel online memerlukan profil.</p>'}</section>
      <section class="panel"><h2>Pilih mode</h2><div class="ka-modes">
        ${L ? mode('harian', '☀', 'Misi Harian', done ? `Sudah dimainkan · ${done.score} poin` : 'Satu kata untuk semua, sekali sehari') : ''}
        ${mode('latihan', '◇', L ? 'Latihan Bebas' : 'Main solo', 'Kata acak, tanpa batas')}
        ${L ? mode('ekspedisi', '✧', 'Ekspedisi', '5 sektor, modifier, dan Modul') : ''}
        ${mode('sandi', '⚡', 'Balapan Sandi', 'Duel 3 ronde dengan kode room')}
        ${mode('coop', '♡', 'Co-op Bergantian', 'Satu papan, bergantian, 6 reaksi')}
        ${mode('stats', '▤', 'Statistik & Lencana', `${K.rankPilot(st.xp)} · ${st.wins} menang · ${st.badges.length}/${S.BADGES.length} lencana`)}
      </div></section>
      <section class="panel"><h2>Pengaturan</h2><div class="ka-settings">
        <div class="ka-setting"><span>Panjang kata</span><div class="seg" role="group" aria-label="Panjang kata">${[4, 5, 6].map((n) => `<button class="seg__btn${p.panjang === n ? ' is-active' : ''}" type="button" data-ka="panjang" data-v="${n}" aria-pressed="${p.panjang === n}">${n} huruf</button>`).join('')}</div></div>
        ${chip('hard', 'Mode Sulit', p.hard)}${chip('colorblind', 'Ikon buta warna', p.colorBlind)}${chip('keyboard', 'Keyboard tetap', p.keyboardFixed)}${chip('haptics', 'Getar', p.haptics)}
      </div><p class="tiny muted">${L ? 'Latihan dan Ekspedisi' : 'Main solo'} bisa dimainkan tanpa profil.</p></section>`);
  }

  /* ---------------- Permainan ---------------- */
  const sectorOf = (): K.Sector | null => (g?.exp ? g.exp.sector : null);
  function renderPlay(extra = ''): void {
    if (!g) return;
    const ex = g.exp, mod = ex?.sector.modifier, info = mod ? S.MOD_INFO[mod] : null, hidePartial = mod === 'Sinyal Lemah';
    const top = `<div class="ka-playhead"><div><p class="kicker">${MODE_NAME[g.mode]}</p><h2>${ex ? `Sektor ${ex.sector.sektor} dari 5` : 'Orbitkan kata rahasia'}</h2></div>
      <div class="ka-playhead__badges">${ex ? `<span class="ka-pill">Integritas ${ex.integritas}/3</span><span class="ka-pill">Energi ${ex.energi}/8</span>` : ''}${g.hard && !hidePartial ? '<span class="ka-pill">Mode Sulit</span>' : ''}</div></div>`;
    const timer = mod === 'Waktu Kritis' ? `<span class="ka-timer" data-ka-timer>${clock(Math.max(0, g.deadline - Date.now()))}</span>` : g.mode === 'harian' ? `<span class="ka-timer">Misi ${esc(g.harianKey)}</span>` : '';
    const status = `<div class="ka-status">${progressHTML(g.rows.length, g.maks)}${timer}</div>`;
    let modBar = '';
    if (ex && info) {
      modBar = `<div class="ka-modifier"><span class="ka-modifier__icon" aria-hidden="true">${info.icon}</span><div><strong>${esc(mod!)}</strong><small>${esc(info.desc)}</small></div></div><div class="ka-modules">${(Object.keys(S.MODULES) as S.ModKey[]).map((k) => {
        const m = S.MODULES[k], used = !!ex.modul[k], can = ex.energi >= m.cost;
        return `<button class="ka-module${used ? ' is-used' : ''}" type="button" data-ka="modul" data-v="${k}"${used || !can || !g!.playing ? ' disabled' : ''} title="${esc(m.desc)}"><span aria-hidden="true">${m.icon}</span><strong>${esc(m.name)}</strong><small>${m.cost} Energi${used ? ' · terpakai' : ''}</small></button>`;
      }).join('')}</div>`;
    }
    paint(top + status + modBar + gridHTML({ rows: g.rows, maks: g.maks, panjang: g.panjang, input: g.input, shake: g.shake, hidePartial }) + entryHTML(g.input, g.panjang) +
      keyboardHTML(g.rows, g.keyOrder, hidePartial) + extra + '<p class="tiny muted ka-legend">● Orbit Tepat · ○ Orbit Lain · × Kosong. Warna bukan satu-satunya penanda.</p>');
    g.shake = false;
  }
  /** Perbarui huruf yang diketik tanpa menggambar ulang. */
  function refreshTyping(): void {
    if (!g) return;
    const row = c.host.querySelectorAll('.ka-board .ka-row')[g.rows.length];
    row?.querySelectorAll('.ka-tile__letter').forEach((el, i) => { const ch = g!.input.charAt(i); if (el.textContent !== ch) el.textContent = ch; });
    const w = c.host.querySelector('.ka-entry__word'); if (w) w.textContent = g.input.toUpperCase();
    const h = c.host.querySelector('.ka-entry__hint'); if (h) h.textContent = g.input.length === g.panjang ? 'Tekan MASUK untuk meluncur' : 'Ketik ' + g.panjang + ' huruf';
  }

  function newGame(mode: Game['mode'], panjang: number, kata: string, maks: number, hard: boolean): Game {
    return { mode, panjang, maks, kata, rows: [], input: '', mulai: Date.now(), playing: true, hard, keyOrder: null, invalid: false, harianKey: '', exp: null, deadline: 0, shake: false, review: null, recorded: false };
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
    guard(true); renderPlay(); wireTyping();
  }

  function wireTyping(): void {
    typing = { letter, back, enter: submit };
  }
  function letter(ch: string): void {
    if (!g || !g.playing) return;
    ch = ch.toLowerCase();
    if (!/^[a-z]$/.test(ch) || g.input.length >= g.panjang) return;
    g.input += ch; audio.click(); refreshTyping();
  }
  function back(): void {
    if (!g || !g.playing || !g.input.length) return;
    g.input = g.input.slice(0, -1); audio.click(); refreshTyping();
  }

  function validate(w: string): boolean {
    if (!g || !W) return false;
    if (w.length !== g.panjang) { toast({ type: 'warning', title: 'Belum lengkap', msg: `Tebakan harus ${g.panjang} huruf.` }); return false; }
    if (!K.isValidGuess(w, g.panjang, W)) {
      g.invalid = true; g.shake = true; renderPlay(); sfx('wrong');
      toast({ type: 'warning', title: 'Kata tidak valid', msg: `“${w.toUpperCase()}” tidak ada dalam daftar tebakan. Percobaan tidak terpakai.`, ms: 3600 });
      return false;
    }
    if (g.hard && !K.hardModeValid(g.rows, w)) { g.shake = true; renderPlay(); sfx('wrong'); toast({ type: 'warning', title: 'Mode Sulit', msg: 'Gunakan petunjuk yang sudah kamu temukan.' }); return false; }
    return true;
  }

  function submit(): void {
    if (!g || !g.playing || !W) return;
    const w = g.input.toLowerCase();
    if (!validate(w)) return;
    const status = K.gradeGuess(g.kata, w);
    g.rows.push({ kata: w, status }); g.input = '';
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
    const tries = g.rows.length, ms = Date.now() - g.mulai;
    g.review = K.reviewCandidates(g.rows, W.jawaban[g.panjang] ?? []);
    const today = K.wibDateKey(new Date());
    const r = S.applySolo(kataPrefs().stats, {
      won, tries, maks: g.maks, panjang: g.panjang, ms, today, firstRowAllH: !!g.rows[0]?.status.every((s) => s === 'H'),
      invalid: g.invalid, mode: g.mode === 'harian' ? 'harian' : 'latihan', harianKey: g.harianKey
    });
    putStats(r.stats);
    r.newBadges.forEach((id) => toast({ type: 'success', title: 'Lencana diraih', msg: S.BADGES.find((b) => b.id === id)!.name }));
    const label = g.mode === 'harian' ? 'Misi harian' : 'Latihan bebas';
    store.addScore(g.mode === 'harian' ? 'kata:daily' : 'kata:solo', { score: r.score, percobaan: tries, panjang: g.panjang, menang: won, meta: { label } });
    store.recordActivity({ game: 'kata', label: g.mode === 'harian' ? 'Misi Harian' : 'Latihan Bebas', value: `${won ? 'Selesai' : 'Gagal'} · ${tries} percobaan` });
    if (g.mode === 'harian' && today === g.harianKey) store.markDaily('kata-' + g.harianKey, r.score);
    const gg = g;
    const st = r.stats;
    paint(`<section class="panel ka-result"><p class="kicker">${MODE_NAME[gg.mode]}</p><h2>${won ? 'Orbit tercapai!' : 'Bahan bakar habis'}</h2>
      <p class="ka-answer">${esc(gg.kata.toUpperCase())}</p>
      <p class="muted">${won ? `Selesai dalam ${tries} percobaan · ${Math.round(ms / 1000)} detik.` : 'Kata rahasianya di atas. Coba lagi?'}</p>
      <div class="stats"><div class="stat"><span>Skor</span><strong>${r.score}</strong></div><div class="stat"><span>XP</span><strong>${st.xp}</strong></div><div class="stat"><span>Pangkat</span><strong class="tiny">${esc(K.rankPilot(st.xp))}</strong></div></div>
      <div class="ka-tinjauan">${reviewHTML(gg.review)}</div>
      <div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="share">Bagikan hasil</button><button class="btn btn--ghost" type="button" data-ka="again">Main lagi</button><button class="btn btn--ghost" type="button" data-ka="home">Beranda game</button></div></section>`);
    won ? audio.win() : audio.lose();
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
    r.newBadges.forEach((id) => toast({ type: 'success', title: 'Lencana diraih', msg: S.BADGES.find((b) => b.id === id)!.name }));
    store.addScore('kata:ekspedisi', { score: skor, percobaan: ok, panjang: 5, menang: ok === 5, meta: { label: `Ekspedisi · ${ok}/5 sektor` } });
    store.recordActivity({ game: 'kata', label: 'Ekspedisi', value: `${skor} poin · ${ok}/5 sektor` });
    paint(`<section class="panel ka-result"><p class="kicker">Ekspedisi selesai</p><h2>${skor} poin</h2><p class="muted">${ok} dari 5 sektor berhasil. Rekor terbaik: ${r.stats.bestExpedition}.</p>
      <div class="ka-tinjauan">${reviewHTML(g.review)}</div><div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="ekspedisi">Ekspedisi lagi</button><button class="btn btn--ghost" type="button" data-ka="home">Beranda game</button></div></section>`);
  }

  /* ---------------- Statistik ---------------- */
  function renderStats(): void {
    const st = kataPrefs().stats, keys = Object.keys(st.hist).sort(), max = Math.max(1, ...Object.values(st.hist));
    const bars = keys.length ? keys.map((k) => `<div class="ka-hist__row"><span>${esc(k)}</span><span class="ka-hist__bar"><span style="width:${Math.round((st.hist[k]! / max) * 100)}%"></span></span><strong>${st.hist[k]}</strong></div>`).join('') : '<p class="tiny muted">Belum ada data.</p>';
    const avgMs = st.wins ? Math.round(st.totalMs / Math.max(1, st.played) / 1000) : 0;
    paint(`<section class="panel ka-stats"><p class="kicker">Pangkat Pilot</p><h2>${esc(K.rankPilot(st.xp))}</h2><p class="muted">${st.xp} XP dari semua mode Tebak Kata.</p>
      <div class="stats"><div class="stat"><span>Permainan</span><strong>${st.played}</strong></div><div class="stat"><span>Menang</span><strong>${st.played ? Math.round((st.wins / st.played) * 100) : 0}%</strong></div>
      <div class="stat"><span>Rata-rata percobaan</span><strong>${st.played ? (st.totalTries / st.played).toFixed(1) : '—'}</strong></div><div class="stat"><span>Rata-rata waktu</span><strong>${avgMs ? avgMs + ' dtk' : '—'}</strong></div>
      <div class="stat"><span>Streak harian</span><strong>${S.streak(st.dailyDates, K.wibDateKey(new Date()))}</strong></div><div class="stat"><span>Rekor Ekspedisi</span><strong>${st.bestExpedition}</strong></div></div>
      <h3>Histogram percobaan (panjang:percobaan)</h3><div class="ka-hist">${bars}</div>
      <h3>Lencana (${st.badges.length}/${S.BADGES.length})</h3><div class="ka-badges">${S.BADGES.map((b) => { const own = st.badges.includes(b.id); return `<div class="ka-badge${own ? ' is-owned' : ''}"><span aria-hidden="true">${own ? '★' : '☆'}</span><div><strong>${esc(b.name)}</strong><small>${esc(b.desc)}</small></div><em class="tiny">${own ? 'Diraih' : 'Belum'}</em></div>`; }).join('')}</div>
      <div class="ka-actions"><button class="btn btn--primary" type="button" data-ka="home">Kembali</button></div></section>`);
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
    if (t.hasAttribute('data-exit')) { void router.go('hub'); return; }
    const a = t.dataset.ka, v = t.dataset.v ?? '';
    if (!a) return;
    if (a === 'home') return home();
    if (a === 'key') return typing?.letter(v);
    if (a === 'backspace') return typing?.back();
    if (a === 'submit') return typing?.enter();
    if (a === 'panjang') { putKata({ panjang: Number(v) }); c.host.querySelectorAll<HTMLElement>('[data-ka="panjang"]').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); }); return; }
    const toggles: Record<string, string> = { hard: 'hard', colorblind: 'colorBlind', keyboard: 'keyboardFixed', haptics: 'haptics' };
    if (toggles[a]) {
      const k = toggles[a]!, on = !(kataPrefs() as unknown as Record<string, unknown>)[k];
      putKata({ [k]: on }); t.classList.toggle('is-active', on); t.setAttribute('aria-pressed', String(on)); t.textContent = on ? 'Aktif' : 'Mati';
      if (a === 'colorblind') c.host.querySelector('.ka-shell')?.classList.toggle('ka--colorblind', on);
      return;
    }
    if (a === 'latihan') return startSolo('latihan');
    if (a === 'harian') {
      if (store.getDaily('kata-' + K.wibDateKey(new Date()))) { toast({ type: 'info', title: 'Misi harian sudah dimainkan', msg: 'Kata baru tersedia besok (WIB).' }); return; }
      return startSolo('harian');
    }
    if (a === 'ekspedisi') return startExpedition();
    if (a === 'stats') return renderStats();
    if (a === 'modul') return useModule(v as S.ModKey);
    if (a === 'next-sector') { g?.exp?.advance(); return beginSector(); }
    if (a === 'finish-exp') return finishExpedition();
    if (a === 'again') return startSolo('latihan');
    if (a === 'share' && g) {
      const text = shareGrid(g.rows, 'Tebak Kata Angkasa' + (g.mode === 'harian' ? ' ' + g.harianKey : ''), g.maks);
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
