import { router, type Route } from './core/router';
import { store } from './core/store';
import { audio } from './core/audio';
import { getStatus, enabled, onStatus } from './core/cloud';
import { getLegacy, loadAccount, login, register, setLegacy, updateAccount } from './core/account';
import { cooldownLeft, passwordValid, suggestUsername, usernameError, usernameValid, PASSWORD_MAX, PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN } from './core/username';
import { invalidateChampions } from './core/hubboard';
import { esc, nameValid, errText } from './core/util';
import { confirmDialog, modal, toast } from './core/ui';
import { championsPanel } from './core/hubboard';
import { gameLogo } from './core/gamelogo';

interface Card { id: string; title: string; blurb: string; ready: boolean }
const CARDS: Card[] = [
  { id: 'multiply', title: 'Perkalian 1–10', blurb: 'Hitung cepat, 10–30 soal.', ready: true },
  { id: 'knowledge', title: 'Pengetahuan Dasar', blurb: 'Kuis 60 detik.', ready: true },
  { id: 'advmath', title: 'Perkalian Lanjutan', blurb: 'Soal cerita yang lebih sulit.', ready: true },
  { id: 'memo', title: 'Memo Mayhem', blurb: 'Asah daya ingat.', ready: true },
  { id: 'refleks', title: 'Reaksi', blurb: 'Uji kecepatan refleks.', ready: true },
  { id: 'kata', title: 'Katakunci', blurb: 'Tebak kata rahasia.', ready: true },
  { id: 'susun', title: 'Susun Kata', blurb: 'Susun huruf jadi kata.', ready: true },
  { id: 'piksel', title: 'Piksel Prix', blurb: 'Balapan 3D di 12 sirkuit.', ready: true }
];
const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🦉', '🐙', '🦄', '🐧', '🐱', '🐶', '🦁', '🐢'];
const GAME_NAME: Record<string, string> = { multiply: 'Perkalian 1–10', knowledge: 'Pengetahuan Dasar', advmath: 'Perkalian Lanjutan', memo: 'Memo Mayhem', refleks: 'Reaksi', kata: 'Katakunci', susun: 'Susun Kata', piksel: 'Piksel Prix' };

type Mode = 'create' | 'login' | 'edit' | 'guest';
const MODE_LABEL: Record<Mode, string> = { create: 'Buat akun', login: 'Masuk', edit: 'Simpan', guest: 'Simpan' };

