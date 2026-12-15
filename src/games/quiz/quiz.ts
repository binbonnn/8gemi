import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { confetti, countdown, modal, pulse, type Countdown } from '../../core/ui';
import { esc } from '../../core/util';
import { mulberry32 } from '../../engine/rng';
import { MultiplyHistory, buildCategoryQuestions, type ChoiceQuestion, type MultiplyQuestion } from '../../engine/questions';
import { AdvancedSession, MultiplySession, RapidSession } from '../../engine/sessions';
import { G2, G3, formatDuration, formatScore, type HintLevel } from '../../engine/scoring';
import { boardConfig, type BoardRow } from '../../engine/rank';
import { CONFIG, boardKey, type GameId, type QuizConfig } from './config';
import { fillBoard, reportSave, shell } from './shared';
import { duelSection, handleDuelClick, type DuelCtx, type DuelDeps } from './duel';

type Bank = ChoiceQuestion[];
const banks: Partial<Record<GameId, Bank>> = {};
async function loadBank(id: 'knowledge' | 'advmath'): Promise<Bank> {
  banks[id] ??= (await (id === 'knowledge' ? import('../../data/knowledge.json') : import('../../data/advmath.json'))).default as Bank;
  return banks[id]!;
}

/* Riwayat soal hidup selama tab terbuka (agar soal tidak berulang antar-ronde). */
const g1History = new MultiplyHistory();
const g2Used = new Set<string>();
const g3Used = new Set<string>();

const perf = () => performance.now();
const KEYS: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
const LETTERS = ['A', 'B', 'C', 'D'];

interface Ctl {
  host: HTMLElement;
  ac: AbortController;
  timers: Set<ReturnType<typeof setInterval>>;
  cd: Countdown | null;
  closeHint: (() => void) | null;
  cleanups: Set<() => void>;
  dead: boolean;
}

function makeCtl(host: HTMLElement): Ctl {
  return { host, ac: new AbortController(), timers: new Set(), cd: null, closeHint: null, cleanups: new Set(), dead: false };
}
function dispose(c: Ctl): void {
  c.dead = true;
  c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
  c.timers.clear();
  c.cd?.cancel();
  c.closeHint?.();
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear();
  c.ac.abort();
}
const after = (c: Ctl, ms: number, fn: () => void) => {
  const t = setTimeout(() => { c.timers.delete(t); if (!c.dead) fn(); }, ms);
  c.timers.add(t);
};
const every = (c: Ctl, ms: number, fn: () => void) => { c.timers.add(setInterval(() => { if (!c.dead) fn(); }, ms)); };

export function quizRoute(id: GameId): Route {
  let ctl: Ctl | null = null;
  return {
    title: CONFIG[id].title,
    render(host) { ctl?.dead === false && dispose(ctl); ctl = makeCtl(host); dashboard(CONFIG[id], ctl, CONFIG[id].defaultCount); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; router.clearGuard(); }
  };
}

/* ============================ Dashboard ============================ */
function dashboard(cfg: QuizConfig, c: Ctl, count: number): void {
  c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
  c.timers.clear();
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear();
  c.ac.abort(); c.ac = new AbortController();
  router.clearGuard();
  const guest = !store.isRegistered();
  const counts = cfg.counts.length > 1 ? `
    <fieldset class="seg" aria-label="Jumlah soal"><legend class="sr">Jumlah soal</legend>
      ${cfg.counts.map((n) => `<button type="button" class="seg__b${n === count ? ' is-on' : ''}" data-count="${n}" aria-pressed="${n === count}">${n} soal</button>`).join('')}
    </fieldset>` : '';
  c.host.innerHTML = shell(cfg, `
    <section class="panel hero">
      <p class="kicker">${esc(cfg.kicker)}</p>
      <h2>${esc(cfg.tagline)}</h2>
      <p>${esc(cfg.description)}</p>
      ${guest ? '<p class="note" role="note">Mode tamu: skor hanya tersimpan selama tab terbuka. Buat profil di Beranda agar masuk papan global.</p>' : ''}
      ${counts}
      <button class="btn btn--primary btn--lg" type="button" data-start>Mulai</button>
    </section>
    <section class="panel"><h2>Aturan</h2><ul class="rules">${cfg.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></section>
    ${duelSection(cfg)}
    <section class="panel"><h2>Papan peringkat</h2><div data-board></div></section>`);
  const key = boardKey(cfg, count);
  void fillBoard(c.host.querySelector<HTMLElement>('[data-board]')!, cfg, key);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    if (handleDuelClick(t, cfg, c, duelDeps(cfg, c, count), count)) return;
    const n = t.closest<HTMLElement>('[data-count]');
    if (n) { audio.click(); dashboard(cfg, c, Number(n.dataset.count)); return; }
    const s = t.closest<HTMLButtonElement>('[data-start]');
    if (s) {
      s.disabled = true; s.textContent = 'Memuat soal…';
      void start(cfg, c, count).catch(() => { s.disabled = false; s.textContent = 'Mulai'; });
    }
  }, { signal: c.ac.signal });
}

