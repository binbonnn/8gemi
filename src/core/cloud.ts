import { BOARD_MAX, compareEntries } from '../engine/rank';
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, type Auth, type User, initializeAuth, inMemoryPersistence } from 'firebase/auth';
import {
  collection, doc, getDoc, getDocs, getFirestore, limit, orderBy, query, runTransaction, setDoc, deleteDoc,
  type Firestore
} from 'firebase/firestore';
import { cleanName, errText, withTimeout } from './util';
import { sumByUid, withCurrentNames } from './names';
import type { BoardRow } from '../engine/rank';

/* Skema & nama koleksi identik dengan Firestore Rules yang sudah terbit. */

const env = import.meta.env;
const CONFIG = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined
};

export type Phase = 'disabled' | 'connecting' | 'online' | 'degraded' | 'offline';
export interface CloudStatus { phase: Phase; detail: string }
export interface Player { uid: string; name: string; avatar: string; createdAt: number }
export type SaveResult = { ok: true; duplicate?: boolean } | { ok: false; skipped?: boolean; reason: string };

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let status: CloudStatus = CONFIG.apiKey && CONFIG.projectId
  ? { phase: 'connecting', detail: 'Menghubungkan…' }
  : { phase: 'disabled', detail: 'Firebase belum dikonfigurasi. Berjalan sebagai tamu, skor tidak tersimpan.' };
const listeners = new Set<(s: CloudStatus) => void>();

function setStatus(phase: Phase, detail: string): void {
  status = { phase, detail };
  listeners.forEach((fn) => fn(status));
}
export const onStatus = (fn: (s: CloudStatus) => void): (() => void) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getStatus = (): CloudStatus => status;
export const getDb = (): Firestore | null => (init() ? db : null);
export const enabled = (): boolean => status.phase !== 'disabled';

function init(): boolean {
  if (db) return true;
  if (!CONFIG.apiKey || !CONFIG.projectId) return false;
  app = initializeApp(CONFIG);
  auth = getAuth(app);
  db = getFirestore(app);
  return true;
}

export function describeError(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'permission-denied') return 'Ditolak aturan Firestore. Muat ulang halaman lalu coba lagi.';
  if (code === 'unavailable') return 'Tidak bisa terhubung ke server. Periksa koneksi internet.';
  return errText(e);
}

function mark(ok: boolean, err?: unknown): void {
  if (ok) { if (status.phase !== 'online') setStatus('online', 'Terhubung. Skor langsung dikirim ke papan global.'); return; }
  setStatus(status.phase === 'offline' ? 'offline' : 'degraded', describeError(err));
}

/* ---------------- Auth ---------------- */
let authReady: Promise<User | null> | null = null;
/* Sesi kedua (hanya di memori) untuk membuat akun baru tanpa mengeluarkan akun yang sedang masuk. */
let kedua: { auth: Auth; db: Firestore } | null = null;
export function secondSession(): { auth: Auth; db: Firestore } | null {
  if (!init()) return null;
  if (!kedua) { const a = initializeApp(CONFIG, 'daftar'); kedua = { auth: initializeAuth(a, { persistence: inMemoryPersistence }), db: getFirestore(a) }; }
  return kedua;
}
export const getAuthInstance = (): Auth | null => (init() ? auth : null);
export const authUser = (): User | null => auth?.currentUser ?? null;

export function restoreAuth(): Promise<User | null> {
  if (!init() || !auth) return Promise.resolve(null);
  authReady ??= new Promise<User | null>((resolve) => {
    const off = onAuthStateChanged(auth!, (u) => { off(); resolve(u); }, () => resolve(null));
  });
  // Setelah siap, ikuti pengguna terkini (bisa berganti lewat Masuk/Keluar).
  return authReady.then(() => auth?.currentUser ?? null);
}
export async function ensureAuth(): Promise<User> {
  if (!init() || !auth) throw new Error('Firebase tidak aktif.');
  const existing = await restoreAuth();
  if (existing) return existing;
  const cred = await withTimeout(signInAnonymously(auth), 15000, 'Masuk anonim melebihi 15 detik.');
  return cred.user;
}

