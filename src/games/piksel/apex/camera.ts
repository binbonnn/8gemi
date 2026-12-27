// @ts-nocheck
// Kamera: close / wide / drone / spion.
import * as THREE from 'three';
import { S } from './state';

// ==================== 3D CAMERA SYSTEM (CLOSE / WIDE / DRONE + SPION 180°) ====================
export function updateCamera(dt) {
  const p = S.cars[0];
  if (!p) return;

  const isMenu = S.gamePhase === 'menu';
  const isChase = (S.camMode === 0 || S.camMode === 1) && !isMenu;
  const rearOn = isChase && S.rearViewActive;
  const sinA = Math.sin(p.angle), cosA = Math.cos(p.angle);
  const speedRatio = Math.min(1, p.speed / 85);

  let desiredPos, desiredLook, desiredFov = 60;

  if (isMenu) {
    // Cinematic low chasing angle behind player car on live race!
    desiredPos = new THREE.Vector3(p.x - sinA * 12.5, 4.4, p.z - cosA * 12.5);
    desiredLook = new THREE.Vector3(p.x + sinA * 18, 2.2, p.z + cosA * 18);
    desiredFov = 60;
  } else if (S.camMode === 0) {
    // CLOSE CHASE CAMERA (persis seperti referensi NFS: dekat, rendah, kencang!)
    if (rearOn) {
      desiredPos = new THREE.Vector3(p.x + sinA * 9.5, 3.6, p.z + cosA * 9.5);
      desiredLook = new THREE.Vector3(p.x - sinA * 22, 1.4, p.z - cosA * 22);
    } else {
      desiredPos = new THREE.Vector3(p.x - sinA * 9.8, 3.4, p.z - cosA * 9.8);
      desiredLook = new THREE.Vector3(p.x + sinA * 22, 1.8, p.z + cosA * 22);
    }
    desiredFov = 60 + speedRatio * 14 + (p.boosting ? 7 : 0);
  } else if (S.camMode === 1) {
    // WIDE / FAR CHASE CAMERA (kompetitif, area trek & jebakan lebih luas)
    if (rearOn) {
      desiredPos = new THREE.Vector3(p.x + sinA * 16.5, 7.6, p.z + cosA * 16.5);
      desiredLook = new THREE.Vector3(p.x - sinA * 26, 1.2, p.z - cosA * 26);
    } else {
      desiredPos = new THREE.Vector3(p.x - sinA * 16.5, 7.6, p.z - cosA * 16.5);
      desiredLook = new THREE.Vector3(p.x + sinA * 26, 1.5, p.z + cosA * 26);
    }
    desiredFov = 64 + speedRatio * 10 + (p.boosting ? 5 : 0);
  } else {
    // DRONE VIEW (kamera udara tinggi menghadap lintasan dari atas)
    desiredPos = new THREE.Vector3(p.x - sinA * 12, 54, p.z - cosA * 12 + 18);
    desiredLook = new THREE.Vector3(p.x + sinA * 10, 0, p.z + cosA * 10);
    desiredFov = 58;
  }

  const rate = rearOn ? 16 : 7.5;
  const sm = 1 - Math.exp(-rate * dt);
  S.camPos.lerp(desiredPos, sm);
  S.camLook.lerp(desiredLook, sm);
  S.camera.fov += (desiredFov - S.camera.fov) * (1 - Math.exp(-5 * dt));
  S.camera.updateProjectionMatrix();

  S.camShake *= Math.exp(-9 * dt);
  const sx = (Math.random() - 0.5) * S.camShake;
  const sy = (Math.random() - 0.5) * S.camShake;
  S.camera.position.set(S.camPos.x + sx, S.camPos.y + sy, S.camPos.z);
  S.camera.lookAt(S.camLook);
}