function duelDeps(cfg: QuizConfig, c: Ctl, count: number): DuelDeps {
  return {
    makeQuestions: async (n) => {
      if (cfg.id === 'multiply') return g1History.build(n);
      const bank = await loadBank(cfg.id === 'knowledge' ? 'knowledge' : 'advmath');
      return cfg.id === 'knowledge'
        ? buildCategoryQuestions(bank, n, g2Used, mulberry32(`room-${Date.now()}-${Math.random()}`))
        : buildCategoryQuestions(bank, n, g3Used);
    },
    play: (ctx, n) => {
      if (cfg.id === 'multiply') playMultiply(cfg, c, n, ctx);
      else if (cfg.id === 'advmath') playAdvanced(cfg, c, n, ctx.questions as ChoiceQuestion[], ctx);
      else playRapid(cfg, c, banks.knowledge ?? [], ctx);
    },
    back: () => dashboard(cfg, c, count)
  };
}

async function start(cfg: QuizConfig, c: Ctl, count: number): Promise<void> {
  if (cfg.id === 'multiply') return playMultiply(cfg, c, count);
  const bank = await loadBank(cfg.id === 'knowledge' ? 'knowledge' : 'advmath');
  if (c.dead) return;
  if (cfg.id === 'knowledge') return playRapid(cfg, c, bank);
  return playAdvanced(cfg, c, count, buildCategoryQuestions(bank, count, g3Used));
}

/** Pasang penjaga keluar + hitung mundur 3 detik (bisa dilewati) lalu jalankan `begin`. */
function gate(cfg: QuizConfig, c: Ctl, body: string, onAbort: () => void, begin: () => void, hint: string, duel?: DuelCtx): void {
  c.ac.abort(); c.ac = new AbortController();
  c.host.innerHTML = shell(cfg, body);
  router.setGuard({ title: 'Keluar dari permainan?', body: 'Waktu dan progres sesi ini belum disimpan.', confirmLabel: 'Ya, keluar', onAbort: () => { dispose(c); onAbort(); } });
  c.host.querySelector('[data-exit]')!.addEventListener('click', () => { void router.go('hub'); }, { signal: c.ac.signal });
  c.cd = duel
    ? countdown(c.host.querySelector<HTMLElement>('.game-shell')!, { from: Math.min(5, Math.max(1, Math.ceil((duel.startAt - Date.now()) / 1000))), hint, skippable: false })
    : countdown(c.host.querySelector<HTMLElement>('.game-shell')!, { from: 3, hint });
  void c.cd.done.then((ok) => { c.cd = null; if (ok && !c.dead) begin(); });
}

const noop = () => {};
const oppLine = (d?: DuelCtx) => (d ? '<p class="opp" data-opp role="status"></p>' : '');