/* ---------------- Profil pemain (players/{uid}) ---------------- */
function toPlayer(uid: string, d: Record<string, unknown>): Player {
  return {
    uid,
    name: String(d.name ?? d.displayName ?? 'Pemain'),
    avatar: String(d.avatar ?? '🦊'),
    createdAt: Number(d.createdAt) || Date.now()
  };
}

export async function loadProfile(): Promise<Player | null> {
  const user = await restoreAuth();
  if (!user || !db) return null;
  try {
    const snap = await withTimeout(getDoc(doc(db, 'players', user.uid)), 10000, 'Memuat profil melebihi 10 detik.');
    mark(true);
    return snap.exists() ? toPlayer(user.uid, snap.data()) : null;
  } catch (e) {
    if ((e as { code?: string }).code === 'unavailable') { mark(false, e); return null; }
    throw e;
  }
}

export async function saveProfile(input: { name: string; avatar: string }): Promise<Player> {
  const user = await ensureAuth();
  if (!db) throw new Error('Firestore belum siap.');
  const ref = doc(db, 'players', user.uid);
  const name = cleanName(input.name, 24);
  const avatar = input.avatar.slice(0, 16);
  try {
    const snap = await withTimeout(getDoc(ref), 10000, 'Pemeriksaan profil melebihi 10 detik.');
    const old = snap.exists() ? snap.data() : null;
    const now = Date.now();
    const payload = {
      ...(old ?? {}), uid: user.uid, displayName: name, name, avatar,
      createdAt: Number(old?.createdAt) || now, updatedAt: now
    };
    await withTimeout(setDoc(ref, payload), 15000, 'Penyimpanan profil melebihi 15 detik.');
    mark(true);
    return toPlayer(user.uid, payload);
  } catch (e) {
    mark(false, e);
    throw e;
  }
}

/* ---------------- Papan skor G1–G3 ---------------- */
interface Coll { coll: string; kind: 'timed1' | 'timed3' | 'rapid' | 'refleks' | 'kata' | 'susun' }
export const SOLO: Record<string, Coll> = {
  'multiply:10': { coll: 'records_10', kind: 'timed1' },
  'multiply:20': { coll: 'records_20', kind: 'timed1' },
  'multiply:30': { coll: 'records_30', kind: 'timed1' },
  knowledge: { coll: 'knowledge_records', kind: 'rapid' },
  'advmath:10': { coll: 'advmath_records_10', kind: 'timed3' },
  'advmath:20': { coll: 'advmath_records_20', kind: 'timed3' },
  'advmath:30': { coll: 'advmath_records_30', kind: 'timed3' },
  'refleks:solo': { coll: 'refleks_records', kind: 'refleks' },
  'refleks:daily': { coll: 'refleks_daily', kind: 'refleks' },
  'kata:solo': { coll: 'kata_records', kind: 'kata' },
  'kata:daily': { coll: 'kata_daily', kind: 'kata' },
  'kata:ekspedisi': { coll: 'kata_records', kind: 'kata' },
  'susun:bebas': { coll: 'susun_records', kind: 'susun' },
  'susun:harian': { coll: 'susun_daily', kind: 'susun' },
  'susun:level': { coll: 'susun_records', kind: 'susun' },
  'susun:panjang': { coll: 'susun_records', kind: 'susun' },
  'susun:race': { coll: 'susun_records', kind: 'susun' },
  'susun:coop': { coll: 'susun_records', kind: 'susun' }
};

