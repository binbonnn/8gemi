import * as cloud from './cloud';
import { uid as makeId, cleanName } from './util';
import { insertScore, rankFor, boardConfig, type BoardRow } from '../engine/rank';

/* Tamu = hanya memori. Pemain terdaftar = disalin ke user_data/{uid}.
   Kolom milik game lain (memo, kata, ...) dibawa apa adanya agar tidak terhapus. */

export interface Profile { uid?: string; name: string; avatar: string; registered: boolean }
export interface Activity { id: string; game: string; label: string; value: string; date: string }
export interface Settings { sound: boolean }

interface State {
  profile: Profile;
  settings: Settings;
  boards: Record<string, BoardRow[]>;
  activity: Activity[];
  sessions: number;
  lastPlayed: Record<string, string>;
  daily: Record<string, { score: number; date: string }>;
  refleks: Record<string, unknown>;
  kata: Record<string, unknown>;
  susun: Record<string, unknown>;
  piksel: Record<string, unknown>;
  duelWins: Record<string, DuelWin>;
}
export interface DuelWin { id: string; game: string; name: string; avatar: string; wins: number; updatedAt: string }

const fresh = (): State => ({
  profile: { name: 'Pemain', avatar: '🦊', registered: false },
  settings: { sound: true },
  boards: {}, activity: [], sessions: 0, lastPlayed: {}, daily: {}, refleks: {}, kata: {}, susun: {}, piksel: {}, duelWins: {}
});

let state = fresh();
let raw: cloud.UserDoc = {};
let createdAt = Date.now();
let timer: ReturnType<typeof setTimeout> | null = null;
const getBoard = (key: string): BoardRow[] => (state.boards[key] ?? []).slice();
const listeners = new Set<() => void>();

const PIKSEL_SYNC = import.meta.env.VITE_PIKSEL_SYNC === '1';
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const emit = () => listeners.forEach((f) => f());

