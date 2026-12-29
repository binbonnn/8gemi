// @ts-nocheck
// Perangkat lemah: gabungkan objek diam (perintah gambar jauh berkurang) dan sederhanakan material.
import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { S } from './state';

/** Objek yang digerakkan tiap frame (lihat environment.ts dan physics.ts) tidak boleh digabung. */
function bergerak() {
  return new Set([
    ...S.crowdMeshes.map((x) => x.obj), ...S.crewMeshes.map((x) => x.obj), ...S.sweeperObjs.map((x) => x.grp),
    ...S.coneObjs.map((x) => x.mesh), ...S.themeAnimObjs.map((x) => x.obj), ...S.boostPadObjs,
    ...S.cars.map((c) => c.visual.group), S.helicopterObj?.grp, S.reflectPlaneObj
  ].filter(Boolean));
}

/** Material yang tampak sama boleh dipakai bersama; yang berubah saat main atau bershader khusus tidak. */
function kunci(m) {
  if (S.gantryLights.includes(m) || S.cars.some((c) => c.visual.tailMat === m) || Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) return m.uuid;
  return [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.map?.uuid,
    m.normalMap?.uuid, m.roughnessMap?.uuid, m.aoMap?.uuid, m.emissiveMap?.uuid, m.side, m.flatShading, m.vertexColors,
    m.fog, m.depthWrite, m.polygonOffset && m.polygonOffsetFactor, m.userData.glow].join();
}

/** Gabungkan mesh diam di bawah `akar` yang materialnya sama; `lewati` berisi bagian yang bergerak. */
function gabung(akar, lewati) {
  const kelompok = new Map();
  akar.updateMatrixWorld(true);
  const balik = akar.matrixWorld.clone().invert();
  const jelajah = (o) => {
    if (lewati.has(o) || !o.visible) return;
    const m = o.material, g = o.geometry;
    if (o.isMesh && !o.isInstancedMesh && !o.children.length && m && !Array.isArray(m) && !m.transparent && g.isBufferGeometry && o.matrixWorld.determinant() > 0) {
      const k = [kunci(m), o.castShadow, o.receiveShadow, o.renderOrder, Object.keys(g.attributes).sort()].join('|');
      if (!kelompok.has(k)) kelompok.set(k, []);
      kelompok.get(k).push(o);
    }
    for (const anak of o.children) jelajah(anak);
  };
  jelajah(akar);
  for (const daftar of kelompok.values()) {
    if (daftar.length < 2) continue;
    const bagian = daftar.map((o) => (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone())
      .applyMatrix4(new THREE.Matrix4().multiplyMatrices(balik, o.matrixWorld)));
    const geo = BufferGeometryUtils.mergeBufferGeometries(bagian);
    bagian.forEach((g) => g.dispose());
    if (!geo) continue;
    const [a] = daftar, hasil = new THREE.Mesh(geo, a.material);
    hasil.castShadow = a.castShadow; hasil.receiveShadow = a.receiveShadow; hasil.renderOrder = a.renderOrder;
    daftar.forEach((o) => o.parent.remove(o));
    akar.add(hasil);
  }
}

/** Dunia digabung sekali; badan tiap mobil digabung sendiri (roda dan api tetap terpisah). */
export function gabungObjekDiam(hemat) {
  // Hemat: penonton dan kru diam di tempat sehingga ikut digabung.
  if (hemat) { S.crowdMeshes = []; S.crewMeshes = []; }
  gabung(S.worldGroup, bergerak());
  for (const c of S.cars) gabung(c.visual.group, new Set([...c.visual.wheels, ...c.visual.flames]));
}

/** Ganti material PBR (mahal per piksel) dengan Lambert (dihitung per titik). */
export function materialSederhana() {
  const hasil = new Map();
  const ganti = (m) => {
    if (!m.isMeshStandardMaterial && !m.isMeshPhongMaterial) return m;
    if (!hasil.has(m)) {
      hasil.set(m, new THREE.MeshLambertMaterial({
        color: m.color, map: m.map, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity,
        transparent: m.transparent, opacity: m.opacity, side: m.side, vertexColors: m.vertexColors, depthWrite: m.depthWrite,
        blending: m.blending, alphaTest: m.alphaTest, polygonOffset: m.polygonOffset,
        polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits
      }));
    }
    return hasil.get(m);
  };
  S.scene.traverse((o) => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(ganti) : ganti(o.material);
  });
  // Tanpa koreksi warna, sisi teduh perlu cahaya sekitar lebih banyak agar tidak suram.
  S.scene.traverse((o) => { if (o.isHemisphereLight || o.isAmbientLight) o.intensity *= S.trackData.cfg.isNight ? 3 : 2; });
  // Hujan lebih jarang.
  if (S.rainSystem) S.rainSystem.geometry.setDrawRange(0, 300);
}
