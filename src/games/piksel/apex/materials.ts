// @ts-nocheck
// Shader tambahan: SSS, pantulan planar, fresnel rim.
import * as THREE from 'three';
import { lin } from './realism';
import { S } from './state';

// Stylized Subsurface Scattering (SSS) GLSL shader patch for translucent materials
export function applySSS(material, hexColor, power = 3.2, scale = 0.65, distortion = 0.35) {
  material.userData.fx = 'sss';
  const sssCol = lin(hexColor);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSSSColor = { value: sssCol };
    shader.uniforms.uSSSPower = { value: power };
    shader.uniforms.uSSSScale = { value: scale };
    shader.uniforms.uSSSDistortion = { value: distortion };
    shader.uniforms.uSunDir = { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() };

    shader.fragmentShader = `
      uniform vec3 uSSSColor;
      uniform float uSSSPower;
      uniform float uSSSScale;
      uniform float uSSSDistortion;
      uniform vec3 uSunDir;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      vec3 sssLightDir = normalize(uSunDir + normal * uSSSDistortion);
      float sssBack = pow(clamp(dot(normalize(vViewPosition), -sssLightDir), 0.0, 1.0), uSSSPower);
      float sssWrap = clamp(dot(normal, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
      gl_FragColor.rgb += uSSSColor * (sssBack * uSSSScale + sssWrap * 0.025);
      #include <dithering_fragment>
      `
    );
  };
  material.needsUpdate = true;
  return material;
}

export function createPlanarReflectMaterial(opacityBase, distortAmt, tintHex) {
  S.reflectUniforms = {
    tReflect: { value: S.reflectRT.texture },
    uTime: { value: 0 },
    uOpacity: { value: opacityBase },
    uDistort: { value: distortAmt },
    uTint: { value: lin(tintHex) }
  };
  return new THREE.ShaderMaterial({
    uniforms: S.reflectUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
      varying vec4 vClipPos;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vClipPos = projectionMatrix * viewMatrix * wp;
        gl_Position = vClipPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D tReflect;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDistort;
      uniform vec3 uTint;
      varying vec4 vClipPos;
      varying vec3 vWorldPos;

      // Procedural interference water caustics (bright sunlit cellular web)
      float causticPattern(vec2 p, float t) {
        vec2 i = p * 0.085;
        float c = 0.0;
        for (int n = 0; n < 3; n++) {
          float fn = float(n) + 1.0;
          float tt = t * (0.62 + 0.14 * fn);
          vec2 q = i + vec2(
            sin(tt * 0.9 + i.y * 1.7 + fn * 2.1) + cos(tt * 0.7 - i.x * 1.3),
            cos(tt * 0.85 + i.x * 1.6 - fn * 1.7) + sin(tt * 0.65 + i.y * 1.4)
          ) * 0.52;
          c += 1.0 / (0.18 + abs(sin(q.x * 2.6 + tt) + cos(q.y * 2.6 - tt)) * 2.2);
        }
        return pow(clamp(c / 4.2, 0.0, 1.0), 3.0);
      }

      void main() {
        vec2 ndc = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
        vec2 refUV = vec2(ndc.x, 1.0 - ndc.y);
        float w1 = sin(vWorldPos.x * 0.11 + uTime * 2.1) * cos(vWorldPos.z * 0.09 - uTime * 1.6);
        float w2 = sin((vWorldPos.x + vWorldPos.z) * 0.06 - uTime * 1.4);
        refUV += vec2(w1, w2) * uDistort;
        refUV = clamp(refUV, 0.002, 0.998);

        vec3 refCol = texture2D(tReflect, refUV).rgb;
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.8);

        // Add shimmering sunlit water caustics (strongest on Harbor water & subtle wet shimmer)
        float caust = causticPattern(vWorldPos.xz, uTime);
        // Boost caustics around shallow island shoreline ring
        float distFromCenter = length(vWorldPos.xz);
        float shallowBoost = (vWorldPos.y < -1.0) ? (1.0 + exp(-pow((distFromCenter - 335.0) / 55.0, 2.0)) * 0.9) : 0.0;
        vec3 causticCol = vec3(0.1, 0.75, 1.0) * caust * shallowBoost * 0.30;

        vec3 outCol = mix(refCol, uTint, 0.16) + causticCol;
        float alpha = clamp(uOpacity * (0.35 + fresnel * 0.85) + caust * shallowBoost * 0.22, 0.0, 0.78);
        gl_FragColor = vec4(outCol, alpha);
      }
    `
  });
}

// View-dependent Fresnel Rim Light GLSL shader patch for crisp silhouettes
export function applyFresnelRim(material, hexColor, power = 3.0, strength = 0.85) {
  material.userData.fx = 'rim';
  const rimCol = lin(hexColor);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimPower = { value: power };
    shader.uniforms.uRimStrength = { value: strength };

    shader.fragmentShader = `
      uniform vec3 uRimColor;
      uniform float uRimPower;
      uniform float uRimStrength;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      float fresnelRim = pow(1.0 - max(dot(normalize(vViewPosition), normalize(normal)), 0.0), uRimPower);
      gl_FragColor.rgb += uRimColor * fresnelRim * uRimStrength;
      #include <dithering_fragment>
      `
    );
  };
  material.needsUpdate = true;
  return material;
}
