// @ts-nocheck
// Fisika mobil, AI bot, tabrakan, hitung lap.
import { AudioSys } from './audio';
import { CAR_PALETTES, createCarMesh } from './car';
import { showToast } from './hud';
import { LAJU, S } from './state';
import { rampSteer, yawRate } from './steer';
import { GLOW } from './realism';

// ==================== SPAWN 3D CARS ====================
export function spawnCars() {
  // Remove previous car meshes from worldGroup
  for (const c of S.cars) if (c.visual) S.worldGroup.remove(c.visual.group);

  const samples = S.trackData.samples;
  const n = samples.length;
  const diffMult = S.selectedDiff === 'easy' ? 0.78 : S.selectedDiff === 'pro' ? 0.87 : 0.96;

  S.cars = CAR_PALETTES.map((pal, i) => {
    const gridSlot = i === 0 ? 3 : i <= 3 ? i - 1 : i;
    const sIdx = (n - 6 - gridSlot * 5) % n;
    const s = samples[sIdx];
    const lat = (gridSlot % 2 === 0 ? -1 : 1) * 5.4;
    const startX = s.x + s.nx * lat;
    const startZ = s.z + s.nz * lat;
    const visual = createCarMesh(pal, !!S.trackData.cfg.isNight);
    // Immediately place car mesh on starting grid so ALL 6 cars appear during countdown!
    visual.group.position.set(startX, 0.08, startZ);
    visual.group.rotation.y = s.angle;
    S.worldGroup.add(visual.group);
    return {
      id: i, name: pal.name, palette: pal, isPlayer: pal.isPlayer, visual,
      x: startX, z: startZ,
      vx: 0, vz: 0, angle: s.angle, speed: 0, steerAngle: 0,
      boost: 70, boosting: false, braking: false, drifting: false,
      slipTimer: 0, boostCd: 0, wrongWay: false, stuckTimer: 0,
      sampleIdx: sIdx, prevIdx: sIdx, lap: 1, maxSec: 0, totalProg: -gridSlot * 0.01,
      lapStartMs: 0, bestLapMs: null, finishTimeMs: null, finished: false,
      aiSkill: diffMult * (0.92 + (i % 5) * 0.026),
      aiLane: ((i % 3) - 1) * 5.0, aiTimer: 1 + i * 0.5
    };
  });
}

/** Tabrakan pemain: gesekan beruntun (< 0,6 s) dihitung sekali. */
function countHit(car) {
  if (S.raceTime - (car.lastHit ?? -1e9) > 600) car.hits = (car.hits || 0) + 1;
  car.lastHit = S.raceTime;
}

export function findNearest(x, z, hint) {
  const s = S.trackData.samples;
  const n = s.length;
  let best = hint, bestD = Infinity;
  for (let off = -22; off <= 22; off++) {
    const idx = (hint + off + n) % n;
    const dx = x - s[idx].x, dz = z - s[idx].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD) { bestD = d2; best = idx; }
  }
  return best;
}

