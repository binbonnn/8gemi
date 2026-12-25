import { BOARD_MAX } from '../../engine/rank';
import { gloomWatch, LATE_FRACTION } from '../../core/gloom';
import { gameLogo } from '../../core/gamelogo';
import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { esc } from '../../core/util';
import { mulberry32 } from '../../engine/rng';
import { MultiplyHistory, buildCategoryQuestions, type ChoiceQuestion, type MultiplyQuestion } from '../../engine/questions';
import { AdvancedSession, MultiplySession, RapidSession } from '../../engine/sessions';
import { G2, G3, formatDuration, formatScore, type HintLevel } from '../../engine/scoring';
import type { BoardRow } from '../../engine/rank';
import { CONFIG, boardKey, type GameId, type QuizConfig } from './config';
import { loadBoard, reportSave } from './shared';
import { openDuelMenu, type DuelCtx, type DuelDeps, type OppInfo } from './duel';
import {
  qoConfetti, qoConfirm, qoCountdown, qoModal, qoToast, renderPodium, renderRankList,
  type QoCountdown, type QoModal, type PodiumFmt
} from './qo';
import { fetchDuelWins, enabled } from '../../core/cloud';
import { createProfileFirst } from '../../core/endscreen';
import { boardNote, GUEST_NOTE } from '../../core/leaderboard';
import { insightHtml, insightScore, insightTime, type Insight } from './insight';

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
const WARNING_SEC = 180;

interface Ctl {
  host: HTMLElement;
  ac: AbortController;
  timers: Set<ReturnType<typeof setInterval>>;
  cd: QoCountdown | null;
  layers: Set<QoModal>;
  cleanups: Set<() => void>;
  dead: boolean;
}

function makeCtl(host: HTMLElement): Ctl {
  return { host, ac: new AbortController(), timers: new Set(), cd: null, layers: new Set(), cleanups: new Set(), dead: false };
}
function reset(c: Ctl): void {
  c.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
  c.timers.clear();
  c.cd?.cancel(); c.cd = null;
  c.layers.forEach((l) => l.close()); c.layers.clear();
  c.ac.abort(); c.ac = new AbortController();
}
function dispose(c: Ctl): void {
  c.dead = true;
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear();
  reset(c);
}
const after = (c: Ctl, ms: number, fn: () => void) => {
  const t = setTimeout(() => { c.timers.delete(t); if (!c.dead) fn(); }, ms);
  c.timers.add(t);
};
const every = (c: Ctl, ms: number, fn: () => void) => { c.timers.add(setInterval(() => { if (!c.dead) fn(); }, ms)); };
const layer = (c: Ctl, m: QoModal): QoModal => { c.layers.add(m); void m.closed.then(() => c.layers.delete(m)); return m; };

export function quizRoute(id: GameId): Route {
  let ctl: Ctl | null = null;
  return {
    title: CONFIG[id].title,
    render(host) { if (ctl && !ctl.dead) dispose(ctl); ctl = makeCtl(host); dashboard(CONFIG[id], ctl, CONFIG[id].defaultCount); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; router.clearGuard(); }
  };
}

/* ============================ Teks per game ============================ */
const META: Record<GameId, { h1: string; sub: string; end: string; viewId: string; dashId: string }> = {
  multiply: { h1: 'Kuis Perkalian', sub: 'Selesaikan perkalian secepat mungkin.', end: '', viewId: 'gameView', dashId: 'dashboardView' },
  knowledge: { h1: 'Pengetahuan Dasar', sub: 'Kumpulkan poin sebanyak mungkin dalam 60 detik.', end: '', viewId: 'knowledgeGameView', dashId: 'knowledgeDashboardView' },
  advmath: { h1: 'Perkalian <span class="nowrap">1-10</span> Lanjutan', sub: 'Selesaikan soal cerita secepat dan seteliti mungkin.', end: '', viewId: 'advmathGameView', dashId: 'advmathDashboardView' }
};

const HELP: Record<GameId, string> = {
  multiply: `<ol class="help-list">
    <li>Tekan <strong>Main Solo</strong>, lalu pilih jumlah soal (10, 20, atau 30).</li>
    <li>Jawab tiap soal pakai keypad angka atau keyboard.</li>
    <li>Lupa hasil kalinya? Tekan <strong>?</strong> buat lihat tabel perkalian.</li>
    <li>Makin cepat dan makin sedikit salah, makin besar peluang masuk leaderboard.</li></ol>`,
  knowledge: `<ol class="help-list">
    <li>Kamu punya <strong>60 detik</strong>. Tiap soal ada 4 pilihan jawaban.</li>
    <li>Poin tergantung <strong>klik ke berapa</strong> kamu nemu jawaban yang benar: klik 1 = <strong>+1</strong>, klik 2 = <strong>+0,7</strong>, klik 3 = <strong>+0,3</strong>.</li>
    <li>Bingung? Tekan <strong>💡 Hint</strong> biar tinggal 2 opsi. Jawaban benar setelah hint nilainya maksimal <strong>+0,3</strong>.</li>
    <li>Salah 3 kali (tanpa hint), atau salah lagi setelah hint &rarr; soal <strong>hangus</strong> dan skor <strong>&minus;1</strong>.</li>
    <li>Skor akhir = jumlah semua poin dalam 60 detik. Kalau seri, yang hint-nya lebih sedikit menang, lalu yang soal hangusnya lebih sedikit.</li></ol>`,
  advmath: `<ol class="help-list">
    <li>Pilih <strong>10, 20, atau 30 soal</strong>. Habis countdown, timer jalan terus sampai semua soal selesai (dijawab benar atau hangus).</li>
    <li><strong>Total waktu = waktu aktual + penalti.</strong> Total waktu paling kecil ada di peringkat teratas.</li>
    <li>Jawaban salah nambah waktu: <strong>+60</strong> detik (ke-1), <strong>+180</strong> (ke-2), <strong>+300</strong> (ke-3, soal hangus).</li>
    <li>Hint nambah waktu sekali per tingkat: <strong>Hint 1 +100</strong>, <strong>Hint 2 +200</strong>, <strong>Hint 3 +300</strong>. Akses clue dibatasi 30 / 30 / 45 detik, habis itu hangus.</li>
    <li><strong>Hint 3</strong> berisi pembahasan lengkap, jadi soal langsung hangus. Tekan <strong>Soal Berikutnya</strong> atau tunggu countdown selesai.</li>
    <li>Soal hangus nggak bisa dijawab lagi dan tetap dihitung dalam jumlah soal. Nggak ada penalti tambahan selain yang sudah disebut.</li></ol>`
};

import { ruleGoal } from '../../core/lobby';
const RULES_G1 = `<details class="score-rules" open>
  <summary class="score-rules-title">📋 Aturan Waktu <span class="score-rules-hint" aria-hidden="true"></span></summary>
  ${ruleGoal('WAKTU LEBIH SINGKAT LEBIH BAIK')}
  <p class="score-rules-sub">Peringkat dihitung dari <b>total waktu</b> menyelesaikan semua soal. Makin singkat makin bagus.</p>
  <ul class="score-rules-grid">
    <li class="score-rule"><span class="score-rule-points">⏱️</span><span class="score-rule-text">Waktu <b>paling singkat</b> ada di peringkat teratas</span></li>
    <li class="score-rule is-loss"><span class="score-rule-points">❌</span><span class="score-rule-text">Waktu sama? <b>Kesalahan lebih sedikit</b> menang</span></li>
  </ul>
  
</details>`;