/* ============================ G1 · Perkalian ============================ */
function playMultiply(cfg: QuizConfig, c: Ctl, count: number, duel?: DuelCtx): void {
  const qs = duel ? (duel.questions as MultiplyQuestion[]) : g1History.build(count);
  const view = (s: MultiplySession) => `
    <div class="stats" aria-live="off">
      <div class="stat"><span>Waktu</span><strong data-timer>00:00</strong></div>
      <div class="stat"><span>Soal</span><strong data-prog>${s.index + 1}/${qs.length}</strong></div>
      <div class="stat"><span>Kesalahan</span><strong data-mist>${s.mistakes}</strong></div>
    </div>
    ${oppLine(duel)}
    <p class="warn" data-warn hidden role="alert">Sudah lewat 03:00. Tetap tenang, waktu terus berjalan.</p>
    <section class="panel q">
      <p class="q__text" data-q>${s.current!.a} × ${s.current!.b} = ?</p>
      <div class="answer" data-answer aria-live="polite" aria-label="Jawaban kamu">?</div>
      <p class="feedback" data-fb role="status"></p>
      <div class="keypad">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => `<button class="key" type="button" data-key="${k}">${k}</button>`).join('')}
        <button class="key key--alt" type="button" data-key="clear" aria-label="Hapus satu angka">⌫</button>
        <button class="key" type="button" data-key="0">0</button>
        <button class="key key--go" type="button" data-key="enter">Jawab</button>
      </div>
      <button class="btn btn--ghost" type="button" data-table>💡 Tabel perkalian</button>
    </section>`;

  let s: MultiplySession;
  const begin = () => {
    s = new MultiplySession(qs, perf);
    paint();
    every(c, 100, tick);
    c.ac.abort(); c.ac = new AbortController();
    bind();
  };
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);

  function paint() {
    c.host.innerHTML = shell(cfg, view(s));
  }
  function tick() {
    const el = $('[data-timer]');
    if (el) { el.textContent = formatDuration(s.elapsedMs / 1000); el.classList.toggle('is-warning', s.warning); }
    const w = $('[data-warn]');
    if (w) w.hidden = !s.warning;
    if (duel) {
      const o = $('[data-opp]'); if (o) o.textContent = duel.opp();
      duel.sync({ progress: s.index, mistakes: s.mistakes, correct: s.correct, burned: 0, hints: 0, penaltySec: 0 });
    }
  }
  function refreshStats() {
    const m = $('[data-mist]'); if (m) m.textContent = String(s.mistakes);
  }
  function type(d: string) {
    if (!s.typeDigit(d)) return;
    const a = $('[data-answer]'); if (a) { a.textContent = s.input; pulse(a, 'is-pop', 200); }
    audio.click();
  }
  function back() {
    s.backspace();
    const a = $('[data-answer]'); if (a) a.textContent = s.input || '?';
    audio.click();
  }
  function submit() {
    const q = s.current;
    const r = s.submit();
    const a = $('[data-answer]'), fb = $('[data-fb]');
    if (r === 'empty') { pulse(a, 'is-shake'); audio.wrong(); if (fb) fb.textContent = 'Ketik jawaban dulu.'; return; }
    if (r === 'wrong') {
      audio.wrong(); pulse(a, 'is-shake');
      if (a) a.textContent = '?';
      if (fb) { fb.className = 'feedback is-wrong'; fb.textContent = 'Belum tepat. Tidak ada penalti waktu. Coba lagi.'; }
      refreshStats();
      return;
    }
    if (r === 'correct' && q) {
      audio.correct();
      if (a) { a.textContent = String(q.answer); a.classList.add('is-correct'); }
      if (fb) { fb.className = 'feedback is-correct'; fb.textContent = `✓ Benar! ${q.a} × ${q.b} = ${q.answer}.`; }
      after(c, 480, () => { if (s.advance()) finish(); else { paint(); } });
    }
  }
  function table() {
    const grid = document.createElement('div');
    grid.className = 'mtable';
    grid.innerHTML = Array.from({ length: 10 }, (_, i) => `<section><strong>Tabel ${i + 1}</strong>${
      Array.from({ length: 10 }, (_, j) => `<span>${i + 1} × ${j + 1} = <b>${(i + 1) * (j + 1)}</b></span>`).join('')}</section>`).join('');
    audio.hint();
    void modal({ title: 'Tabel perkalian 1–10', subtitle: 'Hint ini gratis, tidak menambah waktu.', body: grid, wide: true });
  }
  function finish() {
    c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
    router.clearGuard();
    if (duel) {
      duel.finish({ progress: qs.length, mistakes: s.mistakes, correct: s.correct, burned: 0, hints: 0, penaltySec: 0, time: Math.round(s.totalMs) / 1000 });
      return;
    }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, timeMs: s.totalMs, score: s.correct, count: qs.length,
      mistakes: s.mistakes, hints: 0, burned: 0, meta: { label: `${s.mistakes} kesalahan` }
    };
    store.recordActivity({ game: 'multiply', label: `${cfg.title} · ${qs.length} soal`, value: formatDuration(s.totalMs / 1000) });
    result(cfg, c, count, cand, [['Waktu', formatDuration(s.totalMs / 1000)], ['Benar', `${s.correct}/${qs.length}`], ['Kesalahan', String(s.mistakes)], ['Rata-rata/soal', `${(s.totalMs / qs.length / 1000).toFixed(1)} dtk`]], () => playMultiply(cfg, c, count));
  }
  function bind() {
    const sig = c.ac.signal;
    c.host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-exit]')) { void router.go('hub'); return; }
      if (t.closest('[data-table]')) { table(); return; }
      const k = t.closest<HTMLElement>('[data-key]')?.dataset.key;
      if (!k) return;
      if (k === 'clear') back(); else if (k === 'enter') submit(); else type(k);
    }, { signal: sig });
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal')) return;
      if (/^\d$/.test(e.key)) { e.preventDefault(); type(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); back(); }
      else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    }, { signal: sig });
  }

  gate(cfg, c, '<p class="muted center" role="status">Bersiap…</p>', duel ? duel.leave : noop, begin, duel ? 'Duel dimulai…' : 'Kuis dimulai…', duel);
}

