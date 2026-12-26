/* Nama & avatar di papan mengikuti akun terkini (accounts/{uid}); baris tanpa akun tetap memakai nama tersimpan. */
import { doc, getDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { withTimeout } from './util';
import { usernameValid } from './username';
import type { BoardRow } from '../engine/rank';

type Identity = { name: string; avatar: string } | null;
const cache = new Map<string, { t: number; v: Promise<Identity> }>();
const owners = new Map<string, { t: number; v: Promise<string | null> }>();
export const forgetNames = (): void => { cache.clear(); owners.clear(); };

function identity(db: Firestore, uid: string): Promise<Identity> {
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.t < 60000) return hit.v;
  const v = withTimeout(getDoc(doc(db, 'accounts', uid)), 8000, 'Memuat nama melebihi 8 detik.')
    .then((s): Identity => (s.exists() ? { name: String((s.data() as Record<string, unknown>).username), avatar: String((s.data() as Record<string, unknown>).avatar) } : null))
    .catch(() => { cache.delete(uid); return null; });
  cache.set(uid, { t: Date.now(), v });
  return v;
}

/** uid pemilik sebuah username (null bila nama itu belum dipakai akun). */
function owner(db: Firestore, lower: string): Promise<string | null> {
  const hit = owners.get(lower);
  if (hit && Date.now() - hit.t < 60000) return hit.v;
  const v = withTimeout(getDoc(doc(db, 'usernames', lower)), 8000, 'Memuat nama melebihi 8 detik.')
    .then((s): string | null => (s.exists() ? String((s.data() as Record<string, unknown>).uid) : null))
    .catch(() => { owners.delete(lower); return null; });
  owners.set(lower, { t: Date.now(), v });
  return v;
}

export async function withCurrentNames(db: Firestore, rows: BoardRow[]): Promise<BoardRow[]> {
  return Promise.all(rows.map(async (r) => {
    const i = r.uid ? await identity(db, String(r.uid)) : null;
    if (i) return { ...r, name: i.name, avatar: i.avatar };
    // Baris lama (tanpa uid / uid lama): username yang sama memakai avatar akun pemilik nama itu.
    const name = String(r.name ?? '');
    const uid = usernameValid(name) ? await owner(db, name.toLowerCase()) : null;
    const j = uid ? await identity(db, uid) : null;
    return j ? { ...r, avatar: j.avatar } : r;
  }));
}

/** Satu baris per pemain: ganti username membuat dokumen kemenangan baru, jumlahnya digabung. */
export function sumByUid(rows: BoardRow[], max: number): BoardRow[] {
  const map = new Map<string, BoardRow>();
  for (const r of rows) {
    const k = r.uid ? String(r.uid) : 'n:' + r.id;
    const old = map.get(k);
    map.set(k, old ? { ...old, score: (old.score ?? 0) + (r.score ?? 0) } : { ...r });
  }
  return [...map.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, max);
}
