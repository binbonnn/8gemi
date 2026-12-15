import { fetchBoard, enabled as cloudEnabled } from '../../core/cloud';
import { store } from '../../core/store';
import { esc } from '../../core/util';
import { toast } from '../../core/ui';
import { formatDuration, formatScore } from '../../engine/scoring';
import { boardConfig, type BoardRow } from '../../engine/rank';
import type { QuizConfig } from './config';
import type { SaveResult } from '../../core/cloud';

export const metric = (cfg: QuizConfig, r: BoardRow): string =>
  cfg.kind === 'rapid' ? `${formatScore(r.score ?? 0)} poin` : formatDuration((r.timeMs ?? 0) / 1000);

export function boardRows(cfg: QuizConfig, rows: BoardRow[], mine?: string): string {
  if (!rows.length) return '<p class="empty">Belum ada skor. Jadilah yang pertama.</p>';
  return `<ol class="board">${rows.map((r, i) => `
    <li class="${r.id && r.id === mine ? 'is-mine' : ''}">
      <span class="board__rank">#${i + 1}</span>
      <span class="board__who"><span aria-hidden="true">${esc(r.avatar ?? '🦊')}</span> ${esc(r.name ?? 'Pemain')}</span>
      <strong>${metric(cfg, r)}</strong>
      <small>${esc(r.meta?.label ?? detail(cfg, r))}</small>
    </li>`).join('')}</ol>`;
}

function detail(cfg: QuizConfig, r: BoardRow): string {
  if (cfg.id === 'multiply') return `${r.mistakes ?? 0} kesalahan`;
  if (cfg.id === 'advmath') return `${r.burned ?? 0} hangus · ${r.hints ?? 0} hint · ${r.mistakes ?? 0} kesalahan`;
  return `${r.correct ?? 0} benar · ${r.hints ?? 0} hint · ${r.burned ?? 0} hangus`;
}

/** Papan global bila Firebase aktif; kalau gagal/mati, jatuh ke papan sesi ini dengan keterangan jelas. */
export async function loadBoard(key: string): Promise<{ rows: BoardRow[]; source: 'global' | 'local'; note: string }> {
  if (cloudEnabled()) {
    const rows = await fetchBoard(key);
    if (rows.length) return { rows, source: 'global', note: 'Papan global' };
  }
  const local = store.board(key);
  return {
    rows: local,
    source: 'local',
    note: cloudEnabled() ? 'Papan global belum bisa dimuat. Menampilkan skor sesi ini.' : 'Mode lokal: hanya skor sesi ini.'
  };
}

export async function fillBoard(host: HTMLElement, cfg: QuizConfig, key: string, mine?: string): Promise<void> {
  host.innerHTML = '<p class="muted" role="status">Memuat papan…</p>';
  const { rows, note } = await loadBoard(key);
  if (!host.isConnected) return;
  host.innerHTML = `<p class="tiny muted">${esc(note)} · ${esc(boardConfig(key).label)}</p>${boardRows(cfg, rows, mine)}`;
}

/** Perbaikan audit: kegagalan unggah skor tidak lagi diam-diam. */
export function reportSave(res: SaveResult, rank: number | null): void {
  if (res.ok) { toast({ title: 'Skor tersimpan', msg: rank ? `Peringkat #${rank} di papan ini.` : 'Tercatat di papan global.', type: 'success' }); return; }
  if (res.skipped) { toast({ title: 'Skor hanya di sesi ini', msg: res.reason, type: 'info' }); return; }
  toast({ title: 'Skor gagal dikirim', msg: res.reason, type: 'error', ms: 6000 });
}

export function shell(cfg: QuizConfig, inner: string, extra = ''): string {
  return `<div class="game-shell" data-game="${cfg.id}">
    <header class="game-bar">
      <button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button>
      <h1><span aria-hidden="true">${cfg.glyph}</span> ${esc(cfg.title)}</h1>
      ${extra}
    </header>${inner}</div>`;
}
