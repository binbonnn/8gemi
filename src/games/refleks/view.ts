import { router, type Route } from '../../core/router';
import { MODE_LENGKAP } from '../../core/features';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { enabled as cloudEnabled, fetchBoard } from '../../core/cloud';
import { toast } from '../../core/ui';
import { copyText, esc, uid } from '../../core/util';
import type { BoardRow } from '../../engine/rank';
import * as K from './core';
import { TYPES, TYPE_NAMES, type TrialResult, type TType } from './trial';
import { DAILY_TRIALS, MARATHON_MS, UJI_TRIALS, calibrationOffset, dailyKey, dailyType, marathonDelay, marathonType, nextCombo, summarizeUji } from './solo';
import { arenaShell, fmtInt, fmtMs, haptic, num, prefs, putPrefs, shell } from './layout';
import { runTrial } from './arena';
import { duelHome, type DuelHost } from './duel';

/* Duel Refleks: solo (Uji, Maraton, Harian), kalibrasi, statistik. Arena di arena.ts, duel online di duel.ts. */

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean; cancelTrial: (() => void) | null }
const makeCtl = (host: HTMLElement): Ctl => ({ host, ac: new AbortController(), cleanups: new Set(), dead: false, cancelTrial: null });

/* ===================== Rute ===================== */
export function refleksRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Duel Refleks',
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
  mode: 'uji' | 'maraton' | 'harian' | null; type: TType; seed: string; trials: TrialResult[]; index: number; score: number; combo: number; round: number;
  deadline: number; day: string; daySeed: number; next: (() => void) | null; share: string; debug: TrialResult['debug'] | null; saveNote: string;
}
const fresh = (): Solo => ({ mode: null, type: 'T1', seed: '', trials: [], index: 0, score: 0, combo: 1, round: 0, deadline: 0, day: '', daySeed: 0, next: null, share: '', debug: null, saveNote: '' });

