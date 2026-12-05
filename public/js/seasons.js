// =====================================================================
//  Сезонные биомы: карта поделена на четыре зоны — лето, осень, зима, весна.
//  Только внешний вид (цвет травы, листвы, снег, лёд, снегопад) — на игру не влияют.
//  Зоны — чистая функция от сида мира: рельеф, ресурсы и постройки не меняются.
//  Веса сезонов запекаются в текстуру 256×256, её читают шейдеры ландшафта,
//  деревьев, кустов, камней, травы, воды и построек.
// =====================================================================
import * as THREE from 'three';
import { WORLD_SIZE } from '../shared/data.js';
import { mulberry32 } from '../shared/terrain.js';

export const SEASON_NAMES = ['Лето', 'Осень', 'Зима', 'Весна'];
const N = 256;
const data = new Uint8Array(N * N * 4);
for (let i = 0; i < N * N; i++) data[i * 4] = 255;            // пока мир не загружен — всюду лето
export const seasonTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
seasonTex.magFilter = seasonTex.minFilter = THREE.LinearFilter;
seasonTex.wrapS = seasonTex.wrapT = THREE.ClampToEdgeWrapping;
seasonTex.needsUpdate = true;
export const seasonUniforms = { uSeasonTex: { value: seasonTex }, uSeasonWS: { value: WORLD_SIZE }, uSeasonOn: { value: 1.0 } };

// веса (лето, осень, зима, весна) — сектора вокруг центра карты с извилистыми границами
let P = null;
function params(seed) {
  const r = mulberry32((seed ^ 0x5ea50a5) >>> 0);
  return { off: r() * Math.PI * 2, a1: r() * 6.28, a2: r() * 6.28, a3: r() * 6.28, a4: r() * 6.28 };
}
export function seasonWeightsRaw(p, x, z, out = [0, 0, 0, 0]) {
  const c = WORLD_SIZE / 2, dx = x - c, dz = z - c, r = Math.hypot(dx, dz);
  let th = Math.atan2(dz, dx);
  th += 0.42 * Math.sin(r / 150 + p.a1) + 0.22 * Math.sin(x / 210 + p.a2) * Math.cos(z / 180 + p.a3) + 0.1 * Math.sin((x + z) / 70 + p.a4);
  const band = Math.min(0.55, 34 / Math.max(r, 1));
  let s = 0;
  for (let k = 0; k < 4; k++) {
    let d = Math.abs(th - (p.off + k * Math.PI / 2)) % (Math.PI * 2); if (d > Math.PI) d = Math.PI * 2 - d;
    const t = Math.max(0, Math.min(1, (Math.PI / 4 + band - d) / (2 * band)));
    out[k] = t * t * (3 - 2 * t); s += out[k];
  }
  for (let k = 0; k < 4; k++) out[k] /= s || 1;
  return out;
}
export function initSeasons(seed) {
  P = params(seed >>> 0);
  const w = [0, 0, 0, 0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    seasonWeightsRaw(P, (i + 0.5) / N * WORLD_SIZE, (j + 0.5) / N * WORLD_SIZE, w);
    const o = (j * N + i) * 4;
    data[o] = Math.round(w[0] * 255); data[o + 1] = Math.round(w[1] * 255); data[o + 2] = Math.round(w[2] * 255); data[o + 3] = Math.round(w[3] * 255);
  }
  seasonTex.needsUpdate = true;
}
// веса в точке (для снегопада, мини-карты, подсказок)
export function seasonAt(x, z, out = [1, 0, 0, 0]) {
  if (!P) { out[0] = 1; out[1] = out[2] = out[3] = 0; return out; }
  return seasonWeightsRaw(P, x, z, out);
}
export function seasonName(x, z) { const w = seasonAt(x, z); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k; return SEASON_NAMES[b]; }

// ---------------------------------------------------------------- GLSL
export const SEASON_GLSL = `
uniform sampler2D uSeasonTex; uniform float uSeasonWS;
vec4 seasonW(vec2 xz){
  if (xz.x < 2.0 || xz.y < 2.0 || xz.x > uSeasonWS - 2.0 || xz.y > uSeasonWS - 2.0) return vec4(1.0, 0.0, 0.0, 0.0);
  return texture2D(uSeasonTex, xz / uSeasonWS);
}
float snHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 snUpN(vec3 w){ vec3 n = normalize(cross(dFdx(w), dFdy(w))); if (dot(n, cameraPosition - w) < 0.0) n = -n; return n; }
`;

