// @ts-nocheck
// Tekstur prosedural (noise, normal/roughness/AO, jalan, tanah, air).
import * as THREE from 'three';
import { S } from './state';

// ==================== PROCEDURAL NOISE (2D fBm) & TEXTURES ====================
export function hash2D(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoiseTileable(x, y, period, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2D(u, v, baseFreq, octaves, seed) {
  let val = 0, amp = 0.5, norm = 0, freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    val += valueNoiseTileable(u * freq, v * freq, freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return val / norm;
}

export function createNormalMapFromHeight(heights, size, strength, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const yU = (y - 1 + size) % size;
    const yD = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xL = (x - 1 + size) % size;
      const xR = (x + 1) % size;
      // Central finite differences from heightfield
      const hL = heights[y * size + xL];
      const hR = heights[y * size + xR];
      const hU = heights[yU * size + x];
      const hD = heights[yD * size + x];
      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

export function createTerrainNormalMap(cfg) {
  const size = 256;
  const heights = new Float32Array(size * size);
  const seed = cfg.name === 'HARBOR' ? 11 : cfg.name === 'CANYON' ? 47 : 83;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbm2D(u, v, 6, 4, seed);
      const fine = valueNoiseTileable(u * 48, v * 48, 48, seed + 9);
      heights[y * size + x] = macro * 0.72 + fine * 0.28;
    }
  }
  const strength = cfg.name === 'CANYON' ? 5.2 : cfg.name === 'HARBOR' ? 3.4 : 2.8;
  return createNormalMapFromHeight(heights, size, strength, 22, 22);
}

export function createRoadNormalMap() {
  const size = 256;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbm2D(u, v, 6, 3, 211);
      const grit = hash2D(x, y, 307);
      // Recessed tire grooves + slightly raised kerb blocks
      const grooveL = Math.exp(-Math.pow((x - 84) / 18, 2));
      const grooveR = Math.exp(-Math.pow((x - 172) / 18, 2));
      const kerb = (x < 14 || x > size - 14) ? (Math.floor(y / 32) % 2 === 0 ? 0.28 : 0.16) : 0;
      heights[y * size + x] = macro * 0.45 + grit * 0.55 - (grooveL + grooveR) * 0.18 + kerb;
    }
  }
  const tex = createNormalMapFromHeight(heights, size, 3.8, 1, 56);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createWaterNormalMap() {
  const size = 256;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      heights[y * size + x] = fbm2D(u, v, 6, 4, 131);
    }
  }
  return createNormalMapFromHeight(heights, size, 4.4, 14, 14);
}

export function createRoadRoughnessMap(cfg) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  const isNight = !!cfg.isNight;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbm2D(u, v, 6, 3, 211);
      const grit = hash2D(x, y, 307);
      // Worn tire rubber grooves are smoother (lower roughness = shinier)
      const grooveL = Math.exp(-Math.pow((x - 84) / 18, 2));
      const grooveR = Math.exp(-Math.pow((x - 172) / 18, 2));
      const wear = (grooveL + grooveR) * 0.28;
      // Painted kerbs are semi-glossy compared to raw asphalt aggregate
      const isKerb = (x < 14 || x > size - 14);
      // Metro Night has damp puddle patches catching specular highlights
      const puddle = isNight && macro < 0.42 ? (0.42 - macro) * 1.15 : 0;

      let rVal = isKerb
        ? (0.46 + grit * 0.16)
        : (0.76 + grit * 0.18 + (macro - 0.5) * 0.18 - wear - puddle);
      rVal = Math.max(0.14, Math.min(0.98, rVal));
      const ch = Math.round(rVal * 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = ch;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 56);
  tex.anisotropy = 8;
  return tex;
}

