import { store } from './store';
import { audio } from './audio';
import { toast } from './ui';
import { invalidateChampions } from './hubboard';

/* Satu-satunya jalur pencatatan kemenangan duel (game 1–3, 5–8; Memo lewat profil Memo).
   Dipanggil HANYA oleh pemenang, selalu atas nama dan avatarnya sendiri (rules: dokumen milik uid penulis). */
export async function recordDuelWin(game: string): Promise<void> {
  const me = store.profile();
  const r = await store.addDuelWin(game, me.name, me.avatar);
  if (r.ok) { invalidateChampions(); audio.saved(); toast({ type: 'success', title: 'Kemenangan tercatat di papan duel 🏆' }); }
  else if (!r.skipped) toast({ type: 'error', title: 'Kemenangan belum tersimpan', msg: r.reason, ms: 8000 });
}
