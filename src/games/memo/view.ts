import { router, type Route } from '../../core/router';
import { store } from '../../core/store';
import { audio } from '../../core/audio';
import { confetti, countdown, modal, toast } from '../../core/ui';
import { esc } from '../../core/util';
import { handleDuelClick, type MemoDuelCtx, type MemoDuelDeps } from './duel';
import { formatScore, shell } from './layout';
import { enabled as cloudEnabled } from '../../core/cloud';
import type { BoardRow } from '../../engine/rank';
import * as Core from './core';
import { MemoRun, makeCfg, type Style } from './session';
import { Phases } from './phases';
import type { LbOpts } from '../../core/leaderboard';
import { exitGame, lobbyBind, lobbyHtml, type LobbyOpts } from '../../core/lobby';
import { ACH, localBoard, remoteKey } from './data';
import { checkName, fetchBoard, fetchMemoDuelWins, getProfile, registerProfile, saveSession, type MemoProfile, type MemoSave } from './cloud';
import type { Item, Round, Session, SessionStatus } from './types';

/* ===================== Data tampilan ===================== */
const MODES = Core.MODES as string[];
const MODE_STYLE: Record<string, { glyph: string; color: string }> = {
  snapshot: { glyph: '◫', color: '#ffd479' }, sequence: { glyph: '⌁', color: '#62c9ff' }, glitch: { glyph: '◈', color: '#5de0c2' },
  copycat: { glyph: '☄', color: '#ff79c6' }, echo: { glyph: '◉', color: '#b18cff' }, mindtrap: { glyph: '✦', color: '#ff8a5b' }
};
const DIFF_NAME: Record<string, string> = { easy: 'Mudah', normal: 'Normal', hard: 'Sulit', expert: 'Ahli' };
const MOD_GLYPH: Record<string, string> = { reverse: '↺', doubleRecall: '⑂', distraction: '✳', falseFamiliarity: '◐', interference: '≈' };
const ROUNDS = [10, 20, 30];
const modeName = (id: string): string => (Core.MODE_INFO as Record<string, { name: string }>)[id]?.name ?? id.toUpperCase();
const diffLabel = (d: string): string => `${DIFF_NAME[d] ?? d} ×${Number((Core.DIFF_INFO as Record<string, { mult: number }>)[d]?.mult ?? 1).toFixed(1).replace('.', ',')}`;
const modInfo = (id: string): { name: string; desc: string } => (Core.MODIFIERS as Record<string, { name: string; desc: string }>)[id] ?? { name: id, desc: '' };
const STYLE_LABEL: Record<string, string> = { practice: 'Latihan', standard: 'Main solo', daily: 'Tantangan harian', endless: 'Endless', boss: 'Boss', duel: 'Duel' };
const dailySeed = (): string => `memo-daily-${Core.dateKey()}`;

/* Pengaturan lobi bertahan selama tab terbuka. */
const prefs = { mode: MODES[0]!, diff: 'normal', rounds: 10, mods: [] as string[] };

interface Ctl { host: HTMLElement; ac: AbortController; cleanups: Set<() => void>; dead: boolean }
const makeCtl = (host: HTMLElement): Ctl => ({ host, ac: new AbortController(), cleanups: new Set(), dead: false });
function reset(c: Ctl): void {
  c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } });
  c.cleanups.clear();
  c.ac.abort(); c.ac = new AbortController();
  router.clearGuard();
}
function dispose(c: Ctl): void { c.dead = true; reset(c); }

export function memoRoute(): Route {
  let ctl: Ctl | null = null;
  return {
    title: 'Memo Mayhem',
    render(host) { if (ctl && !ctl.dead) dispose(ctl); ctl = makeCtl(host); lobby(ctl); },
    cleanup() { if (ctl) dispose(ctl); ctl = null; }
  };
}