export const store = {
  subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
  profile: () => state.profile,
  settings: () => state.settings,
  isRegistered: () => state.profile.registered && !!state.profile.uid,
  activity: () => state.activity.slice(),
  sessions: () => state.sessions,
  lastGame: (): string | null =>
    Object.entries(state.lastPlayed).sort((a, b) => b[1].localeCompare(a[1]))[0]?.[0] ?? null,
  board: getBoard,
  rankFor: (key: string, c: BoardRow, rows?: BoardRow[]): number => rankFor(key, c, rows ?? getBoard(key)),

  markDaily(key: string, score: number): void {
    state.daily[key] = { score: Math.max(0, Math.round(Number(score) || 0)), date: new Date().toISOString() };
    schedule(); emit();
  },
  getDaily: (key: string): { score: number; date: string } | null => state.daily[key] ?? null,

  /** Preferensi Refleks (buta warna, getar, debug, kalibrasi, rekor T1, latihan). Disimpan di user_data.refleks. */
  refleks: (): Record<string, unknown> => state.refleks,
  setRefleks(patch: Record<string, unknown>): void { state.refleks = { ...state.refleks, ...patch }; schedule(); emit(); },
  /** Preferensi + statistik Tebak Kata Angkasa (user_data.kata; `stats` bersarang). */
  kata: (): Record<string, unknown> => state.kata,
  setKata(patch: Record<string, unknown>): void { state.kata = { ...state.kata, ...patch }; schedule(); emit(); },
  /** Preferensi + statistik Susun Kata (user_data.susun; `stats` bersarang). */
  susun: (): Record<string, unknown> => state.susun,
  setSusun(patch: Record<string, unknown>): void { state.susun = { ...state.susun, ...patch }; schedule(); emit(); },
  /** Preferensi + rekor Piksel Prix. Hanya memori tab, kecuali VITE_PIKSEL_SYNC=1 (Rules harus mengizinkan `piksel`). */
  piksel: (): Record<string, unknown> => state.piksel,
  setPiksel(patch: Record<string, unknown>): void { state.piksel = { ...state.piksel, ...patch }; if (PIKSEL_SYNC) schedule(); emit(); },

  /** Kemenangan duel: hanya dicatat oleh pemenang. Lokal selalu; global lewat saveDuelWin bila terdaftar. */
  addDuelWin(game: string, name: string, avatar: string): Promise<cloud.SaveResult> {
    const clean = cleanName(name) || 'Pemain';
    const id = `${game}:${clean.toLowerCase()}`;
    const old = state.duelWins[id];
    state.duelWins[id] = { id, game, name: clean, avatar: avatar || old?.avatar || '🦊', wins: (old?.wins ?? 0) + 1, updatedAt: new Date().toISOString() };
    schedule(); emit();
    return store.isRegistered() && state.profile.uid
      ? cloud.saveDuelWin(game, clean, avatar, state.profile.uid)
      : Promise.resolve({ ok: false, skipped: true, reason: 'Tamu tidak menyimpan kemenangan permanen.' } as const);
  },
  duelWins: (game?: string): DuelWin[] => Object.values(state.duelWins).filter((r) => !game || r.game === game).sort((a, b) => b.wins - a.wins || b.updatedAt.localeCompare(a.updatedAt)),

  setSetting<K extends keyof Settings>(k: K, v: Settings[K]) { state.settings[k] = v; schedule(); emit(); },

  async adopt(p: cloud.Player): Promise<void> {
    state = fresh();
    state.profile = { uid: p.uid, name: p.name, avatar: p.avatar, registered: true };
    createdAt = p.createdAt;
    emit();
    const data = await cloud.loadUserData();
    if (data && state.profile.uid === p.uid) apply(data);
    // Papan pribadi lama mengikuti nama & avatar terkini.
    for (const rows of Object.values(state.boards)) for (const r of rows as Array<BoardRow & { uid?: string }>) if (r.uid === p.uid) { r.name = p.name; r.avatar = p.avatar; }
    emit();
  },

  /** Nama tamu: hanya memori, tidak pernah ditulis ke server. */
  setGuest(name: string, avatar: string) { state.profile = { name: cleanName(name) || 'Pemain', avatar, registered: false }; emit(); },

  /** Keluar dari identitas: data tamu baru, tidak ada yang dipindahkan. */
  reset() { if (timer) clearTimeout(timer); state = fresh(); raw = {}; emit(); },

  addScore(key: string, entry: BoardRow): { rank: number | null; isBest: boolean; saved: Promise<cloud.SaveResult> } {
    const record: BoardRow & { uid?: string } = {
      id: makeId('sc'), name: state.profile.name, avatar: state.profile.avatar, date: new Date().toISOString(), ...entry
    };
    if (state.profile.uid) record.uid = state.profile.uid;
    const { board, rank } = insertScore(key, state.boards[key] ?? [], record);
    state.boards[key] = board;
    schedule();
    const saved: Promise<cloud.SaveResult> = store.isRegistered()
      ? cloud.saveScore(key, record)
      : Promise.resolve({ ok: false, skipped: true, reason: 'Tamu tidak menyimpan skor permanen.' } as const);
    if (store.isRegistered()) {
      void cloud.saveGameStat(key.split(':')[0]!, Number(record.score) || 0, { label: record.meta?.label ?? '' });
    }
    return { rank, isBest: rank === 1, saved };
  },

  /** Papan kategori yang hanya tersimpan di profil/memori (tanpa pengiriman skor ke server). */
  addLocalScore(key: string, entry: BoardRow): { rank: number | null } {
    if (!store.isRegistered()) return { rank: null }; // tanpa profil tidak masuk papan
    const record: BoardRow = { id: makeId('sc'), name: state.profile.name, avatar: state.profile.avatar, date: new Date().toISOString(), ...entry };
    if (state.profile.uid) record.uid = state.profile.uid;
    const { board, rank } = insertScore(key, state.boards[key] ?? [], record);
    state.boards[key] = board;
    schedule();
    return { rank };
  },

  recordActivity(a: Omit<Activity, 'id' | 'date'>): void {
    const entry: Activity = { id: makeId('act'), date: new Date().toISOString(), ...a };
    state.activity = [entry, ...state.activity].slice(0, 14);
    state.sessions++;
    state.lastPlayed[a.game] = entry.date;
    schedule();
    emit();
  },

  boardLabel: (key: string) => boardConfig(key).label,

  async flush(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!store.isRegistered()) return;
    await cloud.saveUserData(payload());
  },

  async eraseAll(): Promise<void> {
    if (store.isRegistered()) await cloud.clearUserData();
    store.reset();
  }
};

