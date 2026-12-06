// =====================================================================
//  «Ремастер»: общий визуальный слой — материалы с микродеталями,
//  контактная тень у основания, мягкий контровой свет, материал
//  ландшафта (гладкие склоны, скальные пласты, каустика под водой),
//  экранное затенение (AO) и небо с облаками.
// =====================================================================
import * as THREE from 'three';
import { SEASON_GLSL, seasonUniforms } from './seasons.js';

// «Версия 4» (uiSkin=v4): вечные снежные шапки, мокрые низины — материал ландшафта знает о стиле
const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();
export const LOOK = {
  detail: 0.09,          // сила микровариаций цвета
  rim: 0.22,             // контровой свет
  rimColor: 0xd7ecff,
  toon: 0                // 0 — мягкое освещение (ремастер)
};
export const lookUniforms = { uTime: { value: 0 } };

export const NOISE_GLSL = `
float lkHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lkNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lkHash(i), lkHash(i + vec3(1,0,0)), f.x), mix(lkHash(i + vec3(0,1,0)), lkHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(lkHash(i + vec3(0,0,1)), lkHash(i + vec3(1,0,1)), f.x), mix(lkHash(i + vec3(0,1,1)), lkHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float lkFbm(vec3 p){ return lkNoise(p) * 0.55 + lkNoise(p * 2.07 + 11.3) * 0.3 + lkNoise(p * 4.3 - 7.1) * 0.15; }
`;

