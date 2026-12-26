/* Pengganti Firestore berbasis localStorage lintas-tab untuk uji lokal.
   Validasi kunci slot duel meniru (BUKAN menggantikan) Firestore Rules asli. */
const P = 'fakefs:';
type Obj = Record<string, any>;
const listeners = new Map<string, Set<() => void>>();
const read = (path: string): Obj | undefined => { const v = localStorage.getItem(P + path); return v ? JSON.parse(v) : undefined; };
const fire = (path: string) => listeners.get(path)?.forEach((f) => f());
addEventListener('storage', (e) => { if (e.key?.startsWith(P)) fire(e.key.slice(P.length)); });

const SLOT_KEYS: Record<string, string[]> = {
  duels: ['uid', 'name', 'avatar', 'progress', 'mistakes', 'correct', 'burned', 'hints', 'penaltySec', 'time', 'finishedAt', 'lastSeen'],
  advmath_duels: ['uid', 'name', 'avatar', 'progress', 'mistakes', 'correct', 'burned', 'hints', 'penaltySec', 'time', 'finishedAt', 'lastSeen'],
  memo_duels: ['uid', 'name', 'avatar', 'progress', 'score', 'correct', 'mistakes', 'bestCombo', 'finishedAt', 'lastSeen'],
  knowledge_duels: ['uid', 'name', 'avatar', 'score', 'correct', 'burned', 'hints', 'accuracy', 'finishedAt', 'lastSeen']
};
const ROOM_KEYS = ['count', 'questions', 'status', 'createdAt', 'startAtMillis', 'winner', 'rematch', 'host', 'guest'];
const INT = ['progress', 'mistakes', 'correct', 'burned', 'hints', 'penaltySec', 'accuracy'];
/* Firestore asli menolak array di dalam array dan nilai undefined. */
function checkValue(v: unknown, path: string, inArray = false): void {
  if (v === undefined) throw Object.assign(new Error('invalid-argument: undefined di ' + path), { code: 'invalid-argument' });
  if (Array.isArray(v)) {
    if (inArray) throw Object.assign(new Error('invalid-argument: nested array di ' + path), { code: 'invalid-argument' });
    v.forEach((x, i) => checkValue(x, `${path}[${i}]`, true));
  } else if (v && Object.getPrototypeOf(v) === Object.prototype) for (const [k, x] of Object.entries(v)) checkValue(x, `${path}.${k}`);
}
const deny = () => Object.assign(new Error('permission-denied (fake rules)'), { code: 'permission-denied' });

function checkRoom(coll: string, d: Obj): void {
  const keys = SLOT_KEYS[coll];
  if (!keys) return;
  if (Object.keys(d).some((k) => !ROOM_KEYS.includes(k))) throw deny();
  for (const side of ['host', 'guest']) {
    const s = d[side];
    if (!s) continue;
    if (Object.keys(s).some((k) => !keys.includes(k))) throw deny();
    for (const k of coll === 'memo_duels' ? [...INT, 'score', 'bestCombo'] : INT) if (k in s && !Number.isInteger(s[k])) throw deny();
    if ('time' in s && s.time != null && !(typeof s.time === 'number' && s.time >= 0)) throw deny();
  }
}


