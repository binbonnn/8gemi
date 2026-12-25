import { gloomWatch, type Gloom } from '../../core/gloom';
import { fetchBoard, fetchDuelWins } from '../../core/cloud';
import { router, type Route } from '../../core/router';
import { MODE_LENGKAP } from '../../core/features';
import { store } from '../../core/store';
import { toast } from '../../core/ui';
import { endScreen } from '../../core/endscreen';
import { qoCountdown, type QoModal } from '../quiz/qo';
import { esc } from '../../core/util';
import { PALET, RENDER, TUNING_BAWAAN, deepCopy, deepMerge, makeCfg, FISIKA, type Cfg, type Tuning } from './config';
import * as C from './core';
import * as T from './tracks';
import { AKSI, LAP_TOTAL, Sesi, type Aksi } from './sesi';
import { PikselDuel } from './duel';
import type { LbOpts } from '../../core/leaderboard';
import { lobbyBind, lobbyHtml, type LobbyOpts } from '../../core/lobby';
import type { BoardRow } from '../../engine/rank';

/* Piksel Prix: pemilih 10 sirkuit, Latihan A1, kemudi keyboard + sentuh, panel F2. Logika di sesi.ts / core.ts / tracks.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean }
export function pikselRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Piksel Prix',
    render(host) { if (ctl && !ctl.dead) dispose(ctl); ctl = { host, ac: new AbortController(), cleanups: new Set(), dead: false }; mount(ctl); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; }
  };
}
function dispose(c: Ctl): void {
  c.dead = true;
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear(); c.ac.abort(); router.clearGuard();
}

const TEKS_PERMUKAAN: Record<string, string> = { aspal: 'Aspal', rumput: 'Rumput', kerb: 'Kerb', pasir: 'Pasir', genangan: 'Genangan', oli: 'Oli', booster: 'Booster', dinding: 'Dinding' };
const KEYMAP: Record<string, Aksi> = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'rem', KeyS: 'rem', ArrowLeft: 'kiri', KeyA: 'kiri', ArrowRight: 'kanan', KeyD: 'kanan', Space: 'drift', ShiftLeft: 'nitro', ShiftRight: 'nitro' };
const TUNE_KEYS = ['mesin', 'ban', 'rem', 'turbo'] as const;

/** Preferensi: memori tab (atau user_data.piksel bila VITE_PIKSEL_SYNC=1). */
interface Prefs { mobil: string; tuning: Tuning; trackId: string; gasManual: boolean; warna: string; reducedMotion: boolean; config: Record<string, unknown> | null; rekor: Record<string, number>; stats: Record<string, number> }
export function pikselPrefs(): Prefs {
  const r = store.piksel();
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const t = isObj(r.tuning) ? r.tuning : {};
  const tuning = { ...TUNING_BAWAAN, ...t } as Tuning;
  return {
    mobil: typeof r.mobil === 'string' ? r.mobil : 'seimbang', tuning,
    trackId: typeof r.trackId === 'string' && T.DAFTAR.some((d) => d.id === r.trackId) ? r.trackId : T.DAFTAR[0].id,
    gasManual: r.gasManual === true, warna: typeof r.warna === 'string' ? r.warna : '#e2573a', reducedMotion: r.reducedMotion === true,
    config: isObj(r.config) ? r.config : null,
    rekor: isObj(r.rekor) ? (r.rekor as Record<string, number>) : {}, stats: isObj(r.stats) ? (r.stats as Record<string, number>) : {}
  };
}
const putPrefs = (patch: Record<string, unknown>): void => store.setPiksel(patch);
export function activeConfig(): Cfg { const s = pikselPrefs().config; return s ? makeCfg(s) : makeCfg(); }
const detik = (ms: number): string => (Math.max(0, Number(ms) || 0) / 1000).toFixed(2) + ' s';

export function flatten(obj: unknown, prefix = ''): { path: string; nilai: number }[] {
  const rows: { path: string; nilai: number }[] = [];
  if (!obj || typeof obj !== 'object') return rows;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'number') rows.push({ path, nilai: v });
    else if (v && typeof v === 'object' && !Array.isArray(v)) rows.push(...flatten(v, path));
  }
  return rows;
}
function setPath(obj: Record<string, unknown>, path: string, value: number): void {
  const parts = path.split('.'); let node = obj;
  for (let i = 0; i < parts.length - 1; i++) { if (!node[parts[i]] || typeof node[parts[i]] !== 'object') node[parts[i]] = {}; node = node[parts[i]] as Record<string, unknown>; }
  node[parts[parts.length - 1]] = value;
}
function getPath(obj: unknown, path: string): unknown {
  let node = obj;
  for (const p of path.split('.')) { if (!node || typeof node !== 'object') return undefined; node = (node as Record<string, unknown>)[p]; }
  return node;
}

let rotateDismissed = false; // hanya selama tab terbuka
let lockPending = false;
function requestLandscape(): void {
  const so = window.screen?.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  if (!so || typeof so.lock !== 'function') return;
  if (so.type && /^landscape/.test(so.type)) return;
  if (lockPending) return;
  lockPending = true;
  try { so.lock('landscape').then(() => { lockPending = false; }, () => { lockPending = false; }); } catch { lockPending = false; }
}
function releaseLandscape(): void {
  try { window.screen?.orientation?.unlock?.(); } catch { /* abaikan */ }
}