const RULES_G2 = `<details class="score-rules" open>
  <summary class="score-rules-title">📋 Aturan Skor <span class="score-rules-hint" aria-hidden="true"></span></summary>
  ${ruleGoal('SKOR LEBIH TINGGI LEBIH BAIK')}
  <ul class="score-rules-grid">
    <li class="score-rule is-gain"><span class="score-rule-points">+1</span><span class="score-rule-text">Benar di <b>klik 1</b></span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+0,7</span><span class="score-rule-text">Benar di <b>klik 2</b></span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+0,3</span><span class="score-rule-text">Benar di <b>klik 3</b></span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+0,3</span><span class="score-rule-text">Benar setelah <b>💡 Hint</b></span></li>
    <li class="score-rule is-loss"><span class="score-rule-points">−1</span><span class="score-rule-text"><b>Soal hangus</b> 💀</span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+3</span><span class="score-rule-text">Bonus <b>5</b> benar beruntun 🔥</span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+7</span><span class="score-rule-text">Bonus <b>10</b> benar beruntun 🔥🔥</span></li>
    <li class="score-rule is-gain"><span class="score-rule-points">+10</span><span class="score-rule-text">Bonus <b>15, 20, 25…</b> beruntun (maks.) 🔥🔥🔥</span></li>
  </ul>
  <p class="score-rules-note">Bonus beruntun cuma kehitung kalau benar di <b>klik 1</b> tanpa Hint, berturut-turut. Salah klik atau pakai Hint bikin beruntun putus. Skor akhir = jumlah semua poin.</p>
</details>`;

const RULES_G3 = `<details class="score-rules" open>
  <summary class="score-rules-title">📋 Aturan Waktu &amp; Penalti <span class="score-rules-hint" aria-hidden="true"></span></summary>
  ${ruleGoal('TOTAL WAKTU + PENALTI LEBIH KECIL LEBIH BAIK')}
  <p class="score-rules-sub">Peringkat dihitung dari <b>total waktu</b> (waktu aktual + semua penalti). Makin singkat makin bagus.</p>
  <ul class="score-rules-grid">
    <li class="score-rule is-loss"><span class="score-rule-points">+60</span><span class="score-rule-text">Salah <b>ke-1</b></span></li>
    <li class="score-rule is-loss"><span class="score-rule-points">+180</span><span class="score-rule-text">Salah <b>ke-2</b></span></li>
    <li class="score-rule is-loss"><span class="score-rule-points">+300</span><span class="score-rule-text">Salah <b>ke-3</b> &rarr; soal hangus 💀</span></li>
    <li class="score-rule is-hint"><span class="score-rule-points">+100</span><span class="score-rule-text"><b>💡 Hint 1</b> · akses 30 dtk</span></li>
    <li class="score-rule is-hint"><span class="score-rule-points">+200</span><span class="score-rule-text"><b>💡 Hint 2</b> · akses 30 dtk</span></li>
    <li class="score-rule is-hint"><span class="score-rule-points">+300</span><span class="score-rule-text"><b>🔥 Hint 3</b> · akses 45 dtk &rarr; soal hangus</span></li>
  </ul>
  <p class="score-rules-note">Penalti dalam detik, langsung menambah timer.</p>
</details>`;

const page = (id: string, inner: string, cls = '') => `<div class="qo qo-page ${cls}"><section id="${id}" class="view active">${inner}</section></div>`;

/* ============================ Papan peringkat ============================ */
const fmtFor = (cfg: QuizConfig): PodiumFmt => cfg.kind === 'rapid'
  ? { value: (r) => formatScore(r.score ?? 0), meta: (r) => `${r.correct ?? 0} benar` }
  : { value: (r) => formatDuration((r.timeMs ?? 0) / 1000), meta: (r) => `${r.mistakes ?? 0} salah` };

async function fillLeaderboard(c: Ctl, cfg: QuizConfig, key: string): Promise<void> {
  const pod = c.host.querySelector<HTMLElement>('.podium');
  const list = c.host.querySelector<HTMLElement>('.rank-list');
  const st = c.host.querySelector<HTMLElement>('.leaderboard-status');
  if (!pod || !list) return;
  /* Papan lama tetap tampil saat ganti tab (tanpa kedip); diredupkan hanya bila fetch lambat, lalu fade-in. */
  const panel = pod.closest<HTMLElement>('.leaderboard-panel');
  const first = !pod.firstElementChild;
  const my = (Number(pod.dataset.lbTok) || 0) + 1; pod.dataset.lbTok = String(my);
  if (first) pod.innerHTML = '<div class="leaderboard-loading">Loading leaderboard...</div>';
  const dimTimer = first ? 0 : window.setTimeout(() => { if (pod.dataset.lbTok === String(my)) panel?.classList.add('is-swapping'); }, 140);
  const stale = (): boolean => { if (pod.dataset.lbTok !== String(my)) return true; window.clearTimeout(dimTimer); return false; };
  const done = (): void => {
    panel?.classList.remove('is-swapping');
    if (first) { list.style.minHeight = ''; return; }
    for (const el of [pod, list]) { el.classList.remove('lb-enter'); void el.offsetWidth; el.classList.add('lb-enter'); }
    window.setTimeout(() => { if (pod.dataset.lbTok === String(my)) list.style.minHeight = ''; }, 260);
  };
  const hold = (): void => { const h = list.offsetHeight; if (h) list.style.minHeight = h + 'px'; };
  if (key === 'duel') {
    let rows: BoardRow[] = [];
    try { rows = await fetchDuelWins(cfg.id); } catch { rows = []; }
    if (stale()) { if (c.dead || !pod.isConnected) panel?.classList.remove('is-swapping'); return; }
    if (c.dead || !pod.isConnected) return;
    hold();
    const f: PodiumFmt = { value: (r) => `${r.score ?? 0} kemenangan`, meta: () => '' };
    pod.innerHTML = renderPodium(rows, f);
    list.innerHTML = rows.length ? rows.slice(3, 7).map((r, i) => `<li class="rank-list-row"><span class="rank-list-position">${i + 4}</span><span class="rank-list-avatar">${esc(r.avatar || '👤')}</span><span class="rank-list-name">${esc(r.name ?? 'Pemain')}</span><span class="rank-list-dots" aria-hidden="true"></span><span class="rank-list-score">${esc(f.value(r))}</span></li>`).join('') : '<li class="rank-list-empty">Belum ada yang nongol di sini.<br>Jadi yang pertama menang duel 🏁</li>';
    if (st) st.textContent = boardNote();
    done();
    return;
  }
  const { rows, note } = await loadBoard(key).catch(() => ({ rows: [] as BoardRow[], note: 'Papan belum bisa dimuat.' }));
  if (stale()) return;
  if (c.dead || !pod.isConnected) return;
  hold();
  const f = fmtFor(cfg);
  pod.innerHTML = renderPodium(rows, f);
  list.innerHTML = renderRankList(rows, key, f);
  if (st) st.textContent = note;
  done();
}

