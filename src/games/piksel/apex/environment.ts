// @ts-nocheck
// Animasi dunia: cahaya, air, lampu start, rintangan, hujan.
import { RAIN_COUNT, S } from './state';
import { GLOW } from './realism';

export function updateEnvironment(dt) {
  S.globalTime += dt;
  // Keep soft directional shadow frustum tightly centered on the player car
  if (S.sunLight && S.cars.length > 0) {
    const p = S.cars[0];
    const sx = S.trackData.cfg.name === 'CANYON' ? 88 : 58;
    const sy = S.trackData.cfg.name === 'CANYON' ? 68 : 108;
    const sz = 48;
    S.sunLight.position.set(p.x + sx, sy, p.z + sz);
    S.sunLight.target.position.set(p.x, 0, p.z);
    S.sunLight.target.updateMatrixWorld();
  }
  if (S.waterTexRef) {
    S.waterTexRef.offset.x = (S.globalTime * 0.035) % 1;
    S.waterTexRef.offset.y = (S.globalTime * 0.022) % 1;
  }
  if (S.waterNormalTexRef) {
    S.waterNormalTexRef.offset.x = (-S.globalTime * 0.026) % 1;
    S.waterNormalTexRef.offset.y = (S.globalTime * 0.031) % 1;
  }
  if (S.waterRoughTexRef) {
    S.waterRoughTexRef.offset.x = (S.globalTime * 0.035) % 1;
    S.waterRoughTexRef.offset.y = (S.globalTime * 0.022) % 1;
  }
  // Gantry 5 red lights sync
  if (S.gantryLights.length === 5) {
    let lit = 0;
    if (S.gamePhase === 'countdown') lit = Math.max(1, Math.min(5, Math.ceil((3.0 - S.countdownTimer) * 1.9)));
    for (let i = 0; i < 5; i++) {
      if (S.gamePhase === 'racing' && S.raceTime < 1200) S.gantryLights[i].color.setHex(0x10b981).convertSRGBToLinear().multiplyScalar(GLOW);
      else if (S.gamePhase === 'countdown' && i < lit) S.gantryLights[i].color.setHex(0xef4444).convertSRGBToLinear().multiplyScalar(GLOW);
      else S.gantryLights[i].color.setHex(0x334155).convertSRGBToLinear();
    }
  }
  // Cheering crowd stadium wave
  for (const cm of S.crowdMeshes) {
    cm.obj.position.y = cm.baseY + Math.abs(Math.sin(S.globalTime * 5.8 + cm.phase)) * 0.7;
  }
  // Pit crew animations
  for (const cr of S.crewMeshes) {
    cr.obj.position.y = Math.abs(Math.sin(S.globalTime * 4 + cr.phase)) * 0.25;
  }
  // Moving sweepers
  for (const sw of S.sweeperObjs) {
    const off = Math.sin(S.globalTime * sw.data.speed + sw.data.phase) * sw.data.range;
    sw.data.x = sw.data.cx + sw.data.nx * off;
    sw.data.z = sw.data.cz + sw.data.nz * off;
    sw.grp.position.set(sw.data.x, 0, sw.data.z);
    sw.beacon.material.color.setHex(Math.sin(S.globalTime * 12 + sw.data.phase) > 0 ? 0xff1122 : 0x7f1d1d).convertSRGBToLinear().multiplyScalar(GLOW);
  }
  // Cones physics
  for (const co of S.coneObjs) {
    co.data.x += co.data.vx * dt;
    co.data.z += co.data.vz * dt;
    co.data.vx *= Math.exp(-3.5 * dt);
    co.data.vz *= Math.exp(-3.5 * dt);
    co.mesh.position.set(co.data.x, 0.9, co.data.z);
  }
  // Boost pads pulse
  for (let i = 0; i < S.boostPadObjs.length; i++) {
    const p = 0.5 + 0.5 * Math.sin(S.globalTime * 8 + i);
    S.boostPadObjs[i].material.color.setRGB(0.05 + p * 0.3, 0.65 + p * 0.35, 1.0).convertSRGBToLinear().multiplyScalar(1.6);
  }
  // Orbiting helicopter
  if (S.helicopterObj) {
    const a = S.globalTime * 0.18;
    S.helicopterObj.grp.position.set(Math.cos(a) * 165, 38, Math.sin(a) * 125);
    S.helicopterObj.grp.rotation.y = -a;
    S.helicopterObj.rotor.rotation.y = S.globalTime * 24;
  }
  if (S.rainSystem && S.rainVelAttr) {
    const pos = S.rainSystem.geometry.attributes.position.array;
    const cx = S.camera.position.x, cz = S.camera.position.z;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const i3 = i * 3;
      pos[i3 + 1] -= S.rainVelAttr[i] * dt;
      pos[i3] -= 10 * dt;
      if (pos[i3 + 1] < 0) {
        pos[i3] = cx + (Math.random() - 0.5) * 140;
        pos[i3 + 1] = 62 + Math.random() * 14;
        pos[i3 + 2] = cz + (Math.random() - 0.5) * 140;
      }
    }
    S.rainSystem.geometry.attributes.position.needsUpdate = true;
  }
  for (const ta of S.themeAnimObjs) {
    if (ta.type === 'ferris') ta.obj.rotation.z = S.globalTime * 0.28;
    else if (ta.type === 'spinZ') ta.obj.rotation.z = S.globalTime * (ta.speed || 1.8);
    else if (ta.type === 'bob') ta.obj.position.y = ta.baseY + Math.sin(S.globalTime * 1.8 + ta.phase) * 1.4;
  }
}