const clampInt = (v: unknown, min: number, max: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

/** Hanya field yang diizinkan rules (hasOnly) — tidak ada field ekstra. */
export function buildPayload(key: string, r: BoardRow & { uid?: string }): { coll: string; data: Record<string, unknown> } | null {
  const m = SOLO[key];
  if (!m) return null;
  const base: Record<string, unknown> = { name: cleanName(r.name ?? 'Pemain', 24) || 'Pemain', avatar: String(r.avatar ?? '🦊').slice(0, 16) };
  if (m.kind === 'refleks') {
    const mode = String(r.mode ?? '');
    const isUji = /^uji(-T[1-4])?$/.test(mode), isDaily = /^harian-[0-9]{8}$/.test(mode);
    if (!isUji && mode !== 'maraton' && !isDaily) return null;
    const avg = isUji ? Math.min(10000, Number(r.avg) || 0) : 0;
    if (isUji && avg < 100) return null; // Rules: rata-rata uji minimal 100 ms
    const score = clampInt(r.score, 0, isUji ? 9000 : isDaily ? 31500 : 300000);
    const correct = isUji ? clampInt(r.correct, 3, 5) : isDaily ? 7 : clampInt(r.correct, 0, 100);
    Object.assign(base, { score, avg: Math.round(avg * 10) / 10, consistency: Math.min(10000, Math.max(0, Math.round((Number(r.consistency) || 0) * 10) / 10)), correct, mode, ts: Date.now() });
  } else if (m.kind === 'kata') {
    const label = String(r.meta?.label ?? '').slice(0, 40);
    // Rules: mode harus salah satu label tetap; skor solo/harian ≤ 200, Ekspedisi ≤ 2000 (percobaan = sektor berhasil ≤ 5).
    if (!/^(Misi harian|Latihan bebas|Ekspedisi( · [0-5]\/5 sektor)?)$/.test(label)) return null;
    const exp = label.startsWith('Ekspedisi');
    Object.assign(base, {
      score: clampInt(r.score, 0, exp ? 2000 : 200), percobaan: clampInt(r.percobaan, 0, exp ? 5 : 7), panjang: clampInt(r.panjang, 0, 6),
      menang: r.menang === true, mode: label, ts: Date.now()
    });
  } else if (m.kind === 'susun') {
    const label = String(r.meta?.label ?? '').slice(0, 40);
    // Rules: mode = label tetap; skor solo/kampanye ≤ 5000, Race/Co-op ≤ 10000; kata ≤ 500; bintang 0..3.
    if (!/^(Latihan Bebas|Tantangan Harian( · [0-9]{8})?|Kampanye( · Level [0-9]{1,2})?|Kata Panjang|Race Unik|Co-op Bersama)$/.test(label)) return null;
    const duel = /^(Race Unik|Co-op Bersama)$/.test(label);
    Object.assign(base, { score: clampInt(r.score, 0, duel ? 10000 : 5000), kata: clampInt(r.kata, 0, 500), bintang: clampInt(r.bintang, 0, 3), mode: label, ts: Date.now() });
  } else if (m.kind === 'rapid') {
    Object.assign(base, {
      score: Math.round(Math.min(100000, Math.max(-100000, Number(r.score) || 0)) * 10) / 10,
      correct: clampInt(r.correct, 0, 9999), hints: clampInt(r.hints, 0, 9999), burned: clampInt(r.burned, 0, 9999)
    });
  } else {
    Object.assign(base, {
      time: Math.min(31536000, Math.max(0, Math.round(((r.timeMs ?? 0) / 1000) * 1000) / 1000)),
      mistakes: clampInt(r.mistakes, 0, 9999)
    });
    if (m.kind === 'timed3') Object.assign(base, { hints: clampInt(r.hints, 0, 9999), burned: clampInt(r.burned, 0, 9999) });
  }
  if (r.uid) base.uid = r.uid;
  return { coll: m.coll, data: base };
}

/* ---------------- Papan kategori (Reaksi, Katakunci, Susun, Piksel) ----------------
 * Koleksi baru category_boards/{board}/entries/{id}. Butuh Firestore Rules (lihat docs/FIRESTORE-RULES-USULAN.md);
 * sebelum aturan dipasang, tulis/baca ditolak server dan papan tetap kosong (tanpa simpanan lokal). */
export const CAT_RE = /^(refleks:n:(8|16|24)|kata:t:[456]|susun:bebas:[678]|piksel:[a-z0-9_-]{1,24})$/;
const catTime = (key: string): boolean => !key.startsWith('susun:');

async function saveCat(key: string, r: BoardRow & { uid?: string }): Promise<SaveResult> {
  if (!init() || !db) return { ok: false, skipped: true, reason: 'Penyimpanan global tidak aktif.' };
  if (!r.uid) return { ok: false, skipped: true, reason: 'Butuh profil untuk menyimpan skor.' };
  const time = catTime(key);
  const val = time ? Math.max(0, Math.round(Number(r.timeMs) || 0)) : Math.max(0, Math.round(Number(r.score) || 0));
  const data = {
    name: cleanName(r.name ?? 'Pemain', 24) || 'Pemain', avatar: String(r.avatar ?? '🦊').slice(0, 16), uid: r.uid,
    v: time ? val : -val, score: Math.round(Number(r.score) || 0), timeMs: time ? val : 0,
    detail: Math.round(Number(r.kata ?? r.correct ?? r.mistakes) || 0), ts: Date.now()
  };
  try {
    await ensureAuth();
    const ref = doc(db, 'category_boards', key.replace(/:/g, '_'), 'entries', String(r.id ?? '').replace(/[/\\]/g, '_') || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    await withTimeout(setDoc(ref, data), 15000, 'Pengiriman skor melebihi 15 detik.');
    mark(true);
    return { ok: true };
  } catch (e) { mark(false, e); return { ok: false, reason: describeError(e) }; }
}

async function fetchCat(key: string): Promise<BoardRow[]> {
  if (!init() || !db) return [];
  try {
    await ensureAuth();
    // Katakunci: ambil menurut skor lalu urutkan waktu di klien (tanpa indeks gabungan, entri lama ikut benar).
    const byScore = key.startsWith('kata:');
    const snap = await withTimeout(getDocs(query(collection(db, 'category_boards', key.replace(/:/g, '_'), 'entries'), byScore ? orderBy('score', 'desc') : orderBy('v', 'asc'), limit(byScore ? 100 : BOARD_MAX))), 12000, 'Memuat papan melebihi 12 detik.');
    mark(true);
    const out = snap.docs.map((d) => { const x = d.data(); return { id: d.id, uid: x.uid, name: x.name, avatar: x.avatar, score: x.score ?? 0, timeMs: catTime(key) ? Number(x.timeMs) || 0 : null, kata: x.detail, mistakes: x.detail, date: x.ts ? new Date(Number(x.ts)).toISOString() : undefined } satisfies BoardRow; });
    return withCurrentNames(db, byScore ? out.sort((a, b) => compareEntries(key, a, b)).slice(0, BOARD_MAX) : out);
  } catch (e) { mark(false, e); return []; }
}

export async function saveScore(key: string, record: BoardRow & { uid?: string }): Promise<SaveResult> {
  if (CAT_RE.test(key)) return saveCat(key, record);
  const p = buildPayload(key, record);
  if (!p) return { ok: false, skipped: true, reason: 'Papan ini belum tersedia di Firestore.' };
  if (!init() || !db) return { ok: false, skipped: true, reason: 'Penyimpanan global tidak aktif.' };
  const ref = doc(collection(db, p.coll), String(record.id ?? '').replace(/[/\\]/g, '_') || undefined);
  try {
    await withTimeout(setDoc(ref, p.data), 15000, 'Pengiriman skor melebihi 15 detik.');
    mark(true);
    return { ok: true };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'permission-denied' || code === 'already-exists') {
      try {
        const snap = await withTimeout(getDoc(ref), 8000, 'Pemeriksaan dokumen melebihi 8 detik.');
        if (snap.exists()) return { ok: true, duplicate: true };
      } catch { /* jatuh ke galat asli */ }
    }
    mark(false, e);
    return { ok: false, reason: describeError(e) };
  }
}

const BOARD_Q: Record<string, { field: string; dir: 'asc' | 'desc'; max: number }> = {
  'multiply:10': { field: 'time', dir: 'asc', max: BOARD_MAX }, 'multiply:20': { field: 'time', dir: 'asc', max: BOARD_MAX }, 'multiply:30': { field: 'time', dir: 'asc', max: BOARD_MAX },
  knowledge: { field: 'score', dir: 'desc', max: BOARD_MAX },
  'advmath:10': { field: 'time', dir: 'asc', max: BOARD_MAX }, 'advmath:20': { field: 'time', dir: 'asc', max: BOARD_MAX }, 'advmath:30': { field: 'time', dir: 'asc', max: BOARD_MAX },
  'refleks:solo': { field: 'score', dir: 'desc', max: BOARD_MAX }, 'refleks:daily': { field: 'score', dir: 'desc', max: BOARD_MAX },
  'kata:solo': { field: 'score', dir: 'desc', max: BOARD_MAX }, 'kata:daily': { field: 'score', dir: 'desc', max: BOARD_MAX }, 'kata:ekspedisi': { field: 'score', dir: 'desc', max: BOARD_MAX },
  ...Object.fromEntries(['bebas', 'harian', 'level', 'panjang', 'race', 'coop'].map((k) => ['susun:' + k, { field: 'score', dir: 'desc', max: BOARD_MAX }]))
};

export async function fetchBoard(key: string): Promise<BoardRow[]> {
  if (CAT_RE.test(key)) return fetchCat(key);
  const m = SOLO[key], q = BOARD_Q[key];
  if (!m || !q || !init() || !db) return [];
  try {
    await ensureAuth();
    const snap = await withTimeout(getDocs(query(collection(db, m.coll), orderBy(q.field, q.dir), limit(q.max))), 12000, 'Memuat papan melebihi 12 detik.');
    mark(true);
    return withCurrentNames(db, snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id, uid: x.uid, name: x.name, avatar: x.avatar,
        score: x.score ?? 0, timeMs: x.time != null ? Math.round(Number(x.time) * 1000) : null,
        mistakes: x.mistakes, hints: x.hints, burned: x.burned, correct: x.correct,
        avg: x.avg, consistency: x.consistency, mode: x.mode, percobaan: x.percobaan, panjang: x.panjang, kata: x.kata, bintang: x.bintang, date: x.ts ? new Date(Number(x.ts)).toISOString() : undefined
      } satisfies BoardRow;
    }));
  } catch (e) {
    mark(false, e);
    return [];
  }
}

