/** Satu balapan APEX 3D: pasang lapisan layar penuh, jalankan loop, dan bersihkan semuanya lewat destroy(). */
import './apex.css';
import { AudioSys } from './audio';
import { updateCamera } from './camera';
import { RACE_HTML } from './dom';
import { updateEnvironment } from './environment';
import { gabungObjekDiam, materialSederhana } from './hemat';
import { formatTime, getSortedCars, showToast, syncWeatherHUD, updateHUD } from './hud';
import { bindControls, releaseKeys, syncSound } from './input';
import { applyRealism } from './realism';
import { resolveCarCollisions, spawnCars, updateCar } from './physics';
import { kemas, labelNama, PANJANG, terapkan } from './remote';
import { disposeRenderer, initRenderer, jadiRingan, renderFrame, resize, tingkatGrafik } from './renderer';
import { LAJU, resetState, S } from './state';
import { buildTrack } from './world/build';

export type Diff = 'easy' | 'pro' | 'ace';
export type Weather = 'cerah' | 'hujan';
export interface RaceResult {
  ms: number; finished: boolean; hits: number; lap: number; bestLapMs: number | null; topKmh: number;
  position: number; standings: { name: string; color: string; isPlayer: boolean; status: string }[];
}
/** Data dari HP lawan. `b` (bot) hanya dikirim host; `umur*` dalam detik sejak diterima. */
export interface Jauh { c?: number[]; umurC: number; b?: number[]; umurB: number; hasil?: { selesai: boolean; ms: number } }
export interface DuelLink {
  host: boolean; lawan: string;
  kirim(isi: () => { c: number[]; b?: number[] }, lap: number, ms: number): void;
  baca(): Jauh;
  teks(): string;
}
export interface RaceOpts {
  trackIndex: number; diff: Diff; laps: number; weather: Weather;
  /** Duel: lawan menggantikan 1 bot, tanpa jeda, waktu mengikuti jam dinding. */
  duel?: DuelLink;
  autoGas: boolean | null; muted: boolean;
  onAutoGas(v: boolean): void; onMute(v: boolean): void;
  onTick(ms: number, lap: number): void;
  onFinish(): void; onQuit(): void; onRestart(): void;
}
export interface Race { go(): void; result(finished: boolean): RaceResult; destroy(): void }

const STEP = 1 / 30;
/** Diingat selama halaman terbuka (tanpa penyimpanan): bila pernah tersendat, balapan berikutnya hemat. */
let pernahLambat = false;

