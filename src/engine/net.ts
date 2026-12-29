import { collection, doc, getDoc, onSnapshot, runTransaction, setDoc, updateDoc, type DocumentReference, type Unsubscribe } from 'firebase/firestore';
import { describeError, ensureAuth, getDb } from '../core/cloud';
import { store } from '../core/store';
import { roomCode } from './rng';
import { uid as makeId, withTimeout } from '../core/util';

/* Transport duel berbasis pesan (dipakai Duel Refleks; dasar untuk Kata/Susun).
   Dokumen room menyimpan daftar `messages` (maks 200). Beda dari sumber:
   - kirim pesan = TRANSAKSI baca-tambah-tulis, jadi dua pemain mengirim bersamaan tidak saling menimpa;
   - pesan sendiri tidak dipantulkan ke pendengar sendiri (aksi lokal ditangani pemanggil);
   - detak (lastSeen tiap 5 dtk) + pengamatan perubahan lastSeen lawan untuk mendeteksi putus. */

export type Seat = 'host' | 'guest';
export interface NetSeat { uid: string; name: string; avatar: string; ready?: boolean; lastSeen: number }
export interface NetDoc {
  v: 1; code: string; status: 'waiting' | 'playing' | 'finished' | 'abandoned'; mode: string; seed: number; round: number;
  cards: { host: string | null; guest: string | null }; messages: NetMsg[]; result: Record<string, unknown> | null;
  winner: Seat | 'draw' | null; host: NetSeat; guest: NetSeat | null; createdAt: number; updatedAt: number; leftBy?: string | null;
}
export interface NetMsg { id: string; type: string; data: Record<string, unknown>; from: string; at: number }

/** Antarmuka minimal yang dibutuhkan mesin pertandingan; MsgRoom dan bus uji sama-sama memenuhinya. */
export interface Bus {
  seat(): Seat | null;
  snapshot(): NetDoc | null;
  send(type: string, data: Record<string, unknown>): Promise<void>;
  patch(updates: Record<string, unknown>): Promise<void>;
}

export class NetError extends Error {
  constructor(message: string, readonly code = 'net') { super(message); }
}
const wrap = (e: unknown): NetError => (e instanceof NetError ? e : new NetError(describeError(e), (e as { code?: string })?.code ?? 'net'));

export const CODE_RE = /^[A-Z0-9]{5}$/;
export const normalizeCode = (v: unknown): string => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
export const MAX_MESSAGES = 200;
export const BEAT_MS = 5000;

type Fn = (d: any) => void;

export class MsgRoom implements Bus {
  private cur: NetDoc | null = null;
  private seen = new Set<string>();
  private fns = new Map<string, Set<Fn>>();
  private unsub: Unsubscribe | null = null;
  private beat: ReturnType<typeof setInterval> | null = null;
  private peerStamp: { value: number; local: number } = { value: 0, local: 0 };
  private myUid = '';

  constructor(readonly coll: string) {}

  private db() {
    const db = getDb();
    if (!db) throw new NetError('Layanan online belum dikonfigurasi.', 'cloud-unavailable');
    return db;
  }
  private ref(code: string): DocumentReference {
    if (!CODE_RE.test(code)) throw new NetError('Kode room harus 5 karakter huruf/angka.', 'bad-code');
    return doc(this.db(), this.coll, code);
  }
  private async me() {
    const p = store.profile();
    if (!store.isRegistered() || !p.uid) throw new NetError('Buat profil pemain dulu untuk bermain duel online.', 'profile-required');
    await ensureAuth();
    this.myUid = p.uid;
    return { uid: p.uid, name: p.name, avatar: p.avatar };
  }

  snapshot = (): NetDoc | null => this.cur;
  seat = (): Seat | null => {
    if (!this.cur || !this.myUid) return null;
    if (this.cur.host?.uid === this.myUid) return 'host';
    if (this.cur.guest?.uid === this.myUid) return 'guest';
    return null;
  };
  /** Milidetik sejak lastSeen lawan terakhir BERUBAH (jam lokal; tidak bergantung jam perangkat lawan). */
  peerQuietMs = (now = Date.now()): number => (this.peerStamp.local ? now - this.peerStamp.local : 0);

