/** HUD, tombol sentuh, dan layar jeda (markup dalam permainan). */
export const RACE_HTML = `<canvas class="apx-canvas" data-apx-canvas></canvas>
<div id="speedLinesOverlay"></div>

<div id="rearViewPill" class="rear-view-pill">
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
  <span>SPION 180°</span>
</div>

<div id="wrongWayPill" class="wrong-way-pill">
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
  <span>ARAH SALAH</span>
</div>

<div id="toastPill" class="toast-pill">LAP 2</div>

<!-- Live HUD -->
<div id="hud">
  <div class="hud-top">
    <div class="hud-left-cluster">
      <div class="hud-chip glass" data-apx-pos>
        <span class="hud-stat-label" style="margin-right:3px;">POS</span>
        <span id="hudPos" class="hud-big">1</span>
        <span class="hud-denom">/6</span>
      </div>
      <div class="hud-chip glass">
        <div class="hud-stat">
          <span class="hud-stat-label">LAP</span>
          <span id="hudLap" class="hud-stat-val">1/3</span>
        </div>
      </div>
      <div class="hud-chip glass">
        <div class="hud-stat">
          <span class="hud-stat-label">WAKTU</span>
          <span id="hudTime" class="hud-stat-val">00:00.0</span>
        </div>
      </div>
      <div class="hud-chip glass" data-apx-lawan hidden><div class="hud-stat"><span class="hud-stat-label">LAWAN</span><span class="hud-stat-val" data-apx-lawan-val>—</span></div></div>
      <div class="hud-chip glass" id="hudWeatherChip" style="gap:6px;">
        <svg id="hudWeatherIcon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
        <div class="hud-stat">
          <span class="hud-stat-label">CUACA</span>
          <span id="hudWeather" class="hud-stat-val">CERAH</span>
        </div>
      </div>
    </div>

    <div class="hud-right-cluster">
      <div class="hud-icon-bar">
        <button id="rearBtn" class="icon-btn" title="Spion / Lihat Belakang (Tahan B)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
          <span>SPION</span>
        </button>
        <button id="camBtn" class="icon-btn" title="Ganti Kamera (C)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
          <span id="camLabel">KAMERA</span>
        </button>
        <button id="autoGasBtn" class="icon-btn" title="Gas Otomatis">
          <span class="auto-dot" aria-hidden="true"></span><span id="autoGasLabel">AUTO GAS</span>
        </button>
        <button id="soundBtn" class="icon-btn" title="Suara (M)" aria-label="Suara">
          <svg id="soundOnIcon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
          <svg id="soundOffIcon" style="display:none;" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
        </button>
        <button id="pauseBtn" class="icon-btn" title="Jeda (P)" aria-label="Jeda">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
        </button>
        <button type="button" class="icon-btn hud-quit" data-apx="quit" hidden aria-label="Menyerah"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/></svg><span>MENYERAH</span></button>
      </div>
      <div class="minimap-wrap glass">
        <canvas id="minimapCanvas"></canvas>
      </div>
    </div>
  </div>

  <div class="hud-bottom">
    <div class="bottom-left-stack">
      <div class="telemetry-card glass">
        <div class="speed-ring">
          <svg viewBox="0 0 80 80" width="100%" height="100%">
            <circle cx="40" cy="40" r="33" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="7" stroke-dasharray="155 60" stroke-linecap="round" transform="rotate(135 40 40)"/>
            <circle id="speedArc" cx="40" cy="40" r="33" fill="none" stroke="#0ea5e9" stroke-width="7" stroke-dasharray="0 220" stroke-linecap="round" transform="rotate(135 40 40)"/>
          </svg>
          <div class="speed-ring-text">
            <span id="hudSpeed" class="speed-num">0</span>
            <span class="speed-unit">KM/H</span>
          </div>
        </div>
        <div class="telemetry-bars">
          <div class="gear-row">
            <span id="hudGear" class="gear-badge">G1</span>
            <span class="boost-label">TURBO</span>
          </div>
          <div class="boost-track">
            <div id="boostFill" class="boost-fill"></div>
          </div>
          <div id="driftState" class="drift-state"></div>
        </div>
      </div>
    </div>

    <div class="desktop-hint glass">
      <span class="kbd-pair"><span class="kbd">WASD</span> Gas &amp; Kemudi</span>
      <span class="kbd-pair"><span class="kbd">SPACE</span> Turbo</span>
      <span class="kbd-pair"><span class="kbd">C</span> Kamera</span>
      <span class="kbd-pair"><span class="kbd">B</span> Spion</span>
      <span class="kbd-pair"><span class="kbd">R</span> Reset</span>
    </div>

    <div id="touchControls">
      <div class="thumb thumb--left">
        <button id="tBrake" class="touch-btn brake-touch" type="button" aria-label="Rem"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg><span>REM</span></button>
        <button id="tLeft" class="touch-btn" type="button" aria-label="Kiri">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>
      </div>
      <div class="thumb thumb--right">
        <button id="tBoost" class="touch-btn boost-touch" type="button" aria-label="Turbo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          <span>TURBO</span>
        </button>
        <div class="thumb-row">
          <button id="tGas" class="touch-btn gas-touch" type="button" aria-label="Gas"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg><span>GAS</span></button>
          <button id="tRight" class="touch-btn" type="button" aria-label="Kanan">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
        </div>
      </div>
    </div>
  </div>
</div>
<div class="apx-pause" data-apx-pause hidden role="dialog" aria-label="Balapan dijeda"><div class="apx-pause__card glass">
  <h2>Jeda balapan</h2>
  <button type="button" class="apx-btn apx-btn--main" data-apx="resume">Lanjutkan</button>
  <button type="button" class="apx-btn" data-apx="restart">Ulangi balapan</button>
  <button type="button" class="apx-btn" data-apx="quit">Hentikan balapan</button>
  <p class="apx-meter" data-apx-meter></p>
</div></div>`;
