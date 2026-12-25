import { BOARD_MAX } from '../../engine/rank';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, runTransaction, serverTimestamp } from 'firebase/firestore';
import { describeError, ensureAuth, getDb } from '../../core/cloud';
import { withTimeout } from '../../core/util';
import { withCurrentNames } from '../../core/names';
import type { BoardRow } from '../../engine/rank';
import { evalAch, fallbackName, normName, sessionPayload } from './data';
import type { Session } from './types';

/* Penyimpanan Memo: profil publik memo_profiles/{uid}, riwayat sesi (1 sid = 1 dokumen),
   papan global memo_boards/{kunci}/entries/{uid}. Skema & field = Firestore Rules yang sudah terbit. */

export type MemoSave =
  | { ok: true; saved: boolean; duplicate: boolean; entered: boolean; newAch: string[] }
  | { ok: false; skipped?: boolean; reason: string };

const clampInt = (v: unknown, lo: number, hi: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};
const emptyStats = () => ({
  sessions: 0, bestScore: 0, accSumP: 0, totalMs: 0, bestCombo: 0, maxSeqLen: 0,
  duels: 0, duelWins: 0, bossClears: 0, endlessBest: 0, modes: {} as Record<string, number>
});
type Stats = ReturnType<typeof emptyStats>;
const newSid = (): string => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);

/** Sid dibuat sekali per sesi sehingga "Coba lagi" tidak menggandakan data. */
const sids = new WeakMap<Session, string>();

export async function saveSession(s: Session, o: { uid: string; name: string; avatar: string; won: boolean }): Promise<MemoSave> {
  const payload = sessionPayload(s, o.won);
  if (!payload) return { ok: false, skipped: true, reason: s.practice ? 'Mode latihan tidak disimpan.' : 'Sesi tidak disimpan.' };
  const db = getDb();
  if (!db) return { ok: false, skipped: true, reason: 'Penyimpanan global tidak aktif.' };
  let sid = sids.get(s);
  if (!sid) { sid = newSid(); sids.set(s, sid); }
  try {
    const user = await ensureAuth();
    if (user.uid !== o.uid) return { ok: false, reason: 'Identitas pemain tidak cocok dengan sesi login yang aktif.' };
    const pid = user.uid;
    const preferred = normName(o.name);
    const bk = String(payload.bk ?? '');
    const profRef = doc(db, 'memo_profiles', pid);
    const sessRef = doc(db, 'memo_profiles', pid, 'sessions', sid);
    const entryRef = bk ? doc(db, 'memo_boards', bk, 'entries', pid) : null;
    const fb = normName(fallbackName(pid));
    if (!fb.ok) return { ok: false, reason: 'Nama cadangan tidak valid.' };
    const candidates = [...(preferred.ok ? [preferred] : []), fb];
    const nameRefs = candidates.map((c) => doc(db, 'memo_names', c.key));

    const res = await withTimeout(runTransaction(db, async (tx) => {
      const sSnap = await tx.get(sessRef);
      if (sSnap.exists()) return { dup: true as const };
      const pSnap = await tx.get(profRef);
      const eSnap = entryRef ? await tx.get(entryRef) : null;
      const nSnaps = pSnap.exists() ? [] : await Promise.all(nameRefs.map((r) => tx.get(r)));
      const prof = pSnap.exists() ? (pSnap.data() as Record<string, any>) : null;

      let name: string; let key: string;
      if (prof) { name = String(prof.name); key = String(prof.nameKey); }
      else {
        // pakai nama pilihan bila bebas (atau milik sendiri), kalau tidak, nama cadangan
        const idx = nSnaps.findIndex((snap) => !snap.exists() || (snap.data() as Record<string, unknown>).pid === pid);
        const pick = candidates[idx >= 0 ? idx : candidates.length - 1]!;
        name = pick.name; key = pick.key;
        const taken = nSnaps[candidates.indexOf(pick)];
        if (!taken || !taken.exists()) tx.set(nameRefs[candidates.indexOf(pick)]!, { pid, owner: pid, name, createdAt: serverTimestamp() });
      }
      const icon = String(prof?.icon ?? o.avatar ?? '👽').slice(0, 16) || '👽';

      const old = prof && typeof prof.st === 'object' && prof.st ? (prof.st as Partial<Stats>) : {};
      const st: Stats = { ...emptyStats(), ...old, modes: { ...(old.modes ?? {}) } };
      s.modesSeen.slice(0, 6).forEach((m) => { st.modes[m] = (Number(st.modes[m]) || 0) + 1; });
      const score = Number(payload.score) || 0;
      const nst: Stats = {
        sessions: st.sessions + 1, bestScore: Math.max(st.bestScore, score), accSumP: st.accSumP + Number(payload.accP),
        totalMs: st.totalMs + Number(payload.totalMs), bestCombo: Math.max(st.bestCombo, Number(payload.bestCombo)),
        maxSeqLen: Math.max(st.maxSeqLen, Number(payload.maxSeqLen)),
        duels: st.duels + (s.type === 'duel' ? 1 : 0), duelWins: st.duelWins + (s.type === 'duel' && o.won ? 1 : 0),
        bossClears: st.bossClears + (s.type === 'boss' && s.done ? 1 : 0),
        endlessBest: s.type === 'endless' ? Math.max(st.endlessBest, s.total) : st.endlessBest, modes: st.modes
      };
      const have = prof && typeof prof.ach === 'object' && prof.ach ? (prof.ach as Record<string, unknown>) : {};
      const fresh = evalAch(s, { modes: nst.modes, maxSeqLen: nst.maxSeqLen }, have, o.won);
      const ach: Record<string, unknown> = { ...have };
      fresh.forEach((a) => { ach[a.id] = Date.now(); });

      tx.set(sessRef, { pid, owner: pid, name, ...payload, ts: serverTimestamp() });
      if (!prof) {
        tx.set(profRef, { v: 1, name, nameKey: key, owner: pid, icon, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastSid: sid, st: nst, ach });
      } else tx.update(profRef, { st: nst, ach, lastSid: sid, updatedAt: serverTimestamp() });

      let entered = false;
      const oldScore = eSnap?.exists() ? Number((eSnap.data() as Record<string, unknown>).score) || 0 : -1;
      if (entryRef && score > 0 && score > oldScore) {
        tx.set(entryRef, {
          pid, owner: pid, name, icon, score: Math.min(score, 1000000), accP: clampInt(payload.accP, 0, 100000), total: clampInt(payload.total, 0, 100000),
          sid, ts: serverTimestamp(), uid: pid
        });
        entered = true;
      }
      return { dup: false as const, entered, newAch: fresh.map((a) => a.id) };
    }), 15000, 'Penyimpanan sesi Memo melebihi 15 detik.');
    return res.dup
      ? { ok: true, saved: false, duplicate: true, entered: false, newAch: [] }
      : { ok: true, saved: true, duplicate: false, entered: res.entered, newAch: res.newAch };
  } catch (e) {
    return { ok: false, reason: describeError(e) };
  }
}

