import './styles/main.css';
import './styles/arcade.css';
import './styles/desktop.css';
import { startFit } from './core/fit';
import { startIcons } from './core/icons';
import { router, ROUTE_LOADERS } from './core/router';
import { store } from './core/store';
import { audio } from './core/audio';
import { loadProfile, restoreAuth } from './core/cloud';
import { loadAccount, setLegacy } from './core/account';
import { hubRoute } from './hub';
import type { GameId } from './games/quiz/config';

startFit();
const root = document.getElementById('app')!;
router.mount(root);
router.register('hub', hubRoute);

for (const id of ['multiply', 'knowledge', 'advmath'] as GameId[]) {
  ROUTE_LOADERS.set(id, async () => {
    const { quizRoute } = await import('./games/quiz/quiz');
    router.register(id, quizRoute(id));
  });
}

ROUTE_LOADERS.set('memo', async () => {
  const { memoRoute } = await import('./games/memo/view');
  router.register('memo', memoRoute());
});

ROUTE_LOADERS.set('susun', async () => {
  const { susunRoute } = await import('./games/susun/view');
  router.register('susun', susunRoute());
});
ROUTE_LOADERS.set('piksel', async () => {
  const { pikselRoute } = await import('./games/piksel/view');
  router.register('piksel', pikselRoute());
});
ROUTE_LOADERS.set('kata', async () => {
  const { kataRoute } = await import('./games/kata/view');
  router.register('kata', kataRoute());
});
ROUTE_LOADERS.set('refleks', async () => {
  const { refleksRoute } = await import('./games/refleks/view');
  router.register('refleks', refleksRoute());
});

// Orbs ambient (dekoratif, di belakang konten) + lapisan ikon SVG pengganti emoji.
{ const o = document.createElement('div'); o.className = 'orbs'; o.setAttribute('aria-hidden', 'true'); o.innerHTML = '<i></i><i></i><i></i>'; document.body.prepend(o); }
startIcons();
audio.setEnabled(store.settings().sound);
void router.start();

// Pulihkan identitas di latar; hub menggambar ulang lewat store.subscribe.
void (async () => {
  try {
    if (!(await restoreAuth())) return;
    // Rules akun belum terpasang: pertahankan perilaku profil lama agar skor tetap tersimpan.
    const a = await loadAccount().catch(() => undefined);
    if (a === undefined) { const p = await loadProfile(); if (p) { await store.adopt(p); audio.setEnabled(store.settings().sound); } return; }
    if (a) { await store.adopt({ uid: a.uid, name: a.username, avatar: a.avatar, createdAt: Date.now() }); audio.setEnabled(store.settings().sound); return; }
    const old = await loadProfile();
    if (old) {
      setLegacy({ name: old.name, avatar: old.avatar });
      const { openProfile } = await import('./hub');
      await openProfile();
    }
  } catch (e) { console.warn('[boot] pemulihan profil gagal', e); }
})();

window.addEventListener('pagehide', () => { void store.flush(); });
