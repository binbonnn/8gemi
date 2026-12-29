import { doc, getDoc, onSnapshot, setDoc, updateDoc, type DocumentReference } from 'firebase/firestore';
import { describeError, ensureAuth, getDb } from './cloud';
import { store } from './store';
import { roomCode } from '../engine/rng';
import { normalizeCode, slotFor, validCode, type DuelGame, type Side, type Slot } from '../engine/duel';
import { withTimeout } from './util';

export const ROOM_COLL: Record<DuelGame, string> = { multiply: 'duels', knowledge: 'knowledge_duels', advmath: 'advmath_duels', memo: 'memo_duels' };

export interface RoomDoc {
  code: string;
  status: 'waiting' | 'countdown' | 'playing' | 'finished' | 'abandoned';
  createdAt: number;
  startAtMillis: number | null;
  winner: Side | 'draw' | null;
  rematch: { requestedBy: Side; status: 'pending' | 'accepted' | 'declined' } | null;
  count?: number;
  questions: unknown[];
  host: Slot;
  guest: Slot | null;
}

export class RoomError extends Error {
  constructor(message: string, readonly code = 'room') { super(message); }
}

const wrap = (e: unknown): RoomError =>
  e instanceof RoomError ? e : new RoomError(describeError(e), (e as { code?: string })?.code ?? 'room');

function ref(game: DuelGame, code: string): DocumentReference {
  const db = getDb();
  if (!db) throw new RoomError('Layanan online belum dikonfigurasi.', 'cloud-unavailable');
  return doc(db, ROOM_COLL[game], code);
}

async function me() {
  const p = store.profile();
  if (!store.isRegistered() || !p.uid) throw new RoomError('Buat profil pemain dulu untuk bermain duel online.', 'profile-required');
  await ensureAuth();
  return { uid: p.uid, name: p.name, avatar: p.avatar };
}

const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function toDoc(code: string, data: Record<string, unknown> | undefined): RoomDoc | null {
  return data ? ({ ...(data as object), code } as RoomDoc) : null;
}

export async function createRoom(game: DuelGame, questions: unknown[], count?: number): Promise<RoomDoc> {
  try {
    const player = await me();
    if (game !== 'knowledge' && (!(game === 'memo' ? [5, 10, 15] : [10, 20, 30]).includes(Number(count)) || questions.length !== count)) throw new RoomError('Jumlah soal room tidak valid.', 'invalid-room');
    if (game === 'knowledge' && (questions.length < 1 || questions.length > 120)) throw new RoomError('Jumlah soal room tidak valid.', 'invalid-room');
    const payload: Record<string, unknown> = {
      status: 'waiting', createdAt: Date.now(), startAtMillis: null, winner: null, rematch: null,
      questions: clean(questions), host: slotFor(game, player), guest: null
    };
    if (game !== 'knowledge') payload.count = count;
    for (let i = 0; i < 8; i++) {
      const code = roomCode();
      const r = ref(game, code);
      const snap = await withTimeout(getDoc(r), 10000, 'Pemeriksaan kode melebihi 10 detik.');
      if (snap.exists()) continue;
      await withTimeout(setDoc(r, payload), 15000, 'Pembuatan room melebihi 15 detik.');
      return toDoc(code, payload)!;
    }
    throw new RoomError('Gagal membuat kode room. Coba lagi.', 'room-code-busy');
  } catch (e) { throw wrap(e); }
}

type RoomData = Record<string, unknown> & { host?: Slot; guest?: Slot | null; status?: string };

function assertJoinable(d: RoomData | null, uid: string): RoomData {
  if (!d) throw new RoomError('Kode room tidak ditemukan.', 'room-not-found');
  if (d.status !== 'waiting') throw new RoomError('Room ini sudah tidak menerima pemain.', 'room-not-waiting');
  if (d.guest) throw new RoomError('Room ini sudah terisi dua pemain.', 'room-full');
  if (d.host?.uid === uid) throw new RoomError('Kamu sudah menjadi tuan room ini.', 'same-player');
  return d;
}

/** Periksa kode tanpa bergabung (hanya membaca). Mengembalikan pesan galat, atau '' bila bisa gabung. */
export async function peekRoom(game: DuelGame, code: string): Promise<string> {
  try {
    const player = await me();
    const snap = await withTimeout(getDoc(ref(game, code)), 10000, 'Pencarian room melebihi 10 detik.');
    assertJoinable(snap.exists() ? (snap.data() as RoomData) : null, player.uid);
    return '';
  } catch (e) { return wrap(e).message; }
}