/* ===================== Lobi ===================== */
function lobby(c: Ctl): void {
  reset(c);
  const guest = !store.isRegistered();
  const memoLb = (): LbOpts => {
    const cache = new Map<string, BoardRow[]>();
    const merged = (tabKey: string): (() => Promise<BoardRow[]>) => async () => {
      const hit = cache.get(tabKey); if (hit) return hit;
      const [kind, val] = tabKey.split(':') as [string, string];
      const modes = kind === 'mode' ? [val] : MODES, diffs = kind === 'diff' ? [val] : Object.keys(DIFF_NAME), rounds = kind === 'rounds' ? [Number(val)] : ROUNDS;
      const keys: string[] = [];
      for (const m of modes) for (const d of diffs) for (const r of rounds) keys.push(remoteKey({ type: 'standard', mode: m, diff: d, plannedRounds: r, dateKey: null }));
      const all = await Promise.all(keys.map((k) => fetchBoard(k, 10).then((r) => (r.ok ? r.rows : [])).catch(() => [] as BoardRow[])));
      const best = new Map<string, BoardRow>();
      for (const r of all.flat()) { const id = String(r.uid || r.name); const old = best.get(id); if (!old || (r.score ?? 0) > (old.score ?? 0)) best.set(id, r); }
      const out = [...best.values()].sort((x, y) => (y.score ?? 0) - (x.score ?? 0)).slice(0, 10);
      cache.set(tabKey, out); return out;
    };
    const ico = (m: string): string => `<span style="color:${MODE_STYLE[m]!.color}">${MODE_STYLE[m]!.glyph}</span>`;
    return {
      title: 'Pengingat terbaik', hint: 'Skor tertinggi per kategori. Papan duel menghitung kemenangan.', globalOn: cloudEnabled(),
      tabs: [
        ...MODES.map((m) => ({ key: 'mode:' + m, label: modeName(m), group: 'mode', icon: ico(m), fetch: merged('mode:' + m), local: () => [] as BoardRow[] })),
        ...Object.keys(DIFF_NAME).map((d) => ({ key: 'diff:' + d, label: diffLabel(d), group: 'diff', fetch: merged('diff:' + d), local: () => [] as BoardRow[] })),
        ...ROUNDS.map((n) => ({ key: 'rounds:' + n, label: n + ' Ronde', group: 'rounds', fetch: merged('rounds:' + n), local: () => [] as BoardRow[] }))
      ],
      duel: { key: '__duel', label: 'Duel', fetch: () => fetchMemoDuelWins(), local: () => [] as BoardRow[] },
      value: (r) => `${formatScore(r.score ?? 0)} poin`, sub: (r) => r.meta?.label ?? ''
    };
  };
  const configPanels = (act: 'start' | 'create'): string => `
    <div class="memo-cfg">
      <section class="memo-cfg__panel" aria-label="Jenis tantangan"><h3>Jenis Tantangan</h3>
        <div class="memo-cfg__modes" role="group" aria-label="Jenis tantangan">${MODES.map((id) => { const st = MODE_STYLE[id]!;
          return `<button class="memo-mode${prefs.mode === id ? ' is-on' : ''}" type="button" data-mode="${id}" aria-pressed="${prefs.mode === id}" style="--mc:${st.color}"><span class="memo-mode__g" aria-hidden="true">${st.glyph}</span><strong>${esc(modeName(id))}</strong></button>`; }).join('')}</div></section>
      <section class="memo-cfg__panel" aria-label="Kesulitan dan jumlah ronde"><h3>Kesulitan</h3>
        <div class="seg memo-cfg__seg" role="group" aria-label="Kesulitan">${Object.keys(DIFF_NAME).map((d) => `<button type="button" class="seg__b${prefs.diff === d ? ' is-on' : ''}" data-diff="${d}" aria-pressed="${prefs.diff === d}">${esc(diffLabel(d))}</button>`).join('')}</div>
        <h3>Jumlah Ronde</h3>
        <div class="seg memo-cfg__seg memo-cfg__seg--3" role="group" aria-label="Jumlah ronde">${ROUNDS.map((n) => `<button type="button" class="seg__b${prefs.rounds === n ? ' is-on' : ''}" data-rounds="${n}" aria-pressed="${prefs.rounds === n}">${n}</button>`).join('')}</div></section>
    </div>
    <div class="row memo-cfg__go">${act === 'start'
      ? '<button class="btn btn--primary btn--lg" type="button" data-start="standard">Main Solo</button>'
      : `<button class="btn btn--primary btn--lg" type="button" data-duel-create ${cloudEnabled() && !guest ? '' : 'disabled'}>Buat Room</button>`}</div>`;
  const o: LobbyOpts = {
    title: 'Memo Mayhem', desc: 'Ingat. Kenali. Kalahkan lupa. Enam jenis tantangan memori, empat tingkat kesulitan, dan tiga pilihan jumlah ronde. Main solo atau duel online.',
    note: guest ? 'Mode tamu: skor tidak masuk papan global. Duel memerlukan profil.' : undefined,
    lb: memoLb(),
    rules: { title: 'Aturan permainan', html: `<ul><li>Skor ronde: dasar 100 × kesulitan × kombo, ditambah bonus kecepatan dan bonus sempurna.</li><li>Solo: nyawa dan petunjuk tak terbatas.</li><li>Duel 1v1: dua pemain mendapat ronde yang sama, tanpa petunjuk dan tanpa nyawa. Skor tertinggi menang.</li><li>Kemenangan duel bernilai 1 poin di papan DUEL.</li></ul>` },
    help: { title: 'Cara bermain', html: `<ol><li>Tekan Main Solo, pilih jenis tantangan, kesulitan, dan jumlah ronde.</li><li>Perhatikan pola yang ditampilkan, lalu ulangi atau kenali sesuai tantangan.</li><li>Duel 1v1: Buat Room lalu bagikan kode, atau Gabung Room dengan kode lawan.</li></ol>` },
    solo: () => ({ title: 'Main Solo', hint: 'Pilih tantangan, kesulitan, dan jumlah ronde.', html: configPanels('start'), wide: true }),
    duelCreate: () => ({ title: 'Buat Room', hint: 'Lawan mendapat ronde yang sama.', html: configPanels('create'), wide: true }),
    duelJoin: () => ({ title: 'Gabung Room', hint: 'Masukkan kode room dari lawan.', html: `<div class="row"><button class="btn btn--primary btn--lg" type="button" data-duel-join ${cloudEnabled() && !guest ? '' : 'disabled'}>Masukkan kode room</button></div>${guest ? '<p class="note" role="note">Buat profil di Beranda dulu untuk bermain duel online.</p>' : ''}` })
  };
  c.host.innerHTML = shell(lobbyHtml(o));
  lobbyBind(c.host, o, () => !c.dead);
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-prof-register]')) { void openRegister(c); return; }
    if (t.closest('[data-exit]')) { void router.go('hub'); return; }
    if (handleDuelClick(t, c, duelDeps(c))) return;
    const m = t.closest<HTMLElement>('[data-mode]');
    const pick = (el: HTMLElement, attr: string, val: string, cls: string): void => {
      el.closest('.memo-cfg__panel')?.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((b) => { const on = b.getAttribute(attr) === val; b.classList.toggle(cls, on); b.setAttribute('aria-pressed', String(on)); });
    };
    if (m) { audio.click(); prefs.mode = m.dataset.mode!; pick(m, 'data-mode', prefs.mode, 'is-on'); return; }
    const d = t.closest<HTMLElement>('[data-diff]');
    if (d) { audio.click(); prefs.diff = d.dataset.diff!; pick(d, 'data-diff', prefs.diff, 'is-on'); return; }
    const r = t.closest<HTMLElement>('[data-rounds]');
    if (r) { audio.click(); prefs.rounds = Number(r.dataset.rounds); pick(r, 'data-rounds', String(prefs.rounds), 'is-on'); return; }
    const mo = t.closest<HTMLElement>('[data-mod]');
    if (mo) {
      audio.click();
      const id = mo.dataset.mod!;
      prefs.mods = prefs.mods.includes(id) ? prefs.mods.filter((x) => x !== id) : [...prefs.mods, id];
      lobby(c); return;
    }
    const s = t.closest<HTMLElement>('[data-start]');
    if (s) startStyle(c, s.dataset.start as Style);
  }, { signal: c.ac.signal });
}

function profileHtml(p: MemoProfile): string {
  const st = p.st;
  const acc = st.sessions ? Math.round((st.accSumP / st.sessions) / 10) : 0;
  return `<h2>Profil Memo</h2><p><strong data-prof-name>${esc(p.icon)} ${esc(p.name)}</strong> <span class="muted">· ${st.sessions} sesi</span></p>
    <div class="stats">
      <div class="stat"><span>Skor terbaik</span><strong>${formatScore(st.bestScore)}</strong></div>
      <div class="stat"><span>Akurasi rata-rata</span><strong>${acc}%</strong></div>
      <div class="stat"><span>Kombo terbaik</span><strong>${st.bestCombo}</strong></div>
      <div class="stat"><span>Menang duel</span><strong>${st.duelWins}/${st.duels}</strong></div>
    </div>
    <ul class="memo-ach" aria-label="Pencapaian">${ACH.map((a) => { const on = !!p.ach[a.id];
      return `<li class="memo-ach__i${on ? ' is-on' : ''}" title="${esc(a.desc)}"><span aria-hidden="true">${on ? a.icon : '🔒'}</span><span><strong>${esc(a.name)}</strong><small>${esc(a.desc)}</small></span><span class="sr">${on ? 'Terbuka' : 'Terkunci'}</span></li>`; }).join('')}</ul>`;
}

function loadProfile(c: Ctl): void {
  const box = c.host.querySelector<HTMLElement>('[data-memo-prof]');
  const uid = store.profile().uid;
  if (!box || !uid) return;
  void getProfile(uid).then((r) => {
    if (c.dead || !box.isConnected) return;
    if (r.ok) box.innerHTML = profileHtml(r.profile);
    else if (r.missing) box.innerHTML = '<h2>Profil Memo</h2><p class="tiny muted">Profil Memo dibuat otomatis setelah sesi pertama yang tersimpan. Atau pilih nama sendiri sekarang. Nama tidak bisa diubah setelah terdaftar.</p><button class="btn" type="button" data-prof-register>Daftarkan nama Memo</button>';
    else box.innerHTML = `<h2>Profil Memo</h2><p class="tiny muted">Profil belum bisa dimuat: ${esc(r.reason)}</p>`;
  });
}