function schedule(): void {
  if (!store.isRegistered()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void store.flush(); }, 400);
}

function payload(): cloud.UserDoc {
  const empty = {};
  return {
    memo: empty, nusantara: empty, // dibawa dari dokumen asli bila ada
    ...raw,
    refleks: { ...(isMap(raw.refleks) ? raw.refleks : {}), ...state.refleks },
    kata: { ...(isMap(raw.kata) ? raw.kata : {}), ...state.kata },
    susun: { ...(isMap(raw.susun) ? raw.susun : {}), ...state.susun },
    ...(PIKSEL_SYNC ? { piksel: { ...(isMap(raw.piksel) ? raw.piksel : {}), ...state.piksel } } : {}),
    duelWins: { ...(isMap(raw.duelWins) ? raw.duelWins : {}), ...state.duelWins },
    daily: { ...(isMap(raw.daily) ? raw.daily : {}), ...state.daily },
    createdAt,
    settings: { ...(isMap(raw.settings) ? raw.settings : {}), ...state.settings },
    boards: { ...(isMap(raw.boards) ? raw.boards : {}), ...state.boards },
    activity: state.activity,
    sessions: state.sessions,
    lastPlayed: { ...(isMap(raw.lastPlayed) ? raw.lastPlayed : {}), ...state.lastPlayed }
  };
}

function apply(d: cloud.UserDoc): void {
  raw = d;
  if (Number(d.createdAt)) createdAt = Number(d.createdAt);
  if (isMap(d.settings) && typeof d.settings.sound === 'boolean') state.settings.sound = d.settings.sound;
  if (isMap(d.boards)) {
    for (const [k, v] of Object.entries(d.boards)) if (Array.isArray(v)) state.boards[k] = v as BoardRow[];
  }
  if (Array.isArray(d.activity)) state.activity = (d.activity as Activity[]).slice(0, 14);
  if (Number.isFinite(Number(d.sessions))) state.sessions = Math.max(0, Math.floor(Number(d.sessions)));
  if (isMap(d.daily)) {
    for (const [k, v] of Object.entries(d.daily)) if (isMap(v) && Number.isFinite(Number(v.score))) state.daily[k] = { score: Number(v.score), date: String(v.date ?? '') };
  }
  if (isMap(d.refleks)) state.refleks = { ...d.refleks };
  if (isMap(d.kata)) state.kata = { ...d.kata };
  if (isMap(d.susun)) state.susun = { ...d.susun };
  if (PIKSEL_SYNC && isMap(d.piksel)) state.piksel = { ...d.piksel };
  if (isMap(d.duelWins)) {
    for (const [k, v] of Object.entries(d.duelWins)) {
      if (isMap(v) && typeof v.game === 'string' && Number.isFinite(Number(v.wins))) state.duelWins[k] = { id: k, game: v.game, name: String(v.name ?? 'Pemain'), avatar: String(v.avatar ?? '🦊'), wins: Math.max(0, Math.floor(Number(v.wins))), updatedAt: String(v.updatedAt ?? '') };
    }
  }
  if (isMap(d.lastPlayed)) state.lastPlayed = { ...(d.lastPlayed as Record<string, string>) };
}

export { cleanName };