export async function joinRoom(game: DuelGame, raw: string): Promise<RoomDoc> {
  const code = normalizeCode(raw);
  if (!validCode(code)) throw new RoomError('Kode room harus 4–6 huruf/angka.', 'invalid-code');
  try {
    const player = await me();
    const r = ref(game, code);
    const snap = await withTimeout(getDoc(r), 10000, 'Pencarian room melebihi 10 detik.');
    const d = assertJoinable(snap.exists() ? (snap.data() as RoomData) : null, player.uid);
    const guest = slotFor(game, player);
    await withTimeout(updateDoc(r, { status: 'countdown', guest }), 15000, 'Gabung room melebihi 15 detik.');
    return toDoc(code, { ...d, status: 'countdown', guest })!;
  } catch (e) { throw wrap(e); }
}

export function watchRoom(game: DuelGame, code: string, onDoc: (d: RoomDoc | null) => void, onError: (e: RoomError) => void): () => void {
  try {
    return onSnapshot(ref(game, code), (s) => onDoc(s.exists() ? toDoc(code, s.data()) : null), (e) => onError(wrap(e)));
  } catch (e) { onError(wrap(e)); return () => {}; }
}

export async function patchSlot(game: DuelGame, code: string, side: Side, patch: Record<string, number | null>): Promise<void> {
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) updates[`${side}.${k}`] = v;
  updates[`${side}.lastSeen`] = Date.now();
  try { await withTimeout(updateDoc(ref(game, code), updates), 12000, 'Pengiriman progres melebihi 12 detik.'); } catch (e) { throw wrap(e); }
}

export async function startRoom(game: DuelGame, code: string, startAt: number): Promise<void> {
  try { await withTimeout(updateDoc(ref(game, code), { status: 'playing', startAtMillis: startAt }), 12000, 'Mulai duel melebihi 12 detik.'); } catch (e) { throw wrap(e); }
}

export async function finishRoom(game: DuelGame, code: string, winner: Side | 'draw'): Promise<void> {
  try { await withTimeout(updateDoc(ref(game, code), { status: 'finished', winner }), 12000, 'Penutupan duel melebihi 12 detik.'); } catch (e) { throw wrap(e); }
}

/** Hanya tuan room yang boleh menutup. Galat diabaikan: room sudah tertutup atau bukan tuan room. */
export async function abandonRoom(game: DuelGame, code: string): Promise<void> {
  try { await withTimeout(updateDoc(ref(game, code), { status: 'abandoned' }), 8000, 'Pembatalan melebihi 8 detik.'); } catch { /* abaikan */ }
}

/** Ajak main lagi. Duel baru baru dimulai setelah lawan setuju. */
export async function requestRematch(game: DuelGame, code: string, side: Side): Promise<void> {
  try { await withTimeout(updateDoc(ref(game, code), { rematch: { requestedBy: side, status: 'pending' } }), 12000, 'Ajakan rematch melebihi 12 detik.'); } catch (e) { throw wrap(e); }
}

export async function answerRematch(game: DuelGame, code: string, status: 'accepted' | 'declined', requestedBy: Side): Promise<void> {
  try { await withTimeout(updateDoc(ref(game, code), { rematch: { requestedBy, status } }), 12000, 'Jawaban rematch melebihi 12 detik.'); } catch (e) { throw wrap(e); }
}

/** Tuan room: reset kedua slot dan soal, lalu kembali ke status countdown. */
export async function restartRoom(game: DuelGame, code: string, questions: unknown[], host: Slot, guest: Slot): Promise<void> {
  const h = slotFor(game, { uid: String(host.uid), name: String(host.name), avatar: String(host.avatar) });
  const g = slotFor(game, { uid: String(guest.uid), name: String(guest.name), avatar: String(guest.avatar) });
  try {
    await withTimeout(updateDoc(ref(game, code), { status: 'countdown', startAtMillis: null, winner: null, rematch: null, questions: clean(questions), host: h, guest: g }), 15000, 'Memulai ulang duel melebihi 15 detik.');
  } catch (e) { throw wrap(e); }
}