async function openRegister(c: Ctl): Promise<void> {
  const me = store.profile();
  if (!store.isRegistered() || !me.uid) { toast({ title: 'Profil diperlukan', msg: 'Buat profil pemain dulu untuk mendaftarkan nama Memo.', type: 'info' }); return; }
  const body = document.createElement('form');
  body.noValidate = true;
  body.innerHTML = `<label class="field">Nama Memo
    <input name="name" maxlength="14" autocomplete="nickname" spellcheck="false" enterkeyhint="done" value="${esc(me.name)}" required></label>
    <p class="field__err" data-err role="alert" hidden></p><p class="tiny muted">Dipakai di papan Memo. Setelah terdaftar, nama tidak bisa diubah.</p>`;
  await modal({
    title: 'Nama profil Memo Mayhem', subtitle: '3–14 karakter · huruf, angka, spasi, _ . atau -', body,
    actions: [{ label: 'Batal', value: false, variant: 'ghost' }, { label: 'Daftarkan', value: true, variant: 'primary' }],
    onMount: (root, close) => {
      const btn = root.querySelector<HTMLButtonElement>('[data-i="1"]')!;
      const input = body.querySelector<HTMLInputElement>('input')!;
      const err = body.querySelector<HTMLElement>('[data-err]')!;
      input.focus();
      const fail = (m: string) => { err.hidden = false; err.textContent = m; btn.disabled = false; btn.textContent = 'Daftarkan'; input.focus(); };
      const go = async () => {
        err.hidden = true; btn.disabled = true; btn.textContent = 'Memeriksa…';
        const chk = await checkName(input.value, me.uid!);
        if (!chk.ok) { fail(chk.reason); return; }
        if (!chk.free) { fail('Nama itu sudah dipakai pemain lain. Pilih nama Memo lain.'); return; }
        const res = await registerProfile(chk.name, { uid: me.uid!, icon: me.avatar });
        if (!res.ok) { fail(res.reason); return; }
        close(true);
        toast({ title: 'Profil Memo tersimpan', msg: res.existing ? `Nama Memo tetap: ${res.name}` : `Nama Memo: ${res.name}`, type: 'success' });
        if (!c.dead) loadProfile(c);
      };
      btn.addEventListener('click', (e) => { e.stopImmediatePropagation(); void go(); }, true);
      body.addEventListener('submit', (e) => { e.preventDefault(); void go(); });
    }
  });
}


function boardList(rows: Array<{ name?: string; avatar?: string; score?: number; meta?: { label?: string } }>): string {
  if (!rows.length) return '<p class="empty">Belum ada skor. Selesaikan satu sesi.</p>';
  return `<ol class="board">${rows.map((r, i) => `<li><span class="board__rank">#${i + 1}</span>
    <span class="board__who"><span aria-hidden="true">${esc(r.avatar ?? '🦊')}</span> ${esc(r.name ?? 'Pemain')}</span>
    <strong>${formatScore(r.score ?? 0)} poin</strong><small>${esc(r.meta?.label ?? '')}</small></li>`).join('')}</ol>`;
}

const duelDeps = (c: Ctl): MemoDuelDeps => ({
  prefs: () => prefs,
  play: (ctx) => playDuel(c, ctx),
  back: () => lobby(c)
});

function playDuel(c: Ctl, ctx: MemoDuelCtx): void {
  const cfg = makeCfg('duel', { mode: ctx.mode, diff: ctx.diff, rounds: ctx.count, seed: ctx.seed });
  play(c, new MemoRun(cfg, ctx.questions), 'duel', ctx);
}

function startStyle(c: Ctl, style: Style): void {
  const cfg = makeCfg(style, {
    mode: prefs.mode, diff: prefs.diff, rounds: prefs.rounds, mods: prefs.mods,
    seed: style === 'daily' ? dailySeed() : undefined
  });
  play(c, new MemoRun(cfg), style);
}

/* ===================== Permainan ===================== */
type Stage = 'brief' | 'observe' | 'transition' | 'recall' | 'feedback';

