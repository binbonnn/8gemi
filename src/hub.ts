import { router, type Route } from './core/router';
import { store } from './core/store';
import { audio } from './core/audio';
import { getStatus, enabled, onStatus, saveProfile, ensureAuth } from './core/cloud';
import { esc, nameValid, errText } from './core/util';
import { modal, toast } from './core/ui';
import { championsPanel, GAME_GLYPH } from './core/hubboard';

interface Card { id: string; glyph: string; title: string; blurb: string; ready: boolean }
const CARDS: Card[] = [
  { id: 'multiply', glyph: GAME_GLYPH.multiply, title: 'Perkalian 1–10', blurb: 'Adu cepat keypad. 10, 20, atau 30 soal.', ready: true },
  { id: 'knowledge', glyph: GAME_GLYPH.knowledge, title: 'Pengetahuan Dasar', blurb: 'Ronde 60 detik, empat pilihan, ada pembahasan.', ready: true },
  { id: 'advmath', glyph: GAME_GLYPH.advmath, title: 'Perkalian Lanjutan', blurb: 'Soal berat, hint berbatas waktu, penalti kumulatif.', ready: true },
  { id: 'memo', glyph: GAME_GLYPH.memo, title: 'Memo Mayhem', blurb: 'Enam mode memori, solo dan duel online.', ready: true },
  { id: 'refleks', glyph: GAME_GLYPH.refleks, title: 'Reaksi', blurb: 'Empat tantangan refleks bergantian, solo dan duel online.', ready: true },
  { id: 'kata', glyph: GAME_GLYPH.kata, title: 'Katakunci', blurb: 'Tebak kata rahasia, solo dan duel online.', ready: true },
  { id: 'susun', glyph: GAME_GLYPH.susun, title: 'Susun Kata', blurb: 'Susun huruf jadi kata, solo dan duel online.', ready: true },
  { id: 'piksel', glyph: GAME_GLYPH.piksel, title: 'Piksel Prix', blurb: '10 sirkuit balap piksel, keyboard dan sentuh.', ready: true }
];
const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🦉', '🐙', '🦄', '🐧', '🐱', '🐶', '🦁', '🐢'];
const GAME_NAME: Record<string, string> = { multiply: 'Perkalian 1–10', knowledge: 'Pengetahuan Dasar', advmath: 'Perkalian Lanjutan', memo: 'Memo Mayhem', refleks: 'Reaksi', kata: 'Katakunci', susun: 'Susun Kata', piksel: 'Piksel Prix' };

export function openProfile(): Promise<unknown> {
  const p = store.profile();
  const body = document.createElement('form');
  body.noValidate = true;
  body.innerHTML = `
    <label class="field">Nama (1–16 karakter)
      <input name="name" maxlength="16" autocomplete="nickname" value="${esc(p.name === 'Pemain' && !store.isRegistered() ? '' : p.name)}" required>
    </label>
    <p class="field__err" data-err role="alert" hidden></p>
    <fieldset class="avatars"><legend>Avatar</legend>
      ${AVATARS.map((a) => `<button type="button" class="avatar${a === p.avatar ? ' is-on' : ''}" data-av="${a}" aria-pressed="${a === p.avatar}" aria-label="Avatar ${a}">${a}</button>`).join('')}
    </fieldset>
    <p class="tiny muted">${enabled() ? 'Profil disimpan di server. Dengan profil, skor masuk papan global dan progres tersimpan.' : 'Server belum dikonfigurasi. Nama hanya berlaku selama tab terbuka.'}</p>`;
  let avatar = p.avatar;
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-av]'); if (!b) return;
    avatar = b.dataset.av!;
    body.querySelectorAll<HTMLElement>('[data-av]').forEach((x) => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
  });
  return modal({
    title: store.isRegistered() ? 'Ubah profil' : 'Buat profil', body,
    actions: [{ label: 'Batal', value: false, variant: 'ghost' }, { label: 'Simpan', value: true, variant: 'primary' }],
    onMount: (root, close) => {
      const save = root.querySelector<HTMLButtonElement>('[data-i="1"]')!;
      const input = body.querySelector<HTMLInputElement>('input')!;
      const err = body.querySelector<HTMLElement>('[data-err]')!;
      input.focus();
      const submit = async () => {
        const name = input.value.trim();
        if (!nameValid(name)) { err.hidden = false; err.textContent = 'Nama 1–16 karakter, tanpa . / [ ] * ~ ` \' ".'; input.focus(); return; }
        err.hidden = true; save.disabled = true; save.textContent = 'Menyimpan…';
        try {
          if (enabled()) {
            await ensureAuth();
            await store.adopt(await saveProfile({ name, avatar }));
          } else store.setGuest(name, avatar);
          toast({ title: 'Profil tersimpan', type: 'success' });
          close(true);
        } catch (e) {
          save.disabled = false; save.textContent = 'Simpan';
          err.hidden = false; err.textContent = `Gagal menyimpan: ${errText(e)}`;
        }
      };
      // Tombol Simpan bawaan modal menutup dialog; ambil alih agar validasi jalan dulu.
      save.addEventListener('click', (e) => { e.stopImmediatePropagation(); void submit(); }, true);
      body.addEventListener('submit', (e) => { e.preventDefault(); void submit(); });
    }
  });
}

