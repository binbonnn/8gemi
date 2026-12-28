// @ts-nocheck
// Kontrol: keyboard, tombol sentuh, spion, kamera, suara, gas otomatis.
import { AudioSys } from './audio';
import { placePills, showToast } from './hud';
import { resetToTrackCenter } from './physics';
import { CAM_LABELS, S } from './state';

const isChase = () => S.camMode === 0 || S.camMode === 1;
const $ = (id) => S.root.querySelector('#' + id);

export function setRearView(active) {
  S.rearViewActive = isChase() && active;
  $('rearBtn').classList.toggle('rear-active', S.rearViewActive);
  $('rearViewPill').classList.toggle('visible', S.rearViewActive && S.gamePhase === 'racing');
}
function syncRearBtn() {
  $('rearBtn').style.display = isChase() ? 'inline-flex' : 'none';
  if (!isChase()) setRearView(false);
}
function toggleCamera() {
  S.camMode = (S.camMode + 1) % CAM_LABELS.length;
  syncRearBtn();
  showToast(S.camMode === 0 ? 'KAMERA: CLOSE CHASE' : S.camMode === 1 ? 'KAMERA: WIDE CHASE' : 'KAMERA: DRONE VIEW');
}
export function syncSound() {
  $('soundOnIcon').style.display = AudioSys.muted ? 'none' : 'block';
  $('soundOffIcon').style.display = AudioSys.muted ? 'block' : 'none';
}
function syncAutoGas() {
  $('autoGasBtn').classList.toggle('auto-on', S.autoGas);
  $('autoGasBtn').setAttribute('aria-pressed', String(S.autoGas));
  $('tGas').classList.toggle('auto-active', S.autoGas);
}
export function releaseKeys() {
  S.keys.up = S.keys.down = S.keys.left = S.keys.right = S.keys.boost = false;
  S.root.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
  setRearView(false);
}

const DIR = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', ' ': 'boost', shift: 'boost' };

/** Pasang semua listener; dilepas lewat `signal`. */
export function bindControls(signal, { togglePause, toggleMute, onAutoGas }) {
  const listen = (el, type, fn, opts) => el.addEventListener(type, fn, { ...opts, signal });
  const wake = () => { AudioSys.init(); AudioSys.resume(); };
  const mute = () => { toggleMute(); syncSound(); };

  listen(window, 'keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (document.querySelector('.qo-layer .modal')) return;
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    wake();
    if (DIR[k]) S.keys[DIR[k]] = true;
    if (k === 'c' && !e.repeat) toggleCamera();
    if (k === 'b' && isChase()) setRearView(true);
    if (k === 'm' && !e.repeat) mute();
    if (k === 'r' && !e.repeat) resetToTrackCenter();
    if ((k === 'p' || k === 'escape') && !e.repeat) togglePause();
  });
  listen(window, 'keyup', (e) => {
    const k = e.key.toLowerCase();
    if (DIR[k]) S.keys[DIR[k]] = false;
    if (k === 'b') setRearView(false);
  });
  listen(window, 'blur', releaseKeys);

  // Tombol spion ditahan
  const rear = $('rearBtn');
  listen(rear, 'pointerdown', (e) => { e.preventDefault(); setRearView(true); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) listen(rear, t, () => setRearView(false));

  // Kemudi: tiap jempol punya tombol sendiri; hanya jari yang mulai di tombol kemudi yang dihitung.
  const left = $('tLeft'), right = $('tRight');
  const hit = (pt, el) => {
    const r = el.getBoundingClientRect();
    return pt.clientX >= r.left - 24 && pt.clientX <= r.right + 24 && pt.clientY >= r.top - 24 && pt.clientY <= r.bottom + 24;
  };
  const steer = (list) => {
    const points = [...list].filter((pt) => left.contains(pt.target) || right.contains(pt.target));
    S.keys.left = points.some((pt) => hit(pt, left));
    S.keys.right = points.some((pt) => hit(pt, right));
    left.classList.toggle('pressed', S.keys.left);
    right.classList.toggle('pressed', S.keys.right);
  };
  const touch = (e) => { e.preventDefault(); wake(); steer(e.touches); };
  for (const el of [left, right]) {
    for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) listen(el, t, touch, { passive: false });
  }

  for (const [id, prop] of [['tGas', 'up'], ['tBrake', 'down'], ['tBoost', 'boost']]) {
    const el = $(id);
    listen(el, 'pointerdown', (e) => { e.preventDefault(); wake(); S.keys[prop] = true; el.classList.add('pressed'); try { el.setPointerCapture(e.pointerId); } catch { /* abaikan */ } });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(el, t, () => { S.keys[prop] = false; el.classList.remove('pressed'); });
  }

  listen($('camBtn'), 'click', toggleCamera);
  listen($('soundBtn'), 'click', mute);
  listen($('autoGasBtn'), 'click', () => { S.autoGas = !S.autoGas; syncAutoGas(); onAutoGas(S.autoGas); showToast(S.autoGas ? 'GAS OTOMATIS: AKTIF' : 'GAS OTOMATIS: MATI'); });
  listen(S.root, 'contextmenu', (e) => e.preventDefault());

  listen(window, 'resize', placePills);
  placePills();
  syncAutoGas();
  syncRearBtn();
  syncSound();
}
