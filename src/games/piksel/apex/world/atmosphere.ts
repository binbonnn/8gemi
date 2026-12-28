// @ts-nocheck
// Langit, kabut, cahaya, hujan.
import * as THREE from 'three';
import { RAIN_COUNT, S } from '../state';

export function buildAtmosphere({ cfg }) {
  // Sky & atmospheric fog
  S.scene.background = new THREE.Color(cfg.skyColor);
  const tod = cfg.timeOfDay || (cfg.isNight ? 'MALAM' : 'SIANG');
  const fogDensity = cfg.fogDensity || (cfg.isNight ? 0.0024 : 0.0017);
  S.scene.fog = new THREE.FogExp2(cfg.fogColor, fogDensity);
  S.root.classList.toggle('night-mode', !!cfg.isNight);
  const hud = S.root.querySelector('#hud');
  hud.classList.toggle('theme-night', !!cfg.isNight);
  hud.classList.toggle('theme-day', !cfg.isNight);

  // Lighting: Time-of-day calibrated Hemisphere + Soft Directional Sun Shadows
  if (S.ambientLight) S.scene.remove(S.ambientLight);
  if (S.hemiLight) S.scene.remove(S.hemiLight);
  if (S.sunLight) { S.scene.remove(S.sunLight.target); S.scene.remove(S.sunLight); }

  const ambColor = tod === 'MALAM' ? 0x1e293b : (tod === 'SORE' ? 0xffd7ba : (tod === 'PAGI' ? 0xe0f2fe : 0xffffff));
  const ambInt = tod === 'MALAM' ? 0.16 : (tod === 'SORE' ? 0.15 : (tod === 'PAGI' ? 0.16 : 0.14));
  S.ambientLight = new THREE.AmbientLight(ambColor, ambInt);
  S.scene.add(S.ambientLight);

  const hemiSky = tod === 'MALAM' ? 0x38bdf8 : (tod === 'SORE' ? 0xfdba74 : (tod === 'PAGI' ? 0xe0f2fe : 0xdbeafe));
  const hemiGnd = tod === 'MALAM' ? 0x0f172a : (tod === 'SORE' ? 0x7c2d12 : (tod === 'PAGI' ? 0x475569 : 0x3f6212));
  const hemiInt = tod === 'MALAM' ? 0.25 : (tod === 'SORE' ? 0.26 : (tod === 'PAGI' ? 0.30 : 0.28));
  S.hemiLight = new THREE.HemisphereLight(hemiSky, hemiGnd, hemiInt);
  S.scene.add(S.hemiLight);

  const sunCol = tod === 'MALAM' ? 0x93c5fd : (tod === 'SORE' ? 0xffc080 : (tod === 'PAGI' ? 0xfff1dc : 0xfff3dc));
  const sunInt = tod === 'MALAM' ? 0.38 : (tod === 'SORE' ? 0.80 : (tod === 'PAGI' ? 0.78 : 0.86));
  S.sunLight = new THREE.DirectionalLight(sunCol, sunInt);
  if (tod === 'PAGI') S.sunLight.position.set(110, 62, 55);
  else if (tod === 'SORE') S.sunLight.position.set(-115, 52, 65);
  else S.sunLight.position.set(68, 112, 58);
  S.sunLight.castShadow = true;
  const shadowRes = S.isTouchDevice ? 1024 : 2048;
  S.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  S.sunLight.shadow.camera.near = 10;
  S.sunLight.shadow.camera.far = 310;
  const d = 70;
  S.sunLight.shadow.camera.left = -d;
  S.sunLight.shadow.camera.right = d;
  S.sunLight.shadow.camera.top = d;
  S.sunLight.shadow.camera.bottom = -d;
  S.sunLight.shadow.bias = -0.0005;
  S.sunLight.shadow.normalBias = 0.02;
  S.sunLight.shadow.radius = 4.0;
  S.scene.add(S.sunLight);
  S.scene.add(S.sunLight.target);

  // Apply weather tint/overcast dimming when raining (50/50 randomized on race start!)
  if (S.currentWeather === 'hujan') {
    const rainSky = new THREE.Color(cfg.skyColor).lerp(new THREE.Color(0x334155), cfg.isNight ? 0.35 : 0.58);
    const rainFog = new THREE.Color(cfg.fogColor).lerp(new THREE.Color(0x475569), cfg.isNight ? 0.32 : 0.55);
    S.scene.background = rainSky;
    S.scene.fog = new THREE.FogExp2(rainFog.getHex(), fogDensity * 1.42);
    S.ambientLight.intensity *= 0.85;
    S.hemiLight.intensity *= 0.78;
    S.sunLight.intensity *= 0.52;
  }

  // Build 3D slanted falling rain particle field around player camera
  if (S.rainSystem) { S.scene.remove(S.rainSystem); S.rainSystem = null; }
  if (S.currentWeather === 'hujan') {
    const rPos = new Float32Array(RAIN_COUNT * 3);
    const rSpd = new Float32Array(RAIN_COUNT);
    for (let i = 0; i < RAIN_COUNT; i++) {
      rPos[i * 3] = (Math.random() - 0.5) * 140;
      rPos[i * 3 + 1] = Math.random() * 68;
      rPos[i * 3 + 2] = (Math.random() - 0.5) * 140;
      rSpd[i] = 68 + Math.random() * 28;
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    S.rainVelAttr = rSpd;
    // Tetesan berbentuk garis halus; titik polos tampak seperti kotak bila dekat kamera.
    const drop = document.createElement('canvas');
    drop.width = drop.height = 32;
    const g = drop.getContext('2d');
    g.fillStyle = '#fff';
    g.beginPath();
    g.ellipse(16, 16, 3, 15, 0, 0, Math.PI * 2);
    g.fill();
    const rMat = new THREE.PointsMaterial({
      map: new THREE.CanvasTexture(drop),
      color: cfg.isNight ? 0xbae6fd : 0xe2e8f0,
      size: 0.85,
      transparent: true,
      opacity: cfg.isNight ? 0.62 : 0.55,
      depthWrite: false
    });
    S.rainSystem = new THREE.Points(rGeo, rMat);
    S.scene.add(S.rainSystem);
  }
}