function play(c: Ctl, run: MemoRun, style: Style, duel?: MemoDuelCtx): void {
  if (duel) { c.ac.abort(); c.ac = new AbortController(); router.clearGuard(); } else reset(c);
  const ph = new Phases();
  let stage: Stage = 'brief';
  let stepName = '';
  let steps: string[] = [];
  let stepIdx = 0;
  let miniDone = false;
  let hintBusy = false;
  let rhythmTimer: ReturnType<typeof setTimeout> | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const alive = (): boolean => !c.dead && !over;
  let over = false;
  const later = (ms: number, fn: () => void) => { const t = setTimeout(() => { timers.delete(t); if (alive()) fn(); }, ms); timers.add(t); };

  router.setGuard(duel
    ? { title: 'Tinggalkan duel?', body: 'Duel akan dibatalkan dan lawan diberi tahu.', confirmLabel: 'Ya, keluar', onAbort: () => { stopAll(); duel.leave(); } }
    : { title: 'Keluar dari sesi Memo?', body: 'Skor dan ronde yang sedang berjalan belum disimpan.', confirmLabel: 'Ya, keluar', onAbort: () => { stopAll(); } });

  let last = performance.now();
  const tick = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(100, now - last); last = now;
    if (!alive()) return;
    ph.tick(dt);
    timerUi();
    if (duel) { const o = q('[data-opp]'); const t = duel.opp(); if (o && o.textContent !== t) o.textContent = t; }
  }, 40);
  function stopAll(): void {
    over = true; clearInterval(tick); timers.forEach(clearTimeout); timers.clear();
    if (rhythmTimer) clearTimeout(rhythmTimer);
    ph.stop();
  }
  c.cleanups.add(stopAll);

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => c.host.querySelector<T>(sel);
  const stageEl = (): HTMLElement | null => q('[data-stage]');
  const round = (): Round => run.round!;

  /* ---- kerangka layar ---- */
  function shellHtml(): string {
    const r = round();
    const ms = MODE_STYLE[r.mode]!;
    const tag = run.type === 'boss' ? `Fase ${(r.phase ?? 0) + 1} · ${esc(String((Core.BOSS_PHASES as Array<{ title: string }>)[r.phase ?? 0]?.title ?? '').replace(/^Fase \d+\s*·\s*/, ''))}`
      : run.type === 'endless' ? `Gelombang ${run.roundIndex + 1}` : run.type === 'daily' ? 'Harian' : run.type === 'duel' ? 'Duel' : 'Latihan';
    return shell(`
      <section class="panel memo-hud" aria-label="Status sesi">
        <div class="row"><span class="badge">${esc(tag)}</span><span class="badge" style="--mc:${ms.color}">${ms.glyph} ${esc(modeName(r.mode))}</span><span class="badge">${esc(diffLabel(r.diff))}</span></div>
        <div class="stats stats--grid">
          <div class="stat"><span>Ronde</span><strong>${run.roundIndex + 1}${run.finiteRounds ? ` / ${run.totalRounds}` : ''}</strong></div>
          <div class="stat"><span>Skor</span><strong data-score>${formatScore(run.score)}</strong></div>
          <div class="stat"><span>Kombo</span><strong data-combo>${run.combo}×</strong></div>
          ${run.lives !== Infinity ? `<div class="stat"><span>Nyawa</span><strong data-lives>${run.lives}</strong></div>` : ''}
          <div class="stat"><span>Waktu</span><strong data-time aria-hidden="true">—</strong></div>
        </div>
        <div class="bar" aria-hidden="true"><i data-bar style="width:100%"></i></div>
        ${duel ? '<p class="opp" data-opp role="status"></p>' : ''}
      </section>
      <section class="panel memo-stage" data-stage aria-live="polite"></section>
      <div class="row memo-tools">
        ${duel ? '' : '<button class="btn btn--ghost" type="button" data-hint>✧ Petunjuk <span data-hintn></span></button>'}
        ${r.mods.length ? `<span class="tiny muted">Modifier: ${r.mods.map((id) => `${MOD_GLYPH[id] ?? '✦'} ${esc(modInfo(id).name)}`).join(' · ')}</span>` : ''}
      </div>`, STYLE_LABEL[style] ?? '');
  }

  function updateHud(): void {
    const set = (sel: string, v: string) => { const el = q(sel); if (el) el.textContent = v; };
    set('[data-score]', formatScore(run.score)); set('[data-combo]', `${run.combo}×`);
    if (run.lives !== Infinity) set('[data-lives]', String(run.lives));
    const hb = q<HTMLButtonElement>('[data-hint]');
    if (hb) {
      hb.disabled = stage !== 'recall' || hintBusy || run.hintsLeft <= 0;
      const n = q('[data-hintn]'); if (n) n.textContent = run.hintsLeft === Infinity ? '(∞)' : `(${run.hintsLeft})`;
    }
  }
  function timerUi(): void {
    const p = ph.phase;
    const t = q('[data-time]'), b = q<HTMLElement>('[data-bar]');
    if (!t || !b) return;
    if (!p) { t.textContent = '—'; b.style.width = '100%'; return; }
    const left = Math.max(0, p.dur - p.t);
    t.textContent = p.name === 'recall' ? (left / 1000).toFixed(1) : String(Math.ceil(left / 1000));
    b.style.width = `${p.dur ? (left / p.dur) * 100 : 0}%`;
    b.parentElement?.classList.toggle('is-low', p.name === 'recall' && left / p.dur <= 0.25);
  }

  /* ---- alur ronde ---- */
  function beginRound(): void {
    const r = run.begin();
    stage = 'brief'; hintBusy = false;
    c.host.innerHTML = shellHtml();
    renderStage(); updateHud();
    ph.start('brief', r.mods.length || r.phaseTitle ? 2400 : 1500, { onEnd: observe });
  }
  function observe(): void {
    stage = 'observe';
    ph.start('observe', round().observeMs || 5000, { events: observeEvents(round()), onEnd: afterObserve });
    renderStage();
  }
  function afterObserve(): void {
    const r = round();
    steps = [r.mode === 'glitch' ? 'scan' : 'hide'];
    if (r.interference) steps.push('interference');
    if (r.delayMs) steps.push('delay');
    if (r.mini) steps.push('mini');
    stage = 'transition'; stepIdx = 0;
    runStep();
  }
  function runStep(): void {
    if (stepIdx >= steps.length) { startRecall(); return; }
    const r = round();
    stepName = steps[stepIdx]!;
    const next = () => { stepIdx += 1; runStep(); };
    const dur = stepName === 'hide' ? (steps.length === 1 ? 600 : 500) : stepName === 'scan' ? r.scanMs || 1400
      : stepName === 'interference' ? r.interference?.ms || 2200 : stepName === 'delay' ? r.delayMs || 3500 : r.mini?.ms || 7000;
    if (stepName === 'mini') {
      miniDone = false;
      (run as MemoRun & { resolveMini?: (ok: boolean) => void }).resolveMini = (ok) => { if (miniDone) return; miniDone = true; run.miniWrong = !ok; ph.stop(); next(); };
      ph.start('mini', dur, { onEnd: () => (run as MemoRun & { resolveMini: (ok: boolean) => void }).resolveMini(false) });
    } else ph.start(stepName, dur, { onEnd: next });
    renderStage();
  }
  function startRecall(): void {
    stage = 'recall';
    ph.start('recall', round().recallMs || 15000, { onEnd: () => submit(true) });
    renderStage(); updateHud();
    focusFirst();
  }
  function submit(timedOut: boolean, choice?: number): void {
    if (stage !== 'recall') return;
    if (rhythmTimer) { clearTimeout(rhythmTimer); rhythmTimer = null; }
    const elapsed = ph.stop();
    const res = run.answer({ timedOut, elapsedMs: elapsed, choice });
    if (res.correct) audio.correct(); else audio.wrong();
    stage = 'feedback';
    renderStage(); updateHud(); timerUi();
    duel?.sync(duelPatch());
    q('[data-next]')?.focus();
  }
  function next(): void {
    if (stage !== 'feedback') return;
    const end = run.advance();
    if (end) finish(end); else beginRound();
  }
  const duelPatch = () => ({ progress: Math.min(run.results.length, run.totalRounds), score: Math.round(run.score), correct: run.correct, mistakes: run.wrong, bestCombo: run.bestCombo });
  function finish(status: SessionStatus): void {
    stopAll();
    if (duel) {
      const p = store.profile();
      duel.finish(duelPatch(), run.summary(status, { name: p.name, avatar: p.avatar }));
      return;
    }
    finishRun(c, run, style, status);
  }

  /* ---- render tahap ---- */
  function renderStage(): void {
    const el = stageEl(); if (!el) return;
    el.className = `panel memo-stage is-${stage}`;
    el.innerHTML = stageHtml();
    if (stage === 'observe' && round().distraction) el.insertAdjacentHTML('beforeend', distraction(round()));
    updateHud();
  }
  function stageHtml(): string {
    const r = round();
    if (stage === 'brief') {
      return `<div class="memo-brief"><span class="memo-brief__g" aria-hidden="true">${MODE_STYLE[r.mode]!.glyph}</span>
        <h2>${esc(r.title ?? modeName(r.mode))}</h2><p class="muted">${esc(modeName(r.mode))} · ${esc(diffLabel(r.diff))}</p>
        ${r.mods.length ? `<div class="row">${r.mods.map((id) => `<span class="badge">${MOD_GLYPH[id] ?? '✦'} ${esc(modInfo(id).name)}</span>`).join('')}</div>` : ''}
        ${r.phaseTitle ? `<p class="note">👾 ${esc(r.phaseTitle)}</p>` : ''}</div>`;
    }
    if (stage === 'observe') return observeHtml(r);
    if (stage === 'transition') return transitionHtml(r, stepName);
    if (stage === 'recall') return recallHtml(r, run);
    return feedbackHtml(run);
  }

  /* ---- observasi: event bertarget ---- */
  function observeEvents(r: Round): Array<{ at: number; fn: () => void }> {
    const ev: Array<{ at: number; fn: () => void }> = [];
    const sc = r.scene as Record<string, any>;
    const big = (item: Item | null) => {
      const el = q('[data-big]'); if (!el) return;
      el.innerHTML = item ? `<span aria-hidden="true">${esc(item.g)}</span><strong>${esc(item.n ?? item.id ?? '')}</strong>` : '<span>· · ·</span>';
      if (item) el.style.setProperty('--stim', item.color ?? '#ffd479');
    };
    const dot = (i: number) => c.host.querySelectorAll<HTMLElement>('[data-dot]').forEach((d, k) => d.classList.toggle('is-now', k === i));
    const text = (v: string) => { const el = q('[data-act]'); if (el) el.textContent = v; };
    if (r.mode === 'sequence') {
      (sc.items as Item[] ?? []).forEach((item, i) => {
        const at = 500 + i * ((sc.step ?? 700) + (sc.gap ?? 220));
        ev.push({ at, fn: () => { big(item); dot(i); } }, { at: at + (sc.step ?? 700), fn: () => big(null) });
      });
    } else if (r.mode === 'copycat') {
      (sc.items as Item[] ?? []).forEach((item, i) => {
        const extra = sc.second && i >= sc.second.start ? 800 : 0;
        const at = 600 + i * ((sc.step ?? 800) + (sc.gap ?? 260)) + extra;
        if (sc.second && i === sc.second.start) ev.push({ at: Math.max(0, at - 600), fn: () => text('Tayangan ke-2') });
        ev.push({ at, fn: () => { big(item); dot(i); text(`${item.g ?? ''} ${item.n ?? ''}`); } }, { at: at + (sc.step ?? 800), fn: () => big(null) });
      });
    } else if (r.mode === 'echo' && sc.rhythm) {
      let t = 600, acc = 0;
      const total = (sc.rhythm as number[]).reduce((a, b) => a + b, 0) || 1;
      const beat = (pos: number) => {
        audio.note(330, 0.12, 'triangle');
        const pad = q('[data-pulse]'); pad?.classList.add('is-hit'); later(140, () => pad?.classList.remove('is-hit'));
        const line = q('[data-timeline]');
        if (line) { const i = document.createElement('i'); i.style.left = `${Math.max(0, Math.min(100, pos * 100))}%`; line.appendChild(i); }
      };
      ev.push({ at: t, fn: () => beat(0) });
      (sc.rhythm as number[]).forEach((iv) => { t += iv; acc += iv; const pos = acc / total; ev.push({ at: t, fn: () => beat(pos) }); });
    } else if (r.mode === 'echo') {
      const pool = [...(Core.ECHO_PADS as Item[]), ...(Core.ECHO_TIMBRES as Item[])] as Array<Item & { freq: number; wave: OscillatorType }>;
      (sc.items as Item[] ?? []).forEach((item, i) => {
        const at = 600 + i * ((sc.step ?? 700) + (sc.gap ?? 200));
        const pad = pool.find((p) => p.id === item.id);
        const lit = (on: boolean) => c.host.querySelectorAll<HTMLElement>('[data-pad]').forEach((el) => { if (el.dataset.pad === item.id) el.classList.toggle('is-lit', on); });
        ev.push({ at, fn: () => { lit(true); if (pad) audio.note(pad.freq, (sc.step ?? 700) / 1000 * 0.8, pad.wave); } }, { at: at + (sc.step ?? 700) * 0.75, fn: () => lit(false) });
      });
    } else if (r.mode === 'mindtrap') {
      let elapsed = 0;
      (sc.phases as Array<{ ms?: number } & Record<string, any>> ?? []).forEach((p) => {
        ev.push({ at: elapsed, fn: () => { const box = q('[data-facts]'); if (box) box.innerHTML = factsHtml(p); } });
        elapsed += p.ms ?? 0;
      });
    }
    return ev;
  }

  /* ---- hint ---- */
  function useHint(): void {
    if (stage !== 'recall' || hintBusy) return;
    const fx = run.hint('h' + Date.now());
    if (!fx) { toast({ title: 'Belum ada yang bisa dibantu', msg: 'Petunjuk tidak terpakai.', type: 'info' }); return; }
    audio.hint();
    if (fx.kind === 'rhythm') {
      hintBusy = true;
      const pad = q('[data-tap]');
      const pulse = () => { audio.note(330, 0.12, 'triangle'); pad?.classList.add('is-hit'); later(140, () => pad?.classList.remove('is-hit')); };
      pulse();
      let t = 0;
      (round().recall.intervals ?? []).forEach((iv) => { t += iv; later(t, pulse); });
      later(t + 200, () => { hintBusy = false; updateHud(); });
    } else renderStage();
    updateHud();
  }

  /* ---- input ---- */
  function toggleCell(cell: number): void {
    const sel = run.input.sel; const at = sel.indexOf(cell);
    if (at >= 0) sel.splice(at, 1);
    else { if (sel.length >= (round().recall.pick ?? 0)) { sel.shift(); run.input.corrections += 1; } sel.push(cell); }
    renderStage();
  }
  function pickSymbol(id: string): void {
    const rc = round().recall;
    const pool = (rc.pool ?? []) as Array<Item & { freq?: number; wave?: OscillatorType }>;
    const p = pool.find((x) => x.id === id);
    if (p?.freq) audio.note(p.freq, 0.25, p.wave ?? 'sine');
    if ((rc.need ?? 0) !== 1 && run.input.seq.length >= (rc.need ?? 0)) return;
    if (rc.need === 1) run.input.seq = [id]; else run.input.seq.push(id);
    if (run.input.seq.length >= (rc.need ?? 0)) { submit(false); return; }
    renderStage();
  }
  function tap(ts: number): void {
    const rc = round().recall;
    if (stage !== 'recall' || run.input.taps.length >= (rc.beats ?? 0)) return;
    run.input.taps.push(ts);
    audio.note(330, 0.12, 'triangle');
    const pad = q('[data-tap]'); pad?.classList.add('is-hit'); later(120, () => pad?.classList.remove('is-hit'));
    c.host.querySelectorAll('[data-beat]').forEach((d, i) => d.classList.toggle('is-on', i < run.input.taps.length));
    if (run.input.taps.length === rc.beats) {
      rhythmTimer = setTimeout(() => { rhythmTimer = null; if (alive()) submit(false); }, 350);
    }
  }

  const host = c.host;
  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-exit]')) { void exitGame(host, () => { c.cleanups.forEach((f) => { try { f(); } catch { /* abaikan */ } }); c.cleanups.clear(); lobby(c); }); return; }
    if (t.closest('[data-hint]')) { useHint(); return; }
    if (t.closest('[data-next]')) { next(); return; }
    if (t.closest('[data-stop]')) { run.stopped = true; finish('completed'); return; }
    const mini = t.closest<HTMLElement>('[data-mini]');
    if (mini && stage === 'transition' && stepName === 'mini') { (run as MemoRun & { resolveMini?: (ok: boolean) => void }).resolveMini?.(Number(mini.dataset.mini) === round().mini?.answer); return; }
    if (stage !== 'recall') return;
    const ch = t.closest<HTMLButtonElement>('[data-choice]');
    if (ch && !ch.disabled) { submit(false, Number(ch.dataset.choice)); return; }
    const cell = t.closest<HTMLElement>('[data-cell]');
    if (cell) { toggleCell(Number(cell.dataset.cell)); return; }
    const sym = t.closest<HTMLButtonElement>('[data-sym]');
    if (sym && !sym.disabled) { pickSymbol(sym.dataset.sym!); return; }
    if (t.closest('[data-clear-sel]') && run.input.sel.length) { run.input.sel = []; run.input.corrections += 1; renderStage(); return; }
    if (t.closest('[data-undo]') && run.input.seq.length) { run.input.seq.pop(); run.input.corrections += 1; renderStage(); return; }
    if (t.closest('[data-clear-seq]') && run.input.seq.length) { run.input.seq = []; run.input.corrections += 1; renderStage(); return; }
    if (t.closest('[data-clear-taps]')) {
      if (rhythmTimer) { clearTimeout(rhythmTimer); rhythmTimer = null; }
      run.input.taps = []; run.input.corrections += 1;
      host.querySelectorAll('[data-beat]').forEach((d) => d.classList.remove('is-on')); return;
    }
    if (t.closest('[data-submit-cell]') && run.input.sel.length === round().recall.pick) { submit(false); return; }
    if (t.closest('[data-submit-seq]') && run.input.seq.length === round().recall.need) { submit(false); }
  }, { signal: c.ac.signal });

  host.addEventListener('pointerdown', (e) => {
    const t = (e.target as HTMLElement).closest('[data-tap]');
    if (t && stage === 'recall') { e.preventDefault(); tap(e.timeStamp); }
  }, { signal: c.ac.signal });

  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (stage === 'feedback' && e.key === 'Enter') { e.preventDefault(); next(); return; }
    if (stage !== 'recall') return;
    const rc = round().recall;
    if (rc.type === 'choice') {
      const n = parseInt(e.key, 10);
      const idx = !Number.isNaN(n) && n >= 1 && n <= 8 ? n - 1 : /^[a-hA-H]$/.test(e.key) ? e.key.toLowerCase().charCodeAt(0) - 97 : -1;
      if (idx >= 0) { e.preventDefault(); c.host.querySelectorAll<HTMLButtonElement>('[data-choice]')[idx]?.click(); }
    } else if (rc.type === 'seq') {
      const n = parseInt(e.key, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= (rc.pool?.length ?? 0)) { e.preventDefault(); c.host.querySelectorAll<HTMLButtonElement>('[data-sym]')[n - 1]?.click(); }
    } else if (rc.type === 'rhythm' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault(); if (!e.repeat) tap(e.timeStamp);
    }
  }, { signal: c.ac.signal });

  function focusFirst(): void {
    const rc = round().recall;
    const sel = rc.type === 'choice' ? '[data-choice]:not(:disabled)' : rc.type === 'cells' ? '[data-cell]' : rc.type === 'seq' ? '[data-sym]:not(:disabled)' : '[data-tap]';
    c.host.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }

  if (duel) {
    c.host.innerHTML = shell('', 'Duel');
    const cd = countdown(c.host.querySelector<HTMLElement>('.game-shell')!, { from: Math.min(5, Math.max(1, Math.ceil((duel.startAt - Date.now()) / 1000))), hint: 'Duel dimulai', skippable: false });
    c.cleanups.add(() => cd.cancel());
    void cd.done.then((ok) => { if (ok && alive()) beginRound(); });
  } else beginRound();
}