// Улучшение стандартного материала (Lambert): микровариации цвета, контактная тень по высоте, контровой свет.
// o.ao — сила затемнения у основания (0 — выкл.), o.aoH — высота перехода, o.scale — масштаб шума.
export function enhance(mat, o = {}) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const ao = o.ao ?? 0, aoH = o.aoH ?? 1.2, det = o.detail ?? LOOK.detail, rim = o.rim ?? LOOK.rim, ds = o.scale ?? 1.6;
  const f = (v) => Number(v).toFixed(4);
  mat.onBeforeCompile = (sh, r) => {
    if (prev && prev !== mat.onBeforeCompile) prev.call(mat, sh, r);
    sh.uniforms.uRimC = { value: new THREE.Color(o.rimColor ?? LOOK.rimColor) };
    sh.vertexShader = 'varying vec3 vLkW; varying float vLkY;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 lw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lw = instanceMatrix * lw;
      #endif
        lw = modelMatrix * lw; vLkW = lw.xyz; vLkY = position.y; }`);
    sh.fragmentShader = 'varying vec3 vLkW; varying float vLkY; uniform vec3 uRimC;\n' + NOISE_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float lkn = lkNoise(vLkW * ${f(ds)}) * 0.6 + lkNoise(vLkW * ${f(ds * 4.3)}) * 0.4;
          diffuseColor.rgb *= 1.0 + (lkn - 0.5) * ${f(det * 2)};
          ${ao > 0 ? `diffuseColor.rgb *= mix(${f(1 - ao)}, 1.0, smoothstep(-0.05, ${f(aoH)}, vLkY));` : ''} }`)
      .replace('#include <opaque_fragment>', `{ vec3 lkV = normalize(vViewPosition); float lkF = pow(1.0 - clamp(dot(normal, lkV), 0.0, 1.0), 3.0);
          outgoingLight += uRimC * lkF * ${f(rim)} * (diffuseColor.rgb + 0.08); }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '|lk' + [ao, aoH, det, rim, ds].join(',');
  mat.needsUpdate = true;
  return mat;
}

// ---------------------------------------------------------------- ландшафт
export function terrainMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = lookUniforms.uTime;
    sh.uniforms.uV4 = { value: SKIN4 ? 1.0 : 0.0 };
    sh.uniforms.uSeasonTex = seasonUniforms.uSeasonTex; sh.uniforms.uSeasonWS = seasonUniforms.uSeasonWS;
    sh.vertexShader = 'varying vec3 vTW; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = normal;`);
    sh.fragmentShader = 'varying vec3 vTW; varying vec3 vTN; uniform float uTime; uniform float uV4;\n' + NOISE_GLSL + SEASON_GLSL + `
      float lkCaustic(vec2 p, float t){
        vec2 q = p * 0.42;
        float a = sin(q.x * 1.7 + t * 0.9 + sin(q.y * 1.3 + t * 0.6) * 1.6);
        float b = sin(q.y * 1.9 - t * 0.8 + sin(q.x * 1.1 - t * 0.5) * 1.7);
        float c = sin((q.x + q.y) * 1.2 + t * 1.1);
        float v = abs(a + b + c) / 3.0;
        return pow(1.0 - v, 6.0);
      }
    ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 lkWN = normalize(vTN);
        float lkSlope = 1.0 - lkWN.y;
        float lkN1 = lkNoise(vTW * 0.035), lkN2 = lkNoise(vTW * 0.16 + 3.1), lkN3 = lkNoise(vTW * 0.75 - 5.3), lkN4 = lkNoise(vTW * 3.1);
        vec3 lkC = diffuseColor.rgb;
        float lkGreen = smoothstep(0.0, 0.06, lkC.g - max(lkC.r, lkC.b) + 0.015) * step(0.6, vTW.y);
        float lkRock = smoothstep(0.16, 0.34, lkSlope) * (1.0 - smoothstep(0.62, 0.9, lkC.b / max(lkC.g, 0.001) * step(30.0, vTW.y)));
        // трава: пятна выгоревшей и сочной травы, мелкая «щетина»
        vec3 lkWarm = lkC * vec3(1.2, 1.07, 0.74), lkDeep = lkC * vec3(0.7, 0.84, 0.82);
        vec3 lkG = mix(lkDeep, lkWarm, smoothstep(0.3, 0.72, lkN1 * 0.65 + lkN2 * 0.35));
        lkG *= 0.94 + lkN3 * 0.09 + (lkN4 - 0.5) * 0.07;
        lkG = mix(vec3(dot(lkG, vec3(0.2126, 0.7152, 0.0722))), lkG, 0.8);
        lkC = mix(lkC, lkG, lkGreen);
        // скалы: горизонтальные пласты и трещины
        float lkStrata = sin(vTW.y * 1.6 + lkN2 * 5.0 + lkN1 * 3.0) * 0.5 + 0.5;
        float lkCrack = smoothstep(0.66, 0.72, lkN3) * smoothstep(0.4, 0.7, lkN2) * 0.12;
        vec3 lkR = lkC * (0.84 + lkStrata * 0.24 - lkCrack) * (0.95 + lkN4 * 0.08);
        lkC = mix(lkC, lkR, lkRock);
        // песок и земля — мелкое зерно
        lkC *= 1.0 + (lkN4 - 0.5) * 0.05 * (1.0 - lkGreen);
        // сезонные биомы (только вид): осень — жёлто-бурая трава и опавшие листья, весна — сочная зелень, зима — снег
        { vec4 sw = seasonW(vTW.xz);
          if (sw.x < 0.995) {
            float land = smoothstep(0.35, 1.3, vTW.y);
            float leaves = smoothstep(0.5, 0.72, lkN2 * 0.6 + lkN3 * 0.4);
            vec3 lv = mix(vec3(0.62, 0.2, 0.03), vec3(0.75, 0.45, 0.05), lkN4);
            float lum = dot(lkC, vec3(0.3, 0.59, 0.11));
            vec3 au = mix(vec3(1.45, 1.0, 0.36), vec3(1.15, 1.1, 0.42), smoothstep(0.35, 0.65, lkN1)) * lum * 0.95;
            au = mix(au, lv * (0.85 + lkN3 * 0.3), leaves * 0.55);
            // весна светлее и сочнее лета (без пятен-крапинок)
            vec3 sp = lkC * vec3(0.98, 1.24, 0.8) + vec3(0.045, 0.055, 0.012);
            vec3 cc = mix(lkC, au, lkGreen * land);
            vec3 cs = mix(lkC, sp, lkGreen * land);
            float snFlat = 1.0 - smoothstep(0.32, 0.62, lkSlope);
            float drift = 0.88 + lkN2 * 0.12 + (lkN4 - 0.5) * 0.04;
            vec3 snowC = vec3(0.8, 0.85, 0.92) * drift;
            float gEdge = smoothstep(0.0, 0.05, lkC.g - max(lkC.r, lkC.b));
            float snow = smoothstep(0.1, 0.8, vTW.y) * mix(0.25 * smoothstep(0.4, 0.75, lkN3), 1.0, max(snFlat, gEdge * 0.85));
            vec3 cw = mix(mix(lkC * vec3(0.85, 0.88, 0.95), vec3(lum) * vec3(0.8, 0.82, 0.88), gEdge), snowC, snow);
            lkC = lkC * sw.x + cc * sw.y + cw * sw.z + cs * sw.w;
          } }
        // каустика на дне
        if (vTW.y < -0.05) {
          float lkD = -vTW.y;
          lkC += vec3(0.55, 0.85, 0.95) * lkCaustic(vTW.xz, uTime) * 0.32 * smoothstep(0.05, 0.6, lkD) * exp(-lkD * 0.22);
        }
        if (uV4 > 0.5) {
          // «Версия 4»: вечные снежные шапки на высоких горах (не зависят от сезона) + тёмные влажные низины у воды
          float lkCap4 = smoothstep(26.0, 36.0, vTW.y + lkN2 * 7.0) * (1.0 - smoothstep(0.5, 0.78, lkSlope));
          lkC = mix(lkC, vec3(0.93, 0.95, 0.98) * (0.88 + lkN3 * 0.14), lkCap4);
          lkC *= 1.0 - 0.16 * smoothstep(0.05, 0.4, vTW.y) * smoothstep(0.55, 0.82, lkN3) * (1.0 - lkRock);
        }
        diffuseColor.rgb = lkC;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 lkFN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          normal = normalize(mix(normal, lkFN, lkRock * 0.7)); }`);
  };
  m.customProgramCacheKey = () => 'lk-terrain';
  return m;
}

