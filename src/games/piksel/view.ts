import { gloomWatch, type Gloom } from '../../core/gloom';
import { fetchBoard, fetchDuelWins } from '../../core/cloud';
import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { toast } from '../../core/ui';
import { endScreen } from '../../core/endscreen';
import { qoCountdown, type QoModal } from '../quiz/qo';
import { esc } from '../../core/util';
import { PikselDuel } from './duel';
import type { LbOpts } from '../../core/leaderboard';
import { lobbyBind, lobbyHtml, type LobbyOpts } from '../../core/lobby';
import type { BoardRow } from '../../engine/rank';
import { TRACKS, trackId, trackIndex } from './apex/tracks';
import { trackSvg } from './apex/preview';
import { createRace, type Diff, type Race, type RaceResult } from './apex/race';
import { LAP_PILIHAN, LAP_TOTAL } from './rules';

/* Piksel Prix: lobi + alur balapan. Permainan 3D-nya ada di folder apex/. */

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

const DIFF: [Diff, string][] = [['easy', 'Santai'], ['pro', 'Pro'], ['ace', 'Ace']];
const WAKTU: Record<string, string> = { PAGI: 'Pagi', SIANG: 'Siang', SORE: 'Sore', MALAM: 'Malam' };

interface Prefs { trackId: string; diff: Diff; laps: number; autoGas: boolean | null; rekor: Record<string, number>; stats: Record<string, number> }
export function pikselPrefs(): Prefs {
  const r = store.piksel();
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  return {
    trackId: typeof r.trackId === 'string' && trackIndex(r.trackId) >= 0 ? r.trackId : trackId(TRACKS[0]),
    diff: DIFF.some(([d]) => d === r.diff) ? (r.diff as Diff) : 'pro',
    laps: LAP_PILIHAN.includes(r.laps as number) ? (r.laps as number) : LAP_TOTAL,
    autoGas: typeof r.autoGas === 'boolean' ? r.autoGas : null,
    rekor: isObj(r.rekor) ? (r.rekor as Record<string, number>) : {}, stats: isObj(r.stats) ? (r.stats as Record<string, number>) : {}
  };
}
const putPrefs = (patch: Record<string, unknown>): void => store.setPiksel(patch);
const detik = (ms: number): string => (Math.max(0, Number(ms) || 0) / 1000).toFixed(2) + ' s';