// ==================== PHYSICS UPDATE ====================
export function updateCar(car, dt, isDemo) {
  const samples = S.trackData.samples;
  const n = samples.length;
  const hw = S.trackData.roadWidth * 0.5;

  let throttle = 0, brake = false, steer = 0, wantBoost = false;
  if (car.isPlayer && !isDemo && !car.finished && S.gamePhase === 'racing') {
    brake = S.keys.down;
    throttle = (S.keys.up || (S.autoGas && !brake)) ? 1 : 0;
    // In 3D behind-car chase view, A/Left turns counter-clockwise (+angle)
    steer = (S.keys.left ? 1 : 0) - (S.keys.right ? 1 : 0);
    wantBoost = S.keys.boost;
  } else {
    car.aiTimer -= dt;
    if (car.aiTimer <= 0) {
      car.aiTimer = 2 + Math.random() * 2;
      car.aiLane = (Math.random() - 0.5) * (S.trackData.roadWidth * 0.52);
    }
    const ts = samples[(car.sampleIdx + 8) % n];
    let tx = ts.x + ts.nx * car.aiLane;
    let tz = ts.z + ts.nz * car.aiLane;

    // AI dodges oil slicks & moving sweepers
    const sinH = Math.sin(car.angle), cosH = Math.cos(car.angle);
    for (const hz of [...S.trackData.oilSlicks, ...S.trackData.sweepers]) {
      const dx = hz.x - car.x, dz = hz.z - car.z;
      const ahead = dx * sinH + dz * cosH;
      if (ahead > 4 && ahead < 32) {
        const side = dx * cosH - dz * sinH;
        if (Math.abs(side) < hz.r + 5) {
          const push = side >= 0 ? -1 : 1;
          tx += cosH * push * 14; tz -= sinH * push * 14;
        }
      }
    }
    const desAngle = Math.atan2(tx - car.x, tz - car.z);
    let diff = desAngle - car.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    steer = Math.max(-1, Math.min(1, diff * 2.75));
    // Slow smoothly on tight hairpins so AI never slams into walls
    const cornerBrake = Math.abs(diff) > 0.72 ? 0.48 : (Math.abs(diff) > 0.45 ? 0.78 : 1.0);
    throttle = car.finished ? 0.45 : cornerBrake;
    wantBoost = !car.finished && car.boost > 62 && Math.abs(diff) < 0.12;

    // Auto-unstuck recovery if an AI car gets pinned on a wall, sweeper, or sharp corner
    if (!car.finished && S.gamePhase === 'racing' && car.speed < 14) {
      car.stuckTimer = (car.stuckTimer || 0) + dt;
      if (car.stuckTimer > 1.1) {
        const rec = samples[(car.sampleIdx + 4) % n];
        car.x = rec.x + rec.nx * ((car.id % 2 === 0 ? -1 : 1) * 3.0);
        car.z = rec.z + rec.nz * ((car.id % 2 === 0 ? -1 : 1) * 3.0);
        car.angle = rec.angle;
        car.vx = Math.sin(rec.angle) * 26;
        car.vz = Math.cos(rec.angle) * 26;
        car.stuckTimer = 0;
      }
    } else {
      car.stuckTimer = 0;
    }
  }

  if (wantBoost && car.boost > 2 && S.gamePhase !== 'countdown') {
    car.boosting = true;
    car.boost = Math.max(0, car.boost - 32 * dt);
  } else {
    car.boosting = false;
    car.boost = Math.min(100, car.boost + 4.8 * dt);
  }

  car.braking = brake;
  if (car.slipTimer > 0) car.slipTimer = Math.max(0, car.slipTimer - dt);
  if (car.boostCd > 0) car.boostCd = Math.max(0, car.boostCd - dt);

  const sinA = Math.sin(car.angle), cosA = Math.cos(car.angle);
  let fwd = car.vx * sinA + car.vz * cosA;
  let lat = car.vx * cosA - car.vz * sinA;

  const maxSpd = (car.isPlayer ? 82 : 79 * car.aiSkill) * (car.boosting ? 1.26 : 1);
  const accel = car.boosting ? 96 : 62;
  if (throttle > 0) fwd += accel * throttle * dt;
  if (brake) fwd = fwd > 3 ? fwd - 78 * dt : Math.max(-22, fwd - 30 * dt);
  fwd *= Math.pow(0.68, dt);
  if (fwd > maxSpd) fwd += (maxSpd - fwd) * Math.min(1, dt * 6);

  const sf = Math.min(1, Math.abs(fwd) / 22);
  if (car.isPlayer && !isDemo && !car.finished) {
    // Angka STK berlaku dalam detik nyata, sedangkan dt adalah detik dunia (lebih lambat).
    car.steer = rampSteer(car.steer || 0, steer, dt / LAJU);
    steer = car.steer;
    car.angle += steer * yawRate(fwd) * (fwd >= -2 ? 1 : -1) * (dt / LAJU);
  } else car.angle += steer * 2.45 * sf * (fwd >= -2 ? 1 : -1) * dt;
  car.steerAngle += (steer * 0.42 - car.steerAngle) * Math.min(1, dt * 10);

  let grip = ((brake && Math.abs(steer) > 0.2) ? 2.4 : 6.0) * (S.currentWeather === 'hujan' ? 0.78 : 1.0);
  if (car.slipTimer > 0) { grip = 1.2; car.angle += Math.sin(S.globalTime * 11 + car.id) * 1.1 * dt; }
  lat *= Math.exp(-grip * dt);

  const ns = Math.sin(car.angle), nc = Math.cos(car.angle);
  car.vx = ns * fwd + nc * lat;
  car.vz = nc * fwd - ns * lat;
  car.speed = Math.hypot(car.vx, car.vz);
  car.x += car.vx * dt;
  car.z += car.vz * dt;

  car.drifting = car.speed > 26 && Math.abs(lat) / Math.max(12, car.speed) > 0.17;
  if (car.drifting && !car.boosting) car.boost = Math.min(100, car.boost + 14 * dt);

  // Obstacles
  if (car.boostCd <= 0) {
    for (const bp of S.trackData.boostPads) {
      if (Math.hypot(car.x - bp.x, car.z - bp.z) < bp.r) {
        car.boostCd = 0.85;
        car.boost = Math.min(100, car.boost + 35);
        car.vx += ns * 28; car.vz += nc * 28;
        if (car.isPlayer && !isDemo) { S.camShake = 0.55; showToast('BOOST PAD +TURBO'); AudioSys.beep(880, 0.15, 0.08, 'sine'); }
        break;
      }
    }
  }
  if (car.slipTimer <= 0.1) {
    for (const oil of S.trackData.oilSlicks) {
      if (Math.hypot(car.x - oil.x, car.z - oil.z) < oil.r) {
        car.slipTimer = 0.85;
        if (car.isPlayer && !isDemo) { showToast('LICIN!'); AudioSys.beep(260, 0.15, 0.06, 'sawtooth'); }
        break;
      }
    }
  }
  for (const sw of S.trackData.sweepers) {
    const dx = car.x - sw.x, dz = car.z - sw.z;
    const d = Math.hypot(dx, dz);
    if (d > 0 && d < sw.r + 2.2) {
      const nx = dx / d, nz = dz / d;
      car.x = sw.x + nx * (sw.r + 2.2);
      car.z = sw.z + nz * (sw.r + 2.2);
      car.vx *= 0.65; car.vz *= 0.65;
      if (car.isPlayer && !isDemo) { S.camShake = 0.9; AudioSys.crash(0.75); countHit(car); }
    }
  }
  for (const cn of S.trackData.cones) {
    const dx = cn.x - car.x, dz = cn.z - car.z;
    const d = Math.hypot(dx, dz);
    if (d > 0 && d < 2.6) {
      cn.vx = (dx / d) * (18 + car.speed * 0.45);
      cn.vz = (dz / d) * (18 + car.speed * 0.45);
    }
  }

  // Guardrail wall bounce
  const near = findNearest(car.x, car.z, car.sampleIdx);
  const nsmp = samples[near];
  const dLat = (car.x - nsmp.x) * nsmp.nx + (car.z - nsmp.z) * nsmp.nz;
  // Tighter, 100% solid collision boundary inside tunnel walls!
  let tunDist = Math.abs(near - (S.trackData.tunIdx || 0));
  if (tunDist > n * 0.5) tunDist = n - tunDist;
  const inTunnel = tunDist <= (S.trackData.tunHalf || 8) + 2;
  const limit = inTunnel ? (hw - 1.85) : (hw - 1.25);
  if (Math.abs(dLat) > limit) {
    const sign = dLat > 0 ? 1 : -1;
    car.x = nsmp.x + nsmp.nx * sign * limit;
    car.z = nsmp.z + nsmp.nz * sign * limit;
    const vn = car.vx * nsmp.nx * sign + car.vz * nsmp.nz * sign;
    if (vn > 0) {
      car.vx -= nsmp.nx * sign * vn * 1.22;
      car.vz -= nsmp.nz * sign * vn * 1.22;
    }
    car.vx *= 0.90; car.vz *= 0.90;
    if (car.isPlayer && !isDemo && car.speed > 20) countHit(car);
    if (car.isPlayer && !isDemo && car.speed > 20) S.camShake = Math.max(S.camShake, inTunnel ? 0.42 : 0.25);
  }

  // Wrong-way check
  const dot = Math.sin(car.angle) * nsmp.tx + Math.cos(car.angle) * nsmp.tz;
  car.wrongWay = dot < -0.35 && car.speed > 10;

  // Lap tracking
  car.prevIdx = car.sampleIdx;
  car.sampleIdx = near;
  const prog = car.sampleIdx / n;
  if (prog > 0.25 && prog < 0.55 && car.maxSec === 0) car.maxSec = 1;
  if (prog >= 0.55 && prog < 0.85 && car.maxSec === 1) car.maxSec = 2;
  if (car.prevIdx > n * 0.82 && car.sampleIdx < n * 0.18 && car.maxSec === 2) {
    const lapDur = S.raceTime - car.lapStartMs;
    if (car.bestLapMs === null || lapDur < car.bestLapMs) car.bestLapMs = lapDur;
    car.lapStartMs = S.raceTime;
    car.maxSec = 0;
    if (!isDemo && !car.finished) {
      if (car.lap >= S.selectedLaps) {
        car.finished = true;
        car.finishTimeMs = S.raceTime;
        if (car.isPlayer) S.onFinish();
      } else {
        car.lap++;
        if (car.isPlayer) {
          showToast(car.lap === S.selectedLaps ? 'LAP TERAKHIR' : `LAP ${car.lap}`);
          AudioSys.beep(880, 0.16, 0.09);
        }
      }
    }
  }
  car.totalProg = (car.lap - 1) + (car.maxSec === 0 && prog > 0.78 ? prog - 1 : prog);

  // Sync 3D visual mesh
  car.visual.group.position.set(car.x, 0.08, car.z);
  car.visual.group.rotation.y = car.angle;
  car.visual.tailMat.color.setHex(car.braking ? 0xff0033 : 0xaa1122).convertSRGBToLinear().multiplyScalar(car.braking ? GLOW : 1.3);
  car.visual.flames[0].visible = car.visual.flames[1].visible = car.boosting;
  car.visual.wheels[0].rotation.y = car.visual.wheels[1].rotation.y = car.steerAngle;
}