const fmtWhen = (t: number): string => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** `switching` = sedang masuk dan membuka form akun lain; akun sekarang tetap aktif sampai berhasil. */
export function openProfile(switching = false): Promise<unknown> {
  const p = store.profile();
  let mode: Mode = !enabled() ? 'guest' : switching ? 'login' : store.isRegistered() ? 'edit' : 'create';
  const claim = mode === 'edit' || switching ? null : getLegacy();
  let avatar = claim?.avatar ?? p.avatar;
  const initial = mode === 'edit' || (mode === 'guest' && p.name !== 'Pemain') ? p.name : claim ? suggestUsername(claim.name) : '';
  const body = document.createElement('form');
  body.noValidate = true;
  body.className = 'acct-form';
  const pass = (name: string, label: string, auto: string) => `<label class="field" data-field="${name}">${label}
      <input name="${name}" type="password" maxlength="${PASSWORD_MAX}" autocomplete="${auto}" autocapitalize="none" spellcheck="false">
    </label>`;
  body.innerHTML = `
    ${switching ? `<p class="note" role="note">Kamu tetap masuk sebagai <strong>${esc(p.name)}</strong> sampai berhasil pindah akun.</p>` : ''}
    ${claim ? `<p class="note" role="note">Profil lama <strong>${esc(claim.name)}</strong> perlu username dan password. Skormu tetap ada.</p>` : ''}
    ${mode === 'create' || mode === 'login' ? `<div class="acct-modes" role="group" aria-label="Jenis akses"><button type="button" class="btn btn--ghost" data-mode="create">Buat akun</button><button type="button" class="btn btn--ghost" data-mode="login">Masuk</button></div>` : ''}
    <label class="field">Username (${USERNAME_MIN}–${USERNAME_MAX} huruf/angka)
      <input name="name" maxlength="${USERNAME_MAX}" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(initial)}" required>
    </label>
    <p class="tiny muted" data-cool hidden></p>
    ${mode === 'create' || mode === 'login' ? pass('password', `Password (minimal ${PASSWORD_MIN} karakter)`, 'current-password') + pass('password2', 'Ulangi password', 'new-password') + '<label class="acct-show"><input type="checkbox" data-show> Tampilkan password</label><p class="tiny muted" data-warn>Lupa password tidak bisa dipulihkan sendiri; hubungi admin. Catat baik-baik.</p>' : ''}
    <p class="field__err" data-err role="alert" hidden></p>
    <fieldset class="avatars" data-avatars><legend>Avatar</legend>
      ${AVATARS.map((a) => `<button type="button" class="avatar${a === avatar ? ' is-on' : ''}" data-av="${a}" aria-pressed="${a === avatar}" aria-label="Avatar ${a}">${a}</button>`).join('')}
    </fieldset>
    ${mode === 'edit' ? '<div class="acct-switch"><button type="button" class="btn btn--ghost" data-switch>Ganti akun</button></div>' : ''}
    ${mode === 'guest' ? '<p class="tiny muted">Nama hanya berlaku selama halaman ini terbuka.</p>' : ''}`;
  return modal({
    title: switching ? 'Ganti akun' : mode === 'edit' ? 'Ubah profil' : 'Profil pemain', body,
    actions: [{ label: 'Batal', value: false, variant: 'ghost' }, { label: MODE_LABEL[mode], value: true, variant: 'primary' }],
    onMount: (root, close) => {
      const save = root.querySelector<HTMLButtonElement>('[data-i="1"]')!;
      const field = (n: string) => body.querySelector<HTMLInputElement>(`input[name="${n}"]`);
      const input = field('name')!;
      const err = body.querySelector<HTMLElement>('[data-err]')!;
      const fail = (m: string) => { err.hidden = false; err.textContent = m; };
      const paint = () => {
        save.textContent = MODE_LABEL[mode];
        body.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
        const login = mode === 'login';
        for (const sel of ['[data-field="password2"]', '[data-warn]', '[data-avatars]']) body.querySelector<HTMLElement>(sel)?.toggleAttribute('hidden', login);
      };
      body.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        const m = t.closest<HTMLElement>('[data-mode]');
        if (m) { mode = m.dataset.mode as Mode; err.hidden = true; paint(); return; }
        if (t.closest('[data-switch]')) { close(false); void openProfile(true); return; }
        const b = t.closest<HTMLElement>('[data-av]'); if (!b) return;
        avatar = b.dataset.av!;
        body.querySelectorAll<HTMLElement>('[data-av]').forEach((x) => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
      });
      body.querySelector<HTMLInputElement>('[data-show]')?.addEventListener('change', (e) => {
        const show = (e.target as HTMLInputElement).checked;
        for (const n of ['password', 'password2']) field(n)!.type = show ? 'text' : 'password';
      });
      if (mode === 'edit') void loadAccount().then((a) => {
        const left = cooldownLeft(a?.changedAt ?? null);
        if (!a || !left) return;
        input.readOnly = true;
        const c = body.querySelector<HTMLElement>('[data-cool]')!;
        c.hidden = false; c.textContent = `Username bisa diganti lagi ${fmtWhen(Date.now() + left)}. Avatar bebas diganti.`;
      }).catch(() => {});
      paint();
      input.focus({ preventScroll: true });
      root.querySelector('.modal__panel')!.scrollTop = 0; // judul selalu terlihat saat dibuka
      const submit = async () => {
        if (save.disabled) return;
        const name = input.value.trim();
        if (mode === 'guest' ? !nameValid(name) : !usernameValid(name)) { fail(mode === 'guest' ? 'Nama 1–16 karakter.' : usernameError); input.focus(); return; }
        const pw = field('password')?.value ?? '';
        if (mode === 'create' && !passwordValid(pw)) { fail(`Password ${PASSWORD_MIN}–${PASSWORD_MAX} karakter.`); return; }
        if (mode === 'create' && pw !== field('password2')!.value) { fail('Ulangan password tidak sama.'); return; }
        if (mode === 'login' && claim && !(await confirmDialog({ title: 'Masuk ke akun lain?', body: `Profil lama "${claim.name}" di HP ini belum diberi password. Jika lanjut, profil itu tidak bisa dibuka lagi.`, confirmLabel: 'Tetap masuk', danger: true }))) return;
        err.hidden = true; save.disabled = true; save.textContent = 'Memproses…';
        try {
          if (mode === 'guest') store.setGuest(name, avatar);
          else {
            if (switching) await store.flush();
            const player = mode === 'create' ? await register(name, pw, avatar) : mode === 'login' ? await login(name, pw) : await updateAccount(name, avatar);
            setLegacy(null);
            if (switching) store.reset();
            invalidateChampions();
            await store.adopt(player);
          }
          toast({ title: mode === 'login' ? 'Berhasil masuk' : 'Profil tersimpan', type: 'success' });
          close(true);
        } catch (e) {
          save.disabled = false; save.textContent = MODE_LABEL[mode];
          fail(errText(e));
        }
      };
      // Tombol bawaan modal menutup dialog; ambil alih agar validasi jalan dulu.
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
            <div class="hub__title"><div><p class="kicker">Game Hub</p><h1>Pilih permainan</h1></div>
              <span class="net-pill" role="status"><span class="dot dot--${st.phase}" aria-hidden="true"></span> ${st.phase === 'online' ? 'Online' : st.phase === 'connecting' ? 'Menghubungkan…' : 'Offline'}</span></div>
            <div class="hub__tools">
              <button class="btn btn--ghost" type="button" data-sound aria-pressed="${store.settings().sound}" aria-label="Suara">${store.settings().sound ? '🔊 Suara' : '🔇 Senyap'}</button>
              <button class="btn btn--ghost chip" type="button" data-profile><span aria-hidden="true">${esc(p.avatar)}</span> ${esc(p.name)}</button>
            </div>
          </header>
          ${store.isRegistered() ? '' : `<p class="note" role="note"><button class="link" type="button" data-profile>Buat profil</button> agar skormu tersimpan.</p>`}
          ${champ.html}
          <section class="cards" aria-label="Daftar permainan">
            ${CARDS.map((c) => c.ready
              ? `<a class="card card--${c.id}" href="#/${c.id}" data-go="${c.id}"><span class="card__glyph" aria-hidden="true">${gameLogo(c.id)}</span><h2>${esc(c.title)}</h2><p>${esc(c.blurb)}</p></a>`
              : `<div class="card is-soon" aria-disabled="true"><span class="card__glyph" aria-hidden="true">${gameLogo(c.id)}</span><h2>${esc(c.title)}</h2><p>${esc(c.blurb)}</p></div>`).join('')}
          </section>
          <section class="panel"><h2>Aktivitas terakhir</h2>
            ${act.length ? `<ul class="acts">${act.slice(0, 6).map((a) => `<li><span>${esc(GAME_NAME[a.game] ?? a.game)}</span><span>${esc(a.label)}</span><strong>${esc(a.value)}</strong></li>`).join('')}</ul>` : '<p class="empty">Belum ada sesi. Pilih permainan di atas.</p>'}
          </section>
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
        if (t.closest('button[data-sound]')) { const on = !store.settings().sound; store.setSetting('sound', on); audio.setEnabled(on); }
      }, { signal: ac.signal });
    },
    cleanup() { offs.splice(0).forEach((f) => f()); ac?.abort(); ac = null; }
  };
})();