/* ===================== Render tahap (murni) ===================== */
function obj(o: { shape: string; color: string }, small = false): string {
  const shape = Core.shapeById(o.shape) as { g: string; n: string };
  const color = Core.colorById(o.color) as { hex: string; n: string };
  return `<span class="memo-obj${small ? ' is-sm' : ''}" style="--cell:${esc(color.hex)}"><b aria-hidden="true">${esc(shape.g)}</b><small>${esc(`${shape.n} ${color.n}`)}</small></span>`;
}
function grid(cols: number, rows: number, cell: (i: number) => string, cls: string, tag: 'div' | 'button'): string {
  let h = `<div class="memo-grid ${cls}" style="--cols:${Number(cols) || 3};--rows:${Number(rows) || 3}">`;
  for (let i = 0; i < cols * rows; i++) h += `<${tag}${tag === 'button' ? ' type="button"' : ''} class="memo-cell" data-cell="${i}"${tag === 'div' ? ' data-static' : ''}>${cell(i)}</${tag}>`;
  return `${h}</div>`;
}
const head = (title: string, sub: string): string => `<div class="memo-head"><p class="kicker">${esc(sub)}</p><h2>${esc(title)}</h2></div>`;
function factsHtml(phase: Record<string, any>): string {
  return `<h3>${esc(phase.title)}</h3>${(phase.lines ?? []).map((l: Record<string, string>) => l.update
    ? `<div class="memo-fact is-update">${esc(l.update)}</div>`
    : `<div class="memo-fact"><span>${esc(l.name)}</span><strong>${esc(l.item)}</strong>${l.room ? `<small>${esc(l.room)}</small>` : ''}${l.color ? `<small><i style="background:${esc(l.colorHex)}"></i> ${esc(l.color)}</small>` : ''}</div>`).join('')}`;
}
function observeHtml(r: Round): string {
  const sc = r.scene as Record<string, any>;
  const cap = sc.caption || 'Amati baik-baik';
  if (r.mode === 'snapshot') {
    const by: Record<number, any> = {}; (sc.items ?? []).forEach((it: any) => { by[it.cell] = it; });
    return head(cap, 'Snapshot · amati') + grid(sc.cols, sc.rows, (i) => (by[i] ? obj(by[i]) : ''), 'is-scene', 'div');
  }
  if (r.mode === 'glitch') return head(cap, 'Glitch Hunter · amati') + grid(sc.cols, sc.rows, (i) => (sc.A[i] ? obj(sc.A[i]) : ''), 'is-scene', 'div');
  if (r.mode === 'mindtrap') return `<div class="memo-facts" data-facts>${factsHtml(sc.phases?.[0] ?? {})}</div>`;
  if (r.mode === 'echo' && sc.rhythm) return `${head(cap, 'Echo Chamber · dengarkan')}<div class="memo-rhythm"><button class="memo-pad-big" type="button" disabled data-pulse aria-hidden="true">🥁</button><div class="memo-timeline" data-timeline></div></div>`;
  if (r.mode === 'echo') {
    return `${head(cap, 'Echo Chamber · dengarkan')}<div class="memo-pads">${(r.recall.pool ?? []).map((p: any) =>
      `<div class="memo-pad" data-pad="${esc(p.id)}" style="--sym:${esc(p.color ?? '#9d8cff')}"><span aria-hidden="true">${esc(p.g)}</span><small>${esc(p.n)}</small></div>`).join('')}</div>`;
  }
  return `${head(cap, `${modeName(r.mode)} · amati`)}<div class="memo-dots">${(sc.items ?? []).map((_: unknown, i: number) => `<i data-dot="${i}"></i>`).join('')}</div>
    <div class="memo-big" data-big><span>· · ·</span></div><p class="tiny muted" data-act>${r.mode === 'copycat' ? 'Perhatikan gerakan Mimo.' : 'Stimulus tampil satu per satu.'}</p>`;
}
function transitionHtml(r: Round, step: string): string {
  if (step === 'scan') return '<div class="memo-scan"><span>📡 Memindai…</span><div class="memo-scan__bar"></div><p class="tiny muted">Adegan sedang diubah sistem.</p></div>';
  if (step === 'interference') return `<div class="memo-noise"><strong>📡 Sinyal asing masuk — abaikan!</strong><div class="memo-noise__row">${(r.interference?.items ?? []).map((o: any) => obj(o, true)).join('')}</div><p class="tiny muted">Ini bukan bagian yang perlu diingat.</p></div>`;
  if (step === 'mini') {
    const m = r.mini!;
    return `${head(`${m.text} = ?`, 'Double Recall')}<div class="memo-choices is-mini">${m.options.map((o, i) => `<button class="memo-choice" type="button" data-mini="${i}"><b>${i + 1}</b><span>${esc(o)}</span></button>`).join('')}</div>`;
  }
  return `<div class="memo-going"><strong>Menyimpan memori…</strong><small>${step === 'delay' ? 'Tahan ingatanmu' : 'Bersiap menjawab'}</small></div>`;
}
function recallHtml(r: Round, run: MemoRun): string {
  const rc = r.recall; const inp = run.input;
  const h = `<div class="memo-head"><p class="kicker">Fase jawab · ${esc(r.title ?? modeName(r.mode))}</p><h2>${esc(r.prompt)}</h2><p class="tiny muted">Waktu terus berjalan. Jawab dengan teliti.</p></div>`;
  let body = '';
  if (rc.type === 'choice') {
    body = `<div class="memo-choices is-c${Number(rc.cols ?? 2)}">${(rc.options ?? []).map((o, i) => {
      const gone = inp.eliminated.includes(i);
      return `<button class="memo-choice${gone ? ' is-removed' : ''}" type="button" data-choice="${i}"${gone ? ' disabled' : ''}><b>${String.fromCharCode(65 + i)}</b><span>${esc(o.label ?? o.text ?? o.n ?? '')}</span></button>`;
    }).join('')}</div>`;
  } else if (rc.type === 'cells') {
    const by: Record<number, any> = {};
    if (rc.base === 'B') ((r.scene.B as any[]) ?? []).forEach((o, i) => { if (o) by[i] = o; });
    body = `<div class="memo-pick">${grid(rc.cols!, rc.rows!, (i) => (by[i] ? obj(by[i]) : ''), 'is-click', 'button').replace(/class="memo-cell" data-cell="(\d+)"/g, (_m, n) => {
      const i = Number(n);
      return `class="memo-cell${inp.sel.includes(i) ? ' is-sel' : ''}${inp.hintCells.includes(i) && !inp.sel.includes(i) ? ' is-hinted' : ''}" data-cell="${i}" aria-pressed="${inp.sel.includes(i)}" aria-label="Baris ${Math.floor(i / rc.cols!) + 1}, kolom ${i % rc.cols! + 1}"`;
    })}</div>
      <div class="row memo-bar"><span>${inp.sel.length} / ${rc.pick} dipilih</span><button class="btn btn--ghost" type="button" data-clear-sel>Ulang</button>
      <button class="btn btn--primary" type="button" data-submit-cell${inp.sel.length === rc.pick ? '' : ' disabled'}>Kirim</button></div>`;
  } else if (rc.type === 'seq') {
    const find = (id: string) => (rc.pool ?? []).find((p) => p.id === id);
    const slots = rc.slots
      ? rc.slots.map((g, i) => { const picked = i === 0 && inp.seq[0] ? find(inp.seq[0]) : null; return `<div class="memo-slot${g ? ' is-given' : ' is-hole'}">${g ? esc(g.g) : picked ? esc(picked.g) : `<i>${i + 1}</i>`}</div>`; }).join('')
      : Array.from({ length: rc.need! }, (_, i) => { const it = find(inp.seq[i]!); return `<div class="memo-slot${it ? ' is-filled' : i === inp.seq.length ? ' is-next' : ''}${inp.hinted.includes(i) ? ' is-hinted' : ''}">${it ? esc(it.g) : `<i>${i + 1}</i>`}</div>`; }).join('');
    let legend = '';
    if (r.legend) {
      const ids = new Set((rc.pool ?? []).map((p) => p.id));
      const acts = Core.ACTIONS as Array<{ id: string; g: string }>;
      const pairs = (Core.MIRROR_PAIRS as string[][]).filter((p) => ids.has(p[0]!) && ids.has(p[1]!)).map((p) => `${acts.find((a) => a.id === p[0])?.g ?? p[0]} ↔ ${acts.find((a) => a.id === p[1])?.g ?? p[1]}`).join(' · ');
      legend = `<p class="note">Aturan cermin: ${esc(pairs)}</p>`;
    }
    body = `${legend}<div class="memo-slots">${slots}</div><div class="memo-palette">${(rc.pool ?? []).map((p, i) => {
      const gone = inp.eliminated.includes(p.id);
      return `<button class="memo-sym${gone ? ' is-removed' : ''}" type="button" data-sym="${esc(p.id)}" style="--sym:${esc(p.color ?? '#9d8cff')}"${gone ? ' disabled' : ''} aria-label="${esc(p.n ?? p.g)} (tombol ${i + 1})"><span aria-hidden="true">${esc(p.g)}</span><small>${esc(p.n ?? '')}</small></button>`;
    }).join('')}</div>
      <div class="row memo-bar"><button class="btn btn--ghost" type="button" data-undo>Urungkan</button><button class="btn btn--ghost" type="button" data-clear-seq>Ulang</button>
      <button class="btn btn--primary" type="button" data-submit-seq${inp.seq.length === rc.need ? '' : ' disabled'}>Kirim</button></div>`;
  } else {
    body = `<div class="memo-rhythm"><button class="memo-pad-big" type="button" data-tap aria-label="Ketuk sesuai ritme (Spasi)">🥁<small>KETUK</small></button>
      <div class="memo-beats" aria-hidden="true">${Array.from({ length: rc.beats! }, (_, i) => `<i data-beat${i < inp.taps.length ? ' class="is-on"' : ''}></i>`).join('')}</div>
      <button class="btn btn--ghost" type="button" data-clear-taps>Ulangi ketukan</button></div>`;
  }
  return h + body;
}
function feedbackHtml(run: MemoRun): string {
  const res = run.last!; const r = run.round!; const sc = res.scoreParts;
  const parts: string[] = [];
  if (res.correct) {
    parts.push(`Dasar ${sc.base} ×${Number(sc.diffMult).toFixed(1).replace('.', ',')}`);
    if (sc.speed) parts.push(`Kecepatan +${sc.speed}`);
    if (sc.accuracy) parts.push(`Akurasi +${sc.accuracy}`);
    if (sc.perfect) parts.push(`Sempurna +${sc.perfect}`);
    if (sc.penalty) parts.push(`Penalti −${sc.penalty}`);
  }
  const status = res.correct ? 'Recall benar' : res.timeout ? 'Waktu habis' : 'Belum tepat';
  let explain = '';
  if (run.type !== 'duel') {
    explain = r.explain ?? '';
    if (r.mods.includes('doubleRecall') && run.miniWrong) explain += ' Hitungan singkat salah, penalti −10.';
    if (!res.correct) { const s = run.solution(); if (s) explain = `Jawaban benar: ${s}. ${explain}`; }
  } else explain = 'Detail jawaban disembunyikan di mode duel agar adil.';
  const last = run.isLastRound || run.dead || (!res.correct && run.lives !== Infinity && run.lives <= 0);
  return `<div class="memo-feedback ${res.correct ? 'is-ok' : 'is-bad'}">
    <span class="memo-feedback__g" aria-hidden="true">${res.correct ? '✓' : '✕'}</span><h2>${status}</h2>
    <strong>${res.correct ? `+${formatScore(res.score)} poin` : 'Kombo putus'}</strong>
    ${parts.length ? `<p class="tiny muted">${esc(parts.join(' · '))}</p>` : ''}${explain ? `<p>${esc(explain)}</p>` : ''}
    <div class="row">${run.type === 'endless' ? '<button class="btn btn--ghost" type="button" data-stop>🏁 Berhenti</button>' : ''}
    <button class="btn btn--primary" type="button" data-next>${last ? 'Lihat hasil' : 'Lanjut ▶'}</button></div></div>`;
}
function distraction(r: Round): string {
  const text = `${r.seed}:${r.index}:${r.mode}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const edges = ['top', 'right', 'bottom', 'left']; const glyphs = ['✦', '✧', '✳', '✺'];
  let stars = '';
  for (let s = 0; s < 8; s++) stars += `<i class="memo-star is-${edges[s % 4]}" style="--pos:${8 + ((h >>> (s * 3)) & 31)}%;--delay:${(((h >>> (s * 2 + 1)) & 15) / 10).toFixed(1)}s">${glyphs[s % 4]}</i>`;
  return `<div class="memo-distraction" aria-hidden="true"><span>Gangguan kosmik — abaikan bintang di tepi</span>${stars}</div>`;
}

/* ===================== Hasil ===================== */
function finishRun(c: Ctl, run: MemoRun, style: Style, status: SessionStatus): void {
  reset(c);
  const p = store.profile();
  const s = run.summary(status, { name: p.name, avatar: p.avatar });
  let rank: number | null = null; let isBest = false;
  if (!s.practice) {
    const r = store.addScore(localBoard(s), {
      name: p.name, avatar: p.avatar, score: s.score, correct: s.correct, count: s.total,
      meta: { label: `${STYLE_LABEL[style] ?? 'Sesi'} · ${DIFF_NAME[s.diff ?? ''] ?? s.diff ?? 'Campuran'} · ${s.total} ronde · ${Math.round(s.accuracy * 100)}% akurasi` }
    });
    rank = r.rank; isBest = r.isBest;
  }
  if (s.type === 'daily' && !s.practice) store.markDaily(Core.dateKey(), s.score);
  store.recordActivity({ game: 'memo', label: `Memo Mayhem · ${STYLE_LABEL[style] ?? 'Sesi'}`, value: `${formatScore(s.score)} poin` });
  if (s.done && s.total && s.correct >= Math.ceil(s.total * 0.75)) { audio.win(); confetti(['#9d8cff', '#6cf5c8', '#ffd479', '#ff79c6']); }
  else if (s.failed) audio.lose();
  result(c, run, style, s, rank, isBest);
}

function result(c: Ctl, run: MemoRun, style: Style, s: Session, rank: number | null, isBest: boolean): void {
  const acc = s.total ? Math.round(s.accuracy * 100) : 0;
  const title = s.failed ? 'Stabilitas habis' : s.done ? (isBest ? '★ Rekor lokal baru' : 'Sesi selesai') : 'Sesi berhenti';
  c.host.innerHTML = shell(`
    <section class="panel result" aria-live="polite">
      <p class="kicker">${esc(title)}</p>
      <h2>${formatScore(s.score)} poin</h2>
      <p>${esc(s.name)} · ${esc(STYLE_LABEL[style] ?? '')}${s.diff ? ` · ${esc(DIFF_NAME[s.diff] ?? s.diff)}` : ''}. ${s.correct} dari ${s.total} ronde benar.${rank ? ` Peringkat lokal #${rank}.` : ''}</p>
      <div class="stats stats--grid">
        <div class="stat"><span>Benar</span><strong>${s.correct}</strong></div><div class="stat"><span>Salah</span><strong>${s.total - s.correct}</strong></div>
        <div class="stat"><span>Kombo terbaik</span><strong>${s.bestCombo}×</strong></div><div class="stat"><span>Akurasi</span><strong>${acc}%</strong></div>
        <div class="stat"><span>Petunjuk</span><strong>${s.hints}</strong></div>
      </div>
      <div data-save role="status">${saveHtml(s, null)}</div>
      <div class="row">
        <button class="btn btn--primary btn--lg" type="button" data-again>Main lagi</button>
        <button class="btn btn--ghost" type="button" data-lobby>Menu Memo</button>
      </div>
    </section>
    <section class="panel"><h2>Peringkat lokal</h2>${boardList(store.board(localBoard(s)).slice(0, 8))}</section>`);
  const box = c.host.querySelector<HTMLElement>('[data-save]')!;
  const upload = (): void => {
    if (!store.isRegistered()) return;
    box.innerHTML = saveHtml(s, 'busy');
    void saveSession(s, { uid: store.profile().uid!, name: store.profile().name, avatar: store.profile().avatar, won: false }).then((res) => {
      if (box.isConnected) box.innerHTML = saveHtml(s, res);
    });
  };
  upload();
  c.host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-exit]')) { lobby(c); return; }
    if (t.closest('[data-lobby]')) { lobby(c); return; }
    if (t.closest('[data-retry]')) { upload(); return; }
    if (t.closest('[data-again]')) {
      const cfg = makeCfg(style, { mode: s.mode ?? prefs.mode, diff: s.diff ?? prefs.diff, rounds: s.plannedRounds || prefs.rounds, mods: prefs.mods, seed: style === 'daily' ? run.cfg.seed : undefined });
      play(c, new MemoRun(cfg), style);
    }
  }, { signal: c.ac.signal });
}

function saveHtml(s: Session, res: MemoSave | 'busy' | null): string {
  if (s.practice) return '<p class="tiny muted">Latihan tidak masuk papan atau profil.</p>';
  if (!store.isRegistered()) return '<p class="tiny muted">Mode tamu: skor hanya di papan lokal tab ini.</p>';
  if (res === 'busy' || !res) return '<p class="tiny muted">Menyimpan sesi ke profil Memo…</p>';
  if (!res.ok) return res.skipped ? `<p class="tiny muted">${esc(res.reason)}</p>`
    : `<p class="warn" role="alert">Sesi belum tersimpan: ${esc(res.reason)} <button class="link" type="button" data-retry>Coba lagi</button></p>`;
  const got = ACH.filter((a) => res.newAch.includes(a.id));
  return `<p class="tiny muted">${res.duplicate ? 'Sesi ini sudah tersimpan sebelumnya.' : `Tersimpan di profil Memo${res.entered ? ' dan masuk papan global.' : '.'}`}</p>` +
    (got.length ? `<div class="row" aria-label="Pencapaian baru">${got.map((a) => `<span class="badge" title="${esc(a.desc)}">${a.icon} ${esc(a.name)}</span>`).join('')}</div>` : '');
}
