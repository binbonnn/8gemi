// @ts-nocheck
// Membangun satu sirkuit 3D dari data TRACKS.
import * as THREE from 'three';
import { S } from '../state';
import { TRACKS } from '../tracks';
import { buildAtmosphere } from './atmosphere';
import { buildTerrain } from './terrain';
import { buildStructures } from './structures';
import { buildScenery } from './scenery';
import { buildObstacles } from './obstacles';

export function buildTrack(idx) {

const cfg = TRACKS[idx];
S.scene.remove(S.worldGroup);
S.worldGroup = new THREE.Group();
S.scene.add(S.worldGroup);

S.gantryLights = [];
S.crowdMeshes = [];
S.crewMeshes = [];
S.sweeperObjs = [];
S.coneObjs = [];
S.boostPadObjs = [];
S.themeAnimObjs = [];
S.helicopterObj = null;
S.reflectPlaneObj = null;
S.reflectUniforms = null;
  buildAtmosphere({ cfg });
  const { curve, SAMPLES, samples, terrainNormalTex, terrainRoughTex, terrainAOTex, hw, s0 } = buildTerrain({ cfg });
  const { tunIdx, tunHalf } = buildStructures({ cfg, SAMPLES, samples, terrainNormalTex, terrainRoughTex, terrainAOTex, hw, s0 });
  buildScenery({ idx, cfg, SAMPLES, samples, hw, tunIdx });
  const { boostPads, oilSlicks, sweepers, cones } = buildObstacles({ SAMPLES, samples, hw });


  S.trackData = { cfg, curve, samples, roadWidth: cfg.roadWidth, boostPads, oilSlicks, sweepers, cones, tunIdx, tunHalf };
}