function mount(c: Ctl): void {
  const signal = c.ac.signal;
  const host = c.host;
  let cdCancel: (() => void) | null = null, endModal: QoModal | null = null;
  const ctl0 = c;
  type Layar = 'home' | 'drive' | 'result';
  let layar: Layar = 'home';
  let sesi: Sesi | null = null;
  let jeda = false;
  let raf = 0;
  let prevT = 0; let fps = 60; let fpsFrame = 0; let fpsSejak = 0; let fpsRendah = 0;
  let lebarRes = 384;
  let hasil: { jarak: number; waktu: number; tercepat: number; tabrakan: number; lap: number; selesai: boolean; baru: boolean; rekorDitolak: boolean } | null = null;
  const touchIds: Partial<Record<Aksi, number | null>> = {};
  let debugOpener: Element | null = null;
  let duel: PikselDuel | null = null;
  let adu = false; // balapan yang sedang berjalan adalah duel
  let tundaTimer: ReturnType<typeof setTimeout> | null = null;

  const $ = <E extends Element = HTMLElement>(sel: string): E | null => host.querySelector<E>(sel);
  const $$ = <E extends Element = HTMLElement>(sel: string): E[] => Array.from(host.querySelectorAll<E>(sel));
  const on = <K extends keyof WindowEventMap>(t: Window, type: K, fn: (e: WindowEventMap[K]) => void): void => t.addEventListener(type, fn, { signal });

  const guard = (aktif: boolean): void => {
    if (aktif) router.setGuard({ title: 'Keluar dari Piksel Prix?', body: 'Balapan ini akan dihentikan. Pilihan sirkuit dan setelan F2 tetap tersimpan.', confirmLabel: 'Keluar', onAbort: () => { duel?.destroy(); duel = null; stopLoop() } });
    else router.clearGuard();
  };

  /* ---------- HTML ---------- */
  const shell = (inner: string): string => `<div class="game-shell pk-shell${pikselPrefs().reducedMotion ? ' is-dim' : ''}" data-game="piksel">
    <header class="game-bar"><button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button><h1><span aria-hidden="true">🏎️</span> Piksel Prix</h1></header>
    <div class="pk-content" data-pk-content>${inner}</div>${debugHtml()}</div>`;
  let lobbyOpts: LobbyOpts | null = null;
  const paint = (inner: string): void => {
    const box = $('[data-pk-content]'); if (box) box.innerHTML = inner;
    if (host.querySelector('[data-lobby-root]')) host.querySelector('.lobby-sheet')?.remove();
    if (lobbyOpts && host.querySelector('[data-lobby-root]')) lobbyBind(host, lobbyOpts, () => !c.dead);
  };
  function debugHtml(): string {
    const cfg = activeConfig();
    const fields = flatten(cfg.fisika).map((r) => `<label class="pk-debug__field"><span>${esc(r.path)}</span><input type="number" step="any" inputmode="decimal" data-pk-cfg="${esc(r.path)}" value="${r.nilai}"></label>`).join('');
    const label: Record<string, string> = { mesin: 'Mesin', ban: 'Ban', rem: 'Rem', turbo: 'Turbo' };
    const tune = TUNE_KEYS.map((k) => `<label class="pk-debug__field"><span>${label[k]} <b data-pk-tune-label="${k}">3</b></span><input type="range" min="1" max="6" step="1" value="3" data-pk-tune="${k}"></label>`).join('');
    return `<div class="pk-debug" data-pk-debug hidden role="dialog" aria-label="Panel setelan F2"><div class="pk-debug__inner">
      <div class="pk-debug__head"><strong>Setelan kemudi (F2)</strong><button class="btn btn--ghost" type="button" data-pk="debug-tutup">Tutup</button></div>
      <p class="pk-debug__note">Ubah angka lalu tekan Terapkan konstanta; untuk slider, tekan Terapkan tuning. Ekspor/impor JSON memakai textarea ini, tanpa berkas eksternal. Rekor sirkuit hanya dicatat dengan konstanta bawaan.</p>
      <div class="pk-debug__grid">${fields}</div>
      <h2>Tuning 12 poin</h2><p class="pk-debug__note" data-pk-tune-total>Total 12/12.</p>
      <div class="pk-debug__grid">${tune}</div>
      <div class="row pk-debug__actions">
        <button class="btn btn--primary" type="button" data-pk="debug-terapkan">Terapkan konstanta</button>
        <button class="btn" type="button" data-pk="debug-tuning">Terapkan tuning</button>
        <button class="btn" type="button" data-pk="debug-reset">Kembalikan bawaan</button>
        <button class="btn" type="button" data-pk="debug-ekspor">Ekspor JSON</button>
        <button class="btn" type="button" data-pk="debug-impor">Impor JSON</button></div>
      <label class="pk-debug__json">JSON konfigurasi<textarea rows="6" data-pk-json spellcheck="false"></textarea></label>
      <p class="pk-debug__status" data-pk-debug-status role="status" aria-live="polite"></p>
      <p class="pk-debug__meter">FPS <b data-pk-debug-fps>—</b></p></div></div>`;
  }
  const bintang = (n: number): string => [1, 2, 3, 4].map((i) => `<span aria-hidden="true">${i <= n ? '★' : '☆'}</span>`).join('');
  function homeHtml(): string {
    const p = pikselPrefs(), cfg = activeConfig(), st = p.stats, L = MODE_LENGKAP;
    const kartu = T.DAFTAR.map((d, i) => {
      const t = T.byId(d.id), rekor = p.rekor[d.id], aktif = d.id === p.trackId;
      return `<button class="pk-track${aktif ? ' is-active' : ''}" type="button" data-pk="pilih" data-track="${esc(d.id)}" aria-pressed="${aktif}">
        <span class="pk-track__no">${i + 1}</span>
        <span class="pk-track__isi"><span class="pk-track__nama">${esc(d.nama)}</span><span class="pk-track__meta">${Math.round(t.panjang)} px · ${t.gerbangS.length} checkpoint · ${esc(d.tema)}</span></span>
        <span class="pk-track__kanan"><span class="pk-track__bintang" role="img" aria-label="Kesulitan ${d.kesulitan} dari 4">${bintang(d.kesulitan)}</span><span class="pk-track__rekor">${rekor ? 'Rekor ' + esc(detik(rekor)) : 'Belum ada rekor'}</span></span></button>`;
    }).join('');
    const lb: LbOpts = {
      title: 'Pembalap tercepat', hint: 'Waktu tercepat per sirkuit.',
      tabs: T.DAFTAR.map((d) => ({ key: d.id, label: d.nama, fetch: () => fetchBoard('piksel:' + d.id) })),
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchDuelWins('piksel') },
      value: (r) => detik(r.timeMs ?? 0), sub: (r) => (r.mistakes ? `${r.mistakes} tabrakan` : 'tanpa tabrakan')
    };
    const rules = { title: '📋 Aturan Balapan', goal: 'WAKTU BALAPAN LEBIH SINGKAT LEBIH BAIK', html: `<ul><li>Selesaikan ${LAP_TOTAL} lap secepat mungkin dan lewati semua checkpoint berurutan.</li><li>Peringkat dihitung dari waktu tercepat per sirkuit. Makin singkat makin bagus.</li><li>Menabrak dinding memperlambat mobil dan tercatat sebagai tabrakan.</li></ul>` };
    const help = { title: 'Cara Bermain', html: `<ol><li>Tekan Main Solo, pilih sirkuit, lalu Mulai.</li><li>Keyboard: W/↑ gas, S/↓ rem, A/D belok, Spasi drift, Shift nitro.</li><li>Layar sentuh: belok di kiri, Rem/Drift/Nitro di kanan.</li></ol>` };
    lobbyOpts = {
      duelCreate: () => ({ title: 'Pilih Sirkuit', list: true, html: T.DAFTAR.filter((d) => d.id !== 'latihan').map((d) => `<button type="button" class="count-option-button" data-pk="duel-buat" data-track="${esc(d.id)}"><span class="count-option-text"><strong>${esc(d.nama)}</strong><small>${LAP_TOTAL} lap</small></span></button>`).join('') }),
      duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode 5 karakter dari lawan.', html: `<label class="su-formlabel" for="pkKode">Kode room<input id="pkKode" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="AB12C"></label><button class="btn btn--primary" type="button" data-pk="duel-gabung">Gabung</button>` }),
      gameId: 'piksel', title: 'Piksel Prix', desc: `Selesaikan ${LAP_TOTAL} lap secepat mungkin.`, lb, rules, help,
      solo: () => ({ title: 'Pilih Sirkuit', html: `<div class="pk-track-list">${kartu}</div>
        <div class="row pk-hero__actions"><button class="btn btn--primary btn--lg" type="button" data-pk="drive">${L ? 'Mulai balapan' : 'Mulai'}</button>${L ? '<button class="btn" type="button" data-pk="latihan">Latihan A1</button>' : ''}</div>` }),
      settings: () => { const q = pikselPrefs(); return { title: 'Setting', html: `<button class="btn btn--ghost" type="button" data-pk="gas-manual" aria-pressed="${q.gasManual}">Gas Manual: ${q.gasManual ? 'aktif' : 'mati'}</button>
        ${L ? `<button class="btn" type="button" data-pk="debug">Setelan F2</button>
        <p class="tiny muted"><b>W/↑</b> gas · <b>S/↓</b> rem · <b>A/D</b> belok · <b>Spasi</b> drift · <b>Shift</b> nitro · <b>R</b> reset · <b>P</b> jeda. Di layar sentuh: belok di kiri, Rem/Drift/Nitro di kanan. Gas otomatis <span data-pk-gas-info>${q.gasManual ? 'mati (Gas Manual aktif)' : 'aktif'}</span>.</p>
        <p class="tiny muted">Titik awal L4.1: puncak ${cfg.fisika.kecepatanPuncak} px/s, akselerasi ${cfg.fisika.akselerasi} px/s², rem ${cfg.fisika.rem} px/s². Sesi latihan: ${st.sesiA1 || 0} · balapan: ${st.balapan || 0}.</p>` : ''}` }; }
    };
    return lobbyHtml(lobbyOpts);
  }
  function driveHtml(): string {
    const s = sesi!, p = pikselPrefs();
    const gas = p.gasManual ? '<button class="pk-btn pk-btn--gas" type="button" data-pk-input="gas" aria-label="Gas">GAS</button>' : '';
    return `<div class="pk-drive"><div class="pk-stage" data-pk-stage>
      <canvas class="pk-canvas" data-pk-canvas width="${RENDER.lebar}" height="${RENDER.tinggi}" aria-label="Sirkuit Piksel Prix" tabindex="0"></canvas>
      <div class="pk-hud" aria-hidden="true"><span class="pk-hud__item pk-hud__item--track"><b data-pk-nama>${esc(s.track.nama)}</b></span>
        ${s.latihan ? '' : `<span class="pk-hud__item">Lap <b data-pk-lap>1/${LAP_TOTAL}</b></span>`}
        ${adu ? '<span class="pk-hud__item">Lawan <b data-pk-lawan>—</b></span>' : ''}<span class="pk-hud__item">Kecepatan <b data-pk-speed>0</b> px/s</span><span class="pk-hud__item">Lapangan <b data-pk-surface>Aspal</b></span><span class="pk-hud__item">Waktu <b data-pk-time>0.0</b> s</span></div>
      <div class="pk-nitro"><span>Nitro</span><div class="pk-nitro__track"><i data-pk-nitro></i></div></div>
      <div class="pk-meter" data-pk-meter>FPS —</div>
      <div class="pk-pause" data-pk-pause hidden><strong>Dijeda</strong><span>Tekan P atau tombol Lanjut.</span><button class="btn btn--primary" type="button" data-pk="jeda">Lanjut</button></div></div>
      <div class="pk-toolbar">${adu ? '' : '<button class="btn btn--ghost" type="button" data-pk="jeda">Jeda (P)</button>'}<button class="btn btn--ghost" type="button" data-pk="reset">Reset (R)</button>${MODE_LENGKAP && !adu ? '<button class="btn btn--ghost" type="button" data-pk="debug">Setelan (F2)</button>' : ''}<button class="btn btn--ghost" type="button" data-pk="selesai">${adu ? 'Menyerah' : s.latihan ? 'Selesai uji' : 'Hentikan balapan'}</button></div>
      <div class="pk-controls" aria-label="Tombol kemudi"><div class="pk-controls__side"><button class="pk-btn" type="button" data-pk-input="kiri" aria-label="Belok kiri">◀</button><button class="pk-btn" type="button" data-pk-input="kanan" aria-label="Belok kanan">▶</button></div>
        <div class="pk-controls__side">${gas}<button class="pk-btn" type="button" data-pk-input="rem" aria-label="Rem dan mundur">REM</button><button class="pk-btn" type="button" data-pk-input="drift" aria-label="Rem tangan untuk drift">DRIFT</button><button class="pk-btn pk-btn--nitro" type="button" data-pk-input="nitro" aria-label="Nitro">NITRO</button></div></div>
      <p class="pk-hint muted">Lewati checkpoint berurutan untuk menghitung lap; R mengembalikan mobil ke garis terdekat dengan penalti ${s.cfg.fisika.resetPenalti} detik.</p>
      <div class="pk-rotate${rotateDismissed ? ' is-dismissed' : ''}" data-pk-rotate><div class="pk-rotate__card" role="alertdialog" aria-modal="false" aria-labelledby="pkRotT" aria-describedby="pkRotD">
        <span class="pk-rotate__icon" aria-hidden="true">▭↻</span><strong id="pkRotT">Gunakan landscape</strong><p id="pkRotD">Putar perangkat secara melintang agar sirkuit dan tombol kemudi tampil maksimal.</p>
        <div class="pk-rotate__actions"><button class="btn btn--primary" type="button" data-pk="orient">Aktifkan landscape</button><button class="btn" type="button" data-pk="rotate-dismiss">Tetap lanjutkan</button></div></div></div></div>`;
  }
  /* ---------- loop ---------- */
  function clearInputs(): void { sesi?.clearInput(); for (const k of AKSI) touchIds[k] = null; $$('.pk-btn.is-down').forEach((b) => b.classList.remove('is-down')); }
  function stopLoop(): void { cdCancel?.(); cdCancel = null; endModal?.close(); endModal = null; if (raf) cancelAnimationFrame(raf); raf = 0; clearInputs(); }
  function startLoop(): void { if (raf || !sesi) return; prevT = 0; raf = requestAnimationFrame(frame); }
  c.cleanups.add(() => { if (raf) cancelAnimationFrame(raf); raf = 0; releaseLandscape(); });

  function fitCanvas(res?: { lebar: number; tinggi: number }): void {
    const cv = $<HTMLCanvasElement>('[data-pk-canvas]'), stage = $('[data-pk-stage]'); if (!cv || !stage) return;
    const r = res ?? (stage.clientWidth && stage.clientWidth < 384 ? { lebar: 320, tinggi: 180 } : { lebar: RENDER.lebar, tinggi: RENDER.tinggi });
    if (res || lebarRes !== r.lebar || cv.width !== r.lebar) { cv.width = r.lebar; cv.height = r.tinggi; }
    lebarRes = r.lebar;
    if (sesi) sesi.halus = lebarRes === RENDER.lebar && !pikselPrefs().reducedMotion;
  }
  function statusDebug(t: string): void { const el = $('[data-pk-debug-status]'); if (el) el.textContent = t; }

  function frame(now: number): void {
    if (!sesi || layar !== 'drive') { raf = 0; return; }
    const dt = prevT ? Math.min(0.1, (now - prevT) / 1000) : 0; prevT = now;
    let alpha = 1;
    if (!jeda) alpha = sesi.tick(dt);
    if (sesi.selesai) { selesai(true); return; }
    draw(alpha); hud();
    fpsFrame++; if (!fpsSejak) fpsSejak = now;
    if (now - fpsSejak >= 500) {
      fps = Math.round(fpsFrame * 1000 / (now - fpsSejak)); fpsFrame = 0; fpsSejak = now;
      const F = sesi.cfg.fisika;
      fpsRendah = fps < F.fps.ambang ? fpsRendah + 0.5 : 0;
      if (fpsRendah >= F.fps.durasi && lebarRes > F.fps.resolusi[0]) {
        fitCanvas({ lebar: F.fps.resolusi[0], tinggi: F.fps.resolusi[1] }); fpsRendah = 0; statusDebug('FPS rendah: resolusi diturunkan ke 320×180.');
      }
    }
    raf = requestAnimationFrame(frame);
  }
  function rute(ctx: CanvasRenderingContext2D, tr: T.Track, offset: number): void {
    ctx.beginPath();
    for (let i = 0; i < tr.samples.length; i++) {
      let x = tr.samples[i].x, y = tr.samples[i].y;
      if (offset) { const n = tr.segmen[i]; x += n.nx * offset; y += n.ny * offset; }
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  function draw(alpha: number): void {
    const cv = $<HTMLCanvasElement>('[data-pk-canvas]'); if (!cv || !sesi) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const W = cv.width, H = cv.height, tr = sesi.track, palet = PALET[tr.tema] || PALET.sawah;
    ctx.imageSmoothingEnabled = false; ctx.fillStyle = palet.latar[0]; ctx.fillRect(0, 0, W, H);
    const a = sesi.prev.theta, b = sesi.mobil.theta, delta = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const px = sesi.prev.x + (sesi.mobil.x - sesi.prev.x) * alpha, py = sesi.prev.y + (sesi.mobil.y - sesi.prev.y) * alpha, th = a + delta * alpha;
    ctx.save(); ctx.translate(Math.round(W / 2 - sesi.kamera.x), Math.round(H / 2 - sesi.kamera.y)); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.lineWidth = tr.lebar + tr.rumput * 2 + tr.dindingLuar * 2; ctx.strokeStyle = '#17171f'; rute(ctx, tr, 0); ctx.stroke();
    ctx.lineWidth = tr.lebar + tr.rumput * 2; ctx.strokeStyle = palet.latar[1] || palet.latar[0]; rute(ctx, tr, 0); ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = palet.kerb[0]; ctx.setLineDash([8, 8]); rute(ctx, tr, tr.lebar / 2 - 1); ctx.stroke();
    ctx.strokeStyle = palet.kerb[1]; rute(ctx, tr, -(tr.lebar / 2 - 1)); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = tr.lebar; ctx.strokeStyle = palet.jalan[0]; rute(ctx, tr, 0); ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(242,242,242,0.35)'; ctx.setLineDash([6, 10]); rute(ctx, tr, 0); ctx.stroke(); ctx.setLineDash([]);
    for (const s of tr.gerbangS) {
      const idx = Math.min(tr.samples.length - 1, Math.max(0, Math.round(s / tr.panjang * tr.samples.length))), p = tr.samples[idx], sg = tr.segmen[idx], h2 = tr.lebar / 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x - sg.nx * h2, p.y - sg.ny * h2); ctx.lineTo(p.x + sg.nx * h2, p.y + sg.ny * h2); ctx.stroke();
    }
    const awal = tr.samples[0], sg0 = tr.segmen[0];
    for (let k = 0; k < 8; k++) { const off = -tr.lebar / 2 + k * (tr.lebar / 8); ctx.fillStyle = k % 2 ? '#f2f2f2' : '#17171f'; ctx.fillRect(Math.round(awal.x + sg0.nx * off) - 2, Math.round(awal.y + sg0.ny * off) - 2, 4, 4); }
    const w = pikselPrefs().warna; const warna = /^#[0-9a-f]{6}$/i.test(w) ? w : palet.kerb[0];
    ctx.save(); ctx.translate(Math.round(px + 2), Math.round(py + 2)); ctx.rotate(th); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-8, -5, 16, 10); ctx.restore();
    ctx.save(); ctx.translate(Math.round(px), Math.round(py)); ctx.rotate(th); ctx.fillStyle = warna; ctx.fillRect(-8, -5, 16, 10);
    ctx.fillStyle = '#bfe8ff'; ctx.fillRect(-1, -3, 5, 6); ctx.fillStyle = '#fffdf2'; ctx.fillRect(6, -2, 2, 4); ctx.restore();
    ctx.restore();
  }
  let gl: Gloom | null = null;
  function hud(): void {
    if (!sesi) return;
    if (!sesi.latihan && !adu) gl?.check(sesi.waktuAkhir * 1000);
    if (adu) { duel?.progress(sesi.balapan.lap, sesi.waktuAkhir * 1000); const l = $('[data-pk-lawan]'); const t = duel?.lawanText() ?? ''; if (l && l.textContent !== t) l.textContent = t; }
    const set = (sel: string, v: string): void => { const e = $(sel); if (e && e.textContent !== v) e.textContent = v; };
    set('[data-pk-speed]', String(Math.round(C.kecepatan(sesi.mobil))));
    set('[data-pk-surface]', TEKS_PERMUKAAN[sesi.mobil.permukaan] || 'Aspal');
    set('[data-pk-time]', sesi.waktuAkhir.toFixed(1));
    set('[data-pk-lap]', `${Math.min(LAP_TOTAL, sesi.balapan.lap)}/${LAP_TOTAL}`);
    set('[data-pk-meter]', `FPS ${fps}`); set('[data-pk-debug-fps]', String(fps));
    const n = $('[data-pk-nitro]'); if (n) { const kap = sesi.cfg.fisika.nitro.kapasitas * sesi.stats.nitro; n.style.width = C.clamp(sesi.mobil.nitro / kap * 100, 0, 100) + '%'; }
  }

  /* ---------- alur ---------- */
  function startDrive(id?: string, startAt?: number): void {
    adu = startAt !== undefined;
    gl?.stop();
    stopLoop();
    const p = pikselPrefs(), cfg = adu ? makeCfg() : activeConfig();
    const trackId = id || p.trackId;
    gl = adu ? null : gloomWatch(() => fetchBoard('piksel:' + trackId), (r) => r.timeMs ?? 0, true);
    if (gl) c.cleanups.add(gl.stop);
    T.resetCache();
    sesi = new Sesi({ trackId, cfg, mobilId: adu ? 'seimbang' : p.mobil, tuning: adu ? TUNING_BAWAAN : p.tuning, gasManual: p.gasManual, halus: !p.reducedMotion });
    layar = 'drive'; jeda = false; hasil = null; fps = 60; fpsFrame = 0; fpsSejak = 0; fpsRendah = 0;
    paint(driveHtml()); fitCanvas(); guard(true); requestLandscape();
    const ses = sesi, cd = qoCountdown(adu ? { startAt } : {}); cdCancel?.(); cdCancel = cd.cancel;
    void cd.done.then((ok) => {
      if (cdCancel === cd.cancel) cdCancel = null;
      if (!ok || ctl0.dead || sesi !== ses || layar !== 'drive') return;
      startLoop();
      const cv = $<HTMLCanvasElement>('[data-pk-canvas]'); try { cv?.focus({ preventScroll: true }); } catch { cv?.focus(); }
    });
  }
  function selesai(tuntas: boolean): void {
    if (!sesi || layar !== 'drive') return;
    stopLoop();
    gl?.stop();
    const s = sesi, waktu = s.waktuAkhir, lat = s.latihan;
    if (adu) {
      layar = 'result'; jeda = false; releaseLandscape(); paint('');
      duel?.finish({ ms: Math.round(waktu * 1000), tabrakan: s.waktu.tabrakan, selesai: tuntas });
      return;
    }
    const p = pikselPrefs();
    let baru = false, ditolak = false;
    if (!lat && tuntas) {
      if (p.config) ditolak = true;
      else {
        const ms = Math.round(waktu * 1000), rekor = { ...p.rekor };
        if (!rekor[s.track.id] || ms < rekor[s.track.id]) { rekor[s.track.id] = ms; baru = true; putPrefs({ rekor }); }
      }
    }
    hasil = { jarak: s.waktu.jarak, waktu, tercepat: s.waktu.tercepat, tabrakan: s.waktu.tabrakan, lap: s.balapan.lap, selesai: tuntas, baru, rekorDitolak: ditolak };
    const st = { ...p.stats };
    if (lat) { st.sesiA1 = (st.sesiA1 || 0) + 1; st.jarakA1 = (st.jarakA1 || 0) + Math.round(s.waktu.jarak); }
    else { st.balapan = (st.balapan || 0) + 1; st.jarakBalapan = (st.jarakBalapan || 0) + Math.round(s.waktu.jarak); }
    putPrefs({ stats: st });
    store.recordActivity({ game: 'piksel', label: lat ? 'Latihan A1' : 'Balapan ' + s.track.nama, value: waktu.toFixed(2) + ' s' + (tuntas ? '' : ' · tidak selesai') });
    layar = 'result'; jeda = false; guard(false); releaseLandscape(); paint('');
    tampilAkhir(s, tuntas && !lat && !ditolak);
    if (baru) toast({ type: 'success', title: 'Rekor baru', msg: s.track.nama + ' · ' + waktu.toFixed(2) + ' s' });
  }
  function tampilAkhir(s: Sesi, sah: boolean): void {
    const h = hasil!, lat = s.latihan, ms = Math.round(h.waktu * 1000), key = 'piksel:' + s.track.id;
    const cand: BoardRow = { name: store.profile().name, avatar: store.profile().avatar, timeMs: ms, mistakes: h.tabrakan, score: 0 };
    const rec = pikselPrefs().rekor[s.track.id];
    void endScreen({
      title: lat ? '🏁 Uji kemudi selesai!' : h.selesai ? '🏁 Selesai!' : '⏹️ Balapan dihentikan',
      stats: [['⏱️', 'Waktu', detik(ms)], ['🏁', 'Lap', lat ? '—' : `${Math.min(LAP_TOTAL, Math.max(1, h.lap))}/${LAP_TOTAL}`], ['💥', 'Tabrakan', String(h.tabrakan)], ['🚀', 'Kecepatan maks', `${Math.round(h.tercepat)} px/s`]],
      extra: `<p class="muted">${esc(s.track.nama)}${rec && !lat ? ` · Rekor pribadi ${detik(rec)}` : ''}</p>${h.baru ? '<p class="pk-info pk-new" role="status">Rekor baru untuk sirkuit ini!</p>' : ''}${h.rekorDitolak ? '<p class="pk-warning" role="status">Tidak masuk papan: konstanta F2 berbeda dari bawaan.</p>' : ''}`,
      boardKey: key, cand, unit: 'ms', insight: sah, won: lat ? undefined : h.selesai, alive: () => !c.dead,
      save: sah ? (name, avatar) => store.addScore(key, { ...cand, name, avatar }).saved : undefined,
      again: () => startDrive(s.track.id), home: gotoHome
    }).then((m) => { endModal = m; if (m) c.cleanups.add(() => m.close()); });
  }
  function duelBaru(): PikselDuel {
    duel?.destroy();
    return (duel = new PikselDuel({
      host, addCleanup: (f) => c.cleanups.add(f),
      race: (track, startAt) => { if (tundaTimer) clearTimeout(tundaTimer); startDrive(track, startAt); },
      stop: () => { if (layar === 'drive') { stopLoop(); layar = 'result'; paint(''); } guard(false); },
      home: () => { duel = null; gotoHome(); }
    }));
  }
  async function masukDuel(run: (d: PikselDuel) => Promise<boolean>): Promise<void> {
    host.querySelector<HTMLElement>('.lobby-sheet [data-lobby-close]')?.click();
    if (await run(duelBaru())) guard(true);
  }
  function gotoHome(): void { adu = false; stopLoop(); layar = 'home'; jeda = false; guard(false); releaseLandscape(); paint(homeHtml()); }
  function toggleJeda(): void {
    if (!sesi || layar !== 'drive') return;
    jeda = !jeda; const l = $('[data-pk-pause]'); if (l) l.hidden = !jeda; if (jeda) clearInputs();
  }

  /* ---------- panel F2 ---------- */
  function totalTune(): number { return $$<HTMLInputElement>('[data-pk-tune]').reduce((a, i) => a + (Number(i.value) || 0), 0); }
  function isiDebug(): void {
    const cfg = activeConfig();
    $$<HTMLInputElement>('[data-pk-cfg]').forEach((i) => { const v = getPath(cfg.fisika, i.dataset.pkCfg || ''); if (v !== undefined) i.value = String(v); });
    const t = pikselPrefs().tuning;
    $$<HTMLInputElement>('[data-pk-tune]').forEach((i) => { const k = i.dataset.pkTune as keyof Tuning; i.value = String(t[k]); const l = $(`[data-pk-tune-label="${k}"]`); if (l) l.textContent = String(t[k]); });
    labelTotal();
    const j = $<HTMLTextAreaElement>('[data-pk-json]'); if (j && !j.value) j.value = JSON.stringify(exportObj(), null, 2);
  }
  function labelTotal(): void { const t = totalTune(), i = $('[data-pk-tune-total]'); if (i) i.textContent = `Total ${t}/12. ${t === 12 ? 'Siap diterapkan.' : 'Jumlah harus tepat 12.'}`; }
  const exportObj = (): Record<string, unknown> => ({ fisika: activeConfig().fisika, tuning: pikselPrefs().tuning });
  function toggleDebug(paksa?: boolean): void {
    const panel = $('[data-pk-debug]'); if (!panel) return;
    const buka = paksa === undefined ? panel.hidden : paksa;
    if (buka === !panel.hidden) return;
    if (buka) {
      debugOpener = document.activeElement; panel.hidden = false; isiDebug();
      if (sesi && layar === 'drive' && !jeda) toggleJeda();
      $<HTMLElement>('[data-pk="debug-tutup"]')?.focus();
    } else {
      panel.hidden = true;
      if (debugOpener instanceof HTMLElement && document.contains(debugOpener)) debugOpener.focus();
      debugOpener = null;
    }
  }
  function terapkanSesi(cfg: Cfg): void {
    if (!sesi) return;
    sesi.cfg = cfg; sesi.stats = C.carStats(pikselPrefs().mobil, pikselPrefs().tuning, cfg);
  }
  function terapkanKonstanta(): void {
    const next = deepCopy(activeConfig()) as Cfg; const rusak: string[] = [];
    for (const i of $$<HTMLInputElement>('[data-pk-cfg]')) {
      const v = Number(i.value); if (i.value.trim() === '' || !isFinite(v)) { rusak.push(i.dataset.pkCfg || '?'); continue; }
      setPath(next.fisika as unknown as Record<string, unknown>, i.dataset.pkCfg || '', v);
    }
    if (rusak.length) { statusDebug('Angka tidak valid: ' + rusak.join(', ')); return; }
    putPrefs({ config: { fisika: next.fisika } }); terapkanSesi(makeCfg({ fisika: next.fisika }));
    statusDebug('Konstanta diterapkan. Rekor tidak dicatat selama konstanta berbeda dari bawaan.');
  }
  function terapkanTuning(): void {
    const t: Record<string, number> = {};
    $$<HTMLInputElement>('[data-pk-tune]').forEach((i) => { t[i.dataset.pkTune || ''] = Number(i.value); });
    if (!C.validateTuning(t, activeConfig(), 6)) { statusDebug('Tuning harus 1–6 per slider dan berjumlah tepat 12 poin.'); return; }
    putPrefs({ tuning: t }); terapkanSesi(activeConfig()); isiDebug();
    statusDebug(`Tuning ${t.mesin}/${t.ban}/${t.rem}/${t.turbo} diterapkan.`);
  }
  function imporJson(): void {
    const j = $<HTMLTextAreaElement>('[data-pk-json]');
    try {
      const obj = JSON.parse(j?.value ?? '') as unknown;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bukan objek');
      const o = obj as Record<string, unknown>;
      const dasar = deepCopy(makeCfg());
      const merged = deepMerge(dasar.fisika as unknown as Record<string, unknown>, o.fisika);
      for (const r of flatten(merged)) if (!isFinite(r.nilai)) throw new Error('angka tidak valid: ' + r.path);
      putPrefs({ config: { fisika: merged } });
      if (o.tuning && C.validateTuning(o.tuning, undefined, 6)) putPrefs({ tuning: o.tuning });
      terapkanSesi(activeConfig()); isiDebug(); $$<HTMLInputElement>('[data-pk-cfg]').forEach((i) => { const v = getPath(merged, i.dataset.pkCfg || ''); if (v !== undefined) i.value = String(v); });
      statusDebug('Konfigurasi diimpor dan diterapkan.');
    } catch (e) { statusDebug('JSON tidak valid: ' + (e instanceof Error ? e.message : 'periksa kembali')); }
  }

  /* ---------- event ---------- */
  host.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    const el = t.closest<HTMLElement>('[data-pk]'); if (!el) return;
    switch (el.dataset.pk) {
      case 'drive': startDrive(); break;
      case 'duel-buat': void masukDuel((d) => d.create(el.dataset.track || '')); break;
      case 'duel-gabung': { const kode = $<HTMLInputElement>('#pkKode')?.value ?? ''; void masukDuel((d) => d.join(kode)); break; }
      case 'ulang': startDrive(sesi?.track.id); break;
      case 'latihan': startDrive('latihan'); break;
      case 'pilih': { const id = el.dataset.track || ''; if (T.DAFTAR.some((d) => d.id === id)) { putPrefs({ trackId: id }); paint(homeHtml()); } break; }
      case 'gas-manual': {
        const g = !pikselPrefs().gasManual; putPrefs({ gasManual: g }); el.setAttribute('aria-pressed', String(g)); el.textContent = 'Gas Manual: ' + (g ? 'aktif' : 'mati');
        const i = $('[data-pk-gas-info]'); if (i) i.textContent = g ? 'mati (Gas Manual aktif)' : 'aktif'; break;
      }
      case 'orient': requestLandscape(); break;
      case 'rotate-dismiss': rotateDismissed = true; $('[data-pk-rotate]')?.classList.add('is-dismissed'); break;
      case 'home': gotoHome(); break;
      case 'selesai': selesai(false); break;
      case 'jeda': toggleJeda(); break;
      case 'reset': sesi?.reset(true); break;
      case 'debug': toggleDebug(); break;
      case 'debug-tutup': toggleDebug(false); break;
      case 'debug-terapkan': terapkanKonstanta(); break;
      case 'debug-tuning': terapkanTuning(); break;
      case 'debug-reset': putPrefs({ config: null, tuning: { ...TUNING_BAWAAN } }); terapkanSesi(makeCfg()); $$<HTMLInputElement>('[data-pk-cfg]').forEach((i) => { const v = getPath(FISIKA, i.dataset.pkCfg || ''); if (v !== undefined) i.value = String(v); }); isiDebug(); statusDebug('Konfigurasi bawaan dipulihkan.'); break;
      case 'debug-ekspor': { const j = $<HTMLTextAreaElement>('[data-pk-json]'); if (j) { j.value = JSON.stringify(exportObj(), null, 2); j.select(); } statusDebug('Konfigurasi ditulis ke textarea. Salin teksnya untuk disimpan.'); break; }
      case 'debug-impor': imporJson(); break;
    }
  }, { signal });
  host.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement; const k = el.dataset?.pkTune; if (!k) return;
    const l = $(`[data-pk-tune-label="${k}"]`); if (l) l.textContent = el.value; labelTotal();
  }, { signal });
  const tombol = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.<HTMLElement>('[data-pk-input]') ?? null;
  host.addEventListener('pointerdown', (e) => {
    const b = tombol(e); if (!b || !sesi || layar !== 'drive' || jeda) return;
    const a = b.dataset.pkInput as Aksi;
    if (touchIds[a] != null) return;
    touchIds[a] = e.pointerId; sesi.input[a] = true; b.classList.add('is-down');
    try { b.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
    e.preventDefault();
  }, { signal });
  for (const tipe of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    host.addEventListener(tipe, (e) => {
      const b = tombol(e); if (!b || !sesi) return;
      const a = b.dataset.pkInput as Aksi;
      if (touchIds[a] !== (e as PointerEvent).pointerId) return;
      sesi.input[a] = false; touchIds[a] = null; b.classList.remove('is-down');
    }, { signal });
  }
  on(window, 'keydown', (e) => {
    if (router.current().route !== 'piksel') return;
    if (e.code === 'F2') { if (MODE_LENGKAP) { e.preventDefault(); toggleDebug(); } return; }
    if (e.code === 'Escape') { toggleDebug(false); return; }
    const tg = e.target as HTMLElement | null;
    if (tg && /^(INPUT|TEXTAREA)$/.test(tg.tagName)) return;
    if (layar !== 'drive' || !sesi) return;
    if (e.code === 'KeyP' && !adu) { e.preventDefault(); toggleJeda(); return; }
    if (e.code === 'KeyR') { e.preventDefault(); sesi.reset(true); return; }
    const a = KEYMAP[e.code];
    if (a && !jeda) { e.preventDefault(); sesi.input[a] = true; }
  });
  on(window, 'keyup', (e) => { const a = KEYMAP[e.code]; if (a && sesi) sesi.input[a] = false; });
  on(window, 'blur', clearInputs);
  on(window, 'resize', () => fitCanvas());
  document.addEventListener('visibilitychange', () => {
    if (layar !== 'drive' || !sesi) return;
    if (document.hidden) { clearInputs(); if (!jeda && !adu) toggleJeda(); } else prevT = 0;
  }, { signal });

  host.innerHTML = shell(homeHtml());
  if (lobbyOpts) lobbyBind(host, lobbyOpts, () => !c.dead);
}
