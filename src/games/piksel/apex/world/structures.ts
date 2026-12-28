// @ts-nocheck
// Gerbang start, terowongan, pit, podium, tribun.
import * as THREE from 'three';
import { glow } from '../realism';
import { CAR_PALETTES } from '../car';
import { applyFresnelRim, applySSS } from '../materials';
import { S } from '../state';

export function buildStructures({ cfg, SAMPLES, samples, terrainNormalTex, terrainRoughTex, terrainAOTex, hw, s0 }) {
  // === F1 5-RED-LIGHTS STARTING GANTRY ===
  const gantry = new THREE.Group();
  gantry.position.set(s0.x, 0, s0.z);
  gantry.rotation.y = s0.angle;
  const postMat = applyFresnelRim(new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.62, roughness: 0.3 }), 0x38bdf8, 3.0, 0.28);
  const pL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 11.5, 1.4), postMat); pL.position.set(-hw - 1.5, 5.75, 0); pL.castShadow = true;
  const pR = new THREE.Mesh(new THREE.BoxGeometry(1.4, 11.5, 1.4), postMat); pR.position.set(hw + 1.5, 5.75, 0); pR.castShadow = true;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(cfg.roadWidth + 5, 2.2, 1.6), postMat); beam.position.set(0, 10.6, 0); beam.castShadow = true;
  gantry.add(pL, pR, beam);
  for (let k = -2; k <= 2; k++) {
    const lMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    const pod = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 12), lMat);
    pod.position.set(k * 3.4, 10.6, -0.85);
    gantry.add(pod);
    S.gantryLights.push(lMat);
  }
  S.worldGroup.add(gantry);

  // === 3D TUNNEL / OVERPASS (auto-placed on the STRAIGHTEST segment, following spline curve!) ===
  let tunIdx = Math.floor(SAMPLES * 0.48);
  let bestCurv = Infinity;
  for (let i = 55; i < SAMPLES - 55; i++) {
    let curv = 0;
    for (let k = -10; k <= 10; k++) {
      const a1 = samples[(i + k - 1 + SAMPLES) % SAMPLES].angle;
      const a2 = samples[(i + k + 1 + SAMPLES) % SAMPLES].angle;
      let da = a2 - a1;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      curv += Math.abs(da);
    }
    if (curv < bestCurv) { bestCurv = curv; tunIdx = i; }
  }
  const tunMat = applyFresnelRim(new THREE.MeshStandardMaterial({
    color: cfg.isNight ? 0x1e293b : 0x9ca3af,
    normalMap: terrainNormalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: terrainRoughTex,
    roughness: 1.0,
    aoMap: terrainAOTex,
    aoMapIntensity: 0.88
  }), cfg.isNight ? 0x38bdf8 : (cfg.timeOfDay === 'SORE' ? 0xfed7aa : 0xe0f2fe), 3.4, cfg.isNight ? 0.38 : 0.22);
  const tunHalf = 8;
  for (let off = -tunHalf; off <= tunHalf; off += 2) {
    const ts = samples[(tunIdx + off + SAMPLES) % SAMPLES];
    const seg = new THREE.Group();
    seg.position.set(ts.x, 0, ts.z);
    seg.rotation.y = ts.angle;
    // Solid walls aligned flush with guardrail collision limit (inner face right at +-hw)
    const wL = new THREE.Mesh(new THREE.BoxGeometry(3.4, 12.2, 8.8), tunMat); wL.position.set(-hw - 1.5, 6.1, 0); wL.castShadow = wL.receiveShadow = true;
    const wR = new THREE.Mesh(new THREE.BoxGeometry(3.4, 12.2, 8.8), tunMat); wR.position.set(hw + 1.5, 6.1, 0); wR.castShadow = wR.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(cfg.roadWidth + 6.8, 3.0, 8.8), tunMat); ceil.position.set(0, 12.4, 0); ceil.castShadow = ceil.receiveShadow = true;
    seg.add(wL, wR, ceil);
    if (off % 4 === 0) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.3, 4.0), glow(new THREE.MeshBasicMaterial({ color: 0xe0f2fe })));
      strip.position.set(0, 10.75, 0);
      seg.add(strip);
    }
    S.worldGroup.add(seg);
  }

  // === 6 F1 TEAM GARAGES & ANIMATED PIT CREWS ===
  const pitAnchor = samples[16];
  const pitSide = -1;
  for (let g = 0; g < CAR_PALETTES.length; g++) {
    const pal = CAR_PALETTES[g];
    const along = (g - 2.5) * 14.5;
    const gx = pitAnchor.x + pitAnchor.tx * along + pitAnchor.nx * pitSide * (hw + 16);
    const gz = pitAnchor.z + pitAnchor.tz * along + pitAnchor.nz * pitSide * (hw + 16);
    const bay = new THREE.Group();
    bay.position.set(gx, 0, gz);
    bay.rotation.y = pitAnchor.angle;

    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 5.2, 12.5), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }));
    wall.position.set(-3, 2.6, 0);
    wall.castShadow = true;
    bay.add(wall);

    const awningMat = applySSS(new THREE.MeshStandardMaterial({ color: pal.css, roughness: 0.42 }), pal.css, 3.2, 0.28, 0.35);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.9, 13), awningMat);
    awning.position.set(1.2, 5.4, 0);
    bay.add(awning);

    // Animated Pit Crew Mechanics in team colors!
    for (let m = -1; m <= 1; m++) {
      const mech = new THREE.Group();
      const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 1.5, 8), new THREE.MeshStandardMaterial({ color: pal.css }));
      bodyM.position.y = 0.75;
      const headM = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      headM.position.y = 1.75;
      mech.add(bodyM, headM);
      mech.position.set(6.5, 0, m * 3.1);
      bay.add(mech);
      S.crewMeshes.push({ obj: mech, phase: g * 0.8 + m });
    }
    S.worldGroup.add(bay);
  }

  // === F1 VICTORY PODIUM STAGE (1 - 2 - 3) ===
  const podS = samples[3];
  const podium = new THREE.Group();
  podium.position.set(podS.x + podS.nx * (hw + 17), 0, podS.z + podS.nz * (hw + 17));
  podium.rotation.y = podS.angle;
  const stageBase = new THREE.Mesh(new THREE.BoxGeometry(14, 1.5, 22), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 }));
  stageBase.position.y = 0.75;
  stageBase.castShadow = stageBase.receiveShadow = true;
  podium.add(stageBase);
  const plinths = [
    { z: -4.8, h: 2.2, col: 0xcbd5e1 },
    { z: 0,    h: 3.4, col: 0xf59e0b },
    { z: 4.8,  h: 1.5, col: 0xb45309 }
  ];
  for (const pl of plinths) {
    const pm = new THREE.Mesh(new THREE.BoxGeometry(4.2, pl.h, 4.2), new THREE.MeshStandardMaterial({ color: pl.col, roughness: 0.3, metalness: 0.5 }));
    pm.position.set(0, 1.5 + pl.h / 2, pl.z);
    podium.add(pm);
  }
  S.worldGroup.add(podium);

  // === GRANDSTANDS WITH CHEERING CROWD ===
  const crowdColors = [0xef4444, 0xf59e0b, 0x0ea5e9, 0x10b981, 0x8b5cf6, 0xffffff, 0xec4899];
  const standIdxs = [30, 75, 120, 195, 250, 310];
  for (let si = 0; si < standIdxs.length; si++) {
    const ss = samples[standIdxs[si] % SAMPLES];
    const side = si % 2 === 0 ? 1 : -1;
    const st = new THREE.Group();
    st.position.set(ss.x + ss.nx * side * (hw + 18), 0, ss.z + ss.nz * side * (hw + 18));
    st.rotation.y = ss.angle;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 6.5, 36), new THREE.MeshStandardMaterial({ color: cfg.isNight ? 0x1e293b : 0xe2e8f0 }));
    deck.position.y = 3.25;
    deck.castShadow = true;
    st.add(deck);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(12, 0.8, 38), new THREE.MeshStandardMaterial({ color: cfg.isNight ? 0x0ea5e9 : 0x0f172a }));
    roof.position.y = 10.5;
    st.add(roof);
    for (let r = 0; r < 2; r++) {
      for (let c = -7; c <= 7; c += 2) {
        const fan = new THREE.Mesh(
          new THREE.SphereGeometry(0.65, 6, 6),
          new THREE.MeshBasicMaterial({ color: crowdColors[Math.abs(c + r * 3 + si) % crowdColors.length] })
        );
        fan.position.set((side > 0 ? -3.2 : 3.2) + r * (side > 0 ? 2 : -2), 7.2 + r * 0.8, c * 2.1);
        st.add(fan);
        S.crowdMeshes.push({ obj: fan, baseY: fan.position.y, phase: c * 0.5 + si });
      }
    }
    S.worldGroup.add(st);
  }

  return { tunIdx, tunHalf };
}
