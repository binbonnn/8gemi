// @ts-nocheck
// Renderer WebGL, pass pantulan + bloom, ukuran layar, dan pembersihan GPU.
import * as THREE from 'three';
import { S } from './state';

export function initRenderer(glCanvas) {
  S.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: !S.lite, powerPreference: 'high-performance' });
  // Dunia digambar pada resolusi CSS; di HP layar akhir tidak perlu 2x lebih padat.
  S.renderer.setPixelRatio(S.hemat ? rasioHemat() : S.lite ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  S.renderer.shadowMap.enabled = !S.lite;
  S.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Tone mapping dan sRGB dilakukan sekali saja di komposit; dunia digambar linear HDR.
  S.renderer.toneMapping = THREE.NoToneMapping;
  const hdr = S.renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

  S.scene = new THREE.Scene();
  S.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 900);

  S.worldGroup = new THREE.Group();
  S.scene.add(S.worldGroup);
  S.reflectRT = new THREE.WebGLRenderTarget(512, 512, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hdr });
  S.reflectCamera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 900);
  S.bloomSceneRT = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hdr });
  S.bloomRT1 = new THREE.WebGLRenderTarget(Math.max(128, Math.floor(window.innerWidth / 2)), Math.max(128, Math.floor(window.innerHeight / 2)), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hdr });
  S.bloomRT2 = new THREE.WebGLRenderTarget(Math.max(128, Math.floor(window.innerWidth / 2)), Math.max(128, Math.floor(window.innerHeight / 2)), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hdr });
  S.bloomOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  S.bloomQuadGeo = new THREE.PlaneGeometry(2, 2);

  S.brightBlurMat = new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uDir: { value: new THREE.Vector2(1, 0) },
      uDoBright: { value: 1.0 },
      uThreshold: { value: 1.0 }
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uTexel;
      uniform vec2 uDir;
      uniform float uDoBright;
      uniform float uThreshold;
      varying vec2 vUv;

      vec3 sampleTex(vec2 uv) {
        vec3 col = texture2D(tInput, clamp(uv, 0.001, 0.999)).rgb;
        if (uDoBright > 0.5) {
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          // Hanya sumber cahaya (nilai HDR di atas ambang) yang memancar, bukan cat terang.
          return col * smoothstep(uThreshold, uThreshold + 0.35, luma);
        }
        return col;
      }

      void main() {
        vec2 stepUV = uDir * uTexel * 2.2;
        vec3 sum = sampleTex(vUv) * 0.227027;
        sum += sampleTex(vUv + stepUV * 1.0) * 0.1945946;
        sum += sampleTex(vUv - stepUV * 1.0) * 0.1945946;
        sum += sampleTex(vUv + stepUV * 2.0) * 0.1216216;
        sum += sampleTex(vUv - stepUV * 2.0) * 0.1216216;
        sum += sampleTex(vUv + stepUV * 3.0) * 0.054054;
        sum += sampleTex(vUv - stepUV * 3.0) * 0.054054;
        sum += sampleTex(vUv + stepUV * 4.0) * 0.016216;
        sum += sampleTex(vUv - stepUV * 4.0) * 0.016216;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });

  S.bloomCompMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: S.bloomSceneRT.texture },
      tBloom: { value: S.bloomRT2.texture },
      uStrength: { value: 0.12 },
      uExposure: { value: 0.86 }
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tBloom;
      uniform float uStrength;
      uniform float uExposure;
      varying vec2 vUv;

      // Exact Narkowicz ACES Filmic Tone Mapping curve
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      void main() {
        vec3 baseCol = texture2D(tScene, vUv).rgb;
        vec3 bloomCol = texture2D(tBloom, vUv).rgb;
        // Combine HDR S.scene + selective emissive bloom in linear-like space
        vec3 hdr = (baseCol + bloomCol * uStrength) * uExposure;
        // Apply ACES Filmic Tone Mapping + slight cinematic saturation recovery
        vec3 mapped = acesFilm(hdr);
        float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
        mapped = clamp(mix(vec3(luma), mapped, 1.12), 0.0, 1.0);
        vec3 srgb = mix(mapped * 12.92, 1.055 * pow(mapped, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, mapped));
        gl_FragColor = vec4(srgb, 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });

  S.bloomQuad = new THREE.Mesh(S.bloomQuadGeo, S.brightBlurMat);
  S.bloomPostScene = new THREE.Scene();
  S.bloomPostScene.add(S.bloomQuad);

  S.camPos = new THREE.Vector3(0, 6, 180);
  S.camLook = new THREE.Vector3(20, 1, 180);
  S.camShake = 0;
}