/* ============================ Dashboard ============================ */
function dashboard(cfg: QuizConfig, c: Ctl, count: number): void {
  reset(c);
  router.clearGuard();
  const m = META[cfg.id];
  const modes = `<div class="leaderboard-tabs" role="tablist" aria-label="Jenis papan"><button type="button" class="leaderboard-tab is-active" data-lb-mode="solo">SOLO</button><button type="button" class="leaderboard-tab" data-lb-mode="duel">DUEL 1V1</button></div>`;
  const tabs = cfg.counts.length > 1 ? `<div class="leaderboard-tabs" data-lb-counts>${cfg.counts.map((n) =>
    `<button type="button" class="leaderboard-tab${n === count ? ' is-active' : ''}" data-count="${n}">${n} Soal</button>`).join('')}</div>` : '';
  const sound = store.settings().sound;
  c.host.innerHTML = page(m.dashId, `
    <div class="lobby-topbar">
      <button type="button" class="breadcrumb-back" data-exit>← Semua Game</button>
      <div class="dashboard-header-actions">
        <button type="button" class="icon-button" data-qo-sound aria-label="${sound ? 'Matikan suara' : 'Nyalakan suara'}">${sound ? '🔊' : '🔇'}</button>
        <button type="button" class="icon-button" data-help aria-label="Cara bermain">❔</button>
      </div>
    </div>
    <header class="dashboard-header">
      <div class="dashboard-heading"><span class="glogo-hero">${gameLogo(cfg.id)}</span><h1>${m.h1}</h1><p class="subtitle">${esc(m.sub)}</p></div>
      <div class="deco-moon" aria-hidden="true"></div><div class="deco-planet" aria-hidden="true"></div>
      <svg class="deco-constellation" viewBox="0 0 160 60" aria-hidden="true">
        <g stroke="rgba(255,255,255,0.35)" stroke-width="1" fill="none"><path d="M8 40 L35 15 L62 30 L95 8 L128 22 L150 12" /></g>
        <g fill="#ffe9a8"><circle cx="8" cy="40" r="2" /><circle cx="35" cy="15" r="1.6" /><circle cx="62" cy="30" r="2.2" /><circle cx="95" cy="8" r="1.6" /><circle cx="128" cy="22" r="2" /><circle cx="150" cy="12" r="1.6" /></g>
      </svg>
    </header>
    ${store.isRegistered() ? '' : `<p class="note" role="note">${GUEST_NOTE}</p>`}
    ${cfg.id === 'knowledge' ? RULES_G2 : cfg.id === 'advmath' ? RULES_G3 : RULES_G1}
    <div class="leaderboard-panel">${modes}${tabs}<div class="podium"></div><ul class="rank-list"></ul><p class="leaderboard-status" role="status"></p></div>
    <div class="cta-row">
      <button type="button" class="btn-playful btn-playful-primary btn-start-game" data-solo>▶️ Main Solo</button>
      <button type="button" class="btn-playful btn-playful-secondary btn-start-game" data-duel>⚔️ Duel 1v1</button>
    </div>`);
  void fillLeaderboard(c, cfg, boardKey(cfg, count));
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    if (t.closest('[data-help]')) { audio.click(); layer(c, qoModal({ title: '📚 Cara Bermain', body: HELP[cfg.id], footer: '<button type="button" class="btn-playful btn-playful-primary" data-dismiss>Oke, paham</button>' })); return; }
    const snd = t.closest<HTMLElement>('[data-qo-sound]');
    if (snd) {
      const v = !store.settings().sound; store.setSetting('sound', v); audio.setEnabled(v); if (v) audio.click();
      snd.textContent = v ? '🔊' : '🔇'; snd.setAttribute('aria-label', v ? 'Matikan suara' : 'Nyalakan suara'); return;
    }
    const md = t.closest<HTMLElement>('[data-lb-mode]');
    if (md) {
      audio.click();
      c.host.querySelectorAll('[data-lb-mode]').forEach((b) => b.classList.toggle('is-active', b === md));
      const duelOn = md.dataset.lbMode === 'duel';
      c.host.querySelector<HTMLElement>('[data-lb-counts]')?.toggleAttribute('hidden', duelOn);
      void fillLeaderboard(c, cfg, duelOn ? 'duel' : boardKey(cfg, count)); return;
    }
    const tab = t.closest<HTMLElement>('.leaderboard-tab[data-count]');
    if (tab) {
      const n = Number(tab.dataset.count); audio.click();
      c.host.querySelectorAll('.leaderboard-tab').forEach((b) => b.classList.toggle('is-active', b === tab));
      count = n; void fillLeaderboard(c, cfg, boardKey(cfg, n)); return;
    }
    if (t.closest('[data-solo]')) {
      if (cfg.counts.length === 1) { void start(cfg, c, 1); return; }
      const m2 = layer(c, qoModal({
        title: 'Pilih Jumlah', bodyCls: 'count-option-list',
        body: cfg.counts.map((n) => `<button type="button" class="count-option-button" data-pick="${n}"><span class="count-option-text"><strong>${n} Soal</strong></span></button>`).join('')
      }));
      m2.el.addEventListener('click', (ev) => {
        const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-pick]');
        if (!b) return;
        const n = Number(b.dataset.pick); m2.close(); void start(cfg, c, n);
      });
      return;
    }
    if (t.closest('[data-duel]')) { audio.click(); openDuelMenu(cfg, c, duelDeps(cfg, c, count), count, (m3) => layer(c, m3)); }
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

/* ============================ Bagian layar main ============================ */
const topbar = (label: string, timerId: string, timer: string, barId: string, extra = '') => `
  <div class="game-topbar">
    <button type="button" class="icon-button" data-back aria-label="Kembali ke dashboard">←</button>
    <div class="progress-info"><span data-prog>${label}</span><div class="progress-bar-track"><div class="progress-bar-fill" id="${barId}"></div></div></div>
    <span id="${timerId}" ${extra}>${timer}</span>
  </div>`;

const oppBar = `
  <div class="duel-opponent-bar" data-opp-bar style="display:none;">
    <span class="duel-opponent-avatar" data-opp-avatar>👤</span>
    <div class="duel-opponent-info"><span class="duel-opponent-name" data-opp-name>Lawan</span>
      <div class="progress-bar-track duel-opponent-track"><div class="progress-bar-fill duel-opponent-fill" data-opp-fill></div></div></div>
    <span class="duel-opponent-count" data-opp-count>0</span>
  </div>
  <div class="duel-disconnect-banner" data-opp-banner style="display:none;">⚠️ Koneksi lawan kayaknya putus.
    <button type="button" class="duel-banner-link" data-opp-leave>Kembali ke dashboard</button></div>`;

