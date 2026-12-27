// @ts-nocheck
// Kurva sirkuit, tanah, air, jalan, pagar, garis start.
import * as THREE from 'three';
import { applySSS, createPlanarReflectMaterial } from '../materials';
import { S } from '../state';
import { createCheckeredTexture, createRoadAOMap, createRoadNormalMap, createRoadRoughnessMap, createRoadTexture, createTerrainAOMap, createTerrainNormalMap, createTerrainRoughnessMap, createTerrainTexture, createWaterNormalMap, createWaterRoughnessMap, createWaterTexture } from '../textures';

export function buildTerrain({ cfg }) {
  // Build smooth closed 3D Catmull-Rom curve
  const curvePts = cfg.pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(curvePts, true, 'catmullrom', 0.5);
  const SAMPLES = 360;
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    samples.push({ x: p.x, z: p.z, tx: tan.x, tz: tan.z, nx: right.x, nz: right.z, angle: Math.atan2(tan.x, tan.z) });
  }

  // Ground plane with procedural fBm noise diffuse + tangent-space normal map
  const terrainTex = createTerrainTexture(cfg);
  const terrainNormalTex = createTerrainNormalMap(cfg);
  const terrainRoughTex = createTerrainRoughnessMap(cfg);
  const terrainAOTex = createTerrainAOMap(cfg);
  const groundGeo = new THREE.PlaneGeometry(1800, 1800);
  groundGeo.setAttribute('uv2', new THREE.BufferAttribute(groundGeo.attributes.uv.array, 2));
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({
      map: terrainTex,
      normalMap: terrainNormalTex,
      normalScale: new THREE.Vector2(cfg.name === 'CANYON' ? 0.95 : 0.70, cfg.name === 'CANYON' ? 0.95 : 0.70),
      roughnessMap: terrainRoughTex,
      roughness: 1.0,
      aoMap: terrainAOTex,
      aoMapIntensity: 0.78,
      metalness: cfg.isNight ? 0.14 : 0.03
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.45;
  ground.receiveShadow = true;
  S.worldGroup.add(ground);

  // Coastal water with animated procedural wave diffuse + normal + roughness maps
  S.waterTexRef = null;
  S.waterNormalTexRef = null;
  S.waterRoughTexRef = null;
  if (cfg.waterColor !== null) {
    S.waterTexRef = createWaterTexture();
    S.waterNormalTexRef = createWaterNormalMap();
    S.waterRoughTexRef = createWaterRoughnessMap();
    const waterMat = applySSS(new THREE.MeshStandardMaterial({
      map: S.waterTexRef,
      normalMap: S.waterNormalTexRef,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: S.waterRoughTexRef,
      roughness: 1.0,
      metalness: 0.36
    }), 0x22d3ee, 2.8, 0.42, 0.45);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800),
      waterMat
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -2.5;
    S.worldGroup.add(water);

    // Real-time planar reflection layer floating cleanly over Harbor ocean water
    S.reflectPlaneY = -2.5;
    const wRefMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800),
      createPlanarReflectMaterial(0.62, 0.014, 0x38bdf8)
    );
    wRefMesh.rotation.x = -Math.PI / 2;
    wRefMesh.position.y = -2.42;
    S.worldGroup.add(wRefMesh);
    S.reflectPlaneObj = wRefMesh;
    // Sculpted Island rim (top face safely under road at y = 0.08)
    const islandGeo = new THREE.CylinderGeometry(310, 340, 2.0, 48);
    islandGeo.setAttribute('uv2', new THREE.BufferAttribute(islandGeo.attributes.uv.array, 2));
    const island = new THREE.Mesh(
      islandGeo,
      new THREE.MeshStandardMaterial({
        map: terrainTex,
        normalMap: terrainNormalTex,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: terrainRoughTex,
        roughness: 1.0,
        aoMap: terrainAOTex,
        aoMapIntensity: 0.72
      })
    );
    island.position.y = -1.40;
    island.receiveShadow = true;
    S.worldGroup.add(island);
  }

  // === 3D ROAD RIBBON MESH ===
  const hw = cfg.roadWidth * 0.5;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const s = samples[i % SAMPLES];
    const v = i / SAMPLES;
    positions.push(s.x - s.nx * hw, 0.08, s.z - s.nz * hw);
    positions.push(s.x + s.nx * hw, 0.08, s.z + s.nz * hw);
    uvs.push(0, v);
    uvs.push(1, v);
    if (i < SAMPLES) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setAttribute('uv2', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setIndex(indices);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.MeshStandardMaterial({
    map: createRoadTexture(cfg),
    normalMap: createRoadNormalMap(),
    normalScale: new THREE.Vector2(cfg.isNight ? 0.68 : 0.78, cfg.isNight ? 0.68 : 0.78),
    roughnessMap: createRoadRoughnessMap(cfg),
    roughness: 1.0,
    aoMap: createRoadAOMap(),
    aoMapIntensity: 0.92,
    metalness: cfg.isNight ? 0.32 : 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  S.worldGroup.add(roadMesh);

  // Subtle glossy wet-asphalt planar reflection overlay on road (stronger on METRO Night!)
  if (!S.reflectPlaneObj) {
    const refGeo = new THREE.BufferGeometry();
    const refPos = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      refPos[i] = positions[i];
      refPos[i + 1] = positions[i + 1] + 0.04;
      refPos[i + 2] = positions[i + 2];
    }
    refGeo.setAttribute('position', new THREE.BufferAttribute(refPos, 3));
    refGeo.setIndex(indices);
    S.reflectPlaneY = 0.10;
    const rMat = createPlanarReflectMaterial(
      S.currentWeather === 'hujan' ? (cfg.isNight ? 0.56 : 0.34) : (cfg.isNight ? 0.42 : 0.14),
      cfg.isNight ? 0.006 : 0.003,
      cfg.isNight ? 0x0ea5e9 : 0xffffff
    );
    const rMesh = new THREE.Mesh(refGeo, rMat);
    S.worldGroup.add(rMesh);
    S.reflectPlaneObj = rMesh;
  }

  // Guardrails lining left & right edges
  const railGeo = new THREE.BoxGeometry(0.65, 1.35, 6.2);
  railGeo.setAttribute('uv2', new THREE.BufferAttribute(railGeo.attributes.uv.array, 2));
  const railMat = new THREE.MeshStandardMaterial({
    color: cfg.railColor,
    normalMap: terrainNormalTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: terrainRoughTex,
    roughness: 1.0,
    aoMap: terrainAOTex,
    aoMapIntensity: 0.65,
    metalness: 0.32
  });
  for (let i = 0; i < SAMPLES; i += 2) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(s.x + s.nx * side * (hw + 1.0), 0.68, s.z + s.nz * side * (hw + 1.0));
      rail.rotation.y = s.angle;
      rail.castShadow = true;
      rail.receiveShadow = true;
      S.worldGroup.add(rail);
    }
  }

  // Start / Finish Checkered Strip
  const s0 = samples[0];
  const sfStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(cfg.roadWidth, 5.5),
    new THREE.MeshBasicMaterial({ map: createCheckeredTexture() })
  );
  sfStrip.rotation.x = -Math.PI / 2;
  sfStrip.rotation.z = -s0.angle;
  sfStrip.position.set(s0.x, 0.16, s0.z);
  S.worldGroup.add(sfStrip);

  return { curve, SAMPLES, samples, terrainNormalTex, terrainRoughTex, terrainAOTex, hw, s0 };
}