/**
 * Tingkat grafik awal. 'hemat' untuk perangkat lemah (dan setelah balapan yang tersendat),
 * 'ringan' untuk HP/tablet lain, 'penuh' untuk komputer bergrafis memadai.
 */
export function tingkatGrafik(pernahLambat) {
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const lemah = /Intel.*(UHD|HD Graphics)|llvmpipe|SwiftShader|Basic Render|Mali-(4|T)|Adreno \(TM\) (2|3|4|50)|PowerVR/i.test(gpu);
  if (pernahLambat || lemah || (navigator.deviceMemory || 8) <= 3 || (navigator.hardwareConcurrency || 8) <= 4) return 'hemat';
  return window.matchMedia('(pointer: coarse)').matches ? 'ringan' : 'penuh';
}

/** Turun ke mode ringan di tengah balapan bila ternyata masih tersendat. */
export function jadiRingan() {
  S.lite = true;
  S.renderer.setPixelRatio(1);
  S.renderer.shadowMap.enabled = false;
  S.scene.traverse((o) => { for (const m of [].concat(o.material || [])) m.needsUpdate = true; });
}

/** Sisi pendek gambar 3D dibatasi 480 piksel, lalu diskalakan turun bila masih berat. */
function rasioHemat() {
  return Math.min(1, 480 / Math.min(window.innerWidth, window.innerHeight)) * (S.renderScale || 1);
}