  on(type: string, fn: Fn): () => void {
    let s = this.fns.get(type);
    if (!s) this.fns.set(type, (s = new Set()));
    s.add(fn);
    return () => { s!.delete(fn); };
  }
  private emit(type: string, payload: unknown): void {
    this.fns.get(type)?.forEach((f) => { try { f(payload); } catch (e) { console.warn('listener duel gagal', e); } });
  }

  private watch(code: string): void {
    this.unsub?.();
    this.seen = new Set();
    this.peerStamp = { value: 0, local: Date.now() };
    this.unsub = onSnapshot(this.ref(code), (snap) => {
      if (!snap.exists()) { this.cur = null; this.emit('doc', null); this.emit('gone', { reason: 'deleted' }); return; }
      const d = { ...(snap.data() as object), code } as NetDoc;
      this.cur = d;
      const seat = this.seat();
      const peer = seat === 'host' ? d.guest : seat === 'guest' ? d.host : null;
      if (peer && peer.lastSeen !== this.peerStamp.value) this.peerStamp = { value: peer.lastSeen, local: Date.now() };
      this.emit('doc', d);
      for (const m of Array.isArray(d.messages) ? d.messages : []) {
        if (!m || !m.id || this.seen.has(m.id)) continue;
        this.seen.add(m.id);
        if (m.from === this.myUid) continue;
        this.emit(m.type, { ...(m.data || {}), from: m.from, id: m.id });
      }
      if (d.status === 'abandoned') this.emit('gone', { reason: 'abandoned', by: d.leftBy ?? null });
    }, (e) => this.emit('error', wrap(e)));
    this.startBeat();
  }

  private startBeat(): void {
    if (this.beat) clearInterval(this.beat);
    this.beat = setInterval(() => { void this.ping(); }, BEAT_MS);
  }
  async ping(): Promise<boolean> {
    const seat = this.seat();
    if (!seat || !this.cur || this.cur.status === 'finished' || this.cur.status === 'abandoned') return false;
    try { await updateDoc(this.ref(this.cur.code), { [`${seat}.lastSeen`]: Date.now(), updatedAt: Date.now() }); return true; } catch { return false; }
  }

  async createRoom(o: { mode: string; seed: number; extra?: Record<string, unknown> }): Promise<NetDoc> {
    try {
      const p = await this.me();
      const now = Date.now();
      for (let i = 0; i < 8; i++) {
        const code = roomCode();
        const r = doc(collection(this.db(), this.coll), code);
        if ((await withTimeout(getDoc(r), 10000, 'Pemeriksaan kode room melebihi 10 detik.')).exists()) continue;
        const d: NetDoc = {
          v: 1, code, status: 'waiting', mode: o.mode, seed: Math.max(0, Math.min(2147483647, Math.floor(o.seed))), round: 0,
          cards: { host: null, guest: null }, messages: [], result: null, winner: null,
          host: { uid: p.uid, name: p.name, avatar: p.avatar, ready: false, lastSeen: now }, guest: null, createdAt: now, updatedAt: now,
          ...(o.extra ?? {})
        } as NetDoc;
        await withTimeout(setDoc(r, d), 15000, 'Membuat room melebihi 15 detik.');
        this.cur = d;
        this.watch(code);
        return d;
      }
      throw new NetError('Gagal membuat kode room unik. Coba lagi.', 'code-collision');
    } catch (e) { throw wrap(e); }
  }

  /** Periksa kode tanpa bergabung (hanya membaca). Aturan sama dengan joinRoom; '' bila bisa gabung. */
  async peekRoom(code: string): Promise<string> {
    try {
      const p = await this.me();
      const snap = await withTimeout(getDoc(this.ref(code)), 10000, 'Membaca room melebihi 10 detik.');
      if (!snap.exists()) return 'Kode room tidak ditemukan.';
      const d = snap.data() as NetDoc;
      if (d.host?.uid === p.uid || d.guest?.uid === p.uid) return '';
      if (d.status !== 'waiting') return 'Room ini sudah tidak menerima pemain.';
      return d.guest ? 'Room ini sudah terisi dua pemain.' : '';
    } catch (e) { return wrap(e).message; }
  }