// ---------------------------------------------------------------- экранное затенение (вставляется в проход DOF)
export const AO_GLSL = `
uniform mat4 uProjInv; uniform vec2 uTexel; uniform float aoK, aoR;
vec3 lkViewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float lkAO(vec2 uv, float projScale){
  if (aoK <= 0.0) return 1.0;
  float d0 = texture2D(tDepth, uv).x; if (d0 >= 0.99999) return 1.0;
  vec3 P = lkViewPos(uv);
  vec3 Px = lkViewPos(uv + vec2(uTexel.x, 0.0)), Py = lkViewPos(uv + vec2(0.0, uTexel.y));
  vec3 N = normalize(cross(Px - P, Py - P));
  float rad = aoR * projScale / max(-P.z, 0.5);
  rad = min(rad, 0.08);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float a = (fi + ign) * 2.39996;
    float r = (fi + 0.5 + ign * 0.5) / 12.0;
    vec2 o = vec2(cos(a), sin(a)) * r * rad;
    vec3 S = lkViewPos(uv + o * vec2(uTexel.y / uTexel.x, 1.0));
    vec3 v = S - P; float vv = dot(v, v);
    occ += max(0.0, dot(N, v) / sqrt(vv + 1e-4) - 0.08) * max(0.0, 1.0 - vv / (aoR * aoR * 4.0));
  }
  float fade = 1.0 - smoothstep(260.0, 520.0, -P.z);
  return 1.0 - clamp(occ / 12.0 * aoK, 0.0, 0.75) * fade;
}
`;