export function resolveCarCollisions() {
  const samples = S.trackData.samples;
  const hw = S.trackData.roadWidth * 0.5;
  const limit = hw - 1.25;
  for (let i = 0; i < S.cars.length; i++) {
    for (let j = i + 1; j < S.cars.length; j++) {
      const a = S.cars[i], b = S.cars[j];
      // Mobil dari HP lain tidak digeser di sini; hanya mobil lokal yang terpental.
      if (a.hidden || b.hidden || (a.remote && b.remote)) continue;
      const wa = a.remote ? 0 : b.remote ? 2 : 1, wb = b.remote ? 0 : a.remote ? 2 : 1;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < 3.85) {
        const nx = dx / d, nz = dz / d;
        const ov = (3.85 - d) * 0.52;
        a.x -= nx * ov * wa; a.z -= nz * ov * wa;
        b.x += nx * ov * wb; b.z += nz * ov * wb;
        // Relative velocity separation impulse to prevent wedging
        const rvx = b.vx - a.vx, rvz = b.vz - a.vz;
        const sepVel = rvx * nx + rvz * nz;
        if (sepVel < 0) {
          const imp = -sepVel * 0.58;
          a.vx -= nx * imp * wa; a.vz -= nz * imp * wa;
          b.vx += nx * imp * wb; b.vz += nz * imp * wb;
        }
        // Clamp both back inside guardrails immediately after separation!
        for (const c of [a, b]) {
          if (c.remote) continue;
          const nsmp = samples[c.sampleIdx];
          const dLat = (c.x - nsmp.x) * nsmp.nx + (c.z - nsmp.z) * nsmp.nz;
          if (Math.abs(dLat) > limit) {
            const sign = dLat > 0 ? 1 : -1;
            c.x = nsmp.x + nsmp.nx * sign * limit;
            c.z = nsmp.z + nsmp.nz * sign * limit;
          }
        }
      }
    }
  }
}

export function resetToTrackCenter() {
  const p = S.cars[0];
  if (!p || S.gamePhase !== 'racing') return;
  const s = S.trackData.samples[p.sampleIdx];
  p.x = s.x; p.z = s.z; p.angle = s.angle; p.vx = 0; p.vz = 0; p.speed = 0; p.steer = 0;
  showToast('POSISI DIRESET');
}
