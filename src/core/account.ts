/* Akun = Firebase Auth (email sintetis, tidak pernah ditampilkan/dikirimi) + username unik.
   usernames/{huruf_kecil} = pemesanan nama; accounts/{uid} = nama & avatar publik. Password hanya di Firebase Auth. */
import { EmailAuthProvider, linkWithCredential, signInWithEmailAndPassword, signOut, unlink } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { authUser, describeError, ensureAuth, getAuthInstance, getDb, restoreAuth, saveProfile, type Player } from './cloud';
import { forgetNames } from './names';
import { withTimeout } from './util';
import { cooldownLeft, passwordValid, usernameError, usernameValid } from './username';

export interface Account { uid: string; username: string; avatar: string; changedAt: number | null }
export class AccountError extends Error {}

/* Profil lama (dibuat sebelum ada password) yang menunggu diklaim di perangkat ini. */
let legacy: { name: string; avatar: string } | null = null;
export const getLegacy = () => legacy;
export const setLegacy = (v: typeof legacy): void => { legacy = v; };

const millis = (v: unknown): number | null =>
  typeof v === 'number' ? v : v && typeof (v as { toMillis?: () => number }).toMillis === 'function' ? (v as { toMillis(): number }).toMillis() : null;
const needDb = () => { const db = getDb(); if (!db) throw new AccountError('Penyimpanan global tidak aktif.'); return db; };
const wait = <T>(p: Promise<T>): Promise<T> => withTimeout(p, 15000, 'Server tidak merespons dalam 15 detik.');

function friendly(e: unknown): AccountError {
  if (e instanceof AccountError) return e;
  const code = (e as { code?: string }).code ?? '';
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/user-disabled'].includes(code)) return new AccountError('Username atau password salah.');
  if (code === 'auth/too-many-requests') return new AccountError('Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');
  if (code === 'auth/operation-not-allowed') return new AccountError('Login password belum diaktifkan di Firebase Console.');
  if (code === 'auth/weak-password') return new AccountError('Password minimal 6 karakter.');
  if (code === 'auth/network-request-failed') return new AccountError('Tidak bisa terhubung ke server. Periksa koneksi internet.');
  return new AccountError(describeError(e));
}

export async function loadAccount(): Promise<Account | null> {
  const user = await restoreAuth();
  if (!user) return null;
  const snap = await wait(getDoc(doc(needDb(), 'accounts', user.uid)));
  if (!snap.exists()) return null;
  const d = snap.data() as Record<string, unknown>;
  return { uid: user.uid, username: String(d.username), avatar: String(d.avatar), changedAt: millis(d.changedAt) };
}

async function nameDoc(lower: string): Promise<{ uid: string; email: string } | null> {
  const s = await wait(getDoc(doc(needDb(), 'usernames', lower)));
  return s.exists() ? (s.data() as { uid: string; email: string }) : null;
}

/** Buat username baru. Sesi anonim yang ada dipakai, sehingga data profil lama (uid sama) ikut terbawa. */
export async function register(username: string, password: string, avatar: string): Promise<Player> {
  if (!usernameValid(username)) throw new AccountError(usernameError);
  if (!passwordValid(password)) throw new AccountError('Password 6–64 karakter.');
  const lower = username.toLowerCase();
  const taken = 'Username itu sudah dipakai. Pilih yang lain.';
  try {
    await ensureAuth();
    if (await nameDoc(lower)) throw new AccountError(taken);
    const auth = getAuthInstance()!;
    let user = authUser()!;
    if (await loadAccount()) throw new AccountError('Keluar dari akun ini dulu (Ganti akun).');
    const email = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}@8gemi.example.com`;
    await wait(linkWithCredential(user, EmailAuthProvider.credential(email, password)));
    try {
      // Masuk ulang agar token memuat identitas password (diperiksa rules).
      user = (await wait(signInWithEmailAndPassword(auth, email, password))).user;
      const db = needDb(), batch = writeBatch(db);
      batch.set(doc(db, 'usernames', lower), { uid: user.uid, email, createdAt: serverTimestamp() });
      batch.set(doc(db, 'accounts', user.uid), { username, usernameLower: lower, avatar, changedAt: null, updatedAt: serverTimestamp() });
      await wait(batch.commit());
    } catch (e) {
      await unlink(authUser()!, 'password').catch(() => {});
      if (await nameDoc(lower).catch(() => null)) throw new AccountError(taken);
      throw e;
    }
    forgetNames();
    return await saveProfile({ name: username, avatar });
  } catch (e) { throw friendly(e); }
}

export async function login(username: string, password: string): Promise<Player> {
  if (!usernameValid(username)) throw new AccountError('Username atau password salah.');
  try {
    const name = await nameDoc(username.toLowerCase());
    if (!name) throw new AccountError('Username atau password salah.');
    await wait(signInWithEmailAndPassword(getAuthInstance()!, name.email, password));
    const a = await loadAccount();
    if (!a) throw new AccountError('Akun tidak lengkap. Hubungi admin.');
    return { uid: a.uid, name: a.username, avatar: a.avatar, createdAt: Date.now() };
  } catch (e) { throw friendly(e); }
}

/** Ganti username (cooldown 3 hari) dan/atau avatar (bebas). */
export async function updateAccount(username: string, avatar: string): Promise<Player> {
  if (!usernameValid(username)) throw new AccountError(usernameError);
  try {
    const old = await loadAccount();
    if (!old) throw new AccountError('Masuk dulu.');
    const renamed = username !== old.username;
    if (renamed && cooldownLeft(old.changedAt) > 0) throw new AccountError('Username baru bisa diganti 3 hari setelah perubahan terakhir.');
    const lower = username.toLowerCase(), oldLower = old.username.toLowerCase();
    const db = needDb(), batch = writeBatch(db);
    if (lower !== oldLower) {
      const holder = await nameDoc(lower);
      if (holder) throw new AccountError('Username itu sudah dipakai. Pilih yang lain.');
      const email = authUser()?.email ?? (await nameDoc(oldLower))?.email ?? '';
      batch.set(doc(db, 'usernames', lower), { uid: old.uid, email, createdAt: serverTimestamp() });
      batch.delete(doc(db, 'usernames', oldLower));
    }
    batch.update(doc(db, 'accounts', old.uid), renamed
      ? { username, usernameLower: lower, avatar, changedAt: serverTimestamp(), updatedAt: serverTimestamp() }
      : { avatar, updatedAt: serverTimestamp() });
    await wait(batch.commit());
    forgetNames();
    return await saveProfile({ name: username, avatar });
  } catch (e) { throw friendly(e); }
}

export const logout = async (): Promise<void> => { const a = getAuthInstance(); if (a) await signOut(a); forgetNames(); };