function paintOpp(c: Ctl, o: OppInfo | null): void {
  const bar = c.host.querySelector<HTMLElement>('[data-opp-bar]'); if (!bar || !o) return;
  bar.style.display = '';
  const set = (s: string, v: string) => { const e = c.host.querySelector(s); if (e && e.textContent !== v) e.textContent = v; };
  set('[data-opp-avatar]', o.avatar); set('[data-opp-name]', o.name); set('[data-opp-count]', o.label);
  const f = c.host.querySelector<HTMLElement>('[data-opp-fill]'); if (f) f.style.width = `${Math.max(0, Math.min(100, o.pct))}%`;
  const b = c.host.querySelector<HTMLElement>('[data-opp-banner]'); if (b) b.style.display = o.gone ? '' : 'none';
}

/** Penjaga keluar + hitung mundur; `begin` jalan setelah hitungan selesai. */
function gate(c: Ctl, onAbort: () => void, begin: () => void, duel?: DuelCtx): void {
  router.setGuard({ title: 'Keluar dari permainan?', body: 'Waktu dan progres sesi ini belum disimpan.', confirmLabel: 'Ya, keluar', onAbort: () => { dispose(c); onAbort(); } });
  c.cd = qoCountdown(duel ? { startAt: duel.startAt } : {});
  void c.cd.done.then((ok) => { c.cd = null; if (ok && !c.dead) begin(); });
}

/** Tombol ← / tautan putus: konfirmasi lalu kembali ke dashboard. */
function bindExit(c: Ctl, onLeave: () => void, duel?: DuelCtx): void {
  const leave = async (ask: boolean) => {
    if (ask && !(await qoConfirm({ title: '👀 Mau keluar sekarang?', body: 'Progres game yang lagi jalan bakal hilang kalau kamu keluar sekarang.', yes: 'Ya, keluar' }))) return;
    if (c.dead) return;
    router.clearGuard(); duel?.leave(); onLeave();
  };
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-back]')) { void leave(true); return; }
    if (t.closest('[data-opp-leave]')) { void leave(false); return; }
  }, { signal: c.ac.signal });
}

const noop = () => {};

/* ============================ G1 · Perkalian ============================ */
function playMultiply(cfg: QuizConfig, c: Ctl, count: number, duel?: DuelCtx): void {
  reset(c);
  const gl = duel ? null : gloomWatch(async () => (await loadBoard(boardKey(cfg, count))).rows, (r) => r.timeMs ?? 0, true);
  const qs = duel ? (duel.questions as MultiplyQuestion[]) : g1History.build(count);
  let s: MultiplySession | null = null;
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);
  c.host.innerHTML = page(META.multiply.viewId, `
    ${topbar(`Soal 1 dari ${qs.length}`, 'stopwatch', '00:00', 'progressBarFill', 'role="timer"')}
    ${oppBar}
    <div class="question-row"><div id="question"></div>
      <button type="button" class="icon-button circle-button" id="buttonHint" style="display:none;" aria-label="Lihat tabel perkalian">?</button></div>
    <div class="keypad-wrapper">
      <input class="answer-input" type="text" inputmode="none" autocomplete="off" placeholder="Jawabanmu..." aria-label="Jawaban" readonly>
      <div class="keypad">
        ${'123456789'.split('').map((d) => `<button type="button" class="keypad-btn buttonKeypad" data-digit="${d}">${d}</button>`).join('')}
        <button type="button" class="keypad-btn keypad-btn-delete buttonDelete" aria-label="Hapus">⌫</button>
        <button type="button" class="keypad-btn buttonKeypad" data-digit="0">0</button>
        <button type="button" class="keypad-btn keypad-btn-submit buttonStart">Jawab</button>
      </div>
    </div>`);
  const input = $<HTMLInputElement>('.answer-input')!;
  const sw = $('#stopwatch')!;
  sw.style.backgroundColor = 'white';

  const showQ = () => {
    if (!s || !s.current) return;
    const q = s.current;
    $('#question')!.textContent = `${q.a} x ${q.b} = ...`;
    $('#buttonHint')!.style.display = 'inline-flex';
    $('[data-prog]')!.textContent = `Soal ${Math.min(s.index + 1, qs.length)} dari ${qs.length}`;
    $('#progressBarFill')!.style.width = `${(s.index / qs.length) * 100}%`;
    $('.buttonStart')!.textContent = s.index === qs.length - 1 ? 'Selesai' : 'Jawab';
    input.value = s.input;
  };
  const tick = () => {
    if (!s) return;
    gl?.check(s.totalMs);
    const sec = Math.floor(s.elapsedMs / 1000);
    sw.textContent = formatDuration(sec);
    sw.style.backgroundColor = sec >= WARNING_SEC ? '#dc3545' : `rgba(255, 0, 0, ${sec / WARNING_SEC})`;
    if (duel) {
      paintOpp(c, duel.opp());
      duel.sync({ progress: s.index, mistakes: s.mistakes, correct: s.correct, burned: 0, hints: 0, penaltySec: 0 });
    }
  };
  const type = (d: string) => { if (!s) return; if (s.typeDigit(d)) { input.value = s.input; audio.click(); } };
  const back = () => { if (!s) return; s.backspace(); input.value = s.input; audio.click(); };
  const submit = () => {
    if (!s) return;
    const r = s.submit();
    if (r === 'empty') { qoToast('danger', 'Jawabannya masih kosong nih 😉'); return; }
    if (r === 'wrong') {
      audio.wrong(); input.value = '';
      input.classList.remove('wiggle-animation'); void input.offsetWidth; input.classList.add('wiggle-animation');
      after(c, 400, () => input.classList.remove('wiggle-animation'));
      return;
    }
    if (r === 'correct') {
      audio.correct();
      if (s.advance()) { finish(); return; }
      showQ();
      if (duel) duel.sync({ progress: s.index, mistakes: s.mistakes, correct: s.correct, burned: 0, hints: 0, penaltySec: 0 }, true);
    }
  };
  const table = () => {
    audio.hint();
    const cells = Array.from({ length: 10 }, (_, i) => `<div class="multiplication-cell"><div class="multiplication-title">Tabel ${i + 1}</div>${
      Array.from({ length: 10 }, (_, j) => `<div class="multiplication-line">${i + 1} x ${j + 1} = <strong>${(i + 1) * (j + 1)}</strong></div>`).join('')}</div>`).join('');
    layer(c, qoModal({ id: 'hintModal', title: '📖 Tabel Perkalian 1-10', dialogCls: 'modal-xl', body: `<div class="multiplication-grid" id="multiplicationRow">${cells}</div>`,
      footer: '<button type="button" class="btn-playful btn-playful-primary" data-dismiss>Tutup</button>' }));
  };
  const finish = () => {
    gl?.stop();
    if (!s) return;
    c.timers.forEach((t) => clearInterval(t)); c.timers.clear();
    router.clearGuard();
    if (duel) { duel.finish({ progress: qs.length, mistakes: s.mistakes, correct: s.correct, burned: 0, hints: 0, penaltySec: 0, time: Math.round(s.totalMs) / 1000 }); return; }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, timeMs: s.totalMs, score: s.correct, count: qs.length,
      mistakes: s.mistakes, hints: 0, burned: 0, meta: { label: `${s.mistakes} kesalahan` }
    };
    store.recordActivity({ game: 'multiply', label: `${cfg.title} · ${qs.length} soal`, value: formatDuration(s.totalMs / 1000) });
    void endModal(cfg, c, count, cand, {
      title: '🎉 Selesai!', saveLabel: '💾 Simpan Skor',
      stats: `<div class="end-game-stat">⏱️ Waktu: <span>${formatDuration(s.totalMs / 1000)}</span></div><div class="end-game-stat">❌ Kesalahan: <span>${s.mistakes}</span></div>`,
      insight: (rows) => insightTime(boardKey(cfg, count), cand, rows, 'g1'), again: () => playMultiply(cfg, c, count)
    });
  };

  const sig = c.ac.signal;
  bindExit(c, () => dashboard(cfg, c, count), duel);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#buttonHint')) { table(); return; }
    const d = t.closest<HTMLElement>('.buttonKeypad'); if (d) { type(d.dataset.digit!); return; }
    if (t.closest('.buttonDelete')) { back(); return; }
    if (t.closest('.buttonStart')) submit();
  }, { signal: sig });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.qo-layer .modal')) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); type(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); back(); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
  }, { signal: sig });

  gate(c, duel ? duel.leave : noop, () => {
    s = new MultiplySession(qs, perf);
    showQ(); tick(); every(c, 250, tick);
  }, duel);
}

