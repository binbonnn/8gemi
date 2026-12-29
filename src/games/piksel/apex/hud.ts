// @ts-nocheck
// HUD: angka, minimap, toast, urutan posisi.
import { S } from './state';

// ==================== MINIMAP & HUD ====================
export function formatTime(ms) {
  if (ms == null || !isFinite(ms)) return '--:--.-';
  const s = Math.max(0, ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2,'0')}:${String(Math.floor(s % 60)).padStart(2,'0')}.${Math.floor((s % 1) * 10)}`;
}

/** Toast dan pil peringatan ditaruh tepat di bawah bar atas, berapa pun tingginya. */
export function placePills() {
  const portrait = window.innerHeight > window.innerWidth;
  const bar = S.root.querySelector(portrait ? '.hud-top' : '.hud-icon-bar');
  S.root.style.setProperty('--pill-top', `${Math.round(bar.getBoundingClientRect().bottom) + 8}px`);
}

export function showToast(txt, seconds = 1.6) {
  placePills();
  S.toastPill.textContent = txt;
  S.toastPill.classList.add('visible');
  S.toastTimer = seconds;
}

export function getSortedCars() {
  return [...S.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProg - a.totalProg;
  });
}

export function renderMinimap() {
  const mw = S.miniCanvas.width, mh = S.miniCanvas.height;
  S.mctx.clearRect(0, 0, mw, mh);
  const samples = S.trackData.samples;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (s.x < minX) minX = s.x; if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z; if (s.z > maxZ) maxZ = s.z;
  }
  const pad = 18;
  const scale = Math.min((mw - pad * 2) / Math.max(1, maxX - minX), (mh - pad * 2) / Math.max(1, maxZ - minZ));
  const ox = (mw - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (mh - (maxZ - minZ) * scale) / 2 - minZ * scale;

  // Track ribbon outline + bright inner line
  S.mctx.beginPath();
  for (let i = 0; i < samples.length; i += 3) {
    const s = samples[i];
    const x = s.x * scale + ox, y = s.z * scale + oy;
    if (i === 0) S.mctx.moveTo(x, y); else S.mctx.lineTo(x, y);
  }
  S.mctx.closePath();
  S.mctx.strokeStyle = S.trackData.cfg.isNight ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.28)';
  S.mctx.lineWidth = 11;
  S.mctx.lineJoin = 'round';
  S.mctx.stroke();
  S.mctx.strokeStyle = S.trackData.cfg.accent || (S.trackData.cfg.isNight ? '#38bdf8' : '#0f172a');
  S.mctx.lineWidth = 4.5;
  S.mctx.stroke();

  // Start/Finish marker dot
  const sf = samples[0];
  S.mctx.beginPath();
  S.mctx.arc(sf.x * scale + ox, sf.z * scale + oy, 5.5, 0, Math.PI * 2);
  S.mctx.fillStyle = '#ffffff';
  S.mctx.fill();
  S.mctx.strokeStyle = '#0f172a';
  S.mctx.lineWidth = 2;
  S.mctx.stroke();

  // Car markers (player rendered on top, larger with crisp white ring)
  for (let i = S.cars.length - 1; i >= 0; i--) {
    const c = S.cars[i];
    S.mctx.beginPath();
    S.mctx.arc(c.x * scale + ox, c.z * scale + oy, c.isPlayer ? 8.2 : 5.4, 0, Math.PI * 2);
    S.mctx.fillStyle = c.palette.css;
    S.mctx.fill();
    S.mctx.strokeStyle = c.isPlayer ? '#ffffff' : 'rgba(15,23,42,0.75)';
    S.mctx.lineWidth = c.isPlayer ? 2.6 : 1.4;
    S.mctx.stroke();
  }
}

export function updateHUD(dt) {
  const p = S.cars[0];
  if (!p) return;
  const sorted = getSortedCars();
  S.hudPos.textContent = String(sorted.findIndex(c => c.isPlayer) + 1);
  S.hudLap.textContent = `${Math.min(p.lap, S.selectedLaps)}/${S.selectedLaps}`;
  S.hudTime.textContent = formatTime(S.raceTime);

  const kmh = Math.round(p.speed * 3.1);
  S.hudSpeed.textContent = String(kmh);
  const arcLen = Math.min(155, (kmh / 300) * 155);
  S.speedArc.setAttribute('stroke-dasharray', `${arcLen.toFixed(1)} 220`);
  S.speedArc.setAttribute('stroke', p.boosting ? '#f59e0b' : '#0ea5e9');
  S.hudGear.textContent = kmh < 5 ? 'N' : `G${Math.min(6, Math.floor(kmh / 48) + 1)}`;
  S.boostFill.style.width = `${p.boost.toFixed(1)}%`;
  // Ditulis hanya ke tombolnya dan hanya saat berubah (hemat hitung ulang gaya di HP).
  const boost = p.boost.toFixed(0), turbo = S.root.querySelector('#tBoost');
  if (turbo.dataset.boost !== boost) { turbo.dataset.boost = boost; turbo.style.setProperty('--boost', boost); }

  if (p.slipTimer > 0) { S.driftState.textContent = 'TERGELINCIR!'; S.driftState.style.color = '#ef4444'; }
  else if (p.boosting) { S.driftState.textContent = 'TURBO AKTIF'; S.driftState.style.color = '#f59e0b'; }
  else if (p.drifting) { S.driftState.textContent = 'DRIFT +TURBO'; S.driftState.style.color = '#0ea5e9'; }
  else S.driftState.textContent = '';

  S.speedLinesOverlay.classList.toggle('active', S.gamePhase === 'racing' && (p.boosting || kmh > 235));
  S.wrongWayPill.classList.toggle('visible', p.wrongWay && S.gamePhase === 'racing');
  if (S.toastTimer > 0) { S.toastTimer -= dt; if (S.toastTimer <= 0) S.toastPill.classList.remove('visible'); }
  S.hudFrame = (S.hudFrame || 0) + 1;
  if (!S.lite || S.hudFrame % (S.hemat ? 12 : 6) === 1) renderMinimap();
}

// ==================== GAME FLOW ====================
export function syncWeatherHUD() {
  const wTxt = document.getElementById('hudWeather');
  const wIcon = document.getElementById('hudWeatherIcon');
  if (!wTxt || !wIcon) return;
  if (S.currentWeather === 'hujan') {
    wTxt.textContent = 'HUJAN';
    wIcon.innerHTML = '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 19v2M12 17v4M16 19v2"/>';
  } else {
    wTxt.textContent = 'CERAH';
    wIcon.innerHTML = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>';
  }
}