export function createTerrainRoughnessMap(cfg) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  const seed = cfg.name === 'HARBOR' ? 11 : cfg.name === 'CANYON' ? 47 : 83;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbm2D(u, v, 6, 4, seed);
      const fine = valueNoiseTileable(u * 32, v * 32, 32, seed + 19);
      let rVal;
      if (cfg.name === 'METRO') {
        // Damp urban concrete vs dry matte patches
        rVal = n < 0.44 ? 0.28 + fine * 0.18 : 0.72 + fine * 0.22;
      } else if (cfg.name === 'CANYON') {
        // Matte dusty rock with slightly smoother exposed strata
        rVal = 0.78 + n * 0.14 + (fine - 0.5) * 0.1;
      } else {
        // Harbor lush grass with dewy sheen variation
        rVal = 0.74 + n * 0.18 + (fine - 0.5) * 0.1;
      }
      rVal = Math.max(0.18, Math.min(0.98, rVal));
      const ch = Math.round(rVal * 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = ch;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = 8;
  return tex;
}

export function createWaterRoughnessMap() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbm2D(u, v, 6, 4, 131);
      // Glassy wave troughs (0.08) vs choppy foamy crests (0.42)
      const rVal = 0.08 + Math.pow(n, 1.8) * 0.34;
      const ch = Math.round(Math.min(1, rVal) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = ch;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

export function createRoadAOMap() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const micro = fbm2D(u, v, 8, 3, 211);
      // Strong ambient occlusion along guardrail curbs (left & right edges)
      const edgeDist = Math.min(u, 1 - u);
      const edgeAO = edgeDist < 0.14 ? (0.48 + (edgeDist / 0.14) * 0.52) : 1.0;
      // Subtle occlusion in recessed tire grooves
      const grooveL = Math.exp(-Math.pow((x - 84) / 20, 2));
      const grooveR = Math.exp(-Math.pow((x - 172) / 20, 2));
      const grooveAO = 1.0 - (grooveL + grooveR) * 0.16;
      // Micro crevice darkening from fBm heightfield
      const microAO = 0.78 + micro * 0.22;

      const ao = Math.max(0.28, Math.min(1.0, edgeAO * grooveAO * microAO));
      const ch = Math.round(ao * 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = ch;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 56);
  tex.anisotropy = 8;
  return tex;
}

export function createTerrainAOMap(cfg) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  const seed = cfg.name === 'HARBOR' ? 11 : cfg.name === 'CANYON' ? 47 : 83;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbm2D(u, v, 6, 4, seed);
      // Valleys/crevices naturally darker than exposed ridges
      const ao = Math.max(0.45, Math.min(1.0, 0.56 + Math.pow(n, 0.85) * 0.44));
      const ch = Math.round(ao * 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = ch;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = 8;
  return tex;
}

export function getContactAOTexture() {
  if (S.contactAOTexCache) return S.contactAOTexCache;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  S.contactAOTexCache = new THREE.CanvasTexture(c);
  return S.contactAOTexCache;
}

export function createTerrainTexture(cfg) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  const seed = cfg.name === 'HARBOR' ? 11 : cfg.name === 'CANYON' ? 47 : 83;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n = fbm2D(u, v, 6, 4, seed);
      const fine = valueNoiseTileable(u * 48, v * 48, 48, seed + 9);
      const t = n * 0.78 + fine * 0.22;
      let r, gr, b;
      if (cfg.name === 'HARBOR') {
        // Dappled emerald/olive grass with sunlit meadow variation
        r = Math.round(48 + t * 52);
        gr = Math.round(118 + t * 72);
        b = Math.round(62 + t * 44);
      } else if (cfg.name === 'CANYON') {
        // Layered terracotta & sandstone strata
        const strata = Math.sin(v * Math.PI * 10 + n * 4.5) * 0.5 + 0.5;
        const mix = t * 0.65 + strata * 0.35;
        r = Math.round(158 + mix * 68);
        gr = Math.round(78 + mix * 58);
        b = Math.round(38 + mix * 38);
      } else {
        // Metro damp urban concrete & subtle slate variation
        r = Math.round(18 + t * 26);
        gr = Math.round(24 + t * 32);
        b = Math.round(38 + t * 42);
      }
      const idx = (y * size + x) * 4;
      data[idx] = r; data[idx + 1] = gr; data[idx + 2] = b; data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = 8;
  return tex;
}

