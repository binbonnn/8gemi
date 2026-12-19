import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { enabled as cloudEnabled, fetchDuelWins } from '../../core/cloud';
import { toast } from '../../core/ui';
import { copyText, esc, uid } from '../../core/util';
import type { BoardRow } from '../../engine/rank';
import * as K from './core';
import { TYPES, TYPE_NAMES, type TrialResult, type TType } from './trial';
import { DAILY_TRIALS, MARATHON_MS, UJI_TRIALS, calibrationOffset, dailyKey, dailyType, marathonDelay, marathonType, nextCombo, summarizeUji } from './solo';
import { arenaShell, fmtInt, fmtMs, haptic, num, prefs, putPrefs, shell } from './layout';
import { runTrial } from './arena';
import { duelHome, type DuelHost } from './duel';
import type { LbOpts } from '../../core/leaderboard';
import { exitGame, lobbyBind, lobbyHtml, type LobbyOpts } from '../../core/lobby';

/* Reaksi: solo (Uji, Maraton, Harian), kalibrasi, statistik. Arena di arena.ts, duel online di duel.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean; cancelTrial: (() => void) | null }
const makeCtl = (host: HTMLElement): Ctl => ({ host, ac: new AbortController(), cleanups: new Set(), dead: false, cancelTrial: null });

/* ===================== Rute ===================== */
export function refleksRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Reaksi',
    render(host, params) { if (ctl && !ctl.dead) dispose(ctl); ctl = makeCtl(host); mount(ctl, params?.code); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; }
  };
}
function dispose(c: Ctl): void { c.dead = true; stopAll(c); c.ac.abort(); router.clearGuard(); }
function stopAll(c: Ctl): void {
  c.cancelTrial?.(); c.cancelTrial = null;
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear();
}
const content = (c: Ctl): HTMLElement => c.host.querySelector<HTMLElement>('[data-rf-content]')!;
function paint(c: Ctl, html: string): void { content(c).innerHTML = html; }
const foot = (c: Ctl) => (m: string): void => { const f = c.host.querySelector<HTMLElement>('[data-rf-foot]'); if (f) f.textContent = m; };
function later(c: Ctl, ms: number, fn: () => void): void {
  const h = setTimeout(() => { c.cleanups.delete(cancel); if (!c.dead) fn(); }, ms);
  const cancel = () => clearTimeout(h);
  c.cleanups.add(cancel);
}
function guard(on: boolean, c: Ctl): void {
  if (on) router.setGuard({ title: 'Hentikan sesi?', body: 'Sesi yang sedang berjalan tidak disimpan.', confirmLabel: 'Hentikan', onAbort: () => stopAll(c) });
  else router.clearGuard();
}

interface Solo {
  mode: 'uji' | 'maraton' | 'harian' | 'reaksi' | null; total: number; type: TType; seed: string; trials: TrialResult[]; index: number; score: number; combo: number; round: number;
  deadline: number; day: string; daySeed: number; next: (() => void) | null; share: string; debug: TrialResult['debug'] | null; saveNote: string;
}
const fresh = (): Solo => ({ mode: null, total: 0, type: 'T1', seed: '', trials: [], index: 0, score: 0, combo: 1, round: 0, deadline: 0, day: '', daySeed: 0, next: null, share: '', debug: null, saveNote: '' });

