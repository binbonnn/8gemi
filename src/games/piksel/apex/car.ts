// @ts-nocheck
// Model mobil 3D dan warna tim.
import * as THREE from 'three';
import { glow } from './realism';
import { applyFresnelRim } from './materials';
import { getContactAOTexture, getHeadlightBeamTexture } from './textures';

export const CAR_PALETTES = [
  { name: 'ANDA',    body: 0x1e3a8a, hood: 0xf8fafc, wing: 0x0f172a, accent: 0x0ea5e9, css: '#0ea5e9', isPlayer: true },
  { name: 'VIPER',   body: 0xe11d48, hood: 0xfef2f2, wing: 0x0f172a, accent: 0xfb7185, css: '#f43f5e', isPlayer: false },
  { name: 'KESTREL', body: 0xd97706, hood: 0xfffbeb, wing: 0x1e293b, accent: 0xfbbf24, css: '#f59e0b', isPlayer: false },
  { name: 'NOVA',    body: 0x059669, hood: 0xecfdf5, wing: 0x064e3b, accent: 0x34d399, css: '#10b981', isPlayer: false },
  { name: 'BOLT',    body: 0x7c3aed, hood: 0xf5f3ff, wing: 0x1e1b4b, accent: 0xa78bfa, css: '#8b5cf6', isPlayer: false },
  { name: 'TITAN',   body: 0xe2e8f0, hood: 0x1e293b, wing: 0x0f172a, accent: 0x94a3b8, css: '#e2e8f0', isPlayer: false }
];

