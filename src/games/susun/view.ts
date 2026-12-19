import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { toast, modal } from '../../core/ui';
import { copyText, esc } from '../../core/util';
import * as C from './core';
import * as S from './solo';
import { Round } from './play';
import { loadDict } from './words';
import { LABEL_MODE, barsHTML, boardHTML, clock, controlsHTML, entryHTML, foundHTML, hintHTML, jokerPickHTML, putStats, putSusun, susunPrefs, terlewatHTML } from './render';
import type { SusunHost } from './host';
import type { LbOpts } from '../../core/leaderboard';
import { exitGame, lobbyBind, lobbyHtml, type LobbyOpts } from '../../core/lobby';
import { enabled as cloudEnabled, fetchDuelWins } from '../../core/cloud';
import type { BoardRow } from '../../engine/rank';

/* Susun Kata: Latihan Bebas, Tantangan Harian, 30 Level, Kata Panjang, Statistik. Duel (Race, Co-op) di duel.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean }
export function susunRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Susun Kata',
    render(host) { if (ctl && !ctl.dead) dispose(ctl); ctl = { host, ac: new AbortController(), cleanups: new Set(), dead: false }; mount(ctl); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; }
  };
}
function dispose(c: Ctl): void {
  c.dead = true;
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear(); c.ac.abort(); router.clearGuard();
}

type Mode = 'bebas' | 'harian' | 'level' | 'panjang';
interface Play {
  mode: Mode; r: Round; ukuran: number; level: number; cfgWajib: string; dateKey: string; durasiMs: number; mulai: number; sisaMs: number;
  msg: string; msgTipe: string; aksi: { kata: string; alasan: string } | null; flash: boolean; shake: boolean; selesai: boolean; recorded: boolean;
}
type Hasil = { mode: Mode; skor: number; bintang: number; maks: number; kata: number; total: number; persen: number; terpanjang: string; terlewat: { kata: string; skor: number }[]; level: number; dateKey: string };

const tinjauan: { jenis: 'usul' | 'laporan'; kata: string; info: string }[] = []; // memori tab, tanpa localStorage

function mount(c: Ctl): void {
  const signal = c.ac.signal;
  let D: C.Dict | null = null;
  let p: Play | null = null;
  let hasil: Hasil | null = null;
  let layar: 'home' | 'levels' | 'stats' | 'play' | 'result' | 'duel' = 'home';
  let input: import('./host').InputHandlers | null = null;
  let recent: string[] = [];
  let drag: { idx: number; over: boolean; x: number; y: number; pointer?: boolean } | null = null;

  const later = (ms: number, fn: () => void): (() => void) => {
    const h = setTimeout(() => { c.cleanups.delete(cancel); if (!c.dead) fn(); }, ms);
    const cancel = () => clearTimeout(h);
    c.cleanups.add(cancel);
    return () => { clearTimeout(h); c.cleanups.delete(cancel); };
  };
  const stopTimers = (): void => { c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } }); c.cleanups.clear(); };
  const shell = (inner: string): string => `<div class="game-shell su-shell${susunPrefs().colorBlind ? ' is-colorblind' : ''}" data-game="susun">
    <header class="game-bar"><button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button><h1><span aria-hidden="true">🧩</span> Susun Kata</h1></header>
    <div class="su-content" data-su-content>${inner}</div></div>`;
  const paint = (inner: string): void => { c.host.innerHTML = shell(inner); };
  const guard = (on: boolean): void => {
    if (on) router.setGuard({ title: 'Keluar dari Susun Kata?', body: 'Ronde yang sedang berjalan akan dihentikan dan tidak disimpan.', confirmLabel: 'Keluar', onAbort: () => stopTimers() });
    else router.clearGuard();
  };
  const sfx = (n: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void => audio[n]();
  const haptic = (ms: number): void => { try { if (susunPrefs().haptics && navigator.vibrate) navigator.vibrate(ms); } catch { /* abaikan */ } };
  const home = (): void => { stopTimers(); guard(false); p = null; input = null; renderHome(); };

  /* ---------------- Tinjauan kata ---------------- */
  function catat(e: { jenis: 'usul' | 'laporan'; kata: string; info: string }): void {
    tinjauan.push(e); if (tinjauan.length > 100) tinjauan.shift();
    toast({ type: 'success', title: 'Dicatat untuk tinjauan', msg: `${e.kata.toUpperCase()} tersimpan di daftar tinjauan tab ini.` });
    if (layar === 'stats') renderStats();
  }
  async function bukaUsul(konteks: string): Promise<void> {
    let val = '';
    const r = await modal({
      title: 'Usul kata', subtitle: 'Usulan kata Indonesia yang menurutmu layak masuk kamus.',
      body: '<label class="su-formlabel">Kata (3–8 huruf a–z)<input id="suUsulInput" maxlength="8" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" placeholder="misalnya nusa"></label><p class="su-note" id="suUsulError" aria-live="polite">Disimpan di daftar tinjauan tab ini, bukan di localStorage.</p>',
      actions: [{ label: 'Batal', value: null, variant: 'ghost' }, { label: 'Simpan usulan', value: 'simpan', variant: 'primary' }],
      onMount: (root, close) => {
        const inp = root.querySelector<HTMLInputElement>('#suUsulInput')!; inp.addEventListener('input', () => { val = inp.value; });
        root.querySelector<HTMLElement>('[data-i="1"]')!.addEventListener('click', (ev) => {
          const k = inp.value.trim().toLowerCase();
          if (!/^[a-z]{3,8}$/.test(k)) { ev.stopImmediatePropagation(); root.querySelector('#suUsulError')!.textContent = 'Gunakan 3–8 huruf a–z tanpa spasi.'; return; }
          val = k; void close;
        }, true);
      }
    });
    const k = val.trim().toLowerCase();
    if (r === 'simpan' && /^[a-z]{3,8}$/.test(k)) catat({ jenis: 'usul', kata: k, info: konteks });
  }
  const aksiLapor = (kata: string, alasan: string, rak: string): void => {
    void modal({ title: 'Laporkan kata', subtitle: 'Bantu kurasi kamus Susun Kata.', body: `<p>Kata: <strong>${esc(kata.toUpperCase())}</strong></p><p class="muted">Alasan: ${esc(alasan)}</p>`,
      actions: [{ label: 'Batal', value: null, variant: 'ghost' }, { label: 'Kirim laporan', value: 'ya', variant: 'primary' }] }).then((v) => { if (v === 'ya') catat({ jenis: 'laporan', kata, info: `${alasan} · rak ${rak}` }); });
  };
  const tinjauanHTML = (): string => !tinjauan.length ? '<p class="su-empty">Belum ada kata yang dilaporkan atau diusulkan.</p>'
    : `<ul class="su-tinjauan">${tinjauan.slice().reverse().map((t) => `<li><span class="su-tinjauan__tag">${t.jenis === 'usul' ? 'Usul' : 'Laporan'}</span><strong>${esc(t.kata.toUpperCase())}</strong><small>${esc(t.info)}</small></li>`).join('')}</ul><p class="su-note">Daftar ini hanya ada di memori tab. Salin manual sebelum menutup tab.</p>`;

  /* ---------------- Beranda ---------------- */
  const sizeBtn = (act: string, n: number, sub: string): string => `<button class="su-mode" type="button" data-su="${act}" data-v="${n}"><span class="su-mode__icon" aria-hidden="true">${n}</span><strong>${n} Huruf</strong><small>${esc(sub)}</small></button>`;
  const SIZE_SUB: Record<number, string> = { 6: 'Rak lebih pendek, kata lebih mudah ditemukan.', 7: 'Ukuran seimbang, standar permainan.', 8: 'Rak terpanjang, pengali kata paling besar.' };
  function renderHome(): void {
    layar = 'home';
    const rows = (key: string): BoardRow[] => store.board(key);
    const lb: LbOpts = {
      title: 'Penyusun kata terbaik', hint: 'Skor tertinggi per ukuran rak. Papan duel menghitung kemenangan.', globalOn: cloudEnabled(),
      tabs: [6, 7, 8].map((n) => ({ key: 'susun:bebas:' + n, label: n + ' Huruf', local: () => rows('susun:bebas:' + n) })),
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchDuelWins('susun'), local: () => store.duelWins('susun').map((w) => ({ id: w.id, name: w.name, avatar: w.avatar, score: w.wins })) },
      value: (r) => `${r.score ?? 0} poin`, sub: (r) => (r.kata ? `${r.kata} kata` : '')
    };
    const o: LobbyOpts = {
      title: 'Susun Kata', desc: 'Susun kata sebelum raknya dingin. Setiap kata memakai nilai huruf dan pengali panjang; kata yang memakai semua huruf memberi bonus 50. Huruf Emas berpindah di detik 30 dan 60.',
      note: store.isRegistered() ? undefined : 'Mode tamu: skor tidak masuk papan global. Duel memerlukan profil.', lb,
      rules: { title: 'Aturan permainan', html: `<ul><li>Susun kata dari huruf di rak sebelum waktu habis (90 detik).</li><li>Skor kata = jumlah nilai huruf × pengali panjang kata.</li><li>Memakai semua huruf rak memberi bonus kata kunci 50.</li><li>Huruf Emas bernilai ganda dan berpindah di detik 30 dan 60.</li><li>Duel 1v1: tiga ronde. Kata yang dicari sama dengan lawan tidak mendapat pengali ×1,5. Kemenangan duel bernilai 1 poin di papan DUEL.</li></ul>` },
      help: { title: 'Cara bermain', html: `<ol><li>Pilih Main Solo, lalu ukuran rak 6, 7, atau 8 huruf.</li><li>Ketuk huruf di rak untuk menyusun kata, lalu tekan Kirim.</li><li>Gunakan Acak untuk mengocok rak, Hapus untuk membatalkan huruf.</li><li>Duel 1v1: Buat Room dan bagikan kode, atau Gabung Room dengan kode lawan.</li></ol>` },
      solo: () => ({ title: 'Main Solo', hint: 'Pilih ukuran rak.', html: `<div class="su-modes">${[6, 7, 8].map((n) => sizeBtn('mulai', n, SIZE_SUB[n]!)).join('')}</div>` }),
      duelCreate: () => ({ title: 'Buat Room', hint: 'Pilih ukuran rak untuk duel Race Unik. Lawan memakai rak yang sama.', html: `<div class="su-modes">${[6, 7, 8].map((n) => sizeBtn('buat', n, SIZE_SUB[n]!)).join('')}</div>` }),
      duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode 5 karakter dari lawan.', html: `<label class="su-formlabel" for="suKodeL">Kode room<input id="suKodeL" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE"></label><div class="su-actions"><button class="btn btn--primary" type="button" data-su="gabung">Gabung</button></div>` }),
      settings: () => { const q = susunPrefs(); return { title: 'Setting', html: `<div class="su-settings__group"><button class="su-toggle" type="button" data-su="toggle" data-v="colorBlind" aria-pressed="${q.colorBlind}">Pemandu buta warna</button><button class="su-toggle" type="button" data-su="toggle" data-v="haptics" aria-pressed="${q.haptics}">Getaran</button><button class="su-toggle" type="button" data-su="toggle" data-v="tinjau" aria-pressed="${q.tinjau}">Tinjau kata</button></div><p class="muted tiny">Tinjau kata: tampilkan kata terlewat terbaik di layar hasil.</p>` }; }
    };
    paint(lobbyHtml(o));
    lobbyBind(c.host, o, () => c.host.isConnected);
  }
  function renderLevels(): void {
    layar = 'levels';
    const lv = susunPrefs().stats.level, cells: string[] = [];
    for (let n = 1; n <= 30; n++) {
      const cfg = C.levelConfig(n), b = lv[n] ?? 0, kunci = n > 1 && !(lv[n - 1] ?? 0);
      cells.push(`<button class="su-level${kunci ? ' su-level--locked' : ''}" type="button"${kunci ? ' disabled' : ''} data-su="level" data-v="${n}"><span class="su-level__no">${n}</span><span class="su-level__stars" aria-label="${b} dari 3 bintang">${'★'.repeat(b)}${'☆'.repeat(3 - b)}</span>` +
        `<small>${cfg.ukuran} huruf · ${cfg.durasi} dtk${cfg.joker ? ' · Joker' : ''}${cfg.minPanjang > 3 ? ' · min ' + cfg.minPanjang : ''}${cfg.wajib ? ' · wajib ' + cfg.wajib.toUpperCase() : ''}</small></button>`);
    }
    paint(`<section class="su-result"><p class="kicker">Kampanye</p><h2>Tiga puluh rak menanti.</h2><p class="su-note">Level berikutnya terbuka setelah level sebelumnya mendapat minimal satu bintang. Bintang: 25% / 40% / 55% dari skor maksimum rak.</p>
      <div class="su-levels">${cells.join('')}</div><div class="su-actions"><button class="btn btn--ghost" type="button" data-su="home">← Kembali</button></div></section>`);
  }
  function renderStats(): void {
    layar = 'stats';
    paint(`<section class="su-stats"><p class="kicker">Peninjauan</p><h2>Tinjau kata</h2>
      <h3>Kata untuk ditinjau</h3>${tinjauanHTML()}
      <div class="su-actions">${tinjauan.length ? '<button class="btn btn--ghost" type="button" data-su="tinjau-salin">Salin daftar tinjauan</button>' : ''}<button class="btn btn--ghost" type="button" data-su="usul">Usul kata</button><button class="btn btn--primary" type="button" data-su="home">← Kembali</button></div></section>`);
  }

  /* ---------------- Ronde ---------------- */
  function startRound(mode: Mode, level = 1): void {
    if (!D) return;
    stopTimers();
    const pr = susunPrefs(); let ukuran = pr.ukuran, durasi = 90000, seed = C.hashSeed('susun-' + mode + '-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    let dateKey = '', minPanjang = 3, wajib = '', cfg: C.LevelCfg | null = null;
    if (mode === 'harian') {
      dateKey = C.wibDateKey(new Date());
      const st = pr.stats, ada = st.harian[dateKey], penanda = store.getDaily('susun-' + dateKey);
      if (ada || penanda) { toast({ type: 'info', title: 'Misi harian sudah dimainkan', msg: 'Kamu bisa melihat hasilnya; rak baru tersedia besok (WIB).' });
        hasil = ada ? { mode: 'harian', skor: ada.skor, bintang: ada.bintang, maks: ada.maks ?? 0, kata: ada.kata, total: ada.total, persen: ada.persen, terpanjang: ada.terpanjang, terlewat: ada.terlewat ?? [], level: 0, dateKey } : null;
        if (hasil) renderResult(); return; }
      ukuran = 7; seed = C.dailySeed(dateKey, 7);
    } else if (mode === 'level') {
      level = Math.max(1, Math.min(30, level));
      if (level > 1 && !(pr.stats.level[level - 1] ?? 0)) { toast({ type: 'warning', title: 'Level terkunci', msg: `Selesaikan level ${level - 1} dulu.` }); return; }
      cfg = C.levelConfig(level); ukuran = cfg.ukuran; seed = cfg.seed; durasi = cfg.durasi * 1000; minPanjang = cfg.minPanjang; wajib = cfg.wajib ?? '';
    } else if (mode === 'panjang') durasi = 120000;
    const rack = C.generateRack(D, seed, ukuran, { recent: mode === 'bebas' || mode === 'panjang' ? recent : [] });
    if (!rack) { toast({ type: 'warning', title: 'Rak gagal dibuat', msg: 'Coba ukuran rak lain.' }); return; }
    recent.push(rack.kataKunci); if (recent.length > 100) recent.shift();
    let jokerIdx = -1;
    if (cfg?.joker) {
      jokerIdx = C.mulberry32((seed ^ 0x9e3779b9) >>> 0).int(ukuran);
      while (rack.emas.includes(jokerIdx)) jokerIdx = (jokerIdx + 1) % ukuran;
      rack.huruf[jokerIdx] = '?'; rack.kataValid = C.subwordsOf(D, rack.huruf); rack.skorMaks = C.rackScoreMaximum(D, rack);
    } else if (mode === 'panjang') { rack.kataValid = rack.kataValid.filter((w) => w.length >= 5); rack.skorMaks = C.rackScoreMaximum(D, rack); }
    // Sekali per hari: ditandai saat mulai, agar keluar di tengah ronde tidak membuka percobaan kedua.
    if (mode === 'harian') store.markDaily('susun-' + dateKey, 0);
    const r = new Round({ dict: D, rack, durasiMs: durasi, seed, minPanjang, wajib, jokerIdx, bisaPetunjuk: mode !== 'harian', hanyaPanjang: mode === 'panjang' });
    p = { mode, r, ukuran, level, cfgWajib: wajib, dateKey, durasiMs: durasi, mulai: Date.now(), sisaMs: durasi, msg: 'Susun kata dari rak di bawah, lalu tekan Kirim.', msgTipe: '', aksi: null, flash: false, shake: false, selesai: false, recorded: false };
    layar = 'play'; guard(true); renderPlay(); wireInput(); startTimer();
  }
  function startTimer(): void {
    const play = p!, deadline = play.mulai + play.durasiMs;
    const id = setInterval(() => {
      if (p !== play || play.selesai) { clearInterval(id); return; }
      play.sisaMs = Math.max(0, deadline - Date.now());
      c.host.querySelectorAll('[data-su-time]').forEach((el) => { el.textContent = clock(play.sisaMs); el.classList.toggle('is-warning', play.sisaMs <= 10000); });
      const t = play.r.tick(play.durasiMs - play.sisaMs);
      if (t >= 0) {
        play.flash = true; renderPlay(); later(750, () => { if (p === play) { play.flash = false; renderPlay(); } });
        toast({ type: 'info', title: 'Huruf Emas berpindah', msg: `Sekarang ubin ke-${play.r.emas.map((i) => i + 1).join(', ')} bernilai ganda.`, ms: 2400 }); haptic(30);
      }
      if (play.sisaMs <= 0) { clearInterval(id); finishRound(); }
    }, 200);
    c.cleanups.add(() => clearInterval(id));
  }
  function renderPlay(): void {
    if (!p) return;
    const r = p.r, aturan: string[] = [];
    if (p.mode === 'level') aturan.push('Level ' + p.level);
    if (p.mode === 'panjang') aturan.push('Minimal 5 huruf dihitung');
    if (r.minPanjang > 3) aturan.push('Minimal ' + r.minPanjang + ' huruf');
    if (p.cfgWajib) aturan.push('Wajib memuat ' + p.cfgWajib.toUpperCase());
    if (r.jokerIdx >= 0) aturan.push('Joker aktif');
    paint(`<section class="su-playhead"><div class="stat"><span>Skor</span><strong>${r.skor}</strong></div><div class="stat su-stat--time"><span>Sisa waktu</span><strong data-su-time class="${p.sisaMs <= 10000 ? 'is-warning' : ''}">${clock(p.sisaMs)}</strong></div><div class="stat"><span>Kata</span><strong>${r.dihitung.length}</strong></div></section>` +
      barsHTML(r, p.durasiMs, p.sisaMs, LABEL_MODE[p.mode] + (aturan.length ? ' · ' + aturan.join(' · ') : '')) +
      `<section class="su-found"><div class="su-found__title"><span>Kata ditemukan</span><span>Kunci: ${esc(r.cfg.rack.kataKunci.toUpperCase())}</span></div>${foundHTML(r.kata)}</section>` + hintHTML(r) +
      `<div class="su-entry" data-su-entry>${entryHTML(r)}</div>${jokerPickHTML(r)}<p class="su-note ${p.msgTipe}" aria-live="polite">${esc(p.msg)}</p>` +
      (p.aksi ? '<div class="su-report"><span>Kata ditolak menurut kamus?</span><button class="btn btn--ghost" type="button" data-su="lapor">Laporkan kata</button></div>' : '') +
      boardHTML(r, p.flash, p.shake) + controlsHTML(r));
    p.shake = false;
  }
  /** Perbarui entri/ubin tanpa menggambar ulang layar. */
  function refreshEntry(): void {
    if (!p) return; const r = p.r;
    const e = c.host.querySelector('[data-su-entry]'); if (e) e.innerHTML = entryHTML(r);
    c.host.querySelectorAll('[data-su-board] .su-tile').forEach((t, i) => t.classList.toggle('is-selected', r.pilih.includes(i)));
    const pick = c.host.querySelector('.su-jokerpick'), butuh = jokerPickHTML(r);
    if (butuh && !pick && e) e.insertAdjacentHTML('afterend', butuh);
    else if (!butuh && pick) pick.remove();
    else if (pick) pick.querySelectorAll('[data-su="joker"]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.v === r.jokerHuruf)));
    const note = c.host.querySelector('.su-note'); if (note) { note.textContent = p.msg; note.className = 'su-note ' + p.msgTipe; }
    c.host.querySelector('.su-report')?.remove();
    (c.host.querySelector('[data-su="hapus"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', !r.input);
    (c.host.querySelector('[data-su="kirim"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', r.input.length < 3);
  }
  function float(rect: DOMRect | null, skor: number): void {
    if (!rect) return;
    const el = document.createElement('div'); el.className = 'su-float'; el.textContent = '+' + skor; el.setAttribute('aria-hidden', 'true');
    el.style.left = Math.round(rect.left + rect.width / 2) + 'px'; el.style.top = Math.round(rect.top) + 'px';
    document.body.appendChild(el); later(950, () => el.remove());
  }

  const act = {
    tile(i: number): void { if (p && !p.selesai && p.r.tambah(p.r.huruf[i]!, i)) { p.msg = ''; p.msgTipe = ''; p.aksi = null; refreshEntry(); haptic(8); } },
    letter(ch: string): void { if (p && !p.selesai && p.r.tambah(ch)) { p.msg = ''; p.msgTipe = ''; p.aksi = null; refreshEntry(); haptic(8); } },
    back(): void { if (p && !p.selesai && p.r.hapus()) refreshEntry(); },
    joker(ch: string): void { if (p && !p.selesai) { p.r.setJoker(ch); p.msg = ''; refreshEntry(); } },
    shuffle(): void { if (!p || p.selesai) return; p.r.acak(Date.now()); p.msg = 'Ubin diacak ulang. Posisi Huruf Emas ikut berpindah.'; p.msgTipe = ''; renderPlay(); sfx('click'); },
    hint(): void {
      if (!p || p.selesai) return;
      const h = p.r.petunjuk(); if (!h) return;
      if (h === 'habis') { p.msg = 'Tidak ada kata baru yang bisa diberi petunjuk.'; p.msgTipe = ''; renderPlay(); return; }
      p.msg = `Petunjuk: huruf awal ${h.awal.toUpperCase()}, ${h.panjang} huruf. Biaya 15 poin, tersisa ${p.r.hint.sisa}.`; p.msgTipe = 'su-note--good'; renderPlay(); sfx('hint'); haptic(14);
    },
    enter(): void {
      if (!p || p.selesai) return;
      const rect = c.host.querySelector('[data-su-entry]')?.getBoundingClientRect() ?? null, s = p.r.kirim();
      p.aksi = null;
      if (s.t === 'kosong') return;
      if (s.t === 'joker') { p.msg = 'Pilih huruf pengganti Joker dulu.'; p.msgTipe = 'su-note--bad'; renderPlay(); return; }
      if (s.t === 'dobel') { p.msg = `${s.kata.toUpperCase()} sudah ditemukan. Tidak menambah skor.`; p.msgTipe = 'su-note--good'; renderPlay(); return; }
      if (s.t === 'tolak') {
        p.msg = `${s.kata.toUpperCase()} ${s.label}. Kombo terputus, skor tidak berkurang.`; p.msgTipe = 'su-note--bad'; p.aksi = { kata: s.kata, alasan: s.label }; p.shake = true;
        renderPlay(); sfx('wrong'); haptic(30); return;
      }
      const e = s.entry;
      if (e.abaikan) { p.msg = `${e.kata.toUpperCase()} tercatat, tetapi tidak dihitung di mode Kata Panjang.`; p.msgTipe = ''; renderPlay(); return; }
      p.msg = `${e.kata.toUpperCase()} +${e.skor}${e.keyword ? ' · kata kunci!' : e.emas ? ' · Emas ×2!' : ''}`; p.msgTipe = 'su-note--good';
      renderPlay(); float(rect, e.skor); sfx('correct'); haptic(12);
    }
  };
  function wireInput(): void { input = act; }

  /* ---------------- Hasil ---------------- */
  function finishRound(): void {
    if (!p || !D || p.recorded) return;
    p.recorded = true; p.selesai = true; stopTimers(); guard(false);
    const r = p.r, maks = r.cfg.rack.skorMaks || 1, bintang = C.rankStars(r.skor, maks), dih = r.dihitung;
    const total = Math.max(1, r.cfg.rack.kataValid.length), persen = Math.min(100, Math.round((dih.length / total) * 100));
    const terlewat = C.kataTerlewat(r.cfg.rack, dih.map((x) => x.kata), 5);
    const top = dih.slice().sort((a, b) => b.kata.length - a.kata.length || b.skor - a.skor)[0];
    const hari = C.wibDateKey(new Date());
    const ap = S.applyRound(susunPrefs().stats, { mode: p.mode, skor: r.skor, bintang, persen, maks, total: r.cfg.rack.kataValid.length, kata: dih.map((x) => ({ kata: x.kata, keyword: x.keyword })), level: p.level, dateKey: p.dateKey, terlewat, today: hari });
    putStats(ap.stats);
    const label = p.mode === 'harian' ? `${LABEL_MODE.harian} · ${p.dateKey}` : p.mode === 'level' ? `${LABEL_MODE.level} · Level ${p.level}` : LABEL_MODE[p.mode]!;
    store.addScore('susun:' + p.mode, { score: r.skor, kata: dih.length, bintang, meta: { label } });
    if (p.mode === 'bebas') store.addLocalScore('susun:bebas:' + p.ukuran, { score: r.skor, kata: dih.length, bintang, meta: { label } });
    store.recordActivity({ game: 'susun', label, value: `${r.skor} poin · ${dih.length} kata · ${bintang} bintang` });
    if (p.mode === 'harian') store.markDaily('susun-' + p.dateKey, r.skor);
    hasil = { mode: p.mode, skor: r.skor, bintang, maks, kata: dih.length, total: r.cfg.rack.kataValid.length, persen, terpanjang: top?.kata ?? '—', terlewat, level: p.level, dateKey: p.dateKey };
    layar = 'result'; renderResult(); audio.win();
  }
  function renderResult(): void {
    layar = 'result';
    const h = hasil!, b = h.bintang;
    const lanjut = h.mode === 'level' && h.level < 30 && b > 0;
    paint(`<section class="su-result"><p class="kicker">Ronde selesai</p><h2>${b === 3 ? 'Rak taklukan!' : b ? 'Hasil yang solid.' : 'Masih ada kata tersembunyi.'}</h2>
      <div class="su-stars" role="img" aria-label="${b} dari 3 bintang">${'★'.repeat(b)}${'☆'.repeat(3 - b)}</div>
      <p class="su-note">${esc(LABEL_MODE[h.mode]!)}${h.mode === 'level' ? ' · Level ' + h.level : ''}${h.total ? ` · Kamu menemukan ${h.kata} dari ${h.total} kata (${h.persen}%)` : ''}</p>
      <div class="stats"><div class="stat"><span>Skor</span><strong>${h.skor}</strong></div><div class="stat"><span>Kata ditemukan</span><strong>${h.kata}</strong></div><div class="stat"><span>Kata terpanjang</span><strong>${esc(h.terpanjang.toUpperCase())}</strong></div><div class="stat"><span>Skor maksimum rak</span><strong>${h.maks || '—'}</strong></div></div>
      ${susunPrefs().tinjau ? `<h3>Kata terlewat terbaik</h3>${terlewatHTML(h.terlewat)}` : ''}
      <div class="su-actions">${lanjut ? `<button class="btn btn--primary" type="button" data-su="level" data-v="${h.level + 1}">Level berikutnya</button>` : ''}${h.mode !== 'harian' ? '<button class="btn btn--primary" type="button" data-su="again">Ronde baru</button>' : ''}<button class="btn btn--ghost" type="button" data-su="share">Bagikan hasil</button><button class="btn btn--ghost" type="button" data-su="usul">Usul kata</button><button class="btn btn--ghost" type="button" data-su="home">Beranda game</button></div></section>`);
  }
  const shareText = (): string => { const h = hasil!; return `Susun Kata · ${LABEL_MODE[h.mode]} — ${h.skor} poin, ${h.kata} kata, ${h.bintang}/3 bintang${h.total ? `, ${h.persen}% kata ditemukan` : ''}. Kata terpanjang: ${h.terpanjang}`; };

  /* ---------------- Duel ---------------- */
  const sh = (): SusunHost => ({
    host: c.host, ac: c.ac, dict: D!, isDead: () => c.dead, paint: (h) => paint(h), shell, later, addCleanup: (f) => { c.cleanups.add(f); return () => c.cleanups.delete(f); }, guard, home, sfx, haptic,
    onInput: (h) => { input = h; return () => { if (input === h) input = null; }; }, report: aksiLapor
  });
  async function bukaDuel(mode: 'race' | 'coop', kode?: string, ukuran?: number): Promise<void> {
    if (!D) return;
    layar = 'duel';
    const m = await import('./duel');
    if (!c.dead) m.susunDuel(sh(), mode, kode, ukuran);
  }

  /* ---------------- Event ---------------- */
  const overEntry = (x: number, y: number): boolean => { const e = c.host.querySelector('[data-su-entry]'); if (!e) return false; const r = e.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
  c.host.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, [data-su]');
    if (!t || !c.host.contains(t) || (t as HTMLButtonElement).disabled) return;
    if (t.hasAttribute('data-exit')) { void exitGame(c.host, home); return; }
    const a = t.dataset.su, v = t.dataset.v ?? '';
    if (!a) return;
    if (a === 'home') return home();
    if (a === 'stats') return renderStats();
    if (a === 'mode') {
      if (v === 'bebas' || v === 'harian' || v === 'panjang') return startRound(v);
      if (v === 'level') return renderLevels();
      if (v === 'stats') return renderStats();
      if (v === 'race' || v === 'coop') return void bukaDuel(v);
      return;
    }
    if (a === 'level') return startRound('level', Number(v));
    if (a === 'mulai') { putSusun({ ukuran: Number(v) }); return startRound('bebas'); }
    if (a === 'buat') return void bukaDuel('race', undefined, Number(v));
    if (a === 'gabung') {
      const raw = (c.host.querySelector<HTMLInputElement>('#suKodeL')?.value ?? '').toUpperCase().trim();
      if (!/^[A-Z0-9]{5}$/.test(raw)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return; }
      return void bukaDuel('race', raw);
    }
    if (a === 'ukuran') { putSusun({ ukuran: Number(v) }); c.host.querySelectorAll<HTMLElement>('[data-su="ukuran"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); return; }
    if (a === 'toggle') {
      const on = !(susunPrefs() as unknown as Record<string, unknown>)[v]; putSusun({ [v]: on }); t.setAttribute('aria-pressed', String(on));
      if (v === 'colorBlind') c.host.querySelector('.su-shell')?.classList.toggle('is-colorblind', on);
      return;
    }
    if (a === 'tile') return input?.tile(Number(v));
    if (a === 'joker') return input?.joker(v);
    if (a === 'hapus') return input?.back();
    if (a === 'acak') return input?.shuffle();
    if (a === 'petunjuk') return input?.hint();
    if (a === 'kirim') return input?.enter();
    if (a === 'lapor' && p?.aksi) return aksiLapor(p.aksi.kata, p.aksi.alasan, p.r.cfg.rack.huruf.join(''));
    if (a === 'usul') return void bukaUsul(LABEL_MODE[p?.mode ?? hasil?.mode ?? ''] ?? '');
    if (a === 'tinjau-salin') { const text = tinjauan.map((x) => `${x.jenis === 'usul' ? 'USUL' : 'LAPORAN'} · ${x.kata} · ${x.info}`).join('\n'); void copyText(text).then(() => toast({ type: 'success', title: 'Daftar tinjauan disalin', msg: `${tinjauan.length} entri.` })).catch(() => void modal({ title: 'Daftar tinjauan', body: `<pre>${esc(text)}</pre>` })); return; }
    if (a === 'again' && hasil) return startRound(hasil.mode, hasil.level || 1);
    if (a === 'share' && hasil) { const text = shareText(); void copyText(text).then(() => toast({ type: 'success', title: 'Hasil disalin', msg: text })).catch(() => void modal({ title: 'Bagikan hasil', body: `<pre>${esc(text)}</pre>` })); }
  }, { signal });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !input) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Backspace') { e.preventDefault(); input.back(); }
    else if (e.key === 'Enter') { if (tag === 'BUTTON' && (e.target as HTMLElement).dataset.su !== 'tile') return; e.preventDefault(); input.enter(); }
    else if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); input.letter(e.key); }
  }, { signal });
  // Seret ubin ke kotak entri (mouse: HTML5 drag; layar sentuh: pointer).
  c.host.addEventListener('dragstart', (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('[data-su-drag]'); if (!t || drag?.pointer) return; drag = { idx: Number(t.dataset.suDrag), over: false, x: e.clientX, y: e.clientY }; e.dataTransfer?.setData('text/plain', t.textContent ?? ''); }, { signal });
  c.host.addEventListener('dragover', (e) => { if (!drag) return; drag.over = overEntry(e.clientX, e.clientY); c.host.querySelector('[data-su-entry]')?.classList.toggle('is-drop', drag.over); if (drag.over) e.preventDefault(); }, { signal });
  c.host.addEventListener('drop', (e) => { if (!drag) return; const ok = overEntry(e.clientX, e.clientY), i = drag.idx; drag = null; c.host.querySelector('[data-su-entry]')?.classList.remove('is-drop'); if (ok) { e.preventDefault(); input?.tile(i); } }, { signal });
  c.host.addEventListener('dragend', () => { drag = null; c.host.querySelector('[data-su-entry]')?.classList.remove('is-drop'); }, { signal });
  c.host.addEventListener('pointerdown', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-su="tile"]'); if (!b || e.pointerType !== 'touch') return; drag = { idx: Number(b.dataset.v), over: false, x: e.clientX, y: e.clientY, pointer: true }; }, { signal });
  document.addEventListener('pointermove', (e) => { if (!drag?.pointer || !e.buttons) return; drag.over = overEntry(e.clientX, e.clientY); c.host.querySelector('[data-su-entry]')?.classList.toggle('is-drop', drag.over); }, { signal });
  document.addEventListener('pointerup', (e) => {
    if (!drag?.pointer) { drag = null; return; }
    const i = drag.idx, over = drag.over || overEntry(e.clientX, e.clientY), moved = Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 12;
    drag = null; c.host.querySelector('[data-su-entry]')?.classList.remove('is-drop');
    if (over && moved) input?.tile(i);
  }, { signal });

  paint('<section class="panel"><p class="muted" role="status">Memuat kamus kata…</p></section>');
  void loadDict().then((d) => { if (c.dead) return; D = d; renderHome(); }).catch(() => { if (!c.dead) paint('<section class="panel"><p class="note">Kamus gagal dimuat. Periksa koneksi lalu muat ulang.</p></section>'); });
}
