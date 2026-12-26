/* Pengganti Firebase Auth untuk uji lokal. Sesi per tab (sessionStorage), akun password di localStorage. TIDAK menyentuh Firebase asli. */
interface User { uid: string; email: string | null }
const KEY = 'fakeauth:uid', USERS = 'fakefs:__auth';
type Users = Record<string, { uid: string; pw: string }>;
const users = (): Users => JSON.parse(localStorage.getItem(USERS) ?? '{}');
const save = (u: Users) => localStorage.setItem(USERS, JSON.stringify(u));
const emailOf = (uid: string) => Object.entries(users()).find(([, v]) => v.uid === uid)?.[0] ?? null;
type Auth = { name?: string };
const key = (a?: Auth) => (a?.name ? KEY + ':' + a.name : KEY);
const cur = (a?: Auth): User | null => { const u = sessionStorage.getItem(key(a)); return u ? { uid: u, email: emailOf(u) } : null; };
const fail = (code: string) => Object.assign(new Error(code), { code });
export const getAuth = (app: { name?: string }) => ({ fake: true, name: app.name, get currentUser() { return cur(this); } });
export const inMemoryPersistence = {};
export const initializeAuth = (app: { name?: string }, _o: unknown) => getAuth(app);
export async function createUserWithEmailAndPassword(a: Auth, email: string, pw: string) {
  const u = users();
  if (u[email]) throw fail('auth/email-already-in-use');
  const uid = 'uid_' + Math.random().toString(36).slice(2, 10);
  u[email] = { uid, pw }; save(u); sessionStorage.setItem(key(a), uid);
  return { user: cur(a)! };
}
export async function deleteUser(user: User) { const u = users(); if (user.email) delete u[user.email]; save(u); }
export function onAuthStateChanged(_a: unknown, cb: (u: User | null) => void) { setTimeout(() => cb(cur()), 0); return () => {}; }
export async function signInAnonymously(_a: unknown) {
  sessionStorage.setItem(KEY, 'uid_' + Math.random().toString(36).slice(2, 10));
  return { user: cur()! };
}
export const EmailAuthProvider = { credential: (email: string, pw: string) => ({ email, pw }) };
export async function linkWithCredential(user: User, c: { email: string; pw: string }) {
  const u = users();
  if (u[c.email]) throw fail('auth/email-already-in-use');
  if (c.pw.length < 6) throw fail('auth/weak-password');
  u[c.email] = { uid: user.uid, pw: c.pw }; save(u);
  return { user: cur()! };
}
export async function signInWithEmailAndPassword(au: Auth, email: string, pw: string) {
  const a = users()[email];
  if (!a || a.pw !== pw) throw fail('auth/invalid-credential');
  sessionStorage.setItem(key(au), a.uid);
  return { user: cur(au)! };
}
export async function unlink(user: User, _p: string) { const u = users(); const e = emailOf(user.uid); if (e) delete u[e]; save(u); return cur()!; }
export async function signOut(a: Auth) { sessionStorage.removeItem(key(a)); }