function mount(c: Ctl, code?: string): void {
  let st = fresh();
  c.host.innerHTML = shell('');
  const signal = c.ac.signal;

  const home = () => { stopAll(c); guard(false, c); st = fresh(); renderHome(); };
  const sfx = (r: TrialResult) => (r.falseStart || r.missed ? audio.wrong() : audio.correct());

  /* ---------- Beranda ---------- */
  function renderHome(): void {
    const p = prefs();
    const solo = store.board('refleks:solo')[0], daily = store.board('refleks:daily')[0];
    const day = dailyKey();
    const played = store.getDaily('refleks-' + day);
    const wins = store.duelWins('refleks').reduce((a, r) => a + r.wins, 0);
    const L = MODE_LENGKAP;
    const mode = (id: string, glyph: string, title: string, desc: string, badge: string) =>
      `<button class="rf-mode" type="button" data-rf-mode="${id}"><span class="rf-mode__glyph" aria-hidden="true">${glyph}</span><span class="rf-mode__body"><strong>${esc(title)}</strong><small>${esc(desc)}</small></span><span class="rf-mode__badge">${esc(badge)}</span></button>`;
    const toggle = (k: string, label: string, on: boolean) => `<button class="chip${on ? ' is-active' : ''}" type="button" data-rf-toggle="${k}" aria-pressed="${on}">${label}</button>`;
    paint(c, `<section class="panel hero rf-hero">
      <p class="kicker">Arena reaksi</p><h2>Empat cara untuk cepat.</h2>
      <p>Menunggu, membidik, menahan diri, memilih benar. Main solo atau duel online. Waktu diukur di perangkatmu sendiri.</p>
      ${store.isRegistered() ? '' : '<p class="note" role="note">Mode tamu: skor hanya tersimpan selama tab terbuka. Buat profil di Beranda untuk papan global dan duel online.</p>'}
      <div class="stats">
        <div class="stat"><span>Gelar</span><strong class="tiny">${esc(p.bestT1 ? K.rankTitle(p.bestT1) : 'Belum ada')}</strong></div>
        <div class="stat"><span>Rekor solo</span><strong>${solo ? fmtInt(solo.score ?? 0) : '—'}</strong></div>
        ${L ? `<div class="stat" data-daily-status><span>Harian hari ini</span><strong class="tiny">${played ? `Sudah dimainkan · ${fmtInt(played.score)} poin` : 'Belum dimainkan'}</strong></div>` : ''}
        <div class="stat"><span>Menang duel</span><strong>${wins}</strong></div>
        ${L ? `<div class="stat"><span>Rekor harian</span><strong>${daily ? fmtInt(daily.score ?? 0) : '—'}</strong></div>` : ''}
        <div class="stat"><span>Offset</span><strong class="tiny" data-rf-offset>${p.calibration} ms</strong></div>
      </div></section>
    <section class="panel"><h2>Pilih mode</h2><div class="rf-modes">
      ${mode('uji', '◎', 'Main solo', '5 percobaan dari satu tantangan. Rata-rata, median, dan konsistensi.', 'SOLO')}
      ${L ? mode('maraton', '∞', 'Maraton 60 Detik', 'Keempat tantangan bergilir. Kombo sampai ×5.', 'SOLO') : ''}
      ${L ? mode('harian', '◷', 'Harian', '7 percobaan dari benih WIB yang sama untuk semua.', 'HARIAN') : ''}
      ${mode('duel', '⚔', 'Duel Online', 'Klasik, Campur, atau Taktis dengan kartu rahasia.', 'ONLINE')}
      ${mode('stat', '▤', 'Statistik', 'Rekor per tantangan dan papan global.', 'DATA')}
    </div>
    <div class="rf-toggles" role="group" aria-label="Pengaturan">
      ${toggle('colorBlind', '◐ Buta warna', p.colorBlind)}${toggle('haptics', '≋ Getar', p.haptics)}${toggle('debug', '⌗ Debug t0', p.debug)}
      <button class="chip" type="button" data-rf-calibrate>⌁ Kalibrasi</button></div>
    <p class="tiny muted">Latensi layar dan perangkat menambah sekitar 20–60 ms. Angka di sini tidak untuk dibandingkan antar perangkat.</p></section>`);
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
    st.share = `Duel Refleks harian ${st.day} · ${fmtInt(st.score)} poin · ${st.trials.length} percobaan`;
    guard(false, c);
    paint(c, `<section class="panel rf-result"><p class="kicker">Tantangan harian · ${esc(st.day)}</p><h2>${fmtInt(st.score)} poin</h2>
      <p>Benih WIB yang sama untuk semua pemain hari ini.</p>${bars(st.trials.map((t) => t.effective))}${debugBox()}${saveNoteHtml()}
      <div class="rf-actions"><button class="btn btn--primary" type="button" data-rf-share>Bagikan teks</button><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
  }

  /* ---------- Statistik ---------- */
  function stats(): void {
    const solo = store.board('refleks:solo'), daily = store.board('refleks:daily');
    const wins = store.duelWins('refleks').reduce((a, r) => a + r.wins, 0);
    const act = store.activity().filter((a) => a.game === 'refleks').slice(0, 10);
    const list = (rows: BoardRow[]) => rows.length ? `<ol class="board">${rows.map((r, i) => `<li><span class="board__rank">#${i + 1}</span><span class="board__who"><span aria-hidden="true">${esc(r.avatar ?? '🦊')}</span> ${esc(r.name ?? 'Pemain')}</span><strong>${fmtInt(r.score ?? 0)}</strong><small>${esc(r.mode ?? '')}${r.avg ? ' · ' + fmtMs(r.avg) : ''}</small></li>`).join('')}</ol>` : '<p class="empty">Belum ada skor.</p>';
    paint(c, `<section class="panel rf-stats"><p class="kicker">Statistik</p><h2>Seberapa konsisten kamu?</h2>
      <div class="stats"><div class="stat"><span>Rekor solo</span><strong>${solo[0] ? fmtInt(solo[0].score ?? 0) : '—'}</strong></div><div class="stat"><span>Rekor harian</span><strong>${daily[0] ? fmtInt(daily[0].score ?? 0) : '—'}</strong></div>
      <div class="stat"><span>Menang duel</span><strong>${wins}</strong></div><div class="stat"><span>Gelar T1</span><strong class="tiny">${esc(prefs().bestT1 ? K.rankTitle(prefs().bestT1) : '—')}</strong></div></div>
      <h3>Rekor rata-rata per tantangan</h3><div class="rf-list">${TYPES.map((t) => { const r = solo.find((x) => (x.mode ?? '').endsWith(t)); return `<div><span>${t} · ${esc(TYPE_NAMES[t])}</span><strong>${r?.avg ? fmtMs(r.avg) : '—'}</strong></div>`; }).join('')}</div>
      <h3>Papan lokal · solo</h3>${list(solo.slice(0, 5))}<h3>Papan lokal · harian</h3>${list(daily.slice(0, 5))}
      <h3>Papan global · solo</h3><div data-rf-g1><p class="muted">${cloudEnabled() ? 'Memuat…' : 'Server belum dikonfigurasi.'}</p></div>
      <h3>Papan global · harian</h3><div data-rf-g2><p class="muted">${cloudEnabled() ? 'Memuat…' : 'Server belum dikonfigurasi.'}</p></div>
      <h3>Sesi terakhir</h3><div class="rf-list">${act.length ? act.map((a) => `<div><span>${esc(a.label)}</span><strong>${esc(a.value)}</strong></div>`).join('') : '<p class="muted">Belum ada sesi.</p>'}</div>
      <div class="rf-actions"><button class="btn btn--ghost" type="button" data-rf-home>Kembali</button></div></section>`);
    if (!cloudEnabled()) return;
    for (const [k, sel] of [['refleks:solo', '[data-rf-g1]'], ['refleks:daily', '[data-rf-g2]']] as const) {
      void fetchBoard(k).then((rows) => { const n = c.host.querySelector(sel); if (n && !c.dead) n.innerHTML = rows.length ? list(rows) : '<p class="empty">Belum ada skor global atau gagal dimuat.</p>'; });
    }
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
    if (t.hasAttribute('data-exit')) { void router.go('hub'); return; }
    if (t.hasAttribute('data-rf-home')) { home(); return; }
    if (t.dataset.rfToggle) {
      const k = t.dataset.rfToggle; putPrefs({ [k]: !prefs()[k as 'colorBlind'] });
      c.host.querySelectorAll<HTMLElement>('[data-rf-toggle]').forEach((chip) => { const on = !!prefs()[chip.dataset.rfToggle as 'colorBlind']; chip.setAttribute('aria-pressed', String(on)); chip.classList.toggle('is-active', on); });
      c.host.querySelector('.rf-shell')?.classList.toggle('rf--colorblind', prefs().colorBlind);
      return;
    }
    if (t.hasAttribute('data-rf-calibrate')) { calibrate(); return; }
    const m = t.dataset.rfMode;
    if (m) { ({ uji: ujiPicker, maraton: startMaraton, harian: startHarian, stat: stats, duel: () => duelHome(duelHost) } as Record<string, () => void>)[m]?.(); return; }
    if (t.dataset.rfType) { startUji(t.dataset.rfType as TType); return; }
    if (t.hasAttribute('data-rf-again')) { if (st.mode === 'uji') startUji(st.type); else if (st.mode === 'maraton') startMaraton(); else startHarian(); return; }
    if (t.hasAttribute('data-rf-next')) { const f = st.next; st.next = null; f?.(); return; }
    if (t.hasAttribute('data-rf-share')) {
      const text = st.share;
      if (navigator.share) void navigator.share({ title: 'Duel Refleks', text }).catch(() => {});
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
    const redo = st.mode === 'uji' ? nextUji : st.mode === 'harian' ? nextHarian : st.mode === 'maraton' ? tickMaraton : null;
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
