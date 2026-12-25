/* Kotak "insight peringkat" di modal selesai (teks asli versi pertama). */
import { boardConfig, compareEntries, rankFor, type BoardRow } from '../../engine/rank';
import { formatDuration, formatScore } from '../../engine/scoring';

export interface Insight { rank: number; qualifies: boolean; tone: 'top' | 'ok' | 'miss'; headline: string; details: { icon: string; text: string }[] }
const MEDAL: Record<number, string> = { 1: '👑', 2: '🥈', 3: '🥉' };

export function insightTime(key: string, cand: BoardRow, rows: BoardRow[], style: 'g1' | 'g3'): Insight {
  const sorted = [...rows].sort((a, b) => compareEntries(key, a, b));
  const max = boardConfig(key).max;
  const rank = rankFor(key, cand, sorted);
  const qualifies = rank <= max;
  const t = (r: BoardRow) => Math.floor((r.timeMs ?? 0) / 1000);
  const me = Math.floor((cand.timeMs ?? 0) / 1000);
  const fmt = (n: number) => (style === 'g1' ? `${n} detik` : formatDuration(n));
  const beat = (r: BoardRow) => Math.max(1, me - t(r) + 1);
  const details: Insight['details'] = [];
  if (!sorted.length) return { rank: 1, qualifies: true, tone: 'top', headline: style === 'g1' ? '🏆 Kamu yang pertama di level ini!' : '🏆 Kamu yang pertama di level ini', details: [{ icon: '💾', text: style === 'g1' ? 'Simpan skormu biar jadi #1 di leaderboard.' : 'Simpan waktumu, siapa tahu langsung #1 di leaderboard.' }] };
  const top = sorted[0]!;
  const gapTop = me - t(top);
  if (rank === 1) {
    const gap = t(top) - me;
    details.push(gap > 0 ? { icon: '⚡', text: `${fmt(gap)} lebih cepat dari rekor lama (${top.name ?? 'Pemain'}).` }
      : { icon: '🎯', text: style === 'g1' ? 'Waktunya sama kayak rekor lama, tapi salahmu lebih dikit.' : 'Waktunya sama kayak rekor lama, tapi soal hangus, hint, dan salahmu lebih dikit.' });
    return { rank, qualifies, tone: 'top', headline: style === 'g1' ? '👑 New record! Kamu peringkat 1' : '👑 Rekor baru, kamu #1 sekarang', details };
  }
  if (rank <= 3) {
    const above = sorted[rank - 2]!;
    details.push({ icon: '🐢', text: gapTop > 0 ? (style === 'g1' ? `${fmt(gapTop)} lebih lambat dari peringkat 1.` : `${fmt(gapTop)} di belakang peringkat 1.`) : 'Waktu sama dengan peringkat 1, tapi kalah di jumlah salah.' });
    details.push({ icon: '🚀', text: style === 'g1' ? `Kurang ${beat(above)} detik lagi buat naik ke peringkat ${rank - 1}.` : `${fmt(beat(above))} lagi buat naik ke peringkat ${rank - 1}.` });
    return { rank, qualifies, tone: 'top', headline: `${MEDAL[rank]} Masuk top 3! Peringkat ${rank}`, details };
  }
  if (qualifies) {
    const third = sorted[2]!;
    details.push({ icon: '🥉', text: style === 'g1' ? `Kurang ${beat(third)} detik lagi buat masuk top 3.` : `${fmt(beat(third))} lagi buat masuk top 3.` });
    details.push({ icon: '🐢', text: style === 'g1' ? `Masih ${gapTop} detik di belakang peringkat 1.` : `${fmt(gapTop)} di belakang peringkat 1.` });
    return { rank, qualifies, tone: 'ok', headline: style === 'g1' ? `🎯 Kamu masuk leaderboard! Peringkat ${rank}` : `🎯 Kamu masuk leaderboard, peringkat ${rank}`, details };
  }
  const last = sorted[Math.min(sorted.length, max) - 1]!;
  details.push({ icon: '📉', text: `${fmt(me - t(last))} ${style === 'g1' ? 'detik ' : ''}lebih lambat dari peringkat ${max}.`.replace('detik detik', 'detik') });
  details.push({ icon: '🎯', text: style === 'g1' ? `Kurang ${beat(last)} detik lagi buat masuk leaderboard.` : `${fmt(beat(last))} lagi buat masuk leaderboard.` });
  details.push(style === 'g1' ? { icon: '🥉', text: `Butuh ${beat(sorted[2] ?? last)} detik lebih cepat buat masuk top 3.` }
    : { icon: '💡', text: 'Tip: tiap salah, hint, dan soal hangus nambah waktu. Jawab yang yakin aja biar waktumu pendek.' });
  return { rank, qualifies, tone: 'miss', headline: '💪 Belum masuk leaderboard, coba lagi yuk', details };
}

export function insightScore(key: string, cand: BoardRow, rows: BoardRow[]): Insight {
  const sorted = [...rows].sort((a, b) => compareEntries(key, a, b));
  const max = boardConfig(key).max;
  const rank = rankFor(key, cand, sorted);
  const qualifies = rank <= max;
  const tn = (r: BoardRow) => Math.round((r.score ?? 0) * 10);
  const me = tn(cand);
  const byTime = key.startsWith('kata:t:'), step = byTime ? 10 : 1;
  const gap = (n: number) => formatScore(Math.max(1, n) / 10);
  const details: Insight['details'] = [];
  if (!sorted.length) return { rank: 1, qualifies: true, tone: 'top', headline: '🏆 Kamu yang pertama di sini', details: [{ icon: '💾', text: 'Simpan skormu, langsung nangkring di #1 leaderboard.' }] };
  const top = sorted[0]!;
  if (rank === 1) {
    const g = me - tn(top);
    details.push({ icon: '⚡', text: g > 0 ? `${gap(g)} poin di atas rekor lama.` : byTime ? 'Skor sama, tapi waktumu lebih cepat.' : 'Skor sama, tapi hint dan soal hangusmu lebih sedikit.' });
    return { rank, qualifies, tone: 'top', headline: '👑 Rekor baru, kamu #1 sekarang', details };
  }
  if (rank <= 3) {
    details.push({ icon: '🎯', text: byTime && tn(top) === me ? 'Skor sama dengan peringkat 1, kalah cepat di waktu.' : `${gap(tn(top) - me)} poin lagi buat nyamain peringkat 1.` });
    return { rank, qualifies, tone: 'top', headline: `${rank === 2 ? '🥈' : '🥉'} Masuk top 3! Peringkat ${rank}`, details };
  }
  if (qualifies) {
    details.push({ icon: '🥉', text: `${gap(tn(sorted[2]!) - me + step)} poin lagi buat masuk top 3.` });
    return { rank, qualifies, tone: 'ok', headline: `🎯 Kamu masuk leaderboard, peringkat ${rank}`, details };
  }
  const last = sorted[Math.min(sorted.length, max) - 1]!;
  details.push({ icon: '📉', text: `${gap(tn(last) - me + step)} poin lagi buat masuk leaderboard.` });
  return { rank, qualifies, tone: 'miss', headline: '💪 Belum masuk leaderboard, coba lagi yuk', details };
}

export function insightHtml(i: Insight): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<div class="rank-insight is-${i.tone}" aria-live="polite"><div class="rank-insight-headline">${esc(i.headline)}</div>
    <ul class="rank-insight-details">${i.details.map((d) => `<li data-icon="${d.icon}">${esc(d.text)}</li>`).join('')}</ul></div>`;
}