// Сезонная перекраска материала (вызывать ПОСЛЕ enhance — использует его vLkW).
// kind: 'foliage' — деревья и кусты, 'rock' — камни, 'build' — постройки (снег на крышах)
export function seasonize(mat, kind) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uSeasonTex = seasonUniforms.uSeasonTex; sh.uniforms.uSeasonWS = seasonUniforms.uSeasonWS; sh.uniforms.uSeasonOn = seasonUniforms.uSeasonOn;
    sh.vertexShader = 'varying vec2 vSnI;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vSnI = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
      #else
        vSnI = modelMatrix[3].xz;
      #endif`);
    let code = '';
    if (kind === 'foliage') code = `
      { vec4 sw = seasonW(vLkW.xz);
        if (sw.x < 0.995) {
          vec3 c = diffuseColor.rgb;
          float leaf = smoothstep(0.0, 0.035, c.g - max(c.r, c.b));
          float ih = snHash(floor(vSnI * 4.0) + 0.37);
          float k = clamp(c.g / 0.22, 0.35, 1.6);
          float sp = lkNoise(vLkW * 2.7 + ih * 13.0);
          // осень: оранжевая, жёлтая, багровая листва; часть деревьев ещё зелёные
          vec3 au = ih < 0.34 ? vec3(0.86, 0.26, 0.025) : ih < 0.62 ? vec3(0.88, 0.58, 0.04) : ih < 0.82 ? vec3(0.55, 0.07, 0.025) : c * vec3(1.25, 0.95, 0.45);
          au = mix(au, au * vec3(1.15, 0.8, 0.6), smoothstep(0.45, 0.7, sp)) * k;
          // зима: хвоя тёмная, лиственные голые (серо-бурые ветви), сверху — снег
          vec3 wi = ih < 0.3 ? mix(c * vec3(0.5, 0.62, 0.62), vec3(0.72, 0.78, 0.84), 0.45) : c * vec3(0.48, 0.68, 0.68);
          wi = mix(c, wi, leaf);
          vec3 up = snUpN(vLkW);
          float snow = smoothstep(0.4, 0.68, up.y + (sp - 0.5) * 0.35) * 0.95;
          wi = mix(wi, vec3(0.86, 0.91, 0.98), snow);
          // весна: свежая светлая зелень, у части деревьев — розовое и белое цветение
          vec3 spc = vec3(0.16, 0.52, 0.06) * k;
          if (ih < 0.3) spc = mix(spc, ih < 0.15 ? vec3(0.95, 0.5, 0.66) : vec3(0.98, 0.72, 0.82), smoothstep(0.35, 0.55, sp));
          vec3 auC = mix(c, au, leaf), spC = mix(c, spc, leaf);
          diffuseColor.rgb = c * sw.x + auC * sw.y + wi * sw.z + spC * sw.w;
        } }`;
    else if (kind === 'rock') code = `
      { vec4 sw = seasonW(vLkW.xz);
        if (sw.x < 0.995) {
          vec3 c = diffuseColor.rgb;
          float moss = smoothstep(0.0, 0.03, c.g - max(c.r, c.b));
          vec3 up = snUpN(vLkW);
          float n = lkNoise(vLkW * 3.3);
          vec3 au = mix(c, c * vec3(1.5, 0.95, 0.4), moss);
          vec3 wi = mix(c * vec3(0.9, 0.93, 1.0), vec3(0.85, 0.9, 0.97), smoothstep(0.35, 0.7, up.y) * (0.7 + 0.3 * n));
          vec3 spc = mix(c, c * vec3(0.85, 1.25, 0.7), moss);
          diffuseColor.rgb = c * sw.x + au * sw.y + wi * sw.z + spc * sw.w;
        } }`;
    else if (kind === 'build') code = `
      { float sw = seasonW(vLkW.xz).z;
        if (sw > 0.005) {
          vec3 up = snUpN(vLkW);
          float n = lkNoise(vLkW * 2.1);
          float snow = smoothstep(0.55, 0.85, up.y) * smoothstep(0.25, 0.45, vLkY + n * 0.2) * (0.8 + 0.2 * n);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.97), snow * sw * 0.5);
        } }`;
    sh.fragmentShader = 'varying vec2 vSnI;\nuniform float uSeasonOn;\n' + SEASON_GLSL + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (uSeasonOn > 0.5) {\n' + code + '\n}');
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '|sn-' + kind;
  mat.needsUpdate = true;
  return mat;
}
