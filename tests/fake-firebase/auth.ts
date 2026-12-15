/* Pengganti Firebase Auth untuk uji lokal. UID per tab (sessionStorage). TIDAK menyentuh Firebase asli. */
interface User { uid: string }
const KEY = 'fakeauth:uid';
const cur = (): User | null => { const u = sessionStorage.getItem(KEY); return u ? { uid: u } : null; };
export const getAuth = (_a: unknown) => ({ fake: true });
export function onAuthStateChanged(_a: unknown, cb: (u: User | null) => void) { setTimeout(() => cb(cur()), 0); return () => {}; }
export async function signInAnonymously(_a: unknown) {
  const uid = 'uid_' + Math.random().toString(36).slice(2, 10);
  sessionStorage.setItem(KEY, uid);
  return { user: { uid } };
}