/* ============================ G3 · Lanjutan ============================ */
function playAdvanced(cfg: QuizConfig, c: Ctl, count: number, qs: ChoiceQuestion[], duel?: DuelCtx): void {
  let s: AdvancedSession;
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);

  const view = () => {
    const q = s.current!;
    return `
    <div class="stats">
      <div class="stat"><span>Waktu</span><strong data-timer>00:00</strong></div>
      <div class="stat"><span>Penalti</span><strong data-pen>0 dtk</strong></div>
      <div class="stat"><span>Soal</span><strong>${s.index + 1}/${qs.length}</strong></div>
    </div>
    <div class="bar" aria-hidden="true"><i style="width:${(s.index / qs.length) * 100}%"></i></div>
    ${oppLine(duel)}
    <section class="panel q">
      <p class="q__meta">${esc(q.category)} · Kesalahan <span data-dots>${dots()}</span></p>
      <p class="q__text">${esc(q.question)}</p>
      <div class="opts">${q.options.map((o, i) =>
        `<button class="opt" type="button" data-opt="${i}"><b>${LETTERS[i]}</b><span>${esc(o)}</span></button>`).join('')}</div>
      <p class="feedback" data-fb role="status"></p>
      <div class="hints">${([1, 2, 3] as HintLevel[]).map((l) =>
        `<button class="btn btn--ghost hint" type="button" data-hint="${l}"><span>💡 Hint ${l}</span><small>+${G3.hints[l].penalty} dtk</small><em data-hs="${l}"></em></button>`).join('')}</div>
      <p class="warn" data-burn hidden>Soal hangus. Lanjut otomatis dalam <b data-burn-n>0</b> dtk.</p>
      <button class="btn btn--primary" type="button" data-next hidden>Lanjut</button>
    </section>`;
  };
  const dots = () => [0, 1, 2].map((i) => `<i class="dot${i < s.wrongAttempts ? ' is-on' : ''}"></i>`).join('');

  function paint() { c.closeHint?.(); c.host.innerHTML = shell(cfg, view()); tick(); }

  function tick() {
    const t = $('[data-timer]'); if (t) t.textContent = formatDuration(s.totalMs / 1000);
    const p = $('[data-pen]'); if (p) p.textContent = `${s.penaltySec} dtk`;
    if (duel) {
      const o = $('[data-opp]'); if (o) o.textContent = duel.opp();
      duel.sync({ progress: s.index, mistakes: s.mistakes, correct: s.correct, burned: s.burned, hints: s.hintsUsed, penaltySec: s.penaltySec });
    }
    ([1, 2, 3] as HintLevel[]).forEach((l) => {
      const b = $<HTMLButtonElement>(`[data-hint="${l}"]`); if (!b) return;
      const left = s.hintSecondsLeft(l);
      const st = $(`[data-hs="${l}"]`);
      const dead = s.locked || s.burnedThisQuestion;
      b.classList.toggle('is-active', left != null && left > 0 && !dead);
      b.disabled = dead || (left != null && left === 0);
      b.setAttribute('aria-disabled', String(b.disabled));
      if (st) st.textContent = left == null ? '' : left > 0 ? `${left} dtk` : 'Hangus 🔥';
    });
    const modalEl = document.querySelector<HTMLElement>('[data-hint-modal]');
    if (modalEl) {
      const lv = Number(modalEl.dataset.level) as HintLevel;
      const left = s.hintSecondsLeft(lv) ?? 0;
      const txt = modalEl.querySelector('[data-hc]'); if (txt) txt.textContent = left > 0 ? `Sisa akses: ${left} detik` : 'Akses hint sudah habis 🔥';
      const m = modalEl.querySelector<HTMLElement>('[data-hm]'); if (m) m.style.width = `${Math.min(100, (left / G3.hints[lv].durationSec) * 100)}%`;
      if (left === 0) c.closeHint?.();
    }
    const burn = $('[data-burn]');
    if (burn) {
      const remain = s.burnDeadline ? Math.max(0, Math.ceil((s.burnDeadline - Date.now()) / 1000)) : 0;
      burn.hidden = !s.burnedThisQuestion || remain <= 0;
      const n = burn.querySelector('b'); if (n) n.textContent = String(remain);
    }
  }

  function reveal(chosen: number) {
    const q = s.current!;
    c.host.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => {
      const i = Number(b.dataset.opt);
      b.disabled = true;
      if (i === q.correctIndex) b.classList.add('is-correct');
      else if (i === chosen) b.classList.add('is-wrong');
    });
  }

  function goNext() {
    c.closeHint?.();
    if (s.advance()) finish(); else paint();
  }

  function onBurn() {
    reveal(-1);
    const fb = $('[data-fb]'); if (fb) { fb.className = 'feedback is-wrong'; fb.textContent = `✕ Soal hangus. Jawaban benar: ${s.current!.options[s.current!.correctIndex]}`; }
    const n = $<HTMLButtonElement>('[data-next]'); if (n) n.hidden = false;
    after(c, s.burnWaitMs, goNext);
  }

  function choose(i: number) {
    const q = s.current; if (!q) return;
    const r = s.choose(i);
    if (r === 'ignored') return;
    const fb = $('[data-fb]');
    if (r === 'correct') {
      audio.correct(); reveal(i);
      if (fb) { fb.className = 'feedback is-correct'; fb.textContent = `✓ Benar! ${q.options[i]}.`; }
      c.closeHint?.();
      after(c, 450, goNext);
      return;
    }
    audio.wrong();
    const b = $<HTMLButtonElement>(`[data-opt="${i}"]`);
    if (b) { b.disabled = true; b.classList.add('is-wrong'); }
    const d = $('[data-dots]'); if (d) d.innerHTML = dots();
    if (r === 'burned') { if (fb) { fb.className = 'feedback is-wrong'; } onBurn(); }
    else if (fb) { fb.className = 'feedback is-wrong'; fb.textContent = `Belum tepat. Penalti bertambah. Kesempatan ${3 - s.wrongAttempts} lagi.`; }
    tick();
  }

  function hint(level: HintLevel) {
    const q = s.current; if (!q) return;
    const wasBurned = s.burnedThisQuestion;
    const r = s.openHint(level);
    if (r === 'ignored' || r === 'expired') return;
    if (r === 'new') audio.hint();
    showHint(level, q);
    if (!wasBurned && s.burnedThisQuestion) onBurn();
    tick();
  }

  function showHint(level: HintLevel, q: ChoiceQuestion) {
    c.closeHint?.();
    const body = document.createElement('div');
    body.dataset.hintModal = '1'; body.dataset.level = String(level);
    body.innerHTML = `<p class="clue">${esc(q.clues?.[level - 1] ?? 'Periksa kembali hitunganmu.')}</p>
      <p class="tiny muted">Penalti +${G3.hints[level].penalty} detik sudah masuk. Buka lagi dalam jendela aktif tanpa penalti baru.</p>
      <div class="meter"><div data-hm style="width:100%"></div></div><strong data-hc></strong>`;
    void modal({ title: `💡 Hint ${level}`, subtitle: q.question, body, onMount: (_r, close) => { c.closeHint = close; tick(); } })
      .then(() => { c.closeHint = null; });
  }

  function finish() {
    c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
    router.clearGuard();
    if (duel) {
      duel.finish({ progress: qs.length, mistakes: s.mistakes, correct: s.correct, burned: s.burned, hints: s.hintsUsed, penaltySec: s.penaltySec, time: Math.round(s.actualMs) / 1000 });
      return;
    }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, timeMs: s.totalMs, score: s.correct, count: qs.length,
      mistakes: s.mistakes, hints: s.hintsUsed, burned: s.burned,
      meta: { label: `${s.burned} hangus · ${s.hintsUsed} hint · ${s.mistakes} kesalahan` }
    };
    store.recordActivity({ game: 'advmath', label: `${cfg.title} · ${qs.length} soal`, value: formatDuration(s.totalMs / 1000) });
    result(cfg, c, count, cand, [
      ['Waktu akhir', formatDuration(s.totalMs / 1000)], ['Waktu aktual', formatDuration(s.actualMs / 1000)], ['Penalti', `${s.penaltySec} dtk`],
      ['Benar', `${s.correct}/${qs.length}`], ['Hangus', String(s.burned)], ['Hint', String(s.hintsUsed)], ['Kesalahan', String(s.mistakes)]
    ], () => { const q2 = buildCategoryQuestions(banks.advmath!, count, g3Used); playAdvanced(cfg, c, count, q2); });
  }

  function bind() {
    const sig = c.ac.signal;
    c.host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-exit]')) { void router.go('hub'); return; }
      const o = t.closest<HTMLElement>('[data-opt]'); if (o) { choose(Number(o.dataset.opt)); return; }
      const h = t.closest<HTMLButtonElement>('[data-hint]'); if (h && !h.disabled) { hint(Number(h.dataset.hint) as HintLevel); return; }
      if (t.closest('[data-next]')) goNext();
    }, { signal: sig });
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal')) return;
      const k = KEYS[e.key.toLowerCase()];
      if (k !== undefined) { e.preventDefault(); choose(k); }
      else if ((e.key === 'Enter' || e.key === ' ') && s.burnedThisQuestion) { e.preventDefault(); goNext(); }
    }, { signal: sig });
  }

  const begin = () => {
    s = new AdvancedSession(qs, perf);
    paint(); bind();
    every(c, 250, tick);
  };
  gate(cfg, c, '<p class="muted center" role="status">Bersiap…</p>', duel ? duel.leave : noop, () => { begin(); }, duel ? 'Duel dimulai…' : 'Kuis dimulai…', duel);
}