/* ---------------- Kemenangan duel (satu dokumen per nama; Rules: wins naik, nama/avatar tetap) ---------------- */
export const WIN_COLL: Record<string, string> = {
  multiply: 'multiply_duel_wins', knowledge: 'knowledge_duel_wins', advmath: 'advmath_duel_wins', refleks: 'refleks_duel_wins', kata: 'kata_duel_wins', susun: 'susun_duel_wins', piksel: 'piksel_duel_wins'
};
export const winDocId = (name: string): string => String(name ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'anon';

export async function saveDuelWin(game: string, name: string, avatar: string, uid: string): Promise<SaveResult> {
  const coll = WIN_COLL[game];
  if (!coll) return { ok: false, skipped: true, reason: 'Kemenangan duel game ini belum tersedia di Firestore.' };
  if (!init() || !db) return { ok: false, skipped: true, reason: 'Penyimpanan global tidak aktif.' };
  const database = db;
  try {
    const user = await ensureAuth();
    if (user.uid !== uid) return { ok: false, reason: 'Identitas pemain tidak cocok dengan sesi login yang aktif.' };
    const utama = doc(database, coll, winDocId(name));
    await withTimeout(runTransaction(database, async (tx) => {
      let ref = utama, s = await tx.get(ref);
      // Dokumen bernama sama milik uid lain (profil dibuat ulang, atau data lama): pakai dokumen sendiri, rules menolak mengubah milik orang.
      if (s.exists() && (s.data() as Record<string, unknown>).uid !== uid) { ref = doc(database, coll, winDocId(name) + '_' + uid.slice(-8)); s = await tx.get(ref); }
      const old = s.exists() ? (s.data() as Record<string, unknown>) : null;
      tx.set(ref, {
        name: old ? String(old.name) : cleanName(name, 24) || 'Pemain', avatar: old ? String(old.avatar ?? '') : String(avatar ?? '🦊').slice(0, 16),
        wins: (old ? Math.floor(Number(old.wins) || 0) : 0) + 1, updatedAt: Date.now(), uid
      });
    }), 15000, 'Pengiriman kemenangan melebihi 15 detik.');
    mark(true);
    return { ok: true };
  } catch (e) { mark(false, e); return { ok: false, reason: describeError(e) }; }
}

/* ---------------- Statistik game & data hub (user_data/{uid}) ---------------- */
export async function saveGameStat(gameId: string, score: number, meta: Record<string, unknown>): Promise<void> {
  const user = await restoreAuth();
  if (!user || !db) return;
  const ref = doc(db, 'players', user.uid, 'gameStats', gameId);
  try {
    const snap = await withTimeout(getDoc(ref), 10000, 'Memuat statistik melebihi 10 detik.');
    const old = (snap.data() ?? {}) as Record<string, unknown>;
    const now = Date.now();
    const s = Math.round(score);
    const asMap = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
    await withTimeout(setDoc(ref, {
      uid: user.uid, gameId, lastScore: s, bestScore: Math.max(Number(old.bestScore) || 0, s),
      plays: (Number(old.plays) || 0) + 1, progress: asMap(old.progress), achievements: asMap(old.achievements),
      statistics: asMap(old.statistics), lastMeta: meta, lastPlayedAt: now, createdAt: Number(old.createdAt) || now, updatedAt: now
    }), 15000, 'Penyimpanan statistik melebihi 15 detik.');
  } catch (e) { mark(false, e); }
}

export type UserDoc = Record<string, unknown>;

export async function loadUserData(): Promise<UserDoc | null> {
  const user = await restoreAuth();
  if (!user || !db) return null;
  try {
    const snap = await withTimeout(getDoc(doc(db, 'user_data', user.uid)), 10000, 'Memuat data pemain melebihi 10 detik.');
    return snap.exists() ? (snap.data() as UserDoc) : null;
  } catch (e) { mark(false, e); return null; }
}

export async function saveUserData(data: UserDoc): Promise<boolean> {
  const user = await restoreAuth();
  if (!user || !db) return false;
  try {
    await withTimeout(setDoc(doc(db, 'user_data', user.uid), { ...data, uid: user.uid, version: 2, updatedAt: Date.now() }), 15000, 'Penyimpanan data pemain melebihi 15 detik.');
    mark(true);
    return true;
  } catch (e) { mark(false, e); return false; }
}

export async function clearUserData(): Promise<void> {
  const user = await restoreAuth();
  if (!user || !db) return;
  await withTimeout(deleteDoc(doc(db, 'user_data', user.uid)), 15000, 'Penghapusan melebihi 15 detik.').catch((e) => mark(false, e));
}

/** Papan kemenangan duel (1 kemenangan = 1 poin). Hanya membaca koleksi yang sudah ada. */
export async function fetchDuelWins(game: string, max = BOARD_MAX): Promise<BoardRow[]> {
  const coll = WIN_COLL[game];
  if (!coll || !init() || !db) return [];
  try {
    await ensureAuth();
    const snap = await withTimeout(getDocs(query(collection(db, coll), orderBy('wins', 'desc'), limit(Math.max(max, 50)))), 12000, 'Memuat papan duel melebihi 12 detik.');
    mark(true);
    const rows = snap.docs.map((d) => { const x = d.data(); return { id: d.id, uid: x.uid, name: x.name, avatar: x.avatar, score: Math.floor(Number(x.wins) || 0) } satisfies BoardRow; });
    return withCurrentNames(db, sumByUid(rows, max));
  } catch (e) { mark(false, e); return []; }
}