export const hubRoute: Route = (() => {
  const offs: Array<() => void> = [];
  let ac: AbortController | null = null;
  return {
    render(host) {
      ac?.abort(); ac = new AbortController();
      const draw = () => {
        const champ = championsPanel();
        const p = store.profile();
        const st = getStatus();
        const act = store.activity();
        host.innerHTML = `
        <div class="wrap hub">
          <header class="hub__head">
            <div><p class="kicker">Game Hub</p><h1>Pilih permainan</h1></div>
            <div class="hub__tools">
              <button class="btn btn--ghost" type="button" data-sound aria-pressed="${store.settings().sound}" aria-label="Suara">${store.settings().sound ? '🔊 Suara' : '🔇 Senyap'}</button>
              <button class="btn btn--ghost chip" type="button" data-profile><span aria-hidden="true">${esc(p.avatar)}</span> ${esc(p.name)}</button>
            </div>
          </header>
          ${store.isRegistered() ? '' : `<p class="note" role="note">Mode tamu: skor tidak tersimpan permanen. <button class="link" type="button" data-profile>Buat profil</button> untuk masuk papan global.</p>`}
          ${champ.html}
          <section class="cards" aria-label="Daftar permainan">
            ${CARDS.map((c) => c.ready
              ? `<a class="card card--${c.id}" href="#/${c.id}" data-go="${c.id}"><span class="card__glyph" aria-hidden="true">${c.glyph}</span><h2>${esc(c.title)}</h2><p>${esc(c.blurb)}</p></a>`
              : `<div class="card is-soon" aria-disabled="true"><span class="card__glyph" aria-hidden="true">${c.glyph}</span><h2>${esc(c.title)}</h2><p>${esc(c.blurb)}</p></div>`).join('')}
          </section>
          <section class="panel"><h2>Aktivitas terakhir</h2>
            ${act.length ? `<ul class="acts">${act.slice(0, 6).map((a) => `<li><span>${esc(GAME_NAME[a.game] ?? a.game)}</span><span>${esc(a.label)}</span><strong>${esc(a.value)}</strong></li>`).join('')}</ul>` : '<p class="empty">Belum ada sesi. Pilih permainan di atas.</p>'}
          </section>
          <footer class="foot"><span class="dot dot--${st.phase}" aria-hidden="true"></span> ${esc(st.detail)}</footer>
        </div>`;
        champ.bind(host, () => !!ac && !ac.signal.aborted);
      };
      draw();
      offs.push(store.subscribe(draw), onStatus(draw));
      host.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        const go = t.closest<HTMLAnchorElement>('[data-go]');
        if (go) { e.preventDefault(); void router.go(go.dataset.go!); return; }
        if (t.closest('[data-profile]')) { void openProfile(); return; }
        if (t.closest('[data-sound]')) { const on = !store.settings().sound; store.setSetting('sound', on); audio.setEnabled(on); }
      }, { signal: ac.signal });
    },
    cleanup() { offs.splice(0).forEach((f) => f()); ac?.abort(); ac = null; }
  };
})();
