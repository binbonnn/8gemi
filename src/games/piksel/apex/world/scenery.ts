// @ts-nocheck
// Pemandangan sesuai tema sirkuit.
import * as THREE from 'three';
import { glow } from '../realism';
import { applySSS } from '../materials';
import { S } from '../state';
import { fbm2D } from '../textures';

export function buildScenery({ idx, cfg, SAMPLES, samples, hw, tunIdx }) {
  // === MOUNTAINS / HILLS, TREES & SKYSCRAPERS ===
  let seed = (idx + 1) * 4242;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // === THEME-SPECIFIC OUTER HORIZON & CENTERPIECE MONUMENTS ===
  const thMain = cfg.theme || 'harbor';
  if (thMain === 'egypt') {
    // Giant golden Pyramids replacing round mountains!
    const pyrMat = new THREE.MeshStandardMaterial({ color: 0xd9a043, roughness: 0.85, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const rad = 340 + (i % 2) * 55;
      const sz = 75 + (i % 3) * 28;
      const pyr = new THREE.Mesh(new THREE.ConeGeometry(sz, sz * 0.95, 4), pyrMat);
      pyr.position.set(Math.cos(a) * rad, sz * 0.45, Math.sin(a) * rad);
      pyr.rotation.y = Math.PI / 4 + i * 0.2;
      S.worldGroup.add(pyr);
    }
    // Monumental Sphinx statue near center-right
    const sph = new THREE.Group();
    const sMat = new THREE.MeshStandardMaterial({ color: 0xc2914a, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 32), sMat); body.position.y = 4.5;
    const head = new THREE.Mesh(new THREE.BoxGeometry(11, 12, 11), sMat); head.position.set(0, 12, 12);
    const pL = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4, 14), sMat); pL.position.set(-6, 2, 22);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4, 14), sMat); pR.position.set(6, 2, 22);
    sph.add(body, head, pL, pR);
    sph.position.set(-20, 0, 10);
    S.worldGroup.add(sph);
  } else if (thMain === 'candy') {
    // Pastel marshmallow hills & giant cotton-candy clouds on the horizon
    const mCols = [0xfff1f2, 0xfce7f3, 0xe0f2fe, 0xfef9c3];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const rad = 335 + (i % 3) * 35;
      const r = 42 + rand() * 34;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(r, 14, 10),
        new THREE.MeshStandardMaterial({ color: mCols[i % mCols.length], roughness: 0.85 })
      );
      hill.scale.y = 0.72;
      hill.position.set(Math.cos(a) * rad, r * 0.22, Math.sin(a) * rad);
      S.worldGroup.add(hill);
    }
  } else if (thMain === 'lunar') {
    // Starfield dome + Giant glowing ringed planet on horizon + Launch rocket centerpiece
    const starPts = [];
    for (let s = 0; s < 450; s++) {
      const th = rand() * Math.PI * 2;
      const ph = rand() * Math.PI * 0.48;
      starPts.push(Math.cos(th) * Math.sin(ph) * 520, Math.cos(ph) * 520, Math.sin(th) * Math.sin(ph) * 520);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
    S.worldGroup.add(new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: true })));

    const planet = new THREE.Group();
    const orb = new THREE.Mesh(new THREE.SphereGeometry(68, 24, 24), new THREE.MeshStandardMaterial({ color: 0x6d28d9, emissive: 0x2e1065, roughness: 0.8 }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(90, 128, 36), new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }));
    ring.rotation.x = Math.PI * 0.4; ring.rotation.z = 0.25;
    planet.add(orb, ring);
    planet.position.set(-160, 145, -390);
    S.worldGroup.add(planet);

    // Space rocket on launch pad at circuit center
    const rk = new THREE.Group();
    const rkBody = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.2, 58, 12), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.3 }));
    rkBody.position.y = 29;
    const rkNose = new THREE.Mesh(new THREE.ConeGeometry(5.5, 16, 12), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 }));
    rkNose.position.y = 66;
    const rkGlow = new THREE.Mesh(new THREE.ConeGeometry(4.8, 12, 10), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.75 }));
    rkGlow.rotation.x = Math.PI; rkGlow.position.y = -2;
    rk.add(rkBody, rkNose, rkGlow);
    rk.position.set(-30, 4, -10);
    S.worldGroup.add(rk);

    // Lunar craters on outer ring
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const cr = new THREE.Mesh(new THREE.TorusGeometry(28 + rand() * 18, 6, 8, 18), new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.95 }));
      cr.rotation.x = Math.PI / 2;
      cr.position.set(Math.cos(a) * 355, 0.5, Math.sin(a) * 355);
      S.worldGroup.add(cr);
    }
  } else if (thMain === 'circus') {
    // Giant spinning Ferris Wheel (Bianglala!) + Big Top Circus Tents
    const fw = new THREE.Group();
    const legMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.5, roughness: 0.4 });
    const legL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 58, 2.2), legMat); legL.position.set(-7, 26, -3); legL.rotation.z = -0.22;
    const legR = new THREE.Mesh(new THREE.BoxGeometry(2.2, 58, 2.2), legMat); legR.position.set(7, 26, -3); legR.rotation.z = 0.22;
    const wheel = new THREE.Group();
    wheel.position.set(0, 52, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(34, 1.4, 8, 24), new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0x4c0519 }));
    wheel.add(rim);
    const gCols = [0xef4444, 0xfacc15, 0x3b82f6, 0x10b981, 0xa855f7, 0xf97316];
    for (let k = 0; k < 12; k++) {
      const ga = (k / 12) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.6, 68, 0.6), legMat);
      spoke.rotation.z = ga;
      wheel.add(spoke);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4.2, 4.2), new THREE.MeshStandardMaterial({ color: gCols[k % gCols.length] }));
      cab.position.set(Math.cos(ga) * 34, Math.sin(ga) * 34, 0);
      wheel.add(cab);
    }
    fw.add(legL, legR, wheel);
    fw.position.set(0, 0, 15);
    S.worldGroup.add(fw);
    S.themeAnimObjs.push({ type: 'ferris', obj: wheel });

    // Striped Big Top Tents around outer ring
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const tent = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
      wall.position.y = 8;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(34, 24, 12), new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xe11d48 : 0x2563eb, roughness: 0.6 }));
      roof.position.y = 28;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.8), legMat); flag.position.y = 44;
      const banner = new THREE.Mesh(new THREE.BoxGeometry(8, 3.8, 0.6), new THREE.MeshBasicMaterial({ color: 0xfacc15 })); banner.position.set(4, 48, 0);
      tent.add(wall, roof, flag, banner);
      tent.position.set(Math.cos(a) * 335, 0, Math.sin(a) * 335);
      S.worldGroup.add(tent);
    }
  } else if (thMain === 'castle') {
    // Grand Medieval Castle Keep at the center + Distant fortress towers on horizon
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.55 });
    const keep = new THREE.Group();
    const mainWall = new THREE.Mesh(new THREE.BoxGeometry(46, 32, 46), stoneMat); mainWall.position.y = 16;
    keep.add(mainWall);
    for (const [tx, tz] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) {
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 44, 10), stoneMat); tw.position.set(tx, 22, tz);
      const rf = new THREE.Mesh(new THREE.ConeGeometry(11, 20, 10), roofMat); rf.position.set(tx, 54, tz);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(7, 3.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xef4444 })); flag.position.set(tx + 3.5, 63, tz);
      keep.add(tw, rf, flag);
    }
    keep.position.set(-15, 0, 12);
    S.worldGroup.add(keep);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 48 + rand() * 24, 8), stoneMat);
      t.position.set(Math.cos(a) * 355, 22, Math.sin(a) * 355);
      const r = new THREE.Mesh(new THREE.ConeGeometry(20, 24, 8), roofMat);
      r.position.set(Math.cos(a) * 355, 58, Math.sin(a) * 355);
      S.worldGroup.add(t, r);
    }
  } else {
    // Procedural fBm-displaced outer mountain ring for Harbor/Safari/Toybox/Jurassic/Volcano/Metro/Carnival
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rad = 355 + fbm2D(i / 24, 0.2, 4, 3, 55) * 95;
      const h = 42 + fbm2D(i / 24, 0.7, 5, 3, 91) * 86;
      const baseR = 54 + rand() * 38;
      const mtnGeo = new THREE.ConeGeometry(baseR, h, 14, 5);
      const pos = mtnGeo.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        if (vy < h * 0.45) {
          const disp = (fbm2D((vx + 100) / 160, (vz + 100) / 160, 4, 3, 17 + i) - 0.5) * 24;
          const yNoise = (fbm2D((vx + 50) / 120, (vy + 60) / 120, 4, 2, 71 + i) - 0.5) * 8;
          pos.setX(vi, vx + disp * (vx / (Math.hypot(vx, vz) || 1)));
          pos.setZ(vi, vz + disp * (vz / (Math.hypot(vx, vz) || 1)));
          pos.setY(vi, vy + yNoise);
        }
      }
      mtnGeo.computeVertexNormals();
      const mtnMat = applySSS(
        new THREE.MeshStandardMaterial({ color: cfg.hillColor, roughness: 0.96, flatShading: true }),
        cfg.isNight ? 0x38bdf8 : (thMain === 'volcano' ? 0xf97316 : 0x86efac),
        3.8, cfg.isNight ? 0.14 : 0.20, 0.4
      );
      const mtn = new THREE.Mesh(mtnGeo, mtnMat);
      mtn.position.set(Math.cos(a) * rad, h / 2 - 4, Math.sin(a) * rad);
      S.worldGroup.add(mtn);
    }
  }

  // === METRO NIGHT STREETLAMPS, LIGHT POOLS & NEON GUARDRAIL ACCENTS ===
  if (cfg.isNight) {
    // Soft radial light-pool texture (zero per-lamp PointLight overhead)
    const poolCanvas = document.createElement('canvas');
    poolCanvas.width = poolCanvas.height = 128;
    const pg = poolCanvas.getContext('2d');
    const pGrad = pg.createRadialGradient(64, 64, 2, 64, 64, 64);
    pGrad.addColorStop(0.0, 'rgba(255,255,255,0.85)');
    pGrad.addColorStop(0.35, 'rgba(255,255,255,0.38)');
    pGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    pg.fillStyle = pGrad;
    pg.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(poolCanvas);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.78 });
    const warmBulbMat = glow(new THREE.MeshBasicMaterial({ color: 0xffefc2 }));
    const cyanBulbMat = glow(new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    const neonCyanMat = glow(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    const neonPinkMat = glow(new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    const poolWarmMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffd28a, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false });
    const poolCyanMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0x38bdf8, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

    const polePostGeo = new THREE.CylinderGeometry(0.18, 0.28, 11.2, 6);
    const poleArmGeo = new THREE.BoxGeometry(3.8, 0.26, 0.32);
    const lampHeadGeo = new THREE.BoxGeometry(1.8, 0.28, 0.75);
    const poolGeo = new THREE.PlaneGeometry(22, 22);
    const stripGeo = new THREE.BoxGeometry(0.18, 0.14, 5.4);

    let lampCount = 0;
    for (let i = 0; i < SAMPLES; i += 10) {
      // Skip starting gantry & tunnel overhang
      if (i < 12 || i > SAMPLES - 12 || Math.abs(i - tunIdx) < 16) continue;
      const s = samples[i];
      const side = (lampCount % 2 === 0) ? 1 : -1;
      const isCyan = (lampCount % 3 === 0);
      lampCount++;

      const lg = new THREE.Group();
      const post = new THREE.Mesh(polePostGeo, poleMat);
      post.position.y = 5.6;
      const arm = new THREE.Mesh(poleArmGeo, poleMat);
      arm.position.set(side * 1.9, 11.1, 0);
      const head = new THREE.Mesh(lampHeadGeo, isCyan ? cyanBulbMat : warmBulbMat);
      head.position.set(side * 3.4, 10.9, 0);
      lg.add(post, arm, head);
      lg.position.set(s.x + s.nx * side * (hw + 2.5), 0, s.z + s.nz * side * (hw + 2.5));
      lg.rotation.y = s.angle;
      S.worldGroup.add(lg);

      // Grounded radial pool of light on wet road surface
      const pool = new THREE.Mesh(poolGeo, isCyan ? poolCyanMat : poolWarmMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(s.x + s.nx * side * (hw - 3.5), 0.14, s.z + s.nz * side * (hw - 3.5));
      S.worldGroup.add(pool);
    }

    // Sleek glowing neon accent strips atop guardrails
    for (let i = 0; i < SAMPLES; i += 6) {
      if (Math.abs(i - tunIdx) < 14) continue;
      const s = samples[i];
      const mat = (i % 12 === 0) ? neonCyanMat : neonPinkMat;
      for (const side of [-1, 1]) {
        const st = new THREE.Mesh(stripGeo, mat);
        st.position.set(s.x + s.nx * side * (hw + 1.0), 1.44, s.z + s.nz * side * (hw + 1.0));
        st.rotation.y = s.angle;
        S.worldGroup.add(st);
      }
    }

    // Real PointLight pool (6 evenly spaced lights for dynamic car & wet-road specular highlights)
    for (let pi = 0; pi < 6; pi++) {
      const idx = Math.floor((pi + 0.5) / 6 * SAMPLES);
      const ps = samples[idx];
      const isCyan = pi % 2 === 0;
      const pl = new THREE.PointLight(isCyan ? 0x7dd3fc : 0xffdca8, 1.9, 96, 1.5);
      pl.position.set(ps.x, 10.5, ps.z);
      S.worldGroup.add(pl);
    }
  }

  // === THEME-SPECIFIC TRACKSIDE PROPS & LANDMARKS ===
  const pLoopCount = cfg.isNight ? 48 : 88;
  for (let i = 0; i < pLoopCount; i++) {
    const px = (rand() - 0.5) * 610;
    const pz = (rand() - 0.5) * 510;
    let tooClose = false;
    for (let k = 0; k < SAMPLES; k += 5) {
      const dx = px - samples[k].x, dz = pz - samples[k].z;
      if (dx * dx + dz * dz < (hw + 22) * (hw + 22)) { tooClose = true; break; }
    }
    if (tooClose) continue;

    if (thMain === 'circus') {
      // Colorful circus balloons & striped carnival booths
      if (i % 3 === 0) {
        const bCol = [0xef4444, 0xfacc15, 0x3b82f6, 0xec4899, 0x10b981][i % 5];
        const balloon = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 12), new THREE.MeshStandardMaterial({ color: bCol, roughness: 0.35 }));
        balloon.position.set(px, 14 + rand() * 14, pz);
        S.worldGroup.add(balloon);
        S.themeAnimObjs.push({ type: 'bob', obj: balloon, baseY: balloon.position.y, phase: i * 1.1 });
      } else {
        const booth = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
        booth.position.set(px, 2.5, pz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(6.8, 4.5, 4), new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xe11d48 : 0xfacc15 }));
        cap.position.set(px, 7.2, pz); cap.rotation.y = Math.PI / 4;
        S.worldGroup.add(booth, cap);
      }
    } else if (thMain === 'safari') {
      // Stylized blocky Zoo Animals (Giraffes, Elephants, Zebras!) + Wooden Enclosure Fences
      const kind = i % 4;
      const ag = new THREE.Group();
      if (kind === 0) {
        // Tall Giraffe!
        const gMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.8 });
        const b = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 4.5), gMat); b.position.y = 4.5;
        const n = new THREE.Mesh(new THREE.BoxGeometry(1.1, 7.5, 1.1), gMat); n.position.set(0, 8.8, 1.9);
        const h = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 2.2), gMat); h.position.set(0, 12.6, 2.6);
        const lMat = new THREE.MeshStandardMaterial({ color: 0x92400e });
        for (const [lx, lz] of [[-0.9, -1.6], [0.9, -1.6], [-0.9, 1.6], [0.9, 1.6]]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.0, 0.65), lMat); leg.position.set(lx, 2.0, lz); ag.add(leg);
        }
        ag.add(b, n, h);
      } else if (kind === 1) {
        // Big Elephant!
        const eMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
        const b = new THREE.Mesh(new THREE.BoxGeometry(4.8, 4.0, 6.2), eMat); b.position.y = 4.2;
        const h = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.2, 3.0), eMat); h.position.set(0, 5.2, 3.8);
        const earL = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.0, 0.5), eMat); earL.position.set(-2.6, 5.4, 3.4);
        const earR = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.0, 0.5), eMat); earR.position.set(2.6, 5.4, 3.4);
        const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.6, 0.9), eMat); trunk.position.set(0, 3.2, 5.5);
        ag.add(b, h, earL, earR, trunk);
      } else if (kind === 2) {
        // Flat-top Acacia Tree
        const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 6.8, 6), new THREE.MeshStandardMaterial({ color: 0x6b4423 })); tr.position.y = 3.4;
        const cn = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 4.8, 1.4, 7), new THREE.MeshStandardMaterial({ color: 0x4d7c0f })); cn.position.y = 7.0;
        ag.add(tr, cn);
      } else {
        // Wooden Zoo Fence + Watchtower
        const f = new THREE.Mesh(new THREE.BoxGeometry(10, 2.2, 0.6), new THREE.MeshStandardMaterial({ color: 0x78350f })); f.position.y = 1.1;
        ag.add(f);
      }
      ag.position.set(px, 0, pz); ag.rotation.y = rand() * Math.PI * 2;
      S.worldGroup.add(ag);
    } else if (thMain === 'toybox') {
      // Giant colorful LEGO blocks, Dice, and spinning Pinwheels!
      const lCols = [0xef4444, 0x3b82f6, 0xfacc15, 0x10b981, 0xa855f7];
      if (i % 4 === 0) {
        // Spinning Pinwheel!
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 13, 6), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
        stick.position.set(px, 6.5, pz); S.worldGroup.add(stick);
        const blades = new THREE.Group();
        blades.position.set(px, 13, pz + 0.6);
        for (let b = 0; b < 4; b++) {
          const bl = new THREE.Mesh(new THREE.BoxGeometry(2.0, 5.2, 0.35), new THREE.MeshStandardMaterial({ color: lCols[b] }));
          bl.rotation.z = b * (Math.PI / 2); bl.position.set(Math.sin(b * Math.PI / 2) * 2.5, Math.cos(b * Math.PI / 2) * 2.5, 0);
          blades.add(bl);
        }
        S.worldGroup.add(blades);
        S.themeAnimObjs.push({ type: 'spinZ', obj: blades, speed: 2.2 });
      } else {
        // Stacked Giant LEGO bricks with studs!
        const stacks = 1 + (i % 3);
        for (let st = 0; st < stacks; st++) {
          const bCol = lCols[(i + st) % lCols.length];
          const bm = new THREE.MeshStandardMaterial({ color: bCol, roughness: 0.25, metalness: 0.08 });
          const br = new THREE.Mesh(new THREE.BoxGeometry(10, 4.4, 6), bm);
          br.position.set(px, 2.2 + st * 4.45, pz); br.castShadow = true;
          S.worldGroup.add(br);
          if (st === stacks - 1) {
            for (const sx of [-3, 0, 3]) {
              const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.9, 8), bm);
              stud.position.set(px + sx, 4.8 + st * 4.45, pz);
              S.worldGroup.add(stud);
            }
          }
        }
      }
    } else if (thMain === 'egypt') {
      // Sandstone Obelisks & Desert Palms
      if (i % 2 === 0) {
        const h = 16 + rand() * 14;
        const ob = new THREE.Mesh(new THREE.BoxGeometry(3.2, h, 3.2), new THREE.MeshStandardMaterial({ color: 0xe6c387, roughness: 0.85 }));
        ob.position.set(px, h / 2, pz);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.2, 4), new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.25 }));
        tip.position.set(px, h + 2.1, pz); tip.rotation.y = Math.PI / 4;
        S.worldGroup.add(ob, tip);
      } else {
        const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.65, 9, 6), new THREE.MeshStandardMaterial({ color: 0x8a5a36 }));
        tr.position.set(px, 4.5, pz);
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x15803d }));
        leaf.position.set(px, 9.2, pz);
        S.worldGroup.add(tr, leaf);
      }
    } else if (thMain === 'candy') {
      // Giant Swirled Lollipops & Frosted Cupcakes!
      const cCols = [0xec4899, 0x38bdf8, 0xfacc15, 0xa855f7, 0x22c55e];
      if (i % 2 === 0) {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 13, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
        stick.position.set(px, 6.5, pz);
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 1.4, 16), new THREE.MeshStandardMaterial({ color: cCols[i % cCols.length], roughness: 0.2 }));
        disc.rotation.x = Math.PI / 2; disc.position.set(px, 14.5, pz);
        S.worldGroup.add(stick, disc);
      } else {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 2.8, 5.2, 10), new THREE.MeshStandardMaterial({ color: 0xfde68a }));
        cup.position.set(px, 2.6, pz);
        const frost = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 10), new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.3 }));
        frost.position.set(px, 5.8, pz);
        S.worldGroup.add(cup, frost);
      }
    } else if (thMain === 'jurassic') {
      // Giant Stylized Brontosaurus Dinosaurs & Prehistoric Ferns!
      if (i % 4 === 0) {
        const dg = new THREE.Group();
        const dMat = new THREE.MeshStandardMaterial({ color: i % 8 === 0 ? 0x3f6212 : 0x7c2d12, roughness: 0.85 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(5.5, 4.8, 9.5), dMat); body.position.y = 6.2;
        const neck = new THREE.Mesh(new THREE.BoxGeometry(1.8, 12.5, 2.2), dMat); neck.position.set(0, 12.5, 5.2); neck.rotation.x = 0.22;
        const head = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 3.8), dMat); head.position.set(0, 18.8, 6.8);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(1.8, 9.5, 6), dMat); tail.rotation.x = -Math.PI / 2; tail.position.set(0, 5.2, -9.0);
        dg.add(body, neck, head, tail);
        dg.position.set(px, 0, pz); dg.rotation.y = rand() * Math.PI * 2;
        S.worldGroup.add(dg);
      } else {
        const fern = new THREE.Mesh(new THREE.ConeGeometry(4.8, 12 + rand() * 6, 7), new THREE.MeshStandardMaterial({ color: 0x365314 }));
        fern.position.set(px, 6, pz); fern.castShadow = true;
        S.worldGroup.add(fern);
      }
    } else if (thMain === 'castle') {
      // Medieval banners & golden hay bales
      if (i % 2 === 0) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 11, 6), new THREE.MeshStandardMaterial({ color: 0x475569 }));
        pole.position.set(px, 5.5, pz);
        const flag = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.8, 0.3), new THREE.MeshBasicMaterial({ color: i % 4 === 0 ? 0xef4444 : 0x2563eb }));
        flag.position.set(px + 2.4, 9.6, pz);
        S.worldGroup.add(pole, flag);
      } else {
        const hay = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3.6, 10), new THREE.MeshStandardMaterial({ color: 0xd9a043, roughness: 0.95 }));
        hay.rotation.z = Math.PI / 2; hay.position.set(px, 2.2, pz);
        S.worldGroup.add(hay);
      }
    } else if (thMain === 'volcano') {
      // Obsidian spikes & glowing orange magma crystals!
      const h = 12 + rand() * 24;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(3.4 + rand() * 2.5, h, 5), new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.92, flatShading: true }));
      spire.position.set(px, h / 2 - 1, pz);
      S.worldGroup.add(spire);
      if (i % 2 === 0) {
        const crys = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), glow(new THREE.MeshBasicMaterial({ color: 0xf97316 })));
        crys.position.set(px + 3.2, 3.4, pz);
        S.worldGroup.add(crys);
      }
    } else if (thMain === 'metro') {
      const bh = 20 + rand() * 52;
      const bw = 12 + rand() * 16;
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 }));
      b.position.set(px, bh / 2, pz);
      S.worldGroup.add(b);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.35, 0.95, bw + 0.35), glow(new THREE.MeshBasicMaterial({ color: rand() < 0.5 ? 0x38bdf8 : 0xf43f5e })));
      rim.position.set(px, bh - 0.5, pz);
      S.worldGroup.add(rim);
    } else if (thMain === 'lunar') {
      // White Lunar Habitat Domes & Radar Dishes
      if (i % 2 === 0) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(8.5, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.3 }));
        dome.position.set(px, 0, pz);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.45, 6, 18), glow(new THREE.MeshBasicMaterial({ color: 0x22d3ee })));
        ring.rotation.x = Math.PI / 2; ring.position.set(px, 0.4, pz);
        S.worldGroup.add(dome, ring);
      } else {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.0, 12, 8), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
        pole.position.set(px, 6, pz);
        const dish = new THREE.Mesh(new THREE.ConeGeometry(5.5, 2.2, 12), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
        dish.rotation.x = Math.PI * 0.68; dish.position.set(px, 12.8, pz);
        S.worldGroup.add(pole, dish);
      }
    } else if (thMain === 'carnival') {
      // Glowing floating paper lanterns & red pagoda towers!
      if (i % 3 === 0) {
        const pag = new THREE.Group();
        for (let t = 0; t < 3; t++) {
          const s = 10 - t * 2.2;
          const body = new THREE.Mesh(new THREE.BoxGeometry(s, 5, s), new THREE.MeshStandardMaterial({ color: 0x7f1d1d }));
          body.position.y = 2.5 + t * 6.5;
          const roof = new THREE.Mesh(new THREE.ConeGeometry(s * 0.92, 3.2, 4), new THREE.MeshStandardMaterial({ color: 0xf59e0b }));
          roof.rotation.y = Math.PI / 4; roof.position.y = 6.2 + t * 6.5;
          pag.add(body, roof);
        }
        pag.position.set(px, 0, pz);
        S.worldGroup.add(pag);
      } else {
        const lCol = [0xf59e0b, 0xfb7185, 0xfef08a, 0xef4444][i % 4];
        const lant = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 10), glow(new THREE.MeshBasicMaterial({ color: lCol })));
        lant.scale.y = 1.3;
        lant.position.set(px, 9 + rand() * 14, pz);
        S.worldGroup.add(lant);
        S.themeAnimObjs.push({ type: 'bob', obj: lant, baseY: lant.position.y, phase: i * 0.9 });
      }
    } else {
      // HARBOR default: coastal pine trees
      const tg = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 4.5, 6), new THREE.MeshStandardMaterial({ color: 0x78350f })); tr.position.y = 2.25;
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(3.2 + rand() * 1.4, 9 + rand() * 5, 7), applySSS(new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.88 }), 0x4ade80, 2.6, 0.42, 0.5));
      leaf.position.y = 7.5; leaf.castShadow = true;
      tg.add(tr, leaf); tg.position.set(px, 0, pz); S.worldGroup.add(tg);
    }
  }

  // Signature track centerpiece / overhead arches per world theme
  if (thMain === 'candy') {
    // Giant pink-frosted DONUT arches you drive straight through!
    for (const frac of [0.22, 0.64]) {
      const s = samples[Math.floor(SAMPLES * frac) % SAMPLES];
      const donut = new THREE.Mesh(new THREE.TorusGeometry(hw * 0.82, 3.6, 12, 24), new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.25 }));
      donut.position.set(s.x, 4, s.z); donut.rotation.y = s.angle;
      S.worldGroup.add(donut);
    }
  } else if (thMain === 'jurassic') {
    // Iconic wooden Jurassic Gate Portals!
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    for (const frac of [0.24, 0.68]) {
      const s = samples[Math.floor(SAMPLES * frac) % SAMPLES];
      const g = new THREE.Group();
      const pL = new THREE.Mesh(new THREE.BoxGeometry(3.2, 20, 3.2), gateMat); pL.position.set(-hw - 2, 10, 0);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(3.2, 20, 3.2), gateMat); pR.position.set(hw + 2, 10, 0);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 8, 3.2, 3.2), gateMat); bar.position.set(0, 19.5, 0);
      g.add(pL, pR, bar); g.position.set(s.x, 0, s.z); g.rotation.y = s.angle;
      S.worldGroup.add(g);
    }
  } else if (thMain === 'harbor') {
    // Luxury white yacht + bobbing sailboat + red-white lighthouse offshore
    const lh = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 34, 12), new THREE.MeshStandardMaterial({ color: 0xf8fafc })); tower.position.y = 17;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.7, 9, 12), new THREE.MeshStandardMaterial({ color: 0xef4444 })); stripe.position.y = 17;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(2.5, 10, 10), glow(new THREE.MeshBasicMaterial({ color: 0xfef08a }))); beacon.position.y = 36;
    lh.add(tower, stripe, beacon); lh.position.set(285, 0, -230); S.worldGroup.add(lh);
    for (const [bx, bz] of [[-295, 220], [310, 160], [-320, -180]]) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 22), new THREE.MeshStandardMaterial({ color: 0xffffff })); hull.position.y = 0.5;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(4.5, 16, 3), new THREE.MeshStandardMaterial({ color: 0x38bdf8 })); sail.position.set(0, 10, 0);
      boat.add(hull, sail); boat.position.set(bx, -2.0, bz); S.worldGroup.add(boat);
      S.themeAnimObjs.push({ type: 'bob', obj: boat, baseY: -2.0, phase: bx * 0.1 });
    }
  } else if (thMain === 'carnival') {
    // Overhead glowing lantern string arches across the night road!
    const lCols = [0xf59e0b, 0xef4444, 0xfef08a, 0xfb7185];
    for (const frac of [0.16, 0.36, 0.58, 0.78]) {
      const s = samples[Math.floor(SAMPLES * frac) % SAMPLES];
      const grp = new THREE.Group();
      for (let li = -4; li <= 4; li++) {
        const lan = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 8), glow(new THREE.MeshBasicMaterial({ color: lCols[Math.abs(li) % 4] })));
        lan.position.set(li * (hw * 0.23), 11.8 + Math.abs(li) * 0.25, 0);
        grp.add(lan);
      }
      grp.position.set(s.x, 0, s.z); grp.rotation.y = s.angle; S.worldGroup.add(grp);
    }
  } else if (thMain === 'lunar') {
    // Glowing cyan energy portal arches
    const pMat = glow(new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    for (const frac of [0.24, 0.62]) {
      const s = samples[Math.floor(SAMPLES * frac) % SAMPLES];
      const arch = new THREE.Mesh(new THREE.TorusGeometry(hw * 0.85, 0.85, 8, 24, Math.PI), pMat);
      arch.position.set(s.x, 0, s.z); arch.rotation.y = s.angle;
      S.worldGroup.add(arch);
    }
  }
}