function mount(c: Ctl, code?: string): void {
  let st = fresh();
  c.host.innerHTML = shell('');
  const signal = c.ac.signal;

  const home = () => { stopAll(c); guard(false, c); st = fresh(); renderHome(); };
  const sfx = (r: TrialResult) => (r.falseStart || r.missed ? audio.wrong() : audio.correct());

  /* ---------- Lobi (seragam semua game) ---------- */
  const nBtn = (act: string, n: number): string => `<button class="rf-mode" type="button" ${act}="${n}"><span class="rf-mode__glyph" aria-hidden="true">${n}</span><span class="rf-mode__body"><strong>${n} soal</strong><small>${n === 8 ? 'Cepat, dua putaran penuh.' : n === 16 ? 'Sedang, empat putaran penuh.' : 'Panjang, enam putaran penuh.'}</small></span></button>`;
  function renderHome(): void {
    const lb: LbOpts = {
      title: 'Reaksi tercepat', hint: 'Rata-rata waktu refleks terkecil per jumlah soal. Papan duel menghitung kemenangan.', globalOn: cloudEnabled(),
      tabs: [8, 16, 24].map((n) => ({ key: 'refleks:n:' + n, label: n + ' Soal', local: () => store.board('refleks:n:' + n) })),
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchDuelWins('refleks'), local: () => store.duelWins('refleks').map((w) => ({ id: w.id, name: w.name, avatar: w.avatar, score: w.wins })) },
      value: (r) => fmtMs(r.timeMs ?? 0), sub: (r) => (r.correct != null ? `${r.correct} soal` : '')
    };
    const o: LobbyOpts = {
      title: 'Reaksi', desc: 'Empat tantangan refleks bergantian: Sinyal, Bidik, Pilih, dan Kotak. Semakin kecil rata-rata waktumu, semakin tinggi peringkatmu.',
      note: store.isRegistered() ? undefined : 'Mode tamu: skor tidak masuk papan. Duel memerlukan profil.', lb,
      rules: { title: 'Aturan permainan', html: `<ul><li>Soal berjalan otomatis: Sinyal, Bidik, Pilih, Kotak, lalu kembali ke Sinyal sampai semua soal selesai.</li><li>Skor = rata-rata waktu refleks seluruh soal (total waktu dibagi jumlah soal). False start dan tidak menekan mendapat penalti waktu.</li><li>Peringkat solo hanya membandingkan jumlah soal yang sama.</li><li>Duel 1v1: lawan memainkan soal yang sama; pemain yang lebih cepat memenangkan soal itu. Pemenang duel mendapat 1 poin di papan DUEL.</li></ul>` },
      help: { title: 'Cara bermain', html: `<ol><li>Tekan Main Solo, pilih 8, 16, atau 24 soal.</li><li>Setiap soal menampilkan jenisnya, misalnya REFLEKS SINYAL. Ikuti petunjuk di layar dan tekan secepat mungkin.</li><li>Jangan menekan sebelum waktunya (false start).</li><li>Duel 1v1: Buat Room lalu bagikan kode, atau Gabung Room dengan kode lawan.</li></ol>` },
      solo: () => ({ title: 'Main Solo', hint: 'Pilih jumlah soal.', html: `<div class="rf-modes">${[8, 16, 24].map((n) => nBtn('data-rf-n', n)).join('')}</div>` }),
      duelCreate: () => ({ title: 'Buat Room', hint: 'Pilih jumlah soal. Lawan memainkan soal yang sama.', html: `<div class="rf-modes">${[8, 16, 24].map((n) => nBtn('data-rf-buat', n)).join('')}</div>` }),
      duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode 5 karakter dari lawan.', html: `<div class="rf-join"><label for="rfCodeL">Kode room</label><input id="rfCodeL" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE"><button class="btn btn--primary" type="button" data-rf-join-l>Gabung</button></div>` })
    };
    paint(c, lobbyHtml(o));
    lobbyBind(c.host, o, () => !c.dead);
  }

  /* ---------- Reaksi terpadu: soal bergantian Sinyal, Bidik, Pilih, Kotak ---------- */
  function startReaksi(n: number): void {
    st = { ...fresh(), mode: 'reaksi', total: n };
    guard(true, c);
    paint(c, arenaShell('<span class="rf-wait">Siap</span>', 'rf--reaksi'));
    later(c, 300, nextReaksi);
  }
  function nextReaksi(): void {
    if (st.index >= st.total) return finishReaksi();
    st.round = st.index + 1;
    const type = TYPES[st.index % 4]!;
    paint(c, arenaShell('<span class="rf-wait">Siap</span>', 'rf--reaksi'));
    foot(c)(`REFLEKS ${TYPE_NAMES[type].toUpperCase()} · soal ${st.round} dari ${st.total}`);
    c.cancelTrial = runTrial(c.host.querySelector('[data-rf-arena]')!, { type, round: st.round, seed: `reaksi-${Date.now()}-${st.round}`, offset: prefs().calibration }, foot(c), (res) => {
      c.cancelTrial = null; st.trials.push(res); st.index++; sfx(res); haptic(20);
      showTrialResult(res, `REFLEKS ${TYPE_NAMES[type].toUpperCase()} · soal ${st.index} dari ${st.total}`, st.index >= st.total ? 'Lihat hasil' : 'Soal berikutnya', nextReaksi);
    });
  }
  function finishReaksi(): void {
    const n = st.trials.length, total = st.trials.reduce((a, t) => a + num(t.effective), 0), avg = n ? Math.round((total / n) * 10) / 10 : 0;
    guard(false, c);
    const tersimpan = store.isRegistered();
    if (tersimpan && n === st.total) store.addLocalScore('refleks:n:' + st.total, { timeMs: avg, score: Math.round(avg), correct: n, meta: { label: st.total + ' soal' } });
    store.recordActivity({ game: 'refleks', label: `Reaksi ${st.total} soal`, value: avg + ' ms rata-rata' });
    const rows = st.trials.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(TYPE_NAMES[t.type])}</td><td>${fmtMs(t.effective)}${t.falseStart ? ' · false start' : t.missed ? ' · tidak menekan' : ''}</td></tr>`).join('');
    paint(c, `<section class="panel rf-result"><p class="kicker">Reaksi · ${st.total} soal</p><h2>${fmtMs(avg)} rata-rata</h2>
      <div class="stats"><div class="stat"><span>Total waktu</span><strong>${fmtMs(total)}</strong></div><div class="stat"><span>Rata-rata</span><strong>${fmtMs(avg)}</strong></div></div>
      <div class="rf-table-wrap"><table class="rf-table"><thead><tr><th scope="col">Soal</th><th scope="col">Jenis refleks</th><th scope="col">Waktu</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="tiny muted" data-rf-save>${tersimpan ? 'Hasil masuk papan peringkat profilmu.' : 'Mode tamu: hasil tidak masuk papan.'}</p>
      <div class="rf-actions"><button class="btn btn--primary" type="button" data-rf-again>Ulangi ${st.total} soal</button><button class="btn btn--ghost" type="button" data-rf-home>Kembali ke lobi</button></div></section>`);
  }

  /* ---------- Layar umum ---------- */
  const bars = (vals: number[]): string => {
    const max = Math.max(1, ...vals.map((v) => num(v)));
    return `<div class="rf-bars" role="img" aria-label="Grafik waktu efektif per percobaan: ${vals.map((v) => Math.round(v)).join(', ')} milidetik">${vals.map((v, i) => `<div class="rf-bar"><span style="height:${Math.max(4, Math.round(100 * num(v) / max))}%"></span><small>${i + 1}</small></div>`).join('')}</div>`;
  };
  const debugBox = (): string => {
    const d = st.debug;
    return prefs().debug && d ? `<p class="rf-debug tiny">t0 ${d.t0} · event.timeStamp ${d.eventTs} · selisih ${d.delta} ms · DOMHighResTimeStamp</p>` : '';
  };
  function showTrialResult(res: TrialResult, label: string, btn: string, next: () => void): void {
    const det: string[] = [];
    if (res.falseStart) det.push('False start');
    if (res.missed) det.push('Tidak menekan');
    if (res.penalty) det.push(`Penalti +${res.penalty} ms`);
    if (res.precisionBonus) det.push(`Presisi −${res.precisionBonus} ms`);
    st.debug = res.debug;
    paint(c, `<section class="panel rf-result"><p class="kicker">${esc(label)}</p><h2>${fmtMs(res.effective)}</h2>
      <p>${esc(det.length ? det.join(' · ') : 'Bersih, tanpa penalti')}</p>${debugBox()}
      <button class="btn btn--primary btn--lg" type="button" data-rf-next>${esc(btn)}</button></section>`);
    st.next = next;
    c.host.querySelector<HTMLElement>('[data-rf-next]')?.focus();
  }
  const saveNoteHtml = (): string => `<p class="tiny muted" data-rf-save role="status">${esc(st.saveNote)}</p>`;
  function submit(key: string, entry: BoardRow): void {
    const r = store.addScore(key, entry);
    st.saveNote = store.isRegistered() ? 'Menyimpan ke papan global…' : 'Mode tamu: skor tidak masuk papan global.';
    void r.saved.then((s) => {
      st.saveNote = s.ok ? 'Tersimpan ke papan global.' : s.skipped ? st.saveNote : `Skor lokal tersimpan. Papan global gagal: ${s.reason}`;
      const n = c.host.querySelector('[data-rf-save]'); if (n) n.textContent = st.saveNote;
    });
  }

  /* ---------- Uji Reaksi ---------- */
  function ujiPicker(): void {
    const p = prefs();
    paint(c, `<section class="panel rf-result"><p class="kicker">Uji Reaksi</p><h2>Pilih tantangan</h2>
      <p>Lima percobaan per tantangan. Rekor disimpan terpisah.</p>
      <div class="rf-formats">${TYPES.map((t) => `<button class="rf-format" type="button" data-rf-type="${t}"><strong>${t} · ${esc(TYPE_NAMES[t])}</strong><small>${t === 'T1' && p.bestT1 ? 'Rata-rata terbaik ' + fmtMs(p.bestT1) : 'Mulai 5 percobaan'}</small></button>`).join('')}</div>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }
  function startUji(type: TType): void {
    st = { ...fresh(), mode: 'uji', type, seed: `uji-${type}-${uid('r')}` };
    guard(true, c);
    paint(c, arenaShell('<span class="rf-wait">Siap</span>'));
    foot(c)(`${type} · ${TYPE_NAMES[type]}`);
    later(c, 300, nextUji);
  }
  function nextUji(): void {
    if (st.index >= UJI_TRIALS) return finishUji();
    st.round = st.index + 1;
    paint(c, arenaShell('<span class="rf-wait">Siap</span>'));
    foot(c)(`${st.type} · ${TYPE_NAMES[st.type]}`);
    c.cancelTrial = runTrial(c.host.querySelector('[data-rf-arena]')!, { type: st.type, round: st.round, seed: `${st.seed}-${st.round}`, offset: prefs().calibration }, foot(c), (res) => {
      c.cancelTrial = null; st.trials.push(res); st.index++; sfx(res); haptic(20);
      showTrialResult(res, `Percobaan ${st.index} dari ${UJI_TRIALS}`, st.index >= UJI_TRIALS ? 'Lihat hasil' : 'Percobaan berikutnya', nextUji);
    });
  }
  function finishUji(): void {
    const s = summarizeUji(st.trials);
    if (s.eligible) submit('refleks:solo', { score: s.score, avg: s.avg, consistency: s.consistency, correct: s.samples.length, mode: 'uji-' + st.type });
    else st.saveNote = 'Skor tidak masuk papan: butuh minimal 3 percobaan bersih dengan rata-rata di atas 100 ms.';
    if (st.type === 'T1' && s.avg && (!prefs().bestT1 || s.avg < prefs().bestT1)) putPrefs({ bestT1: s.avg });
    store.recordActivity({ game: 'refleks', label: 'Uji Reaksi ' + st.type, value: Math.round(s.avg) + ' ms rata-rata' });
    guard(false, c);
    paint(c, `<section class="panel rf-result"><p class="kicker">Uji Reaksi · ${esc(st.type)}</p>
      <h2>${esc(K.rankTitle(s.avg || 999))}</h2>
      <div class="stats"><div class="stat"><span>Rata-rata</span><strong>${fmtMs(s.avg)}</strong></div><div class="stat"><span>Terbaik</span><strong>${fmtMs(s.best)}</strong></div>
      <div class="stat"><span>Median</span><strong>${fmtMs(s.median)}</strong></div><div class="stat"><span>Konsistensi</span><strong>${s.consistency.toFixed(1).replace('.', ',')} ms</strong></div></div>
      ${bars(st.trials.map((t) => t.effective))}${debugBox()}${saveNoteHtml()}
      <div class="rf-actions"><button class="btn btn--primary" type="button" data-rf-again>Ulangi ${esc(st.type)}</button><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }

  /* ---------- Maraton ---------- */
  function startMaraton(): void {
    st = { ...fresh(), mode: 'maraton', deadline: performance.now() + MARATHON_MS };
    guard(true, c);
    paint(c, arenaShell('<span class="rf-wait">Maraton</span>', 'rf--maraton'));
    foot(c)('60 detik · kombo naik bila di bawah 400 ms');
    const iv = setInterval(updateHud, 250); c.cleanups.add(() => clearInterval(iv));
    updateHud(); tickMaraton();
  }
  function updateHud(): void {
    const h = c.host.querySelector<HTMLElement>('[data-rf-hud]');
    if (!h || st.mode !== 'maraton') return;
    h.textContent = `Skor ${fmtInt(st.score)} · Kombo ×${st.combo} · Sisa ${Math.max(0, Math.ceil((st.deadline - performance.now()) / 1000))} dtk`;
  }
  function tickMaraton(): void {
    if (st.mode !== 'maraton') return;
    if (performance.now() >= st.deadline) return finishMaraton();
    st.round++;
    c.cancelTrial = runTrial(c.host.querySelector('[data-rf-arena]')!, { type: marathonType(st.round), round: st.round, seed: 'maraton-' + st.round, delay: marathonDelay(st.round), offset: prefs().calibration }, foot(c), (res) => {
      c.cancelTrial = null;
      st.combo = nextCombo(st.combo, res, true);
      st.score += K.scoreTrial(res.effective, st.combo);
      st.trials.push(res); st.debug = res.debug; updateHud(); sfx(res);
      if (performance.now() >= st.deadline) return finishMaraton();
      later(c, 220, tickMaraton);
    });
  }
  function finishMaraton(): void {
    stopAll(c);
    if (st.score > 0) submit('refleks:solo', { score: st.score, avg: 0, consistency: K.consistency(st.trials.map((t) => num(t.ms))), correct: Math.min(100, st.trials.length), mode: 'maraton' });
    else st.saveNote = 'Skor 0 tidak disimpan ke papan.';
    store.recordActivity({ game: 'refleks', label: 'Maraton 60 detik', value: fmtInt(st.score) + ' poin' });
    guard(false, c);
    paint(c, `<section class="panel rf-result"><p class="kicker">Maraton 60 detik</p><h2>${fmtInt(st.score)} poin</h2>
      <p>${st.trials.length} percobaan · kombo akhir ×${st.combo}</p>${bars(st.trials.slice(-12).map((t) => t.effective))}${debugBox()}${saveNoteHtml()}
      <div class="rf-actions"><button class="btn btn--primary" type="button" data-rf-again>Ulangi</button><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }

  /* ---------- Harian ---------- */
  function startHarian(): void {
    const day = dailyKey();
    st = { ...fresh(), mode: 'harian', day, daySeed: K.dailySeed(day) };
    guard(true, c);
    paint(c, arenaShell('<span class="rf-wait">Harian</span>', 'rf--daily'));
    foot(c)(`Seed ${day} · ${DAILY_TRIALS} percobaan campuran`);
    later(c, 300, nextHarian);
  }
  function nextHarian(): void {
    if (st.index >= DAILY_TRIALS) return finishHarian();
    st.round = st.index + 1;
    const type = dailyType(st.daySeed, st.round);
    paint(c, arenaShell('<span class="rf-wait">Siap</span>', 'rf--daily'));
    foot(c)(`Harian · ${st.day} · ${st.round} dari ${DAILY_TRIALS} · ${type}`);
    c.cancelTrial = runTrial(c.host.querySelector('[data-rf-arena]')!, { type, round: st.round, seed: `${st.daySeed}-${st.round}`, offset: prefs().calibration }, foot(c), (res) => {
      c.cancelTrial = null;
      st.combo = nextCombo(st.combo, res, false);
      st.score += K.scoreTrial(res.effective, st.combo);
      st.trials.push(res); st.index++; sfx(res);
      showTrialResult(res, `Harian ${st.index} dari ${DAILY_TRIALS} · ${type}`, st.index >= DAILY_TRIALS ? 'Lihat hasil' : 'Percobaan berikutnya', nextHarian);
    });
  }
  function finishHarian(): void {
    submit('refleks:daily', { score: st.score, avg: 0, consistency: K.consistency(st.trials.map((t) => num(t.ms))), correct: DAILY_TRIALS, mode: 'harian-' + st.day });
    store.markDaily('refleks-' + st.day, st.score);
    store.recordActivity({ game: 'refleks', label: 'Harian Refleks', value: fmtInt(st.score) + ' poin' });
    st.share = `Reaksi harian ${st.day} · ${fmtInt(st.score)} poin · ${st.trials.length} percobaan`;
    guard(false, c);
    paint(c, `<section class="panel rf-result"><p class="kicker">Tantangan harian · ${esc(st.day)}</p><h2>${fmtInt(st.score)} poin</h2>
      <p>Benih WIB yang sama untuk semua pemain hari ini.</p>${bars(st.trials.map((t) => t.effective))}${debugBox()}${saveNoteHtml()}
      <div class="rf-actions"><button class="btn btn--primary" type="button" data-rf-share>Bagikan teks</button><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }

  /* ---------- Kalibrasi ketuk-irama ---------- */
  function calibrate(): void {
    const asyncs: number[] = [];
    const BEATS = 8, PERIOD = 1000;
    guard(true, c);
    paint(c, `<section class="panel rf-result rf-result--calibrate"><p class="kicker" data-rf-cal-n>Kalibrasi · 0 dari ${BEATS}</p>
      <h2>Ketuk tepat saat kilatan muncul</h2>
      <div class="rf-arena rf-arena--wait" data-rf-arena tabindex="-1"><span class="rf-wait">Bersiap…</span></div>
      <p class="tiny muted">Kilatan datang tiap 1 detik. Ketuk bersamaan dengan kilatan, bukan menunggu dulu. Median selisih dipakai sebagai offset (maks 80 ms).</p>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Batal</button></div></section>`);
    const node = c.host.querySelector<HTMLElement>('[data-rf-arena]')!;
    let beat = 0, flashTs = 0, start = 0, raf = 0, over = false, tapped = true;
    const cleanup = () => { over = true; cancelAnimationFrame(raf); node.removeEventListener('pointerdown', onTap); };
    c.cleanups.add(cleanup);
    function onTap(ev: PointerEvent): void {
      if (ev.cancelable) ev.preventDefault();
      if (!flashTs || tapped) return;
      tapped = true;
      asyncs.push(ev.timeStamp - flashTs);
      node.className = 'rf-arena rf-arena--wait';
      node.innerHTML = '<span class="rf-wait">Dicatat</span>';
    }
    node.addEventListener('pointerdown', onTap, { passive: false });
    const loop = (ts: number) => {
      if (over) return;
      if (!start) start = ts + 1200;
      if (ts >= start + beat * PERIOD && beat < BEATS) {
        beat++; flashTs = ts; tapped = false;
        node.className = 'rf-arena rf-arena--go'; node.innerHTML = '<span class="rf-signal">TAP!</span>';
        const n = c.host.querySelector('[data-rf-cal-n]'); if (n) n.textContent = `Kalibrasi · ${beat} dari ${BEATS}`;
      } else if (beat && ts - flashTs > 220 && node.classList.contains('rf-arena--go')) {
        node.className = 'rf-arena rf-arena--wait'; node.innerHTML = '<span class="rf-wait">…</span>';
      }
      if (beat >= BEATS && ts - flashTs > 900) { done(); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    function done(): void {
      cleanup(); guard(false, c);
      const off = calibrationOffset(asyncs);
      if (asyncs.length >= 4) putPrefs({ calibration: off });
      audio.win();
      paint(c, `<section class="panel rf-result"><p class="kicker">${asyncs.length >= 4 ? 'Kalibrasi selesai' : 'Kalibrasi belum cukup'}</p>
        <h2>${asyncs.length >= 4 ? `Offset ${off} ms` : `Hanya ${asyncs.length} ketukan tercatat`}</h2>
        <p>${asyncs.length >= 4 ? 'Offset tersimpan dan dikurangkan dari waktu reaksi (maksimal 80 ms).' : 'Butuh minimal 4 ketukan. Offset lama tidak diubah.'}</p>
        <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-calibrate>Ulangi kalibrasi</button><button class="btn btn--primary" type="button" data-rf-home>Kembali</button></div></section>`);
      if (asyncs.length >= 4) toast({ type: 'success', title: 'Kalibrasi selesai', msg: `Offset disimpan: ${off} ms.` });
    }
  }

  /* ---------- Duel ---------- */
  const duelHost: DuelHost = {
    host: c.host, ac: c.ac, isDead: () => c.dead, paint: (h) => paint(c, h), foot: foot(c), later: (ms, fn) => later(c, ms, fn),
    addCleanup: (f) => { c.cleanups.add(f); return () => c.cleanups.delete(f); },
    runTrial: (cfg, onDone) => { c.cancelTrial?.(); c.cancelTrial = runTrial(c.host.querySelector('[data-rf-arena]')!, cfg, foot(c), (r) => { c.cancelTrial = null; onDone(r); }); },
    cancelTrial: () => { c.cancelTrial?.(); c.cancelTrial = null; },
    guard: (on) => guard(on, c), home
  };

  /* ---------- Event ---------- */
  c.host.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, [data-rf-toggle]');
    if (!t || !c.host.contains(t)) return;
    if (t.hasAttribute('data-exit')) { void exitGame(c.host, home); return; }
    if (t.hasAttribute('data-rf-home')) { home(); return; }
    if (t.dataset.rfToggle) {
      const k = t.dataset.rfToggle; putPrefs({ [k]: !prefs()[k as 'colorBlind'] });
      c.host.querySelectorAll<HTMLElement>('[data-rf-toggle]').forEach((chip) => { const on = !!prefs()[chip.dataset.rfToggle as 'colorBlind']; chip.setAttribute('aria-pressed', String(on)); chip.classList.toggle('is-active', on); });
      c.host.querySelector('.rf-shell')?.classList.toggle('rf--colorblind', prefs().colorBlind);
      return;
    }
    if (t.hasAttribute('data-rf-calibrate')) { calibrate(); return; }
    const m = t.dataset.rfMode;
    if (m) { ({ uji: ujiPicker, maraton: startMaraton, harian: startHarian, duel: () => duelHome(duelHost) } as Record<string, () => void>)[m]?.(); return; }
    if (t.dataset.rfN) { startReaksi(Number(t.dataset.rfN)); return; }
    if (t.dataset.rfBuat) { duelHome(duelHost, undefined, Number(t.dataset.rfBuat)); return; }
    if (t.hasAttribute('data-rf-join-l')) {
      const raw = (c.host.querySelector<HTMLInputElement>('#rfCodeL')?.value ?? '').toUpperCase().trim();
      if (!/^[A-Z0-9]{5}$/.test(raw)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return; }
      duelHome(duelHost, raw); return;
    }
    if (t.dataset.rfType) { startUji(t.dataset.rfType as TType); return; }
    if (t.hasAttribute('data-rf-again')) { if (st.mode === 'reaksi') startReaksi(st.total); else if (st.mode === 'uji') startUji(st.type); else if (st.mode === 'maraton') startMaraton(); else startHarian(); return; }
    if (t.hasAttribute('data-rf-next')) { const f = st.next; st.next = null; f?.(); return; }
    if (t.hasAttribute('data-rf-share')) {
      const text = st.share;
      if (navigator.share) void navigator.share({ title: 'Reaksi', text }).catch(() => {});
      else void copyText(text).then(() => toast({ title: 'Teks disalin', type: 'success' })).catch(() => toast({ title: text, type: 'info' }));
    }
  }, { signal });

  /* Prefs dipulihkan dari user_data setelah boot; sinkronkan kelas buta warna + chip bila terlambat tiba. */
  const syncPrefs = (): void => {
    c.host.querySelector('.rf-shell')?.classList.toggle('rf--colorblind', prefs().colorBlind);
    c.host.querySelectorAll<HTMLElement>('[data-rf-toggle]').forEach((chip) => { const on = !!prefs()[chip.dataset.rfToggle as 'colorBlind']; chip.setAttribute('aria-pressed', String(on)); chip.classList.toggle('is-active', on); });
  };
  const unsub = store.subscribe(syncPrefs);
  signal.addEventListener('abort', unsub, { once: true });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !c.cancelTrial || !st.mode) return; // solo saja; duel ditangani duel.ts
    const redo = st.mode === 'reaksi' ? nextReaksi : st.mode === 'uji' ? nextUji : st.mode === 'harian' ? nextHarian : st.mode === 'maraton' ? tickMaraton : null;
    c.cancelTrial(); c.cancelTrial = null;
    toast({ type: 'info', title: 'Percobaan dibatalkan', msg: 'Tab disembunyikan. Percobaan diulang.' });
    if (redo) { if (st.mode === 'maraton') st.round--; later(c, 400, redo); }
  }, { signal });

  renderHome();
  if (code) {
    if (!store.isRegistered()) toast({ type: 'warning', title: 'Profil diperlukan', msg: 'Gabung room butuh profil terdaftar.' });
    else duelHome(duelHost, String(code).toUpperCase());
  }
}