  async joinRoom(rawCode: string): Promise<NetDoc> {
    try {
      const code = normalizeCode(rawCode);
      const p = await this.me();
      const r = this.ref(code);
      const snap = await withTimeout(getDoc(r), 10000, 'Membaca room melebihi 10 detik.');
      if (!snap.exists()) throw new NetError('Kode room tidak ditemukan.', 'not-found');
      const d = { ...(snap.data() as object), code } as NetDoc;
      const now = Date.now();
      const patch: Record<string, unknown> = { updatedAt: now };
      const mine = d.host?.uid === p.uid ? 'host' : d.guest?.uid === p.uid ? 'guest' : null;
      if (!mine && d.status !== 'waiting') throw new NetError('Room ini sudah tidak menerima pemain.', 'room-busy');
      if (mine) patch[`${mine}.lastSeen`] = now;
      else if (d.guest) throw new NetError('Room ini sudah terisi dua pemain.', 'room-full');
      else patch.guest = { uid: p.uid, name: p.name, avatar: p.avatar, ready: false, lastSeen: now };
      await withTimeout(updateDoc(r, patch), 15000, 'Bergabung ke room melebihi 15 detik.');
      this.cur = { ...d, updatedAt: now, ...(mine ? {} : { guest: patch.guest as NetSeat }) };
      this.watch(code);
      return this.cur;
    } catch (e) { throw wrap(e); }
  }

  private static append(d: Record<string, unknown> | undefined, msg: NetMsg): NetMsg[] {
    const list = Array.isArray(d?.messages) ? (d!.messages as NetMsg[]).slice() : [];
    list.push(msg);
    return list.length > MAX_MESSAGES ? list.slice(-MAX_MESSAGES) : list;
  }
  private mk(type: string, data: Record<string, unknown>): NetMsg {
    return { id: makeId('msg'), type: String(type), data: JSON.parse(JSON.stringify(data || {})), from: this.myUid, at: Date.now() };
  }

  async send(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.cur?.code) throw new NetError('Belum bergabung ke room.', 'no-room');
    await this.sendRaw(this.cur.code, type, data);
  }

  /** Kirim ke room lain tanpa mengganti room aktif (rematch). */
  async sendRaw(code: string, type: string, data: Record<string, unknown>): Promise<void> {
    try {
      await ensureAuth();
      const r = this.ref(code);
      const msg = this.mk(type, data);
      await withTimeout(runTransaction(this.db(), async (tx) => {
        const s = await tx.get(r);
        if (!s.exists()) throw new NetError('Room sudah ditutup.', 'not-found');
        tx.update(r, { messages: MsgRoom.append(s.data(), msg), updatedAt: Date.now() });
      }), 15000, 'Pengiriman pesan melebihi 15 detik.');
      if (code === this.cur?.code) this.seen.add(msg.id);
    } catch (e) { throw wrap(e); }
  }

  async patch(updates: Record<string, unknown>): Promise<void> {
    if (!this.cur?.code) throw new NetError('Belum bergabung ke room.', 'no-room');
    try { await withTimeout(updateDoc(this.ref(this.cur.code), { ...updates, updatedAt: Date.now() }), 15000, 'Memperbarui room melebihi 15 detik.'); } catch (e) { throw wrap(e); }
  }

  /** Keluar sengaja: beri tahu lawan lalu tandai room ditinggalkan (kecuali sudah selesai). */
  async leave(): Promise<void> {
    const d = this.cur;
    if (!d) return;
    try {
      await this.send('leave', { reason: 'leave' }).catch(() => {});
      if (d.status === 'waiting' || d.status === 'playing') await this.patch({ status: 'abandoned', leftBy: this.myUid });
    } catch { /* abaikan */ }
  }

  close(): void {
    this.unsub?.(); this.unsub = null;
    if (this.beat) { clearInterval(this.beat); this.beat = null; }
    this.cur = null; this.seen = new Set(); this.fns = new Map();
  }
}