export function renderFrame() {
  // Hemat: langsung ke layar, tanpa buffer perantara dan pasca-proses.
  if (S.hemat) {
    if (S.reflectPlaneObj) S.reflectPlaneObj.visible = false;
    S.renderer.setRenderTarget(null);
    S.renderer.render(S.scene, S.camera);
    return;
  }
  // === REAL-TIME PLANAR REFLECTION PASS ===
  if (S.lite) { if (S.reflectPlaneObj) S.reflectPlaneObj.visible = false; }
  else if (S.reflectPlaneObj && S.reflectUniforms) {
    S.reflectUniforms.uTime.value = S.globalTime;
    // Mirror camera across planar surface y = reflectPlaneY
    S.reflectCamera.fov = S.camera.fov;
    S.reflectCamera.aspect = S.camera.aspect;
    S.reflectCamera.updateProjectionMatrix();
    S.reflectCamera.position.set(S.camera.position.x, 2 * S.reflectPlaneY - S.camera.position.y, S.camera.position.z);
    S.reflectCamera.lookAt(S.camLook.x, 2 * S.reflectPlaneY - S.camLook.y, S.camLook.z);

    // Temporarily hide reflection plane & cars' contact shadow decals to prevent self-reflection
    S.reflectPlaneObj.visible = false;
    const prevShadowAuto = S.renderer.shadowMap.autoUpdate;
    S.renderer.shadowMap.autoUpdate = false;
    S.renderer.setRenderTarget(S.reflectRT);
    S.renderer.render(S.scene, S.reflectCamera);
    S.renderer.setRenderTarget(null);
    S.renderer.shadowMap.autoUpdate = prevShadowAuto;
    S.reflectPlaneObj.visible = true;
  }

  // === SELECTIVE EMISSIVE BLOOM POST-PROCESSING ===
  const prevAuto = S.renderer.shadowMap.autoUpdate;
  S.renderer.setRenderTarget(S.bloomSceneRT);
  S.renderer.render(S.scene, S.camera);

  S.renderer.shadowMap.autoUpdate = false;
  if (!S.lite) {
    const bw = S.bloomRT1.width, bh = S.bloomRT1.height;
    // Pass 1: Bright-pass + Horizontal Gaussian Blur
    S.bloomQuad.material = S.brightBlurMat;
    S.brightBlurMat.uniforms.tInput.value = S.bloomSceneRT.texture;
    S.brightBlurMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    S.brightBlurMat.uniforms.uDir.value.set(1, 0);
    S.brightBlurMat.uniforms.uDoBright.value = 1.0;
    S.brightBlurMat.uniforms.uThreshold.value = S.trackData && S.trackData.cfg.isNight ? 0.85 : 1.15;
    S.renderer.setRenderTarget(S.bloomRT1);
    S.renderer.render(S.bloomPostScene, S.bloomOrtho);

    // Pass 2: Vertical Gaussian Blur
    S.brightBlurMat.uniforms.tInput.value = S.bloomRT1.texture;
    S.brightBlurMat.uniforms.uDir.value.set(0, 1);
    S.brightBlurMat.uniforms.uDoBright.value = 0.0;
    S.renderer.setRenderTarget(S.bloomRT2);
    S.renderer.render(S.bloomPostScene, S.bloomOrtho);
  }

  // Pass 3: Additive Bloom Composite onto screen
  S.bloomQuad.material = S.bloomCompMat;
  S.bloomCompMat.uniforms.tScene.value = S.bloomSceneRT.texture;
  S.bloomCompMat.uniforms.tBloom.value = S.bloomRT2.texture;
  S.bloomCompMat.uniforms.uStrength.value = S.lite ? 0 : S.trackData && S.trackData.cfg.isNight ? 0.55 : 0.3;
  S.bloomCompMat.uniforms.uExposure.value = S.trackData && S.trackData.cfg.exposure ? S.trackData.cfg.exposure : 0.86;
  S.renderer.setRenderTarget(null);
  S.renderer.render(S.bloomPostScene, S.bloomOrtho);
  S.renderer.shadowMap.autoUpdate = prevAuto;
}

export function resize(w, h) {
  S.renderer.setSize(w, h, false);
  S.camera.aspect = w / h;
  S.camera.updateProjectionMatrix();
  S.reflectCamera.aspect = w / h;
  S.reflectCamera.updateProjectionMatrix();
  const k = S.renderScale || 1;
  if (S.hemat) { S.renderer.setPixelRatio(rasioHemat()); S.renderer.setSize(w, h, false); return; }
  S.bloomSceneRT.setSize(Math.round(w * k), Math.round(h * k));
  S.bloomRT1.setSize(Math.max(128, Math.floor(w / 2)), Math.max(128, Math.floor(h / 2)));
  S.bloomRT2.setSize(Math.max(128, Math.floor(w / 2)), Math.max(128, Math.floor(h / 2)));
}

/** Lepas semua geometri, material, tekstur, render target, dan konteks WebGL. */
export function disposeRenderer() {
  const seen = new Set();
  const drop = (x) => { if (x && typeof x.dispose === 'function' && !seen.has(x)) { seen.add(x); x.dispose(); } };
  for (const root of [S.scene, S.bloomPostScene]) {
    root.traverse((o) => {
      drop(o.geometry);
      for (const m of [].concat(o.material || [])) {
        for (const v of Object.values(m)) if (v && v.isTexture) drop(v);
        drop(m);
      }
    });
  }
  [S.bloomQuadGeo, S.brightBlurMat, S.bloomCompMat, S.reflectRT, S.bloomSceneRT, S.bloomRT1, S.bloomRT2].forEach(drop);
  S.renderer.dispose();
  S.renderer.forceContextLoss();
}