/* ============================ G3 · Lanjutan ============================ */
function playAdvanced(cfg: QuizConfig, c: Ctl, count: number, qs: ChoiceQuestion[], duel?: DuelCtx): void {
  reset(c);
  const gl = duel ? null : gloomWatch(async () => (await loadBoard(boardKey(cfg, count))).rows, (r) => r.timeMs ?? 0, true);
  let s: AdvancedSession | null = null;
  let lastPen = 0;
  let hintModal: QoModal | null = null;
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);
  const opts = () => [...c.host.querySelectorAll<HTMLButtonElement>('.advmath-option-btn')];
  const LV = [1, 2, 3] as HintLevel[];
  c.host.innerHTML = page(META.advmath.viewId, `
    ${topbar(`Soal 1 dari ${qs.length}`, 'advmathTimer', '00:00', 'advmathProgressBarFill', 'class="advmath-timer" role="timer" aria-label="Total waktu termasuk penalti"')}
    <div class="advmath-penalty-row" aria-live="polite"><span class="advmath-penalty-chip" id="advmathPenaltyChip"></span></div>
    ${oppBar}
    <div class="question-row"><div id="advmathQuestionText" class="advmath-question-card"></div></div>
    <div class="advmath-options-grid" id="advmathOptionsGrid">${[0, 1, 2, 3].map((i) => `<button type="button" class="advmath-option-btn" data-idx="${i}" disabled></button>`).join('')}</div>
    <div class="advmath-burn-banner" id="advmathBurnBanner" style="display:none;" role="status">
      <span class="advmath-burn-text">💀 Soal hangus. Pindah otomatis dalam <b id="advmathBurnCountdown">0</b> dtk</span>
      <button type="button" class="btn-playful btn-playful-primary advmath-next-btn" data-next>Soal Berikutnya ▶</button></div>
    <div class="advmath-hint-row" role="group" aria-label="Petunjuk (nambah waktu)">${LV.map((l) =>
      `<button type="button" class="advmath-hint-btn" data-level="${l}" disabled><span class="advmath-hint-title">${l === 3 ? '🔥' : '💡'} Hint ${l}</span><span class="advmath-hint-cost">+${G3.hints[l].penalty} detik</span><span class="advmath-hint-status"></span></button>`).join('')}</div>
    <p class="advmath-hint-note">Hint menambah waktu. Hint tinggi menutup yang rendah; Hint 3 menghanguskan soal.</p>`);

  const paintQ = () => {
    if (!s?.current) return;
    const q = s.current;
    $('#advmathQuestionText')!.textContent = q.question;
    opts().forEach((b, i) => { b.className = 'advmath-option-btn'; b.textContent = q.options[i] ?? ''; b.disabled = false; });
    $('[data-prog]')!.textContent = `Soal ${s.index + 1} dari ${qs.length}`;
    $('#advmathProgressBarFill')!.style.width = `${(s.index / qs.length) * 100}%`;
    $('#advmathBurnBanner')!.style.display = 'none';
  };
  const penalty = () => {
    if (!s) return;
    const d = s.penaltySec - lastPen; lastPen = s.penaltySec;
    if (d <= 0) return;
    const chip = $('#advmathPenaltyChip')!; chip.textContent = `+${d} detik`;
    chip.classList.remove('is-visible'); void chip.offsetWidth; chip.classList.add('is-visible');
    const tm = $('#advmathTimer')!; tm.classList.remove('is-penalty'); void tm.offsetWidth; tm.classList.add('is-penalty');
  };
  const tick = () => {
    if (!s) return;
    gl?.check(s.totalMs);
    const txt = formatDuration(s.totalMs / 1000);
    $('#advmathTimer')!.textContent = txt;
    const ht = hintModal?.el.querySelector('[data-htimer]'); if (ht) ht.textContent = txt;
    if (duel) {
      paintOpp(c, duel.opp());
      duel.sync({ progress: s.index, mistakes: s.mistakes, correct: s.correct, burned: s.burned, hints: s.hintsUsed, penaltySec: s.penaltySec });
    }
    c.host.querySelectorAll<HTMLButtonElement>('.advmath-hint-btn').forEach((b) => {
      const l = Number(b.dataset.level) as HintLevel;
      const left = s!.hintSecondsLeft(l);
      const st = b.querySelector('.advmath-hint-status')!;
      const dead = s!.locked || s!.burnedThisQuestion;
      b.classList.remove('is-active', 'is-expired', 'is-locked');
      if (l < s!.hintTop) { b.classList.add('is-locked'); st.textContent = ''; b.disabled = true; }
      else if (left != null && left > 0 && (!s!.locked || s!.burnedThisQuestion)) { b.classList.add('is-active'); st.textContent = `${left} dtk`; b.disabled = false; }
      else if (left != null && left === 0) { b.classList.add('is-expired'); st.textContent = 'Hangus 🔥'; b.disabled = true; }
      else if (dead) { b.classList.add('is-locked'); st.textContent = ''; b.disabled = true; }
      else { st.textContent = ''; b.disabled = false; }
    });
    if (hintModal) {
      const lv = Number(hintModal.el.dataset.level) as HintLevel;
      const left = s.hintSecondsLeft(lv) ?? 0;
      const tx = hintModal.el.querySelector('[data-hc]'); if (tx) tx.textContent = left > 0 ? `Sisa akses: ${left} detik` : 'Akses hint sudah habis 🔥';
      const f = hintModal.el.querySelector<HTMLElement>('[data-hm]'); if (f) f.style.width = `${Math.min(100, (left / G3.hints[lv].durationSec) * 100)}%`;
      if (left === 0 && !s.burnedThisQuestion) hintModal.close();
    }
    const burn = $('#advmathBurnBanner')!;
    if (s.burnedThisQuestion) {
      const remain = s.burnDeadline ? Math.max(0, Math.ceil((s.burnDeadline - Date.now()) / 1000)) : 0;
      burn.style.display = ''; $('#advmathBurnCountdown')!.textContent = String(remain);
    }
  };
  const goNext = () => {
    hintModal?.close();
    if (!s) return;
    if (s.advance()) finish(); else { paintQ(); tick(); }
  };
  const onBurn = () => {
    const q = s!.current!;
    opts().forEach((b, i) => { b.disabled = true; if (i === q.correctIndex) b.classList.add('is-reveal'); });
    $('#advmathBurnBanner')!.style.display = '';
    hintModal?.el.querySelector<HTMLElement>('[data-hburn]')?.removeAttribute('hidden');
    const nx = hintModal?.el.querySelector<HTMLElement>('[data-hnext]'); if (nx) nx.hidden = false;
    after(c, s!.burnWaitMs, goNext);
  };
  const choose = (i: number) => {
    if (!s?.current) return;
    const r = s.choose(i);
    if (r === 'ignored') return;
    const b = opts()[i]!;
    if (r === 'correct') {
      audio.correct(); b.classList.add('is-correct'); opts().forEach((x) => { x.disabled = true; }); hintModal?.close();
      after(c, 450, goNext); return;
    }
    audio.wrong(); b.classList.add('is-wrong'); b.disabled = true;
    penalty();
    if (r === 'burned') onBurn();
    tick();
  };
  const hint = (level: HintLevel) => {
    const q = s?.current; if (!s || !q) return;
    const wasBurned = s.burnedThisQuestion;
    const r = s.openHint(level);
    if (r === 'ignored' || r === 'expired') return;
    if (r === 'new') audio.hint();
    penalty();
    hintModal?.close();
    const m = qoModal({
      title: `💡 Hint ${level}`, dialogCls: 'modal-dialog-scrollable', cls: level === 3 ? 'is-level-3' : '',
      body: `<div class="advmath-hint-countdown"><span data-hc></span><div class="progress-bar-track"><div class="progress-bar-fill" data-hm style="width:100%"></div></div></div>
        <div class="advmath-hint-clue">${esc(q.clues?.[level - 1] ?? 'Periksa kembali hitunganmu.')}</div>
        <p class="advmath-hint-penalty-info">Penalti +${G3.hints[level].penalty} detik sudah dihitung.</p>
        <p class="advmath-hint-burn-note" data-hburn hidden>💀 Soal ini sudah hangus.</p>`,
      footer: `<button type="button" class="btn-playful btn-playful-primary" data-hnext hidden>Soal Berikutnya ▶</button><button type="button" class="btn-playful btn-playful-outline" data-dismiss>Tutup</button>`,
      footerCls: 'flex-wrap justify-content-center gap-2',
      onClose: () => { if (hintModal === m) hintModal = null; }
    });
    m.el.dataset.level = String(level); m.el.classList.add('advmath-hint-modal');
    m.el.querySelector('.modal-header .btn-close')?.insertAdjacentHTML('beforebegin', `<span class="advmath-hint-modal-timer" title="Total waktu main (tetap jalan)">⏱ <span data-htimer>${formatDuration(s.totalMs / 1000)}</span></span>`);
    m.el.querySelector('[data-hnext]')!.addEventListener('click', goNext);
    hintModal = layer(c, m);
    if (!wasBurned && s.burnedThisQuestion) onBurn();
    else if (wasBurned) { m.el.querySelector('[data-hburn]')?.removeAttribute('hidden'); m.el.querySelector<HTMLElement>('[data-hnext]')!.hidden = false; }
    tick();
  };
  const finish = () => {
    gl?.stop();
    if (!s) return;
    c.timers.forEach((t) => clearInterval(t)); c.timers.clear();
    router.clearGuard();
    if (duel) { duel.finish({ progress: qs.length, mistakes: s.mistakes, correct: s.correct, burned: s.burned, hints: s.hintsUsed, penaltySec: s.penaltySec, time: Math.round(s.actualMs) / 1000 }); return; }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, timeMs: s.totalMs, score: s.correct, count: qs.length,
      mistakes: s.mistakes, hints: s.hintsUsed, burned: s.burned, meta: { label: `${s.burned} hangus · ${s.hintsUsed} hint · ${s.mistakes} kesalahan` }
    };
    store.recordActivity({ game: 'advmath', label: `${cfg.title} · ${qs.length} soal`, value: formatDuration(s.totalMs / 1000) });
    const st = s;
    void endModal(cfg, c, count, cand, {
      title: '🏁 Selesai!', saveLabel: '💾 Simpan Waktu',
      stats: `<div class="end-game-stat end-game-stat-main">⏱ Total waktu: <span>${formatDuration(st.totalMs / 1000)}</span> <small>(${qs.length} soal)</small></div>
        <div class="end-game-stat">🕒 Waktu aktual: <span>${formatDuration(st.actualMs / 1000)}</span></div>
        <div class="end-game-stat">⛔ Total penalti: <span>+${formatDuration(st.penaltySec)}</span></div>
        <div class="end-game-stat">✖ Jawaban salah: <span>${st.mistakes}</span></div>
        <div class="end-game-stat">💡 Hint dibuka: <span>${st.hintsUsed}</span></div>
        <div class="end-game-stat">💀 Soal hangus: <span>${st.burned}</span></div>`,
      insight: (rows) => insightTime(boardKey(cfg, count), cand, rows, 'g3'),
      again: () => { const q2 = buildCategoryQuestions(banks.advmath!, count, g3Used); playAdvanced(cfg, c, count, q2); }
    });
  };

  const sig = c.ac.signal;
  bindExit(c, () => dashboard(cfg, c, count), duel);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const o = t.closest<HTMLElement>('.advmath-option-btn'); if (o) { choose(Number(o.dataset.idx)); return; }
    const h = t.closest<HTMLButtonElement>('.advmath-hint-btn'); if (h && !h.disabled) { hint(Number(h.dataset.level) as HintLevel); return; }
    if (t.closest('[data-next]')) goNext();
  }, { signal: sig });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.qo-layer .modal')) return;
    const k = KEYS[e.key.toLowerCase()];
    if (k !== undefined) { e.preventDefault(); choose(k); }
    else if ((e.key === 'Enter' || e.key === ' ') && s?.burnedThisQuestion) { e.preventDefault(); goNext(); }
  }, { signal: sig });

  gate(c, duel ? duel.leave : noop, () => {
    s = new AdvancedSession(qs, perf);
    paintQ(); tick(); every(c, 250, tick);
  }, duel);
}