/* Tiruan sebagian aturan Memo (hasOnly + tipe int + pemilik). BUKAN pengganti Firestore Rules asli. */
const authUid = () => sessionStorage.getItem('fakeauth:uid');
const isInt = (v: any, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
const hasOnly = (o: Obj, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const isStr = (v: any, lo: number, hi: number) => typeof v === 'string' && v.length >= lo && v.length <= hi;
function checkMemo(path: string, d: Obj, existed: Obj | undefined): void {
  const seg = path.split('/');
  const me = authUid();
  if (seg[0] === 'memo_names' && seg.length === 2) {
    if (existed) throw deny();
    if (!(me && d.owner === me && isStr(d.pid, 3, 40) && isStr(d.name, 3, 14) && hasOnly(d, ['pid', 'owner', 'name', 'createdAt']))) throw deny();
  } else if (seg[0] === 'memo_profiles' && seg.length === 2) {
    if (!me || d.owner !== me || !isStr(d.icon, 1, 16) || !isStr(d.lastSid, 0, 40) || typeof d.st !== 'object' || typeof d.ach !== 'object') throw deny();
    if (existed) { if (existed.owner !== me || d.v !== existed.v || d.name !== existed.name || d.nameKey !== existed.nameKey) throw deny(); }
    else if (!(d.v === 1 && isStr(d.name, 3, 14) && isStr(d.nameKey, 3, 14) && hasOnly(d, ['v', 'name', 'nameKey', 'owner', 'icon', 'createdAt', 'updatedAt', 'lastSid', 'st', 'ach']))) throw deny();
  } else if (seg[0] === 'memo_profiles' && seg[2] === 'sessions') {
    if (existed) throw deny();
    if (!(me && d.owner === me && d.pid === seg[1] && isStr(d.name, 3, 14) && isInt(d.score, -1e12, 1e12) && isInt(d.total, 0, 1e12) && isInt(d.correct, 0, 1e12) && isInt(d.accP, 0, 1e12) && isInt(d.totalMs, 0, 1e12)
      && hasOnly(d, ['pid', 'owner', 'name', 'type', 'mode', 'diff', 'plannedRounds', 'total', 'correct', 'score', 'accP', 'totalMs', 'bestCombo', 'livesLost', 'maxSeqLen', 'done', 'failed', 'won', 'dateKey', 'bk', 'modesSeen', 'ts']))) throw deny();
  } else if (seg[0] === 'memo_boards' && seg[2] === 'entries') {
    if (!(me && d.owner === me && (!existed || existed.owner === me) && d.pid === seg[3] && isStr(d.name, 3, 14) && isStr(d.icon, 1, 16)
      && isInt(d.score, 1, 1000000) && isInt(d.accP, 0, 100000) && isInt(d.total, 0, 100000) && isStr(d.sid, 1, 40)
      && hasOnly(d, ['pid', 'owner', 'name', 'icon', 'score', 'accP', 'total', 'sid', 'ts', 'uid']) && (!existed || d.score >= existed.score))) throw deny();
  } else if (seg[0] === 'memo_boards' && seg.length === 2) throw deny();
}


/* Tiruan bentuk data Refleks (BUKAN pengganti Firestore Rules asli). */
const R_SEAT = ['uid', 'name', 'avatar', 'ready', 'lastSeen'];
const R_ROOM = ['v', 'code', 'status', 'mode', 'seed', 'round', 'cards', 'messages', 'result', 'winner', 'host', 'guest', 'createdAt', 'updatedAt', 'leftBy'];
function checkRefleks(path: string, d: Obj, existed: Obj | undefined): void {
  const seg = path.split('/');
  const me = authUid();
  if (seg[0] === 'refleks_duels') {
    if (!hasOnly(d, R_ROOM)) throw deny();
    for (const side of ['host', 'guest']) { const x = d[side]; if (x && (!hasOnly(x, R_SEAT) || !isStr(x.uid, 1, 64) || !Number.isInteger(x.lastSeen))) throw deny(); }
    if (!['waiting', 'playing', 'finished', 'abandoned'].includes(d.status) || !['klasik', 'campur', 'taktis'].includes(d.mode)) throw deny();
    if (!isInt(d.seed, 0, 2147483647) || !Array.isArray(d.messages) || d.messages.length > 200) throw deny();
    if (d.cards && !hasOnly(d.cards, ['host', 'guest'])) throw deny();
    if (!me || !(d.host?.uid === me || d.guest?.uid === me)) throw deny();
  } else if (seg[0] === 'refleks_duel_wins') {
    if (!me || d.uid !== me || !isInt(d.wins, 1, 1e9)) throw deny();
    if (existed && (d.wins <= existed.wins || d.name !== existed.name || d.avatar !== existed.avatar)) throw deny();
    if (!existed && d.wins !== 1) throw deny();
  } else if (seg[0] === 'refleks_records' || seg[0] === 'refleks_daily') {
    if (existed) throw deny();
    if (!hasOnly(d, ['name', 'avatar', 'score', 'avg', 'consistency', 'correct', 'mode', 'ts', 'uid']) || !isInt(d.score, 0, 300000) || !isInt(d.correct, 0, 100) || !isStr(d.mode, 3, 20)) throw deny();
    if (/^uji/.test(d.mode) && !(d.avg >= 100)) throw deny();
  }
}

/* Tiruan bentuk data Kata (BUKAN pengganti Firestore Rules asli). */
function checkKata(path: string, d: Obj, existed: Obj | undefined): void {
  const seg = path.split('/');
  const me = authUid();
  if (seg[0] === 'kata_records' || seg[0] === 'kata_daily') {
    if (existed) throw deny();
    if (!hasOnly(d, ['name', 'avatar', 'score', 'percobaan', 'panjang', 'menang', 'mode', 'ts', 'uid'])) throw deny();
    if (!/^(Misi harian|Latihan bebas|Ekspedisi( · [0-5]\/5 sektor)?|latihan)$/.test(d.mode)) throw deny();
    const eks = /^Ekspedisi/.test(d.mode);
    if (!isInt(d.score, 0, eks ? 2000 : 200) || !isInt(d.percobaan, 0, eks ? 5 : 7) || !isInt(d.panjang, 0, 6) || typeof d.menang !== 'boolean') throw deny();
  } else if (seg[0] === 'kata_duels') {
    const K_ROOM = ['v', 'code', 'status', 'mode', 'seed', 'round', 'cards', 'messages', 'result', 'winner', 'host', 'guest', 'createdAt', 'updatedAt', 'leftBy', 'game', 'phase', 'epoch', 'ronde', 'secret', 'papan', 'skor', 'selesai', 'giliran', 'deadlineMs', 'usul', 'reaksi', 'hasil', 'diam', 'kataList'];
    if (!hasOnly(d, K_ROOM) || !['sandi', 'coop'].includes(d.mode) || d.game !== 'kata') throw deny();
    if (!['lobby', 'ready', 'play', 'finished'].includes(d.phase) || !Number.isInteger(d.epoch) || !isInt(d.ronde, 0, 99)) throw deny();
    if (!Array.isArray(d.messages) || d.messages.length > 200) throw deny();
    if (d.secret != null && !isStr(d.secret, 0, 20)) throw deny();
    if (d.giliran != null && !['host', 'guest'].includes(d.giliran)) throw deny();
    if (existed ? d.epoch !== existed.epoch : (d.phase !== 'lobby' || d.round !== 0 || d.messages.length || d.guest || d.status !== 'waiting')) throw deny();
    if (!me || !(d.host?.uid === me || d.guest?.uid === me || (existed && !existed.guest))) throw deny();
  } else if (seg[0] === 'kata_duel_wins') {
    if (!me || d.uid !== me || !isInt(d.wins, 1, 1e9)) throw deny();
    if (existed && (d.wins <= existed.wins || d.name !== existed.name || d.avatar !== existed.avatar)) throw deny();
    if (!existed && d.wins !== 1) throw deny();
  }
}

/* Tiruan bentuk data Susun (BUKAN pengganti Firestore Rules asli). */
function checkSusun(path: string, d: Obj, existed: Obj | undefined): void {
  const seg = path.split('/');
  const me = authUid();
  if (seg[0] === 'susun_records' || seg[0] === 'susun_daily') {
    if (existed) throw deny();
    if (!hasOnly(d, ['name', 'avatar', 'score', 'kata', 'bintang', 'mode', 'ts', 'uid'])) throw deny();
    if (!/^(Latihan Bebas|Tantangan Harian( · [0-9]{8})?|Kampanye( · Level [0-9]{1,2})?|Kata Panjang|Race Unik|Co-op Bersama|latihan)$/.test(d.mode)) throw deny();
    const dua = /^(Race Unik|Co-op Bersama)$/.test(d.mode);
    if (!isInt(d.score, 0, dua ? 10000 : 5000) || !isInt(d.kata, 0, 500) || !isInt(d.bintang, 0, 3)) throw deny();
  } else if (seg[0] === 'susun_duels') {
    const S_ROOM = ['v', 'code', 'status', 'mode', 'seed', 'round', 'cards', 'messages', 'result', 'winner', 'host', 'guest', 'createdAt', 'updatedAt', 'leftBy', 'game', 'phase', 'epoch', 'ronde', 'rak', 'kataKunci', 'emasJadwal', 'jadwal', 'mulaiMs', 'durasiMs', 'skor', 'progres', 'beber', 'kata', 'selesai', 'hasil', 'joker', 'diam', 'reaksi', 'deadlineMs'];
    if (!hasOnly(d, S_ROOM) || !['race', 'coop'].includes(d.mode) || d.game !== 'susun') throw deny();
    if (!['lobby', 'ready', 'play', 'beber', 'finished'].includes(d.phase) || !Number.isInteger(d.epoch) || !isInt(d.ronde, 0, 99)) throw deny();
    if (!Array.isArray(d.messages) || d.messages.length > 200) throw deny();
    if (d.kataKunci != null && !isStr(d.kataKunci, 0, 8)) throw deny();
    if (d.durasiMs != null && !isInt(d.durasiMs, 0, 300000)) throw deny();
    if (existed ? d.epoch !== existed.epoch : (d.phase !== 'lobby' || d.round !== 0 || d.messages.length || d.guest || d.status !== 'waiting')) throw deny();
    if (!me || !(d.host?.uid === me || d.guest?.uid === me || (existed && !existed.guest))) throw deny();
  } else if (seg[0] === 'susun_duel_wins') {
    if (!me || d.uid !== me || !isInt(d.wins, 1, 1e9)) throw deny();
    if (existed && (d.wins <= existed.wins || d.name !== existed.name || d.avatar !== existed.avatar)) throw deny();
    if (!existed && d.wins !== 1) throw deny();
  }
}

/* Tiruan aturan username/akun (BUKAN pengganti Firestore Rules asli). `after` = isi setelah batch. */
function checkAccount(path: string, d: Obj | undefined, existed: Obj | undefined, after: (p: string) => Obj | undefined, me: string | null): void {
  const [coll, id] = path.split('/');
  if (coll === 'usernames') {
    if (!d) { if (existed?.uid !== me || after('accounts/' + me)?.usernameLower === id) throw deny(); return; }
    if (existed || d.uid !== me || !/^[a-z0-9]{3,16}$/.test(id!) || !hasOnly(d, ['uid', 'email', 'createdAt']) || after('accounts/' + me)?.usernameLower !== id) throw deny();
  } else if (coll === 'accounts') {
    if (!d || id !== me || !/^[A-Za-z0-9]{3,16}$/.test(d.username) || d.usernameLower !== String(d.username).toLowerCase() || !isStr(d.avatar, 1, 16)) throw deny();
    if (!hasOnly(d, ['username', 'usernameLower', 'avatar', 'changedAt', 'updatedAt']) || after('usernames/' + d.usernameLower)?.uid !== me) throw deny();
    if (!existed) { if (d.changedAt !== null) throw deny(); return; }
    if (d.username === existed.username) { if (d.changedAt !== existed.changedAt) throw deny(); return; }
    if (existed.changedAt && Date.now() < existed.changedAt + 259200000) throw deny();
    if (!(Math.abs(Date.now() - d.changedAt) < 10000)) throw deny();
    if (existed.usernameLower !== d.usernameLower && after('usernames/' + existed.usernameLower)) throw deny();
  }
}
export function writeBatch(db: { name?: string }) {
  const ops: Array<{ path: string; kind: 'set' | 'update' | 'delete'; data?: Obj }> = [];
  return {
    set(ref: { path: string }, data: Obj) { ops.push({ path: ref.path, kind: 'set', data }); },
    update(ref: { path: string }, data: Obj) { ops.push({ path: ref.path, kind: 'update', data }); },
    delete(ref: { path: string }) { ops.push({ path: ref.path, kind: 'delete' }); },
    commit: () => locked(async () => {
      const next = new Map<string, Obj | undefined>();
      for (const o of ops) next.set(o.path, o.kind === 'delete' ? undefined : JSON.parse(JSON.stringify(o.kind === 'update' ? { ...read(o.path), ...o.data } : o.data)));
      const after = (p: string) => (next.has(p) ? next.get(p) : read(p));
      for (const [p, d] of next) checkAccount(p, d, read(p), after, sessionStorage.getItem('fakeauth:uid' + (db.name ? ':' + db.name : '')));
      for (const [p, d] of next) { if (d) localStorage.setItem(P + p, JSON.stringify(d)); else localStorage.removeItem(P + p); fire(p); }
    })
  };
}

export const getFirestore = (app: { name?: string }) => ({ fake: true, name: app.name });
export const collection = (_db: unknown, ...segs: string[]) => ({ path: segs.join('/'), isColl: true });
export const serverTimestamp = () => Date.now();
export function doc(base: any, ...segs: (string | undefined)[]) {
  const parts = base.isColl ? [base.path, ...segs] : [...segs];
  const id = parts[parts.length - 1] ?? 'auto_' + Math.random().toString(36).slice(2, 10);
  parts[parts.length - 1] = id;
  return { path: (base.isColl ? parts : parts).join('/') };
}
export async function getDoc(ref: { path: string }) {
  const d = read(ref.path);
  return { exists: () => !!d, data: () => d, id: ref.path.split('/').pop() };
}
const locked = <T>(fn: () => Promise<T> | T): Promise<T> => (navigator.locks ? (navigator.locks.request('fakefs-lock', async () => fn()) as Promise<T>) : Promise.resolve(fn()));
export const setDoc = (ref: { path: string }, data: Obj) => locked(() => _setDoc(ref, data));
export const updateDoc = (ref: { path: string }, u: Obj) => locked(() => _updateDoc(ref, u));
async function _setDoc(ref: { path: string }, data: Obj) {
  const coll = ref.path.split('/')[0]!;
  checkValue(data, ref.path);
  const copy = JSON.parse(JSON.stringify(data));
  checkRoom(coll, copy);
  if (coll.startsWith('memo_')) checkMemo(ref.path, copy, read(ref.path));
  if (coll.startsWith('refleks_')) checkRefleks(ref.path, copy, read(ref.path));
  if (coll.startsWith('kata_')) checkKata(ref.path, copy, read(ref.path));
  if (coll.startsWith('susun_')) checkSusun(ref.path, copy, read(ref.path));
  localStorage.setItem(P + ref.path, JSON.stringify(copy));
  fire(ref.path);
}
async function _updateDoc(ref: { path: string }, updates: Obj) {
  const cur = read(ref.path);
  if (!cur) throw Object.assign(new Error('not-found'), { code: 'not-found' });
  checkValue(updates, ref.path);
  const next: Obj = JSON.parse(JSON.stringify(cur));
  for (const [k, v] of Object.entries(updates)) {
    const parts = k.split('.');
    let o = next;
    for (let i = 0; i < parts.length - 1; i++) o = (o[parts[i]!] ??= {});
    o[parts[parts.length - 1]!] = JSON.parse(JSON.stringify(v ?? null));
  }
  const coll = ref.path.split('/')[0]!;
  checkRoom(coll, next);
  if (coll.startsWith('memo_')) checkMemo(ref.path, next, cur);
  if (coll.startsWith('refleks_')) checkRefleks(ref.path, next, cur);
  if (coll.startsWith('kata_')) checkKata(ref.path, next, cur);
  if (coll.startsWith('susun_')) checkSusun(ref.path, next, cur);
  // meniru roomControlRule: tamu tidak boleh mengubah status/startAtMillis/winner
  localStorage.setItem(P + ref.path, JSON.stringify(next));
  fire(ref.path);
}
export async function deleteDoc(ref: { path: string }) { localStorage.removeItem(P + ref.path); fire(ref.path); }
export function onSnapshot(ref: { path: string }, next: (s: any) => void, _err?: (e: unknown) => void) {
  const emit = () => { const d = read(ref.path); next({ exists: () => !!d, data: () => d, id: ref.path.split('/').pop() }); };
  const set = listeners.get(ref.path) ?? new Set();
  set.add(emit); listeners.set(ref.path, set);
  setTimeout(emit, 0);
  return () => set.delete(emit);
}
export const query = (c: any, ...r: any[]) => ({ path: c.path, ops: r });
export const orderBy = (field: string, dir = 'asc') => ({ order: [field, dir] });
export const limit = (n: number) => ({ limit: n });
export async function getDocs(q: any) {
  const prefix = P + q.path + '/';
  let rows: { id: string; d: Obj }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    if (rest.includes('/')) continue;
    rows.push({ id: rest, d: JSON.parse(localStorage.getItem(k)!) });
  }
  for (const op of q.ops ?? []) {
    if (op.order) { const [f, dir] = op.order; rows.sort((a, b) => (dir === 'desc' ? -1 : 1) * ((a.d[f] ?? 0) - (b.d[f] ?? 0))); }
    if (op.limit) rows = rows.slice(0, op.limit);
  }
  return { docs: rows.map((r) => ({ id: r.id, exists: () => true, data: () => r.d })) };
}
export const runTransaction = <T>(db: unknown, fn: (tx: any) => Promise<T>): Promise<T> => locked(() => _runTx(db, fn));
async function _runTx<T>(_db: unknown, fn: (tx: any) => Promise<T>): Promise<T> {
  /* Optimistik seperti Firestore: bila dokumen yang dibaca berubah sebelum komit, ulangi (maks 8x). */
  for (let attempt = 0; attempt < 8; attempt++) {
    const writes: Array<() => Promise<void>> = [];
    const seen = new Map<string, string | null>();
    const tx = {
      get: (ref: { path: string }) => { seen.set(ref.path, localStorage.getItem(P + ref.path)); return getDoc(ref); },
      set: (ref: { path: string }, data: Obj) => { writes.push(() => _setDoc(ref, data)); return tx; },
      update: (ref: { path: string }, data: Obj) => { writes.push(() => _updateDoc(ref, data)); return tx; }
    };
    const out = await fn(tx);
    let stale = false;
    for (const [path, raw] of seen) if (localStorage.getItem(P + path) !== raw) stale = true;
    if (stale) continue;
    for (const w of writes) await w();
    return out;
  }
  throw Object.assign(new Error('aborted (fake transaction contention)'), { code: 'aborted' });
}