export function createWaterTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm2D(x / size, y / size, 6, 4, 131);
      const crest = Math.pow(n, 2.2);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(10 + crest * 115);
      data[idx + 1] = Math.round(138 + crest * 92);
      data[idx + 2] = Math.round(205 + crest * 50);
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

export function createRoadTexture(cfg) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;
  const baseHex = cfg.roadColor;
  const bR = (baseHex >> 16) & 255;
  const bG = (baseHex >> 8) & 255;
  const bB = baseHex & 255;

  // Multi-octave fBm weathered asphalt + micro stone aggregate
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbm2D(u, v, 6, 3, 211);
      const micro = hash2D(x, y, 307);
      const delta = (macro - 0.5) * 34 + (micro - 0.5) * 26;
      // Tire wear track darkening
      const grooveL = Math.exp(-Math.pow((x - 168) / 36, 2));
      const grooveR = Math.exp(-Math.pow((x - 344) / 36, 2));
      const wear = (grooveL + grooveR) * 18;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, bR + delta - wear));
      data[idx + 1] = Math.max(0, Math.min(255, bG + delta - wear));
      data[idx + 2] = Math.max(0, Math.min(255, bB + delta - wear));
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  // Subtle kerbs left & right edges with scuff overlay
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    g.fillStyle = i % 2 === 0 ? cfg.kerbA : cfg.kerbB;
    g.fillRect(0, i * (size / segs), 28, size / segs);
    g.fillRect(size - 28, i * (size / segs), 28, size / segs);
  }
  // Subtle tyre marks scuffing over kerbs
  g.fillStyle = 'rgba(15, 23, 42, 0.14)';
  for (let i = 0; i < 6; i++) {
    g.fillRect(6 + i * 3, (i * 97) % size, 5, 42);
    g.fillRect(size - 26 + i * 3, (i * 113) % size, 5, 42);
  }
  // Crisp lane borders
  g.fillStyle = cfg.isNight ? '#38bdf8' : '#f8fafc';
  g.fillRect(32, 0, 8, size);
  g.fillRect(size - 40, 0, 8, size);
  // Dashed center line
  g.fillStyle = 'rgba(255,255,255,0.72)';
  for (let y = 0; y < size; y += 128) {
    g.fillRect(252, y, 8, 68);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 56);
  tex.anisotropy = 8;
  return tex;
}

export function createCheckeredTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 16; k++) {
      g.fillStyle = (r + k) % 2 === 0 ? '#ffffff' : '#0f172a';
      g.fillRect(k * 16, r * 16, 16, 16);
    }
  }
  return new THREE.CanvasTexture(c);
}

export function getHeadlightBeamTexture() {
  if (S.headlightBeamTexCache) return S.headlightBeamTexCache;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 512);
  // Two soft overlapping headlight cones fanning out toward top (y=0 is far end)
  for (const cx of [92, 164]) {
    const grad = g.createLinearGradient(cx, 505, cx, 20);
    grad.addColorStop(0.0, 'rgba(255,248,225,0.92)');
    grad.addColorStop(0.18, 'rgba(255,243,205,0.52)');
    grad.addColorStop(0.55, 'rgba(224,242,254,0.18)');
    grad.addColorStop(1.0, 'rgba(224,242,254,0.0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx - 10, 505);
    g.lineTo(cx + 10, 505);
    g.lineTo(cx + 68, 12);
    g.lineTo(cx - 68, 12);
    g.closePath();
    g.fill();
  }
  // Smooth side & tip feathering via radial fade mask
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createRadialGradient(128, 360, 25, 128, 280, 255);
  fade.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  fade.addColorStop(0.65, 'rgba(255,255,255,0.85)');
  fade.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 512);
  g.globalCompositeOperation = 'source-over';
  S.headlightBeamTexCache = new THREE.CanvasTexture(c);
  return S.headlightBeamTexCache;
}