/* ============================ G2 · 60 detik ============================ */
function playRapid(cfg: QuizConfig, c: Ctl, bank: Bank, duel?: DuelCtx): void {
  reset(c);
  const gl = duel ? null : gloomWatch(async () => (await loadBoard(cfg.id)).rows, (r) => r.score ?? 0, false);
  const more = duel ? () => duel.questions as ChoiceQuestion[] : () => buildCategoryQuestions(bank, G2.buffer, g2Used, mulberry32(`more-${Date.now()}-${Math.random()}`));
  let s: RapidSession | null = null;
  let last: { q: ChoiceQuestion; status: 'correct' | 'burned' } | null = null;
  const $ = <T extends HTMLElement>(sel: string) => c.host.querySelector<T>(sel);
  const opts = () => [...c.host.querySelectorAll<HTMLButtonElement>('.knowledge-option-btn')];
  const sc = (v: number) => formatScore(v);
  c.host.innerHTML = page(META.knowledge.viewId, `
    <div class="streak-fx" id="knowledgeStreakFx" aria-hidden="true"></div><div class="streak-aura" id="knowledgeStreakAura" aria-hidden="true"></div>
    ${topbar('Skor: 0,0', 'knowledgeTimer', '01:00', 'knowledgeTimerBarFill', 'role="timer"')}
    <div class="knowledge-gain-row" aria-live="polite"><span class="knowledge-gain-chip" id="knowledgeGainChip"></span></div>
    ${oppBar}
    <div class="question-row"><div id="knowledgeQuestionText" class="knowledge-question-card"></div></div>
    <div class="knowledge-options-grid" id="knowledgeOptionsGrid">${[0, 1, 2, 3].map((i) => `<button type="button" class="knowledge-option-btn" data-idx="${i}" disabled></button>`).join('')}</div>
    <button type="button" class="btn-playful btn-playful-outline knowledge-hint-button" id="knowledgeHintButton" disabled>💡 Hint: hilangkan 2 opsi salah</button>
    <details class="knowledge-recap" id="knowledgeRecap" open style="display:none;">
      <summary class="knowledge-recap-title"><span data-recap-status>📖 Recap soal sebelumnya</span><span class="knowledge-recap-toggle" aria-hidden="true"></span></summary>
      <div class="knowledge-recap-body"><p class="knowledge-recap-q" data-recap-q></p>
        <p class="knowledge-recap-a"><span class="knowledge-recap-label">Jawaban benar:</span> <b data-recap-a></b></p>
        <p class="knowledge-recap-expl" data-recap-e></p></div>
    </details>`);

  const paintOptions = () => {
    if (!s?.current) return;
    const q = s.current;
    opts().forEach((b, i) => {
      b.className = 'knowledge-option-btn'; b.style.visibility = s!.removed.includes(i) ? 'hidden' : ''; b.disabled = s!.removed.includes(i);
      b.removeAttribute('aria-expanded');
      const wrong = s!.wrongMarked.includes(i), open = s!.expanded.has(i);
      b.innerHTML = `<span class="kn-opt-text">${esc(q.options[i] ?? '')}</span>` + (wrong
        ? `<span class="kn-opt-cue">${open ? '▴ Tutup' : 'ⓘ Cek penjelasan'}</span><span class="kn-opt-explain"${open ? '' : ' hidden'}>${esc(q.explanations?.[i] ?? 'Penjelasan buat opsi ini belum ada.')}</span>` : '');
      if (wrong) { b.classList.add('is-wrong'); b.classList.toggle('is-open', open); b.setAttribute('aria-expanded', String(open)); }
    });
    $<HTMLButtonElement>('#knowledgeHintButton')!.disabled = !s.canHint;
  };
  const paintQ = () => {
    if (!s?.current) return;
    $('#knowledgeQuestionText')!.textContent = s.current.question;
    paintOptions();
    $('[data-prog]')!.textContent = `Skor: ${sc(s.score)}`;
    const rc = $('#knowledgeRecap')!;
    if (!last) rc.style.display = 'none';
    else {
      $('[data-recap-status]')!.textContent = last.status === 'correct' ? '📖 Recap soal sebelumnya · ✅ Jawabanmu benar' : '📖 Recap soal sebelumnya · 💀 Soal hangus';
      $('[data-recap-q]')!.textContent = last.q.question;
      $('[data-recap-a]')!.textContent = last.q.options[last.q.correctIndex] ?? '';
      $('[data-recap-e]')!.textContent = last.q.explanations?.[last.q.correctIndex] ?? 'Penjelasan buat jawaban ini belum ada.';
      rc.style.display = 'block';
    }
  };
  const gain = (text: string, tone: string) => {
    const g = $('#knowledgeGainChip')!; g.textContent = text; g.className = 'knowledge-gain-chip';
    void g.offsetWidth; g.classList.add(tone, 'is-visible');
  };
  const dt = (n: number) => sc(n / 10);
  const streakFx = (bonus: number) => {
    const level = bonus >= 100 ? 3 : bonus >= 70 ? 2 : 1;
    const fx = $('#knowledgeStreakFx'), view = $('.view');
    if (fx) { fx.className = 'streak-fx'; void fx.offsetWidth; fx.classList.add(`is-lvl-${level}`, 'is-on'); }
    if (view) { view.classList.remove('is-streak-shake', 'shake-1', 'shake-2', 'shake-3'); void view.offsetWidth; view.classList.add('is-streak-shake', `shake-${level}`); after(c, 700, () => view.classList.remove('is-streak-shake', 'shake-1', 'shake-2', 'shake-3')); }
    try { navigator.vibrate?.(level === 1 ? [80] : level === 2 ? [90, 40, 90] : [120, 40, 120, 40, 200]); } catch { /* abaikan */ }
  };
  const tick = () => {
    if (!s) return;
    if (s.over) { finish(); return; }
    gl?.check(s.score, s.remainingSec <= G2.duration * LATE_FRACTION);
    const rem = Math.ceil(s.remainingSec);
    $('#knowledgeTimer')!.textContent = formatDuration(rem);
    $('#knowledgeTimerBarFill')!.style.width = `${(1 - s.remainingSec / G2.duration) * 100}%`;
    if (duel) {
      paintOpp(c, duel.opp());
      duel.sync({ score: s.score, correct: s.correct, burned: s.burned, hints: s.hints, accuracy: s.answered ? Math.round((s.correct / s.answered) * 100) : 0 });
    }
  };
  /** Nyala beruntun tetap ada sampai tingkat berikutnya, atau hilang saat beruntun putus. */
  const aura = () => {
    const el = $('#knowledgeStreakAura'); if (!el || !s) return;
    const level = s.streak >= 15 ? 3 : s.streak >= 10 ? 2 : s.streak >= 5 ? 1 : 0;
    const cls = level ? `streak-aura is-lvl-${level}` : 'streak-aura';
    if (el.className !== cls) el.className = cls;
  };
  const resolveNext = (ms: number) => {
    $('[data-prog]')!.textContent = `Skor: ${sc(s!.score)}`;
    $<HTMLButtonElement>('#knowledgeHintButton')!.disabled = true;
    after(c, ms, () => { if (!s || s.over) return; s.advance(); paintQ(); if (duel) duel.sync({ score: s.score, correct: s.correct, burned: s.burned, hints: s.hints, accuracy: s.answered ? Math.round((s.correct / s.answered) * 100) : 0 }, true); });
  };
  const choose = (i: number) => {
    if (!s?.current) return;
    const q = s.current, had = s.streak;
    const r = s.choose(i);
    if (r.kind === 'ignored') return;
    aura();
    const b = opts()[i]!;
    if (r.kind === 'toggle') {
      audio.click();
      const exp = b.querySelector<HTMLElement>('.kn-opt-explain'), cue = b.querySelector('.kn-opt-cue');
      if (exp && cue) { exp.hidden = !r.open; b.classList.toggle('is-open', r.open); b.setAttribute('aria-expanded', String(r.open)); cue.textContent = r.open ? '▴ Tutup' : 'ⓘ Cek penjelasan'; }
      return;
    }
    if (r.kind === 'correct') {
      audio.correct(); b.classList.add('is-correct'); opts().forEach((x) => { x.disabled = true; });
      gain(`+${dt(r.gain)}${r.bonus ? ` · bonus +${dt(r.bonus)} 🔥` : ''}`, r.bonus ? 'is-bonus' : 'is-gain');
      if (r.bonus) streakFx(r.bonus);
      last = { q, status: 'correct' };
      resolveNext(450); return;
    }
    audio.wrong();
    if (r.kind === 'burned') {
      b.classList.add('is-wrong'); opts().forEach((x) => { x.disabled = true; });
      opts()[q.correctIndex]?.classList.add('is-correct');
      gain('−1,0 soal hangus 💀', 'is-loss');
      last = { q, status: 'burned' };
      resolveNext(650); return;
    }
    if (had > 0) gain('Beruntun putus', 'is-break');
    paintOptions();
  };
  const hint = () => {
    if (!s) return;
    const had = s.streak;
    if (!s.useHint()) return;
    aura();
    audio.hint(); paintOptions();
    if (had > 0) gain('Beruntun putus', 'is-break');
  };
  const finish = () => {
    gl?.stop();
    if (!s || c.dead) return;
    c.timers.forEach((t) => clearInterval(t)); c.timers.clear();
    router.clearGuard();
    const acc = s.answered ? Math.round((s.correct / s.answered) * 100) : 0;
    if (duel) { duel.finish({ score: s.score, correct: s.correct, burned: s.burned, hints: s.hints, accuracy: acc }); return; }
    const cand: BoardRow = {
      name: store.profile().name, avatar: store.profile().avatar, score: s.score, correct: s.correct, hints: s.hints,
      burned: s.burned, count: s.answered, meta: { label: `${s.correct} benar · ${s.hints} hint · ${s.burned} hangus` }
    };
    store.recordActivity({ game: 'knowledge', label: `${cfg.title} · 60 detik`, value: `${sc(s.score)} poin` });
    const st = s;
    void endModal(cfg, c, 1, cand, {
      title: "⏰ Time's up!", saveLabel: '💾 Simpan Skor',
      stats: `<div class="end-game-stat end-game-stat-main">🏅 Skor: <span>${sc(st.score)}</span></div>
        <div class="end-game-stat">✅ Jawaban benar: <span>${st.correct}</span></div>
        <div class="end-game-stat">💡 Hint dipakai: <span>${st.hints}</span></div>
        <div class="end-game-stat">💀 Soal hangus: <span>${st.burned}</span></div>`,
      insight: (rows) => insightScore(boardKey(cfg, 1), cand, rows), again: () => playRapid(cfg, c, bank)
    });
  };

  const sig = c.ac.signal;
  bindExit(c, () => dashboard(cfg, c, 1), duel);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const o = t.closest<HTMLElement>('.knowledge-option-btn'); if (o) { choose(Number(o.dataset.idx)); return; }
    if (t.closest('#knowledgeHintButton')) hint();
  }, { signal: sig });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.qo-layer .modal')) return;
    const k = KEYS[e.key.toLowerCase()];
    if (k !== undefined) { e.preventDefault(); choose(k); }
    else if (e.key.toLowerCase() === 'h') { e.preventDefault(); hint(); }
  }, { signal: sig });

  gate(c, duel ? duel.leave : noop, () => {
    s = new RapidSession(duel ? (duel.questions as ChoiceQuestion[]).slice() : buildCategoryQuestions(bank, G2.buffer, g2Used, mulberry32(`session-${Date.now()}-${Math.random()}`)), perf, more);
    paintQ(); tick(); every(c, 100, tick);
  }, duel);
}

