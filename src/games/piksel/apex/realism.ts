// @ts-nocheck
// Lapisan realisme yang diterapkan sesudah dunia dibangun: warna linear, butiran/benjolan/kekasaran
// prosedural, rim halus, bayangan, dan cahaya emissive untuk bloom. Tidak menyentuh gameplay.
import * as THREE from 'three';

/** Warna tulisan tangan (sRGB) → linear, supaya keluaran sRGB di komposit tetap sewarna. */
export const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
/** Kekuatan pancar sumber cahaya; di atas 1 sehingga hanya ini yang kena bloom. */
export const GLOW = 2.4;
/** Tandai material sebagai sumber cahaya. */
export const glow = (material, k = GLOW) => { material.userData.glow = k; return material; };

const NOISE = `
  varying vec3 vDet;
  float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float dNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

function addDetail(material) {
  const before = material.onBeforeCompile;
  const fx = material.userData.fx || '';
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vDet;\n' + shader.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vDet = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));`);
    shader.fragmentShader = NOISE + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dNear = 1.0 - smoothstep(60.0, 200.0, length(vViewPosition)); // jauh: diredam agar tidak berkedip
        float dBig = dNoise(vDet * 0.7);
        float dFine = mix(0.5, dNoise(vDet * 2.6), dNear);
        float dHeight = dBig * 0.65 + dFine * 0.35;
        diffuseColor.rgb *= 0.8 + 0.4 * dHeight;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.7 + 0.6 * dBig), 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(dHeight) * r1 + dFdy(dHeight) * r2) * 0.3 * dNear;
          normal = normalize(abs(det) * normal - grad);
        }`)
      .replace('#include <fog_fragment>', `
        float dRim = pow(1.0 - max(dot(normalize(vViewPosition), normal), 0.0), 3.0);
        gl_FragColor.rgb += diffuse * dRim * 0.35;
        #include <fog_fragment>`);
  };
  material.customProgramCacheKey = () => 'detail|' + fx;
}

export function applyRealism({ scene, cars, extraCasters, detail }) {
  const inCar = new Set();
  for (const c of cars) c.visual.group.traverse((o) => inCar.add(o));
  const materials = new Set(), textures = new Set();

  scene.traverse((o) => {
    // Sisi yang membelakangi matahari tidak boleh jadi hitam pekat: cahaya sekitar dinaikkan.
    if (o.isHemisphereLight || o.isAmbientLight) o.intensity *= 1.7;
    const list = [].concat(o.material || []);
    for (const m of list) {
      if (!materials.has(m)) {
        materials.add(m);
        if (m.color) m.color.convertSRGBToLinear();
        if (m.emissive) m.emissive.convertSRGBToLinear();
        if (m.userData.glow) m.color.multiplyScalar(m.userData.glow);
        if (m.map && !textures.has(m.map)) { textures.add(m.map); m.map.encoding = THREE.sRGBEncoding; m.map.needsUpdate = true; }
        if (detail && m.isMeshStandardMaterial && !m.map && !m.transparent && !inCar.has(o)) addDetail(m);
        m.needsUpdate = true;
      }
    }
    // Bayangan: semua benda pejal menerima; di laptop juga menjatuhkan bayangan (kecuali bidang datar).
    if (o.isMesh && !inCar.has(o) && list.some((m) => m.isMeshStandardMaterial && !m.transparent)) {
      o.receiveShadow = true;
      if (extraCasters && !o.castShadow) {
        o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox;
        if (b.max.y - b.min.y > 1) o.castShadow = true;
      }
    }
  });

  if (scene.background && scene.background.isColor) scene.background.convertSRGBToLinear();
  if (scene.fog) scene.fog.color.convertSRGBToLinear();
}