/* ============================ G2 · 60 detik ============================ */
function playRapid(cfg: QuizConfig, c: Ctl, bank: Bank, duel?: DuelCtx): void {
  const more = duel ? () => duel.questions as ChoiceQuestion[] : () => buildCategoryQuestions(bank, G2.buffer, g2Used, mulberry32(`more-${Date.now()}-${Math.random()}`));
  let s: RapidSession;
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);

  const view = () => {
    const q = s.current!;
    return `
    <div class="stats">
      <div class="stat"><span>Sisa</span><strong data-left>${formatDuration(Math.ceil(s.remainingSec))}</strong></div>
      <div class="stat"><span>Skor</span><strong data-score>${formatScore(s.score)}</strong></div>
      <div class="stat"><span>Beruntun</span><strong data-streak>${s.streak}</strong></div>
    </div>
    ${oppLine(duel)}
    <div class="bar" aria-hidden="true"><i data-ring style="width:${(s.remainingSec / G2.duration) * 100}%"></i></div>
    <section class="panel q">
      <p class="q__meta">${esc(q.category)}</p>
      <p class="q__text">${esc(q.question)}</p>
      <div class="opts">${q.options.map((o, i) => {
        if (s.removed.includes(i)) return `<button class="opt is-removed" type="button" disabled aria-hidden="true" tabindex="-1"><b>${LETTERS[i]}</b><span>${esc(o)}</span></button>`;
        const wrong = s.wrongMarked.includes(i);
        const open = s.expanded.has(i);
        return `<button class="opt${wrong ? ' is-wrong' : ''}${open ? ' is-open' : ''}" type="button" data-opt="${i}" ${wrong ? `aria-expanded="${open}"` : ''}>
          <b>${LETTERS[i]}</b><span>${esc(o)}</span>
          ${wrong ? `<em class="cue">${open ? '▴ Tutup' : 'ⓘ Cek penjelasan'}</em><p class="explain" ${open ? '' : 'hidden'}>${esc(q.explanations?.[i] ?? 'Penjelasan buat opsi ini belum tersedia.')}</p>` : ''}
        </button>`;
      }).join('')}</div>
      <p class="feedback" data-fb role="status"></p>
      <p class="gain" data-gain aria-live="polite"></p>
      <button class="btn btn--ghost" type="button" data-hint ${s.canHint ? '' : 'disabled'}>💡 Petunjuk (maks 0,3 poin)</button>
    </section>`;
  };

  function paint() { c.host.innerHTML = shell(cfg, view()); }

  function tick() {
    if (s.over) { finish(); return; }
    if (duel) {
      const o = $('[data-opp]'); if (o) o.textContent = duel.opp();
      duel.sync({ score: s.score, correct: s.correct, burned: s.burned, hints: s.hints, accuracy: s.answered ? Math.round((s.correct / s.answered) * 100) : 0 });
    }
    const l = $('[data-left]'); if (l) l.textContent = formatDuration(Math.ceil(s.remainingSec));
    const r = $('[data-ring]'); if (r) r.style.width = `${(s.remainingSec / G2.duration) * 100}%`;
  }

  function gain(text: string, tone: string) {
    const g = $('[data-gain]'); if (g) { g.textContent = text; g.className = `gain ${tone}`; }
  }

  function afterResolve(delay: number) {
    const sc = $('[data-score]'); if (sc) sc.textContent = formatScore(s.score);
    after(c, delay, () => { if (s.over) return; s.advance(); paint(); });
  }

  function choose(i: number) {
    const q = s.current; if (!q) return;
    const had = s.streak;
    const r = s.choose(i);
    const fb = $('[data-fb]');
    if (r.kind === 'ignored') return;
    if (r.kind === 'toggle') { audio.click(); paint(); return; }
    if (r.kind === 'correct') {
      audio.correct();
      c.host.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => { b.disabled = true; });
      $(`[data-opt="${i}"]`)?.classList.add('is-correct');
      gain(`+${(r.gain / 10).toFixed(1).replace('.', ',')} poin${r.bonus ? ` + bonus ${(r.bonus / 10).toFixed(1).replace('.', ',')}` : ''}`, r.bonus ? 'is-bonus' : 'is-gain');
      afterResolve(450);
      return;
    }
    audio.wrong();
    if (had > 0) gain('Streak putus', 'is-break');
    if (r.kind === 'burned') {
      c.host.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => { b.disabled = true; });
      $(`[data-opt="${q.correctIndex}"]`)?.classList.add('is-correct');
      gain('−1,0 poin', 'is-loss');
      if (fb) { fb.className = 'feedback is-wrong'; fb.textContent = `Soal hangus · −1,0 poin. Jawaban benar: ${q.options[q.correctIndex]}`; }
      afterResolve(650);
      return;
    }
    paint();
    const fb2 = $('[data-fb]'); if (fb2) { fb2.className = 'feedback is-wrong'; fb2.textContent = 'Belum tepat. Ketuk opsi itu lagi untuk membaca penjelasan.'; }
  }

  function hint() {
    const had = s.streak;
    const dropped = s.useHint();
    if (!dropped) return;
    audio.hint();
    paint();
    const fb = $('[data-fb]'); if (fb) fb.textContent = 'Petunjuk dipakai. Satu pengecoh tersisa. Poin maksimum soal ini 0,3.';
    if (had > 0) gain('Streak putus', 'is-break');
  }

  function finish() {
    if (c.dead) return;
    c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
    router.clearGuard();
    if (duel) {
      duel.finish({ score: s.score, correct: s.correct, burned: s.burned, hints: s.hints, accuracy: s.answered ? Math.round((s.correct / s.answered) * 100) : 0 });
      return;
    }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, score: s.score, correct: s.correct, hints: s.hints,
      burned: s.burned, count: s.answered, meta: { label: `${s.correct} benar · ${s.hints} hint · ${s.burned} hangus` }
    };
    store.recordActivity({ game: 'knowledge', label: `${cfg.title} · 60 detik`, value: `${formatScore(s.score)} poin` });
    result(cfg, c, 1, cand, [
      ['Skor', formatScore(s.score)], ['Benar', String(s.correct)], ['Dijawab', String(s.answered)],
      ['Akurasi', `${s.answered ? Math.round((s.correct / s.answered) * 100) : 0}%`], ['Beruntun terbaik', String(s.bestStreak)], ['Hint', String(s.hints)], ['Hangus', String(s.burned)]
    ], () => playRapid(cfg, c, bank));
  }

  function bind() {
    const sig = c.ac.signal;
    c.host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-exit]')) { void router.go('hub'); return; }
      const o = t.closest<HTMLElement>('[data-opt]'); if (o) { choose(Number(o.dataset.opt)); return; }
      const h = t.closest<HTMLButtonElement>('[data-hint]'); if (h && !h.disabled) hint();
    }, { signal: sig });
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal')) return;
      const k = KEYS[e.key.toLowerCase()];
      if (k !== undefined) { e.preventDefault(); choose(k); }
      else if (e.key.toLowerCase() === 'h') { e.preventDefault(); hint(); }
    }, { signal: sig });
  }

  const begin = () => {
    s = new RapidSession(duel ? (duel.questions as ChoiceQuestion[]).slice() : buildCategoryQuestions(bank, G2.buffer, g2Used, mulberry32(`session-${Date.now()}-${Math.random()}`)), perf, more);
    paint(); bind();
    every(c, 100, tick);
  };
  gate(cfg, c, '<p class="muted center" role="status">Bersiap…</p>', duel ? duel.leave : noop, begin, 'Ronde 60 detik dimulai…', duel);
}

