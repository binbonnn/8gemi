// @ts-nocheck
// Boost pad, oli, palang bergerak, kerucut, helikopter.
import * as THREE from 'three';
import { glow } from '../realism';
import { applyFresnelRim } from '../materials';
import { S } from '../state';

export function buildObstacles({ SAMPLES, samples, hw }) {
  // === COMPETITIVE 3D OBSTACLES ===
  const boostPads = [];
  const oilSlicks = [];
  const sweepers = [];
  const cones = [];

  // 3D Glowing Boost Pads
  for (const frac of [0.1, 0.28, 0.52, 0.72, 0.89]) {
    const bi = Math.floor(SAMPLES * frac) % SAMPLES;
    const bs = samples[bi];
    const lat = (frac * 10) % 2 < 1 ? -hw * 0.36 : hw * 0.36;
    const px = bs.x + bs.nx * lat;
    const pz = bs.z + bs.nz * lat;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 0.22, 10.5),
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9 })
    );
    pad.position.set(px, 0.22, pz);
    pad.rotation.y = bs.angle;
    S.worldGroup.add(pad);
    boostPads.push({ x: px, z: pz, r: 6.2 });
    S.boostPadObjs.push(pad);
  }

  // Oil / Water Slicks
  for (const frac of [0.19, 0.36, 0.61, 0.81]) {
    const oi = Math.floor(SAMPLES * frac) % SAMPLES;
    const os = samples[oi];
    const lat = (frac * 10) % 2 < 1 ? hw * 0.32 : -hw * 0.32;
    const ox = os.x + os.nx * lat;
    const oz = os.z + os.nz * lat;
    const slick = new THREE.Mesh(
      new THREE.CylinderGeometry(4.8, 4.8, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.85, transparent: true, opacity: 0.82 })
    );
    slick.position.set(ox, 0.16, oz);
    S.worldGroup.add(slick);
    oilSlicks.push({ x: ox, z: oz, r: 5.0 });
  }

  // Moving Sweeper Barriers (with pulsing red beacon!)
  for (let swi = 0; swi < 3; swi++) {
    const si = Math.floor(SAMPLES * (0.24 + swi * 0.26)) % SAMPLES;
    const ss = samples[si];
    const grp = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 4.4), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 }));
    box.position.y = 1.1; box.castShadow = true;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 10), glow(new THREE.MeshBasicMaterial({ color: 0xef4444 })));
    beacon.position.y = 2.6;
    grp.add(box, beacon);
    grp.position.set(ss.x, 0, ss.z);
    grp.rotation.y = ss.angle;
    S.worldGroup.add(grp);
    const swData = { cx: ss.x, cz: ss.z, nx: ss.nx, nz: ss.nz, range: hw * 0.56, speed: 1.0 + swi * 0.28, phase: swi * 2.1, x: ss.x, z: ss.z, r: 3.1 };
    sweepers.push(swData);
    S.sweeperObjs.push({ grp, beacon, data: swData });
  }

  // Knockable Orange Cones
  for (const frac of [0.14, 0.48, 0.67, 0.92]) {
    const ci = Math.floor(SAMPLES * frac) % SAMPLES;
    const cs = samples[ci];
    for (let k = -1; k <= 1; k++) {
      const lat = (frac > 0.5 ? 1 : -1) * (hw * 0.42 + k * 2.4);
      const cx = cs.x + cs.nx * lat;
      const cz = cs.z + cs.nz * lat;
      const cm = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.8, 8), new THREE.MeshStandardMaterial({ color: 0xf97316 }));
      cm.position.set(cx, 0.9, cz);
      S.worldGroup.add(cm);
      const cd = { x: cx, z: cz, vx: 0, vz: 0, r: 1.1 };
      cones.push(cd);
      S.coneObjs.push({ mesh: cm, data: cd });
    }
  }

  // === F1 BROADCAST HELICOPTER ===
  const heli = new THREE.Group();
  const fus = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.0, 5.2), applyFresnelRim(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3, metalness: 0.4 }), 0xe0f2fe, 3.0, 0.30));
  const tailB = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 4.5), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  tailB.position.set(0, 0.2, -4.4);
  const rotor = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.14, 0.55), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  rotor.position.y = 1.4;
  heli.add(fus, tailB, rotor);
  S.worldGroup.add(heli);
  S.helicopterObj = { grp: heli, rotor };

  return { boostPads, oilSlicks, sweepers, cones };
}