export function createCarMesh(pal, isNight = false) {
  const g = new THREE.Group();

  // Main dark lower widebody chassis
  const bodyMat = applyFresnelRim(new THREE.MeshStandardMaterial({ color: pal.body, roughness: 0.30, metalness: 0.18 }), pal.accent, 3.2, 0.28);
  const hoodMat = applyFresnelRim(new THREE.MeshStandardMaterial({ color: pal.hood, roughness: 0.26, metalness: 0.12 }), 0xffffff, 3.4, 0.18);
  const wingMat = applyFresnelRim(new THREE.MeshStandardMaterial({ color: pal.wing, roughness: 0.36, metalness: 0.55 }), pal.accent, 3.0, 0.26);
  const glassMat = applyFresnelRim(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.07, metalness: 0.95 }), 0xbae6fd, 2.8, 0.32);

  // Lower body
  // Soft Contact Ambient Occlusion shadow planted directly under car chassis
  const aoShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 6.2),
    new THREE.MeshBasicMaterial({ map: getContactAOTexture(), transparent: true, depthWrite: false, opacity: 0.92 })
  );
  aoShadow.rotation.x = -Math.PI / 2;
  aoShadow.position.y = 0.05;
  g.add(aoShadow);

  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.72, 4.9), bodyMat);
  lower.position.y = 0.62;
  lower.castShadow = true;
  g.add(lower);

  // Upper rear deck / hood racing stripe
  const upper = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.34, 4.55), hoodMat);
  upper.position.y = 1.02;
  upper.castShadow = true;
  g.add(upper);

  // Cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.62, 2.2), glassMat);
  cabin.position.set(0, 1.38, -0.15);
  cabin.castShadow = true;
  g.add(cabin);

  // Roof cap
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.12, 1.55), hoodMat);
  roof.position.set(0, 1.72, -0.15);
  g.add(roof);

  // Wide iconic GT rear spoiler wing (like screenshot!)
  const pylonGeo = new THREE.BoxGeometry(0.14, 0.78, 0.26);
  const pL = new THREE.Mesh(pylonGeo, wingMat); pL.position.set(-0.68, 1.48, -2.05);
  const pR = new THREE.Mesh(pylonGeo, wingMat); pR.position.set(0.68, 1.48, -2.05);
  g.add(pL, pR);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.1, 0.56), wingMat);
  blade.position.set(0, 1.88, -2.1);
  blade.castShadow = true;
  g.add(blade);

  // Endplates
  const endGeo = new THREE.BoxGeometry(0.08, 0.36, 0.64);
  const eL = new THREE.Mesh(endGeo, wingMat); eL.position.set(-1.64, 1.88, -2.1);
  const eR = new THREE.Mesh(endGeo, wingMat); eR.position.set(1.64, 1.88, -2.1);
  g.add(eL, eR);

  // Rear glowing taillights (emissive red, brighter on brake!)
  const tailMat = glow(new THREE.MeshBasicMaterial({ color: 0xff2244 }));
  const tL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.1), tailMat);
  tL.position.set(-0.82, 0.86, -2.44);
  const tR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.1), tailMat);
  tR.position.set(0.82, 0.86, -2.44);
  g.add(tL, tR);

  // Rear license plate detail
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.24, 0.08), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  plate.position.set(0, 0.78, -2.45);
  g.add(plate);

  // Front headlights (+ strong night beams & player SpotLight on METRO)
  const hlMat = glow(new THREE.MeshBasicMaterial({ color: isNight ? 0xffffff : 0xfffbeb }));
  const hL = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.22, 0.12), hlMat); hL.position.set(-0.82, 0.8, 2.45);
  const hR = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.22, 0.12), hlMat); hR.position.set(0.82, 0.8, 2.45);
  g.add(hL, hR);
  if (isNight) {
    // Subtle LED flare glow right in front of each lens
    const flareGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const flareMat = new THREE.MeshBasicMaterial({ color: 0xfff4cc, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
    const flL = new THREE.Mesh(flareGeo, flareMat); flL.position.set(-0.82, 0.8, 2.55);
    const flR = new THREE.Mesh(flareGeo, flareMat); flR.position.set(0.82, 0.8, 2.55);
    g.add(flL, flR);

    // Dual projected headlight beam cone on the wet asphalt ahead of the car
    const beamPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 27),
      new THREE.MeshBasicMaterial({
        map: getHeadlightBeamTexture(),
        transparent: true,
        opacity: pal.isPlayer ? 0.56 : 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    beamPlane.rotation.x = -Math.PI / 2;
    beamPlane.rotation.z = Math.PI; // flip so narrow end sits at bumper (z=+2.4), wide fan goes forward (+Z)
    beamPlane.position.set(0, 0.16, 15.6);
    g.add(beamPlane);

    // Real dynamic SpotLight on the player's car to illuminate rails, cones & opponents
    if (pal.isPlayer) {
      const spot = new THREE.SpotLight(0xfff3d6, 2.6, 92, Math.PI / 5.5, 0.65, 1.3);
      spot.position.set(0, 1.35, 2.4);
      spot.target.position.set(0, 0.1, 34);
      g.add(spot);
      g.add(spot.target);
    }
  }

  // Boost exhaust flame cones
  const flameMat = glow(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 }));
  const flameGeo = new THREE.ConeGeometry(0.28, 2.2, 8);
  flameGeo.rotateX(-Math.PI / 2);
  const fL = new THREE.Mesh(flameGeo, flameMat); fL.position.set(-0.55, 0.45, -3.5);
  const fR = new THREE.Mesh(flameGeo, flameMat); fR.position.set(0.55, 0.45, -3.5);
  fL.visible = fR.visible = false;
  g.add(fL, fR);

  // Wheels
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.92, metalness: 0.0 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 1.0, roughness: 0.10 });
  const wGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.36, 12);
  wGeo.rotateZ(Math.PI / 2);
  const rGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.38, 10);
  rGeo.rotateZ(Math.PI / 2);
  const wheelPositions = [[-1.3, 0.46, 1.5], [1.3, 0.46, 1.5], [-1.3, 0.46, -1.5], [1.3, 0.46, -1.5]];
  const wheels = [];
  for (const [wx, wy, wz] of wheelPositions) {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    wGroup.add(new THREE.Mesh(wGeo, wheelMat));
    wGroup.add(new THREE.Mesh(rGeo, rimMat));
    g.add(wGroup);
    wheels.push(wGroup);
  }

  return { group: g, tailMat, flames: [fL, fR], wheels };
}