/* ============================ Hasil ============================ */
function result(cfg: QuizConfig, c: Ctl, count: number, cand: BoardRow, stats: [string, string][], again: () => void): void {
  c.ac.abort(); c.ac = new AbortController();
  const key = boardKey(cfg, count);
  const rank = store.rankFor(key, cand);
  const max = boardConfig(key).max;
  const qualifies = rank <= max;
  audio[qualifies ? 'win' : 'lose']();
  if (qualifies) confetti();
  const guest = !store.isRegistered();
  c.host.innerHTML = shell(cfg, `
    <section class="panel result">
      <p class="kicker">Selesai</p>
      <h2>${qualifies ? `Masuk papan: peringkat #${rank}` : `Peringkat #${rank}, belum masuk ${max} besar`}</h2>
      <dl class="stats stats--grid">${stats.map(([k, v]) => `<div class="stat"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${guest ? '<p class="note" role="note">Mode tamu: skor ini tidak masuk papan global. Buat profil di Beranda.</p>' : ''}
      <div class="row">
        <button class="btn btn--primary btn--lg" type="button" data-save>Simpan skor</button>
        <button class="btn btn--ghost" type="button" data-again>Main lagi</button>
        <button class="btn btn--ghost" type="button" data-exit>Beranda</button>
      </div>
    </section>
    <section class="panel"><h2>Papan peringkat</h2><div data-board></div></section>`);
  void fillBoard(c.host.querySelector<HTMLElement>('[data-board]')!, cfg, key);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    if (t.closest('[data-again]')) { again(); return; }
    const sv = t.closest<HTMLButtonElement>('[data-save]');
    if (sv && !sv.disabled) {
      sv.disabled = true; sv.textContent = 'Menyimpan…';
      const r = store.addScore(key, cand);
      void r.saved.then((res) => {
        reportSave(res, r.rank);
        sv.textContent = res.ok || res.skipped ? 'Tersimpan' : 'Coba simpan lagi';
        sv.disabled = !!(res.ok || res.skipped);
        const b = c.host.querySelector<HTMLElement>('[data-board]'); if (b && !c.dead) void fillBoard(b, cfg, key);
      });
    }
  }, { signal: c.ac.signal });
}