export async function fetchBoard(bk: string, max = 5): Promise<{ ok: true; rows: BoardRow[] } | { ok: false; reason: string }> {
  const db = getDb();
  if (!db) return { ok: false, reason: 'Penyimpanan global tidak aktif.' };
  try {
    await ensureAuth();
    const snap = await withTimeout(getDocs(query(collection(db, 'memo_boards', bk, 'entries'), orderBy('score', 'desc'), limit(max))), 12000, 'Memuat papan Memo melebihi 12 detik.');
    return {
      ok: true,
      rows: await withCurrentNames(db, snap.docs.map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          id: d.id, uid: String(x.uid ?? ''), name: String(x.name ?? 'Pemain'), avatar: String(x.icon ?? '🦊'),
          score: Number(x.score) || 0, correct: undefined,
          meta: { label: `${Math.round((Number(x.accP) || 0) / 10)}% akurasi` }
        } satisfies BoardRow;
      }))
    };
  } catch (e) {
    return { ok: false, reason: describeError(e) };
  }
}

export interface MemoProfile { pid: string; name: string; icon: string; st: Stats; ach: Record<string, unknown> }

export async function getProfile(pid: string): Promise<{ ok: true; profile: MemoProfile } | { ok: false; missing?: boolean; reason: string }> {
  const db = getDb();
  if (!db || !pid) return { ok: false, reason: 'Penyimpanan global tidak aktif.' };
  try {
    await ensureAuth();
    const snap = await withTimeout(getDoc(doc(db, 'memo_profiles', pid)), 10000, 'Memuat profil Memo melebihi 10 detik.');
    if (!snap.exists()) return { ok: false, missing: true, reason: 'Profil Memo belum dibuat.' };
    const d = snap.data() as Record<string, any>;
    const st: Stats = { ...emptyStats(), ...(d.st && typeof d.st === 'object' ? d.st : {}) };
    return { ok: true, profile: { pid, name: String(d.name ?? 'Pemain'), icon: String(d.icon ?? '👽'), st, ach: d.ach && typeof d.ach === 'object' ? d.ach : {} } };
  } catch (e) {
    return { ok: false, reason: describeError(e) };
  }
}