/* ============================ Hasil: modal selesai + simpan ============================ */
interface EndOpts { title: string; saveLabel: string; stats: string; insight(rows: BoardRow[]): Insight; again(): void }

async function endModal(cfg: QuizConfig, c: Ctl, count: number, cand: BoardRow, o: EndOpts): Promise<void> {
  const key = boardKey(cfg, count);
  const { rows } = await loadBoard(key).catch(() => ({ rows: [] as BoardRow[] }));
  if (c.dead) return;
  const ins = o.insight(rows);
  const guest = !store.isRegistered();
  if (guest) ins.details = ins.details.filter((d) => d.icon !== '💾');
  audio.finish(ins.qualifies ? 'win' : 'lose');
  if (ins.qualifies) qoConfetti();
  // Papan penuh dan hasil di bawah peringkat terakhir: menyimpan tidak ada gunanya.
  const useless = rows.length >= BOARD_MAX && !ins.qualifies;
  let saved = false;
  const m = layer(c, qoModal({
    title: o.title, static: true, closeButton: false, bodyCls: 'text-center', footerCls: 'flex-wrap justify-content-center gap-2',
    body: `${o.stats}${insightHtml(ins)}${guest && enabled() && !useless ? '<p class="tiny muted" data-profile-note>Belum punya profil. Buat profil dulu supaya skormu bisa disimpan ke papan global.</p>' : ''}`,
    footer: `${useless ? '' : guest ? (enabled() ? '<button type="button" class="btn-playful btn-playful-success" data-profile>👤 Buat Profil &amp; Simpan Skor</button>' : '') : `<button type="button" class="btn-playful btn-playful-success" data-save>${o.saveLabel}</button>`}
      <button type="button" class="btn-playful btn-playful-secondary" data-again>🔁 Main Lagi</button>
      <button type="button" class="btn-playful btn-playful-outline" data-dash>🏠 Dashboard</button>`
  }));
  /* Simpan langsung dengan identitas profil (tanpa isi nama/avatar lagi). */
  const doSave = async (sv: HTMLButtonElement): Promise<void> => {
    if (saved || sv.disabled) return;
    const pr = store.profile();
    sv.disabled = true; sv.textContent = 'Menyimpan...';
    const r = store.addScore(key, { ...cand, name: pr.name, avatar: pr.avatar });
    const res = await r.saved;
    reportSave(res);
    if (res.ok || res.skipped) { saved = true; sv.textContent = '✅ Tersimpan'; } else { sv.disabled = false; sv.textContent = o.saveLabel; }
  };
  m.el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-dash]')) { m.close(); dashboard(cfg, c, count); return; }
    if (t.closest('[data-again]')) { m.close(); o.again(); return; }
    const sv = t.closest<HTMLButtonElement>('[data-save]');
    if (sv) { void doSave(sv); return; }
    const pf = t.closest<HTMLButtonElement>('[data-profile]');
    if (pf && !pf.disabled) void (async () => {
      pf.disabled = true;
      const ok = await createProfileFirst().catch(() => false);
      if (!ok) { pf.disabled = false; return; }
      m.el.querySelector('[data-profile-note]')?.remove();
      pf.removeAttribute('data-profile'); pf.setAttribute('data-save', ''); pf.disabled = false; pf.textContent = o.saveLabel;
      await doSave(pf);
    })();
  });
}