function mount(c: Ctl): void {
  const signal = c.ac.signal;
  const host = c.host;
  let race: Race | null = null;
  let cdCancel: (() => void) | null = null, endModal: QoModal | null = null;
  let duel: PikselDuel | null = null;
  let adu = false; // balapan yang sedang berjalan adalah duel
  let gl: Gloom | null = null;

  const $ = <E extends Element = HTMLElement>(sel: string): E | null => host.querySelector<E>(sel);

  const stopRace = (): void => {
    cdCancel?.(); cdCancel = null;
    endModal?.close(); endModal = null;
    gl?.stop(); gl = null;
    race?.destroy(); race = null;
  };
  c.cleanups.add(stopRace);

  const guard = (aktif: boolean): void => {
    if (aktif) router.setGuard({ title: 'Keluar dari Piksel Prix?', body: 'Balapan ini akan dihentikan. Pilihan sirkuit tetap tersimpan.', confirmLabel: 'Keluar', onAbort: () => { duel?.destroy(); duel = null; stopRace(); } });
    else router.clearGuard();
  };

  /* ---------- HTML ---------- */
  const shell = (inner: string): string => `<div class="game-shell pk-shell" data-game="piksel">
    <header class="game-bar"><button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button><h1><span aria-hidden="true">🏎️</span> Piksel Prix</h1></header>
    <div class="pk-content" data-pk-content>${inner}</div></div>`;
  let lobbyOpts: LobbyOpts | null = null;
  const paint = (inner: string): void => {
    const box = $('[data-pk-content]'); if (box) box.innerHTML = inner;
    if (host.querySelector('[data-lobby-root]')) host.querySelector('.lobby-sheet')?.remove();
    if (lobbyOpts && host.querySelector('[data-lobby-root]')) lobbyBind(host, lobbyOpts, () => !c.dead);
  };
  const pilihan = (act: string, nilai: string, label: string, aktif: boolean): string =>
    `<button type="button" class="pk-opt" data-pk="${act}" data-val="${nilai}" aria-pressed="${aktif}">${label}</button>`;
  /** Belum pernah dipilih: ikut perangkat (sama dengan bawaan di balapan). */
  const gasAktif = (v: boolean | null): boolean => v ?? ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 900);
  const gasTombol = (v: boolean | null): string => `<button class="btn btn--ghost" type="button" data-pk="gas" aria-pressed="${gasAktif(v)}">Gas otomatis: ${gasAktif(v) ? 'aktif' : 'mati'}</button>`;
  function soloHtml(): string {
    const p = pikselPrefs();
    const kartu = TRACKS.map((t) => {
      const id = trackId(t), rekor = p.rekor[id];
      return `<button class="pk-track" type="button" data-pk="pilih" data-val="${id}" aria-pressed="${id === p.trackId}">
        <span class="pk-track__peta" style="background:${t.bgPreview}">${trackSvg(t)}</span>
        <span class="pk-track__isi"><span class="pk-track__nama">${esc(t.name)}</span><span class="pk-track__meta">${WAKTU[t.timeOfDay]} · ${esc(t.subtitle)}</span>
        <span class="pk-track__rekor">${rekor ? 'Rekor ' + detik(rekor) : 'Belum ada rekor'}</span></span></button>`;
    }).join('');
    return `<div class="pk-track-list">${kartu}</div>
      <div class="pk-setelan"><fieldset class="pk-opts"><legend>Level bot</legend><div>${DIFF.map(([d, l]) => pilihan('diff', d, l, d === p.diff)).join('')}</div></fieldset>
      <fieldset class="pk-opts"><legend>Jumlah lap</legend><div>${LAP_PILIHAN.map((n) => pilihan('laps', String(n), String(n), n === p.laps)).join('')}</div></fieldset>
      <p class="tiny muted">Hanya balapan ${LAP_TOTAL} lap yang masuk papan skor.</p>
      <div class="row pk-hero__actions"><button class="btn btn--primary btn--lg" type="button" data-pk="drive">Mulai</button></div></div>`;
  }
  function homeHtml(): string {
    const lb: LbOpts = {
      title: 'Pembalap tercepat', hint: 'Waktu tercepat per sirkuit.',
      tabs: TRACKS.map((t) => ({ key: trackId(t), label: t.name, fetch: () => fetchBoard('piksel:' + trackId(t)) })),
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchDuelWins('piksel') },
      value: (r) => detik(r.timeMs ?? 0), sub: (r) => (r.mistakes ? `${r.mistakes} tabrakan` : 'tanpa tabrakan')
    };
    const rules = { title: '📋 Aturan Balapan', goal: 'Finish First — fastest lap wins!', html: `<ul><li>Balapan 3D melawan 5 bot. Selesaikan lap secepat mungkin; lintasan licin saat hujan (cuaca acak).</li><li>Peringkat dihitung dari waktu tercepat per sirkuit, hanya balapan ${LAP_TOTAL} lap. Makin singkat makin bagus.</li><li>Menabrak pagar atau palang memperlambat mobil dan tercatat sebagai tabrakan.</li></ul>` };
    const help = { title: 'Cara Bermain', html: `<ol><li>Tekan Main Solo, pilih sirkuit, level bot, dan jumlah lap, lalu Mulai.</li><li>Keyboard: W/↑ gas, S/↓ rem, A/D belok, Spasi/Shift turbo, C kamera, B spion, R reset, P jeda, M suara.</li><li>Layar sentuh: belok di kiri, Turbo/Rem/Gas di kanan.</li><li>Lewati boost pad untuk turbo; hindari oli, palang, dan kerucut.</li></ol>` };
    lobbyOpts = {
      duelCreate: () => ({ title: 'Pilih Sirkuit', list: true, html: TRACKS.map((t) => `<button type="button" class="count-option-button" data-pk="duel-buat" data-track="${trackId(t)}"><span class="count-option-text"><strong>${esc(t.name)}</strong><small>${LAP_TOTAL} lap</small></span></button>`).join('') }),
      duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode 5 karakter dari lawan.', html: `<label class="su-formlabel" for="pkKode">Kode room<input id="pkKode" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="AB12C"></label><button class="btn btn--primary" type="button" data-pk="duel-gabung">Gabung</button>` }),
      gameId: 'piksel', title: 'Piksel Prix', desc: `Selesaikan ${LAP_TOTAL} lap secepat mungkin.`, lb, rules, help,
      solo: () => ({ title: 'Pilih Sirkuit', html: soloHtml() }),
      settings: () => ({ title: 'Setting', html: gasTombol(pikselPrefs().autoGas) })
    };
    return lobbyHtml(lobbyOpts);
  }

  /* ---------- alur ---------- */
  function startRace(id?: string, startAt?: number): void {
    adu = startAt !== undefined;
    stopRace();
    const p = pikselPrefs();
    const track = id && trackIndex(id) >= 0 ? id : p.trackId;
    const laps = adu ? LAP_TOTAL : p.laps;
    paint('');
    if (!adu && laps === LAP_TOTAL) gl = gloomWatch(() => fetchBoard('piksel:' + track), (r) => r.timeMs ?? 0, true);
    try {
      const r: Race = createRace({
        trackIndex: trackIndex(track), diff: p.diff, laps, duel: adu,
        // Duel: cuaca diturunkan dari waktu mulai yang sama di kedua HP.
        weather: (adu ? Math.floor(startAt! / 1000) % 2 === 0 : Math.random() < 0.5) ? 'hujan' : 'cerah',
        autoGas: p.autoGas, muted: !store.settings().sound,
        onAutoGas: (v) => putPrefs({ autoGas: v }),
        onMute: (v) => store.setSetting('sound', !v),
        onTick: (ms, lap) => { gl?.check(ms); if (adu) duel?.progress(lap, ms); },
        opponentText: () => duel?.lawanText() ?? '—',
        onFinish: () => selesai(track, laps, true),
        onQuit: () => selesai(track, laps, false),
        onRestart: () => startRace(track)
      });
      race = r;
    } catch {
      stopRace(); gotoHome();
      toast({ type: 'error', title: '3D tidak bisa dimuat', msg: 'Perangkat atau browser ini tidak mendukung WebGL.' });
      return;
    }
    guard(true);
    const ses = race, cd = qoCountdown({ bening: true, ...(adu ? { startAt } : {}) }); cdCancel = cd.cancel;
    void cd.done.then((ok) => {
      if (cdCancel === cd.cancel) cdCancel = null;
      if (ok && !c.dead && race === ses) ses.go();
    });
  }
  function selesai(track: string, laps: number, tuntas: boolean): void {
    if (!race) return;
    const h = race.result(tuntas), duelNow = adu;
    stopRace();
    if (duelNow) { duel?.finish({ ms: h.ms, tabrakan: h.hits, selesai: tuntas }); return; }
    const p = pikselPrefs(), sah = tuntas && laps === LAP_TOTAL;
    let baru = false;
    if (sah && (!p.rekor[track] || h.ms < p.rekor[track])) { putPrefs({ rekor: { ...p.rekor, [track]: h.ms } }); baru = true; }
    putPrefs({ stats: { ...p.stats, balapan: (p.stats.balapan || 0) + 1 } });
    const nama = TRACKS[trackIndex(track)].name;
    store.recordActivity({ game: 'piksel', label: 'Balapan ' + nama, value: detik(h.ms) + (tuntas ? '' : ' · tidak selesai') });
    guard(false);
    tampilAkhir(track, laps, h, sah, baru);
    if (baru) toast({ type: 'success', title: 'Rekor baru', msg: nama + ' · ' + detik(h.ms) });
  }
  function klasemen(h: RaceResult): string {
    return `<ol class="pk-standings">${h.standings.map((s) => `<li class="${s.isPlayer ? 'is-me' : ''}"><i style="background:${s.color}"></i><span>${esc(s.name)}</span><b>${esc(s.status)}</b></li>`).join('')}</ol>`;
  }
  function tampilAkhir(track: string, laps: number, h: RaceResult, sah: boolean, baru: boolean): void {
    const key = 'piksel:' + track, nama = TRACKS[trackIndex(track)].name, rec = pikselPrefs().rekor[track];
    const cand: BoardRow = { name: store.profile().name, avatar: store.profile().avatar, timeMs: h.ms, mistakes: h.hits, score: 0 };
    void endScreen({
      title: h.finished ? (h.position === 1 ? '🏆 Juara 1!' : `🏁 Posisi ${h.position}`) : '⏹️ Balapan dihentikan',
      stats: [['⏱️', 'Waktu', detik(h.ms)], ['🏁', 'Lap', `${Math.min(laps, h.lap)}/${laps}`], ['💥', 'Tabrakan', String(h.hits)], ['🚀', 'Kecepatan maks', `${h.topKmh} km/h`]],
      extra: `<p class="muted">${esc(nama)}${h.bestLapMs ? ` · Lap terbaik ${detik(h.bestLapMs)}` : ''}${rec ? ` · Rekor pribadi ${detik(rec)}` : ''}</p>${klasemen(h)}${baru ? '<p class="pk-info pk-new" role="status">Rekor baru untuk sirkuit ini!</p>' : ''}${laps === LAP_TOTAL ? '' : `<p class="pk-warning" role="status">Balapan ${laps} lap tidak masuk papan skor.</p>`}`,
      boardKey: key, cand, unit: 'ms', insight: sah, won: h.finished ? h.position === 1 : false, alive: () => !c.dead,
      save: sah ? (name, avatar) => store.addScore(key, { ...cand, name, avatar }).saved : undefined,
      again: () => startRace(track), home: gotoHome
    }).then((m) => { endModal = m; if (m) c.cleanups.add(() => m.close()); });
  }
  function duelBaru(): PikselDuel {
    duel?.destroy();
    return (duel = new PikselDuel({
      host, addCleanup: (f) => c.cleanups.add(f),
      race: (track, startAt) => startRace(track, startAt),
      stop: () => { stopRace(); guard(false); },
      home: () => { duel = null; gotoHome(); }
    }));
  }
  async function masukDuel(run: (d: PikselDuel) => Promise<boolean>): Promise<void> {
    host.querySelector<HTMLElement>('.lobby-sheet [data-lobby-close]')?.click();
    if (await run(duelBaru())) guard(true);
  }
  function gotoHome(): void { adu = false; stopRace(); guard(false); paint(homeHtml()); }

  /* ---------- event ---------- */
  host.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    const el = t.closest<HTMLElement>('[data-pk]'); if (!el) return;
    const val = el.dataset.val || '';
    const tandai = (): void => el.parentElement?.querySelectorAll('[data-pk]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    switch (el.dataset.pk) {
      case 'drive': startRace(); break;
      case 'gas': { const g = !gasAktif(pikselPrefs().autoGas); putPrefs({ autoGas: g }); el.setAttribute('aria-pressed', String(g)); el.textContent = 'Gas otomatis: ' + (g ? 'aktif' : 'mati'); break; }
      case 'duel-buat': void masukDuel((d) => d.create(el.dataset.track || '')); break;
      case 'duel-gabung': { const kode = $<HTMLInputElement>('#pkKode')?.value ?? ''; void masukDuel((d) => d.join(kode)); break; }
      case 'pilih': if (trackIndex(val) >= 0) { putPrefs({ trackId: val }); tandai(); } break;
      case 'diff': putPrefs({ diff: val }); tandai(); break;
      case 'laps': putPrefs({ laps: Number(val) }); tandai(); break;
    }
  }, { signal });

  host.innerHTML = shell(homeHtml());
  if (lobbyOpts) lobbyBind(host, lobbyOpts, () => !c.dead);
}