/** Nama bebas bila belum ada di memo_names atau milik sendiri. */
export async function checkName(raw: string, ownPid: string): Promise<{ ok: true; free: boolean; name: string } | { ok: false; reason: string }> {
  const n = normName(raw);
  if (!n.ok) return { ok: false, reason: n.message };
  const db = getDb();
  if (!db) return { ok: false, reason: 'Penyimpanan global tidak aktif.' };
  try {
    await ensureAuth();
    const snap = await withTimeout(getDoc(doc(db, 'memo_names', n.key)), 10000, 'Pemeriksaan nama Memo melebihi 10 detik.');
    const data = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    return { ok: true, free: !data || data.pid === ownPid, name: n.name };
  } catch (e) {
    return { ok: false, reason: describeError(e) };
  }
}

/** Buat profil + reservasi nama dalam satu transaksi. Profil sudah ada: nama tidak berubah (Rules). */
export async function registerProfile(raw: string, o: { uid: string; icon: string }): Promise<{ ok: true; name: string; existing: boolean } | { ok: false; reason: string }> {
  const n = normName(raw);
  if (!n.ok) return { ok: false, reason: n.message };
  const db = getDb();
  if (!db) return { ok: false, reason: 'Penyimpanan global tidak aktif.' };
  try {
    const user = await ensureAuth();
    if (user.uid !== o.uid) return { ok: false, reason: 'Identitas pemain tidak cocok dengan sesi login yang aktif.' };
    const pid = user.uid;
    const nameRef = doc(db, 'memo_names', n.key);
    const profRef = doc(db, 'memo_profiles', pid);
    const icon = String(o.icon || '👽').slice(0, 16) || '👽';
    return await withTimeout(runTransaction(db, async (tx) => {
      const nSnap = await tx.get(nameRef);
      const pSnap = await tx.get(profRef);
      if (pSnap.exists()) return { ok: true as const, name: String((pSnap.data() as Record<string, unknown>).name), existing: true };
      if (nSnap.exists() && (nSnap.data() as Record<string, unknown>).pid !== pid) return { ok: false as const, reason: 'Nama itu sudah dipakai pemain lain. Pilih nama Memo lain.' };
      if (!nSnap.exists()) tx.set(nameRef, { pid, owner: pid, name: n.name, createdAt: serverTimestamp() });
      tx.set(profRef, { v: 1, name: n.name, nameKey: n.key, owner: pid, icon, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastSid: '', st: emptyStats(), ach: {} });
      return { ok: true as const, name: n.name, existing: false };
    }), 15000, 'Pendaftaran nama Memo melebihi 15 detik.');
  } catch (e) {
    return { ok: false, reason: describeError(e) };
  }
}

/** Papan kemenangan duel Memo: dibaca dari profil publik (st.duelWins), hanya yang punya kemenangan. */
export async function fetchMemoDuelWins(max = BOARD_MAX): Promise<BoardRow[]> {
  const db = getDb();
  if (!db) return [];
  try {
    await ensureAuth();
    const snap = await withTimeout(getDocs(query(collection(db, 'memo_profiles'), orderBy('st.duelWins', 'desc'), limit(max))), 12000, 'Memuat papan duel Memo melebihi 12 detik.');
    return withCurrentNames(db, snap.docs.map((d) => { const x = d.data() as Record<string, unknown>; const st = (x.st ?? {}) as Record<string, unknown>; return { id: d.id, uid: String(x.uid ?? d.id), name: String(x.name ?? 'Pemain'), avatar: String(x.icon ?? '🦊'), score: Number(st.duelWins) || 0 } satisfies BoardRow; }).filter((r) => (r.score ?? 0) > 0));
  } catch { return []; }
}