export function createRace(o: RaceOpts): Race {
  const root = document.createElement('div');
  root.className = 'apx';
  root.setAttribute('data-apx-root', '');
  root.innerHTML = RACE_HTML;
  // Di luar <body> supaya zoom desktop (html.fit body) tidak menggeser kanvas dan sentuhan.
  document.documentElement.appendChild(root);
  const q = <E extends Element = HTMLElement>(sel: string): E => root.querySelector<E>(sel)!;
  const id = (x: string): HTMLElement => q('#' + x);
  const ac = new AbortController();
  const coarse = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  // ringan: tanpa pantulan, bayangan, bloom. hemat: juga tanpa pasca-proses, material sederhana.
  const tingkat = tingkatGrafik(pernahLambat);
  const lite = tingkat !== 'penuh', hemat = tingkat === 'hemat';
  if (lite) root.classList.add('lite');

  resetState({
    root, selectedDiff: o.diff, selectedLaps: o.laps, camMode: 0, rearViewActive: false,
    isTouchDevice: coarse, lite, hemat, renderScale: 1, autoGas: o.autoGas ?? (coarse || window.innerWidth <= 900),
    gamePhase: 'countdown', countdownTimer: 3, raceTime: 0, toastTimer: 0, globalTime: 0,
    keys: { up: false, down: false, left: false, right: false, boost: false },
    cars: [], gantryLights: [], crowdMeshes: [], crewMeshes: [], sweeperObjs: [], coneObjs: [], boostPadObjs: [], themeAnimObjs: [],
    currentWeather: o.weather, camShake: 0, contactAOTexCache: null, headlightBeamTexCache: null,
    miniCanvas: id('minimapCanvas'), mctx: (id('minimapCanvas') as HTMLCanvasElement).getContext('2d'),
    speedLinesOverlay: id('speedLinesOverlay'), hud: id('hud'), wrongWayPill: id('wrongWayPill'), toastPill: id('toastPill'),
    hudPos: id('hudPos'), hudLap: id('hudLap'), hudTime: id('hudTime'), hudSpeed: id('hudSpeed'), speedArc: id('speedArc'),
    hudGear: id('hudGear'), boostFill: id('boostFill'), driftState: id('driftState')
  });
  S.miniCanvas.width = 280; S.miniCanvas.height = 192;
  // Tanpa WebGL lapisan harus dilepas lagi supaya lobi tidak tertutup.
  try { initRenderer(q<HTMLCanvasElement>('[data-apx-canvas]')); }
  catch (e) { root.remove(); throw e; }

  let raf = 0, last = 0, goAt = 0, top = 0, dead = false;
  let finishTimer: ReturnType<typeof setTimeout> | null = null;
  const fit = (): void => { if (root.clientWidth && root.clientHeight) resize(root.clientWidth, root.clientHeight); };

  buildTrack(o.trackIndex);
  spawnCars();
  // Duel: urutan = saya, 4 bot (milik host), lawan. Keduanya start sejajar di baris yang sama.
  let lawan: any = null, bots: any[] = [];
  if (o.duel) {
    const [saya, ...lain] = S.cars;
    lawan = lain.splice(2, 1)[0]; bots = lain;
    lawan.palette = { ...lawan.palette, name: o.duel.lawan }; lawan.name = o.duel.lawan; lawan.remote = true;
    const s = S.trackData.samples[saya.sampleIdx], sisi = o.duel.host ? 5.4 : -5.4;
    for (const [c, lat] of [[saya, sisi], [lawan, -sisi]] as const) {
      c.x = s.x + s.nx * lat; c.z = s.z + s.nz * lat; c.angle = s.angle;
      c.sampleIdx = c.prevIdx = saya.sampleIdx; c.totalProg = saya.totalProg;
      c.visual.group.position.set(c.x, 0.08, c.z); c.visual.group.rotation.y = c.angle;
    }
    S.cars = [saya, ...bots, lawan];
  }
  gabungObjekDiam(hemat);
  if (hemat) materialSederhana();
  else applyRealism({ scene: S.scene, cars: S.cars, extraCasters: !lite, detail: !lite });
  if (o.duel) {
    labelNama(lawan, o.duel.lawan);
    q('[data-apx-lawan]').hidden = false;
    q('[data-apx="quit"].hud-quit').hidden = false;
    id('pauseBtn').hidden = true;
  }
  AudioSys.muted = o.muted;
  AudioSys.init(); AudioSys.resume();
  syncWeatherHUD();
  const p0 = S.cars[0];
  const sinA = Math.sin(p0.angle), cosA = Math.cos(p0.angle);
  S.camPos.set(p0.x - sinA * 14, 6.2, p0.z - cosA * 14);
  S.camLook.set(p0.x + sinA * 14, 2.0, p0.z + cosA * 14);
  S.camera.position.copy(S.camPos);
  S.camera.lookAt(S.camLook);
  fit();

  const togglePause = (): void => {
    if (o.duel) return;
    const box = q('[data-apx-pause]');
    if (S.gamePhase === 'racing') { S.gamePhase = 'paused'; box.hidden = false; q('[data-apx-meter]').textContent = meter(); releaseKeys(); AudioSys.update(0, 0, false, false); q('[data-apx="resume"]').focus(); }
    else if (S.gamePhase === 'paused') { S.gamePhase = 'racing'; box.hidden = true; }
  };
  const toggleMute = (): void => { AudioSys.init(); AudioSys.muted = !AudioSys.muted; o.onMute(AudioSys.muted); };
  S.onFinish = (): void => {
    S.gamePhase = 'finished';
    releaseKeys();
    finishTimer = setTimeout(() => { if (!dead) o.onFinish(); }, 650);
  };

  bindControls(ac.signal, { togglePause, toggleMute, onAutoGas: o.onAutoGas });
  syncSound();
  id('pauseBtn').addEventListener('click', togglePause, { signal: ac.signal });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-apx]'); if (!b) return;
    if (b.dataset.apx === 'resume') togglePause();
    if (b.dataset.apx === 'restart') o.onRestart();
    if (b.dataset.apx === 'quit') o.onQuit();
  }, { signal: ac.signal });
  window.addEventListener('resize', fit, { signal: ac.signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { releaseKeys(); if (S.gamePhase === 'racing') togglePause(); } else last = 0;
  }, { signal: ac.signal });

  /** Satu langkah dunia dan fisika. */
  function step(dt: number): void {
    const phase = S.gamePhase;
    if (phase === 'paused') return;
    updateEnvironment(dt);
    if (phase === 'countdown') { S.countdownTimer = Math.max(0, S.countdownTimer - dt / LAJU); return; }
    if (!o.duel && (phase === 'racing' || S.cars.some((c: { finished: boolean }) => !c.finished))) S.raceTime += dt * 1000;
    for (const c of S.cars) if (!c.remote) updateCar(c, dt, false);
    resolveCarCollisions();
  }
  /** Gerakkan lawan (dan, di HP tamu, bot) memakai data terakhir. */
  function sinkron(link: DuelLink, dt: number): void {
    const j = link.baca();
    // Lawan sudah finis/menyerah: mobilnya disingkirkan dari lintasan.
    if (j.hasil) {
      lawan.hidden = true; lawan.visual.group.visible = false;
      if (j.hasil.selesai) { lawan.finished = true; lawan.finishTimeMs = j.hasil.ms; }
    } else if (j.c?.length === PANJANG) terapkan(lawan, j.c, j.umurC, dt);
    if (link.host) return;
    // Data host basi (host sudah selesai atau HP-nya di latar belakang): bot dijalankan di HP ini.
    const segar = j.b?.length === PANJANG * bots.length && j.umurB < 2.5;
    bots.forEach((c, i) => { c.remote = segar; if (segar) terapkan(c, j.b!.slice(i * PANJANG, (i + 1) * PANJANG), j.umurB, dt); });
  }
  let slow = 0, frames = 0, batas30 = false;
  // Pengukur kelancaran (tampil di layar Jeda): 180 frame balapan terakhir.
  const jeda: number[] = [], kerja: number[] = [];
  const meter = (): string => {
    if (!jeda.length) return '';
    const rata = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
    const gl = S.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'tidak diketahui';
    return `${Math.round(1000 / rata(jeda))} fps · terlama ${Math.round(Math.max(...jeda))} ms · proses ${rata(kerja).toFixed(1)} ms · ${hemat ? 'mode hemat' : S.lite ? 'mode ringan' : 'mode penuh'} ${Math.round(S.renderScale * 100)}% · ${gpu}`;
  };
  function frame(ts: number): void {
    if (dead) return;
    if (!last) last = ts;
    // Perangkat yang tidak sanggup 60: kunci di 30 supaya jeda antar frame rata (tidak tersendat-sendat).
    if (batas30 && ts - last < 30) { raf = requestAnimationFrame(frame); return; }
    // Masih berat: matikan efek dulu, lalu turunkan resolusi gambar 3D bertahap (HUD tetap tajam).
    if (S.gamePhase === 'racing' && !batas30) {
      slow += Math.min(100, ts - last); frames++;
      if (frames === 45) {
        const rata = slow / frames;
        if (!S.lite && rata > 28) { jadiRingan(); root.classList.add('lite'); fit(); }
        else if (rata > 22) {
          pernahLambat = true;
          if (S.renderScale > 0.56) { S.renderScale -= 0.15; fit(); }
          else batas30 = true;
        }
        slow = frames = 0;
      }
    }
    // Potong jadi langkah kecil agar perangkat lambat tidak membuat waktu melambat.
    let rest = Math.min(0.2, (ts - last) / 1000);
    last = ts;
    const dt = rest;
    const mulaiKerja = performance.now(), selang = dt * 1000;
    if (o.duel && S.gamePhase === 'racing') S.raceTime = performance.now() - goAt;
    rest *= LAJU;
    while (rest > 0.0005) { const s = Math.min(STEP, rest); step(s); rest -= s; }
    const player = S.cars[0];
    if (o.duel && S.gamePhase === 'racing') sinkron(o.duel, dt);
    if (S.gamePhase !== 'paused') updateCamera(dt);
    updateHUD(dt);
    const racing = S.gamePhase === 'racing';
    if (racing) {
      top = Math.max(top, Math.round(player.speed * 3.1));
      o.onTick(S.raceTime, player.lap);
      o.duel?.kirim(() => ({ c: kemas(player), ...(o.duel!.host ? { b: bots.flatMap(kemas) } : {}) }), player.lap, S.raceTime);
    }
    if (o.duel) { const el = q('[data-apx-lawan-val]'), t = o.duel.teks(); if (el.textContent !== t) el.textContent = t; }
    AudioSys.update(racing ? player.speed / 82 : 0.15, racing && player.drifting ? 0.45 : 0, racing && player.boosting, racing || S.gamePhase === 'countdown');
    renderFrame();
    if (racing) {
      jeda.push(selang); kerja.push(performance.now() - mulaiKerja);
      if (jeda.length > 180) { jeda.shift(); kerja.shift(); }
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    go() {
      if (dead || S.gamePhase !== 'countdown') return;
      S.gamePhase = 'racing'; S.countdownTimer = 0; goAt = performance.now();
      showToast(o.weather === 'hujan' ? 'CUACA: HUJAN (JALAN LICIN)' : 'CUACA: CERAH', 2.8);
    },
    result(finished) {
      const p = S.cars[0];
      const sorted = getSortedCars();
      return {
        ms: Math.round(finished ? p.finishTimeMs ?? S.raceTime : S.raceTime), finished, hits: p.hits || 0, lap: p.lap, bestLapMs: p.bestLapMs, topKmh: top,
        position: sorted.findIndex((c: { isPlayer: boolean }) => c.isPlayer) + 1,
        standings: sorted.map((c: { name: string; palette: { css: string }; isPlayer: boolean; finished: boolean; finishTimeMs: number; lap: number }) => ({
          name: c.name, color: c.palette.css, isPlayer: c.isPlayer,
          status: c.finished ? formatTime(c.finishTimeMs) : `Lap ${Math.min(c.lap, o.laps)}/${o.laps}`
        }))
      };
    },
    destroy() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf);
      if (finishTimer) clearTimeout(finishTimer);
      ac.abort();
      AudioSys.close();
      disposeRenderer();
      root.remove();
      resetState({});
    }
  };
}
