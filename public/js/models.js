// =====================================================================
//  Процедурные low-poly модели: деревья, руды, юниты, постройки, шахты,
//  мосты, транспорт, предметы. Статические части запекаются в одну
//  геометрию с вершинными цветами (минимум draw calls).
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE, MAT_COLOR, ITEMS, BUILDINGS, CARRIAGES, BASE_RADIUS } from '../shared/data.js';

// «Версия 2» оформления: пышнее кроны деревьев (treeGeometries); оригинал не тронут.
const SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();
// «Версия 3»: модели с нуля (деревья, скалы, шахты, Сердце) — uiSkin=v3; оригинал не тронут.
const SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();
// «Версия 4» (uiSkin=v4): реализм — наследует модели v3, добавляет одежду юнитов и глубже отделку.
const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();
// «Версия 5 — шедевр»: абсолютно новые модели (ивент-оформление не тронуты)
const SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();
import { MINE_LEN, MINE_HALF_W, MINE_MOUND_R, BRIDGE_HALF_W, mulberry32 } from '../shared/terrain.js';
import { MOUND, moundFront } from '../shared/mine.js';
import { enhance } from './look.js';
import { seasonize } from './seasons.js';

export function markShared(x) {
  if (!x) return x;
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) markShared(x[i]); return x; }
  if (x.userData) { x.userData.shared = true; return x; }
  if (typeof x === 'object') { for (const k in x) if (x[k] && x[k].userData) x[k].userData.shared = true; }
  return x;
}
export function disposeObject3D(root) {
  if (!root || !root.traverse) return;
  const seen = new Set();
  const free = (x) => {
    if (!x || seen.has(x) || (x.userData && x.userData.shared)) return;
    seen.add(x);
    if (typeof x.dispose === 'function') x.dispose();
  };
  root.traverse((o) => {
    if (o.geometry) free(o.geometry);
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach(free);
      else free(o.material);
    }
  });
}

export const vcMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: SKIN4 ? 0.13 : SKIN3 ? 0.11 : 0.07 }));
// постройки: контактная тень у земли + микродетали
export const bldMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN4 ? 0.46 : SKIN3 ? 0.44 : 0.34, aoH: 1.8, detail: SKIN4 ? 0.13 : SKIN3 ? 0.12 : 0.08, scale: 1.3 }));
export const rockMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN4 ? 0.42 : SKIN3 ? 0.4 : 0.32, aoH: 0.8, detail: SKIN4 ? 0.17 : SKIN3 ? 0.16 : 0.12, scale: 2.2 }));
// Ветер для деревьев и кустов: крона качается тем сильнее, чем выше точка (тень качается вместе с ней)
export const windUniforms = { uTime: { value: 0 } };
const WIND_GLSL = `
  #ifdef USE_INSTANCING
  {
    vec3 ip = instanceMatrix[3].xyz;
    float hgt = max(0.0, position.y - WIND_START);
    float ph = ip.x * 0.13 + ip.z * 0.11;
    float w = sin(uTime * 1.25 + ph) * 0.7 + sin(uTime * 2.3 + ph * 1.9) * 0.3;
    float amp = hgt * hgt * WIND_AMP;
    transformed.x += w * amp;
    transformed.z += w * amp * 0.55;
  }
  #endif`;
function windify(mat, start, amp, key) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n#define WIND_START ' + start.toFixed(2) + '\n#define WIND_AMP ' + amp.toFixed(4) + '\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + WIND_GLSL);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
export const treeMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 1.4, 0.006, 'wind-tree'), { ao: SKIN4 ? 0.52 : SKIN3 ? 0.5 : 0.42, aoH: 2.2, detail: SKIN4 ? 0.14 : SKIN3 ? 0.13 : 0.1, scale: 2.4, rim: SKIN4 ? 0.5 : SKIN3 ? 0.46 : 0.3 }));
export const treeDepthMat = markShared(windify(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 1.4, 0.006, 'wind-tree-depth'));
export const bushMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.2, 0.05, 'wind-bush'), { ao: SKIN4 ? 0.48 : SKIN3 ? 0.46 : 0.38, aoH: 0.7, detail: SKIN4 ? 0.13 : SKIN3 ? 0.13 : 0.1, scale: 3.0, rim: SKIN4 ? 0.48 : SKIN3 ? 0.44 : 0.3 }));
export const bushDepthMat = markShared(windify(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 0.2, 0.05, 'wind-bush-depth'));
// сезонные биомы: листва, камни и крыши построек перекрашиваются по зоне карты (только вид)
export const moundMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: 0.07 }));
seasonize(moundMat, 'rock');
seasonize(treeMat, 'foliage'); seasonize(bushMat, 'foliage'); seasonize(rockMat, 'rock'); seasonize(bldMat, 'build');

// «Запечённое» затенение по высоте: низ кроны и ствол темнее, верх светлее (объём без доп. затрат)
function bakeShade(geo, y0, y1, lo = 0.68, hi = 1.12) {
  const p = geo.attributes.position, c = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0)));
    const f = lo + (hi - lo) * t * t * (3 - 2 * t);
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  c.needsUpdate = true;
  return geo;
}
// Мох/трава на верхних гранях камней и тёмная «грязь» у основания
function bakeMoss(geo, moss = 0x6f9440, amount = 0.5) {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color;
  const m = new THREE.Color(moss);
  for (let i = 0; i < p.count; i++) {
    const ny = n.getY(i), y = p.getY(i);
    let r = c.getX(i), g = c.getY(i), b = c.getZ(i);
    const k = Math.max(0, Math.min(1, (ny - 0.72) / 0.2)) * amount;
    r += (m.r - r) * k; g += (m.g - g) * k; b += (m.b - b) * k;
    const base = 0.72 + 0.28 * Math.max(0, Math.min(1, y / 0.6));
    c.setXYZ(i, r * base, g * base, b * base);
  }
  c.needsUpdate = true;
  return geo;
}
const lampMat = markShared(new THREE.MeshBasicMaterial({ vertexColors: true }));
const matCache = new Map();
export function mat(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : '');
  let m = matCache.get(key);
  if (!m) { m = markShared(enhance(new THREE.MeshLambertMaterial(Object.assign({ color, flatShading: true }, extra || {})))); matCache.set(key, m); }
  return m;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// ---------------------------------------------------------------- построитель геометрии
// Параллелепипед со скошенными рёбрами (фаска ловит свет — модели выглядят «дороже»)
const _chamferCache = new Map();
function chamferBox(w, h, d, r) {
  const key = w.toFixed(3) + ',' + h.toFixed(3) + ',' + d.toFixed(3) + ',' + r.toFixed(3);
  let g = _chamferCache.get(key); if (g) return g;
  const X = w / 2, Y = h / 2, Z = d / 2, a = X - r, b = Y - r, c = Z - r;
  const pts = [];
  const tri = (p, q, s) => {
    // наружу от центра
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = s[0] - p[0], vy = s[1] - p[1], vz = s[2] - p[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = p[0] + q[0] + s[0], cy = p[1] + q[1] + s[1], cz = p[2] + q[2] + s[2];
    if (nx * cx + ny * cy + nz * cz < 0) pts.push(...p, ...s, ...q); else pts.push(...p, ...q, ...s);
  };
  const quad = (p, q, s, t) => { tri(p, q, s); tri(p, s, t); };
  for (const sg of [1, -1]) {
    quad([sg * X, -b, -c], [sg * X, b, -c], [sg * X, b, c], [sg * X, -b, c]);
    quad([-a, sg * Y, -c], [a, sg * Y, -c], [a, sg * Y, c], [-a, sg * Y, c]);
    quad([-a, -b, sg * Z], [a, -b, sg * Z], [a, b, sg * Z], [-a, b, sg * Z]);
  }
  for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
    quad([s1 * X, s2 * b, -c], [s1 * a, s2 * Y, -c], [s1 * a, s2 * Y, c], [s1 * X, s2 * b, c]);   // X–Y
    quad([s1 * X, -b, s2 * c], [s1 * a, -b, s2 * Z], [s1 * a, b, s2 * Z], [s1 * X, b, s2 * c]);   // X–Z
    quad([-a, s1 * Y, s2 * c], [-a, s1 * b, s2 * Z], [a, s1 * b, s2 * Z], [a, s1 * Y, s2 * c]);   // Y–Z
  }
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) tri([sx * X, sy * b, sz * c], [sx * a, sy * Y, sz * c], [sx * a, sy * b, sz * Z]);
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  _chamferCache.set(key, g);
  return g;
}
export class GB {
  constructor(seed = 1) { this.parts = []; this.rand = mulberry32(seed); }
  add(g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, jitter = 0) {
    let geo = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
    if (jitter > 0) {
      // согласованное смещение вершин (одинаковые позиции -> одинаковый сдвиг)
      const p = geo.attributes.position, map = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
        let o = map.get(key);
        if (!o) { o = [(this.rand() - 0.5) * jitter, (this.rand() - 0.5) * jitter, (this.rand() - 0.5) * jitter]; map.set(key, o); }
        p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
      }
    }
    _e.set(rx, ry, rz); _q.setFromEuler(_e); _v.set(x, y, z); _s.set(sx, sy, sz);
    _m4.compose(_v, _q, _s);
    geo.applyMatrix4(_m4);
    geo.computeVertexNormals();
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    _c.set(color);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(geo);
    return this;
  }
  box(w, h, d, color, x, y, z, rx, ry, rz, j) {
    const m = Math.min(w, h, d), r = Math.min(0.09, m * 0.16);
    const geo = r >= 0.012 && !j ? chamferBox(w, h, d, r) : new THREE.BoxGeometry(w, h, d);
    return this.add(geo, color, x, y, z, rx, ry, rz, 1, 1, 1, j || 0);
  }
  cyl(rt, rb, h, seg, color, x, y, z, rx, ry, rz, j) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, rx, ry, rz, 1, 1, 1, j || 0); }
  cone(r, h, seg, color, x, y, z, rx, ry, rz, j) { return this.add(new THREE.ConeGeometry(r, h, seg), color, x, y, z, rx, ry, rz, 1, 1, 1, j || 0); }
  ico(r, color, x, y, z, sx = 1, sy = 1, sz = 1, j = 0, det = 0) { return this.add(new THREE.IcosahedronGeometry(r, det), color, x, y, z, 0, 0, 0, sx, sy, sz, j); }
  dodec(r, color, x, y, z, sx = 1, sy = 1, sz = 1, j = 0, ry = 0) { return this.add(new THREE.DodecahedronGeometry(r, 0), color, x, y, z, 0, ry, 0, sx, sy, sz, j); }
  oct(r, color, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { return this.add(new THREE.OctahedronGeometry(r, 0), color, x, y, z, rx, ry, rz, sx, sy, sz); }
  build() { const g = mergeGeometries(this.parts, false); this.parts.forEach(p => p.dispose()); this.parts = []; g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
  mesh(material) { const m = new THREE.Mesh(this.build(), material || bldMat); m.castShadow = true; m.receiveShadow = true; return m; }
}
const pick = (arr, r) => arr[Math.floor(r() * arr.length) % arr.length];

// ---------------------------------------------------------------- деревья и ресурсы (для инстансинга)
// кристалл: шестигранная призма с острой вершиной (наклонена на rx/rz)
const _ce = new THREE.Euler(), _cv = new THREE.Vector3();
function crystal(g, body, tip, x, y, z, len, rad, rx = 0, rz = 0, ry = 0) {
  _ce.set(rx, ry, rz);
  g.add(new THREE.CylinderGeometry(rad, rad * 0.86, len, 6), body, x, y, z, rx, ry, rz);
  _cv.set(0, len / 2 + rad * 0.55, 0).applyEuler(_ce);
  g.add(new THREE.ConeGeometry(rad, rad * 1.1, 6), tip, x + _cv.x, y + _cv.y, z + _cv.z, rx, ry, rz);
}
// крона из скруглённых «облаков» листвы
function crown(g, colors, blobs) { for (let i = 0; i < blobs.length; i++) { const [r, x, y, z, sx, sy, sz, j] = blobs[i]; g.ico(r, colors[i % colors.length], x, y, z, sx, sy, sz, j, 1); } }
export function treeGeometries() {
  const P = PALETTE, out = {};
  const oakC = [0x5aa53c, 0x6db847, 0x4c9634, 0x78c04f];
  // Дуб: корни, изогнутые ветви, пышная крона из 7 «облаков»
  let g = new GB(11);
  g.cyl(0.24, 0.4, 2.5, 8, P.trunk, 0, 1.25, 0, 0, 0, 0, 0.06);
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; g.cone(0.22, 0.9, 5, shade(P.trunk, 0.9), Math.cos(a) * 0.32, 0.22, Math.sin(a) * 0.32, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1); }
  g.cyl(0.09, 0.15, 1.3, 6, P.trunk, 0.45, 2.3, 0.1, 0.2, 0, -0.85);
  g.cyl(0.08, 0.13, 1.1, 6, P.trunk, -0.4, 2.45, -0.2, -0.3, 0, 0.8);
  const oakClouds = [[1.45, 0, 3.75, 0, 1.05, 0.85, 1.05, 0.22], [1.05, 1.0, 3.25, 0.35, 1, 0.9, 1, 0.18], [1.0, -0.9, 3.35, -0.4, 1, 0.9, 1, 0.18],
    [0.95, 0.2, 4.55, -0.25, 1, 0.9, 1, 0.16], [0.85, -0.35, 3.1, 0.95, 1, 0.85, 1, 0.14], [0.8, 0.55, 3.0, -0.95, 1, 0.85, 1, 0.14], [0.6, -0.2, 5.15, 0.2, 1, 0.9, 1, 0.1]];
  if (SKIN2) oakClouds.push([0.85, 0.75, 4.35, 0.55, 1, 0.85, 1, 0.12], [0.85, -0.75, 4.3, -0.5, 1, 0.85, 1, 0.12], [0.6, 0.1, 5.7, -0.35, 1, 0.9, 1, 0.1]);
  crown(g, oakC, oakClouds);
  const oakH = g.build();
  g = new GB(12); g.cyl(0.22, 0.32, 2.4, 6, P.trunk, 0, 1.2, 0); g.ico(1.75, oakC[0], 0, 3.7, 0, 1.1, 0.9, 1.1, 0.15, 1);
  out[0] = { high: markShared(bakeShade(oakH, 0, 5.6, 0.6, 1.16)), low: markShared(bakeShade(g.build(), 0, 5.6, 0.6, 1.16)) };
  // Сосна: 5 ярусов с «рваными» краями, тёмный низ
  const pc = [0x2c7446, 0x37854f, 0x2a6b40, 0x3d8f56];
  g = new GB(21);
  g.cyl(0.15, 0.27, 2.0, 7, P.trunk, 0, 1.0, 0);
  // «Версия 2»: 7 ярусов вместо 5 — крона гуще, шаг ступеней ровный
  const tiers = SKIN2
    ? [[1.85, 1.9, 1.95], [1.62, 1.75, 2.55], [1.4, 1.7, 3.2], [1.18, 1.6, 3.85], [0.98, 1.5, 4.5], [0.78, 1.35, 5.1], [0.58, 1.2, 5.65]]
    : [[1.85, 1.9, 1.95], [1.55, 1.8, 2.95], [1.25, 1.65, 3.9], [0.92, 1.45, 4.8], [0.58, 1.2, 5.6]];
  tiers.forEach(([r, h, y], i) => { g.cone(r, h, 9, pc[i % 4], 0, y, 0, 0, i * 0.37, 0, 0.16); g.cone(r * 0.82, h * 0.55, 9, shade(pc[i % 4], 0.78), 0, y - h * 0.32, 0, 0, i * 0.37 + 0.2, 0, 0.08); });
  g.cone(0.22, 0.7, 6, pc[3], 0, 6.45, 0);
  const pineH = g.build();
  g = new GB(22); g.cyl(0.18, 0.24, 1.8, 5, P.trunk, 0, 0.9, 0); g.cone(1.7, 5.4, 7, pc[0], 0, 3.9, 0);
  out[1] = { high: markShared(bakeShade(pineH, 0.4, 6.8, 0.56, 1.16)), low: markShared(bakeShade(g.build(), 0.4, 6.8, 0.56, 1.16)) };
  // Берёза: белый ствол с чёрными «чечевичками», лёгкая вытянутая крона
  const bc = [0x9fcf4c, 0xb7da5e, 0x8cc146];
  g = new GB(31);
  g.cyl(0.11, 0.18, 3.8, 7, P.birchTrunk, 0, 1.9, 0);
  for (let i = 0; i < 9; i++) g.box(0.09, 0.045, 0.16, 0x34332f, 0.12 * (i % 2 ? 1 : -1), 0.35 + i * 0.4, 0.04 * (i % 3 - 1), 0, i * 1.3, 0);
  g.cyl(0.05, 0.08, 1.1, 5, P.birchTrunk, 0.3, 3.2, 0, 0, 0, -0.7);
  const birchClouds = [[1.0, 0, 4.3, 0, 0.9, 1.45, 0.9, 0.18], [0.72, 0.55, 3.55, 0.25, 1, 1.25, 1, 0.14], [0.62, -0.45, 3.7, -0.2, 1, 1.25, 1, 0.12], [0.55, -0.1, 5.15, 0.15, 1, 1.2, 1, 0.1], [0.5, 0.3, 4.5, -0.55, 1, 1.2, 1, 0.1]];
  if (SKIN2) birchClouds.push([0.5, -0.4, 4.9, 0.35, 1, 1.2, 1, 0.1], [0.45, 0.35, 5.5, -0.2, 1, 1.15, 1, 0.08]);
  crown(g, bc, birchClouds);
  const birchH = g.build();
  g = new GB(32); g.cyl(0.12, 0.16, 3.6, 5, P.birchTrunk, 0, 1.8, 0); g.ico(1.1, bc[0], 0, 4.3, 0, 0.9, 1.6, 0.9, 0.1, 1);
  out[2] = { high: markShared(bakeShade(birchH, 0.5, 5.8, 0.72, 1.12)), low: markShared(bakeShade(g.build(), 0.5, 5.8, 0.72, 1.12)) };
  // Древний исполин: мощные корни, раскидистая многоярусная крона
  const ac = [0x3b8638, 0x47963d, 0x34783a, 0x529f45];
  g = new GB(41);
  g.cyl(0.55, 0.95, 4.8, 9, P.ancientTrunk, 0, 2.4, 0, 0, 0, 0, 0.14);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.cone(0.42, 2.0, 5, shade(P.ancientTrunk, 0.9), Math.cos(a) * 0.95, 0.42, Math.sin(a) * 0.95, Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15); }
  g.cyl(0.18, 0.32, 2.4, 6, P.ancientTrunk, 1.0, 4.5, 0, 0, 0, -0.85);
  g.cyl(0.18, 0.32, 2.2, 6, P.ancientTrunk, -0.9, 4.6, 0.3, 0.2, 0, 0.85);
  g.cyl(0.15, 0.26, 2.0, 6, P.ancientTrunk, 0.1, 4.7, -1.0, -0.8, 0, 0);
  const ancClouds = [[2.5, 0, 7.2, 0, 1.15, 0.72, 1.15, 0.3], [1.9, 2.0, 6.2, 0.6, 1, 0.78, 1, 0.24], [1.8, -1.9, 6.4, -0.7, 1, 0.78, 1, 0.24], [1.6, 0.3, 8.5, -0.5, 1, 0.8, 1, 0.2],
    [1.5, -0.4, 6.1, 1.8, 1, 0.78, 1, 0.2], [1.4, 0.6, 6.0, -1.9, 1, 0.78, 1, 0.2], [1.1, 1.3, 7.9, 1.0, 1, 0.8, 1, 0.15], [1.0, -1.2, 8.0, 0.9, 1, 0.8, 1, 0.15]];
  if (SKIN2) ancClouds.push([1.2, 0.9, 9.3, 0.4, 1, 0.8, 1, 0.14], [1.2, -1.0, 9.2, -0.45, 1, 0.8, 1, 0.14]);
  crown(g, ac, ancClouds);
  const ancH = g.build();
  g = new GB(42); g.cyl(0.55, 0.8, 4.6, 6, P.ancientTrunk, 0, 2.3, 0); g.ico(3.1, ac[0], 0, 7, 0, 1.2, 0.8, 1.2, 0.2, 1);
  out[3] = { high: markShared(bakeShade(ancH, 0, 9.8, 0.55, 1.14)), low: markShared(bakeShade(g.build(), 0, 9.8, 0.55, 1.14)) };
  if (SKIN3 || SKIN4) return treeGeometriesV3();
  if (SKIN5) return treeGeometriesV5();
  return out;
}

// ---- «Версия 3»: деревья с нуля — кручёные стволы с контрфорсами, кроны-этажерки,
// стройные шпали, двойные стволы берёз; тот же формат {high, low} и те же индексы ----
function treeGeometriesV3() {
  const P = PALETTE, out = {};
  // Дуб-великан: ствол в 3 сегмента с изломом, 6 контрфорсов, 2 ветви, крона из 4 ярусов-«этажей»
  const oakC = [0x53a838, 0x67b944, 0x469530, 0x74c14a, 0x5fb03e];
  let g = new GB(1011);
  g.cyl(0.30, 0.52, 1.6, 8, P.trunk, 0, 0.8, 0, 0, 0, 0, 0.05);
  g.cyl(0.22, 0.34, 1.7, 8, P.trunk, 0.10, 2.3, 0, 0, 0, 0.10, 0.05);
  g.cyl(0.13, 0.26, 1.6, 7, P.trunk, -0.06, 3.8, 0.05, 0, 0, -0.08, 0.05);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3; g.cone(0.20, 1.05, 5, shade(P.trunk, 0.86), Math.cos(a) * 0.42, 0.28, Math.sin(a) * 0.42, Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15); }
  g.cyl(0.08, 0.14, 1.5, 6, P.trunk, 0.55, 3.5, 0.15, 0.15, 0, -0.75);
  g.cyl(0.08, 0.13, 1.3, 6, P.trunk, -0.5, 3.7, -0.15, -0.2, 0, 0.7);
  crown(g, oakC, [
    [2.1, 0, 4.15, 0, 1.25, 0.62, 1.25, 0.2],
    [1.7, 1.15, 4.75, 0.45, 1.15, 0.6, 1.15, 0.18], [1.65, -1.1, 4.8, -0.4, 1.15, 0.6, 1.15, 0.18],
    [1.45, 0.15, 5.45, 0.85, 1.1, 0.58, 1.1, 0.16], [1.4, -0.2, 5.5, -0.85, 1.1, 0.58, 1.1, 0.16],
    [1.15, 1.5, 5.0, -0.55, 1.05, 0.6, 1.05, 0.15], [1.1, -1.55, 5.05, 0.5, 1.05, 0.6, 1.05, 0.15],
    [0.95, 0.1, 6.25, 0, 1.1, 0.75, 1.1, 0.12],
    [0.6, 0.3, 6.95, 0.25, 1, 0.8, 1, 0.1], [0.55, -0.25, 7.0, -0.3, 1, 0.8, 1, 0.1],
  ]);
  const oakH3 = g.build();
  g = new GB(1012);
  g.cyl(0.2, 0.32, 2.2, 6, P.trunk, 0, 1.1, 0);
  g.ico(1.6, oakC[0], 0, 3.6, 0, 1.1, 0.85, 1.1, 0.12, 1);
  out[0] = { high: markShared(bakeShade(oakH3, 0, 7.2, 0.55, 1.18)), low: markShared(bakeShade(g.build(), 0, 4.8, 0.6, 1.14)) };
  // Сосна-шпиль: 9 узких ярусов, высота ~9 м — «мачта» леса
  const pc3 = [0x2c7a48, 0x389354, 0x2a6e42, 0x409c58, 0x34854e];
  g = new GB(1021);
  g.cyl(0.16, 0.30, 2.6, 7, P.trunk, 0, 1.3, 0);
  const pTiers = [[1.5, 1.5, 2.3], [1.32, 1.4, 3.0], [1.16, 1.35, 3.7], [1.0, 1.3, 4.4], [0.85, 1.25, 5.1], [0.7, 1.2, 5.8], [0.56, 1.15, 6.5], [0.42, 1.1, 7.2], [0.3, 1.0, 7.9]];
  pTiers.forEach(([r, h, y], i) => { g.cone(r, h, 9, pc3[i % 5], 0, y, 0, 0, i * 0.5, 0, 0.14); g.cone(r * 0.8, h * 0.5, 9, shade(pc3[i % 5], 0.76), 0, y - h * 0.34, 0, 0, i * 0.5 + 0.25, 0, 0.06); });
  g.cone(0.18, 0.8, 6, pc3[4], 0, 8.6, 0);
  const pineH3 = g.build();
  g = new GB(1022);
  g.cyl(0.14, 0.22, 2.0, 5, P.trunk, 0, 1.0, 0);
  g.cone(1.55, 6.6, 7, pc3[0], 0, 4.9, 0);
  out[1] = { high: markShared(bakeShade(pineH3, 0.5, 8.8, 0.56, 1.16)), low: markShared(bakeShade(g.build(), 0.5, 6.4, 0.6, 1.12)) };
  // Берёза-двойчатка: два белых ствола, воздушная приподнятая крона
  const bc3 = [0xa5d44e, 0xbcd960, 0x8fc744, 0x9ccf4c];
  g = new GB(1031);
  g.cyl(0.11, 0.18, 3.4, 7, P.birchTrunk, 0, 1.7, 0);
  g.cyl(0.08, 0.13, 2.6, 6, P.birchTrunk, 0.42, 2.6, 0.08, 0, 0, -0.14);
  for (let i = 0; i < 12; i++) g.box(0.09, 0.04, 0.16, 0x34332f, 0.11 * (i % 2 ? 1 : -1), 0.4 + i * 0.27, 0.05 * (i % 3 - 1), 0, i * 1.7, 0);
  g.cyl(0.05, 0.09, 1.2, 5, P.birchTrunk, 0.62, 4.1, 0.1, 0.2, 0, -0.5);
  crown(g, bc3, [
    [0.95, 0, 4.6, 0, 1.0, 0.8, 1.0, 0.2], [0.7, 0.55, 5.0, 0.3, 1, 0.85, 1, 0.15], [0.65, -0.5, 5.05, -0.3, 1, 0.85, 1, 0.15],
    [0.55, 0.6, 5.5, -0.35, 1, 0.9, 1, 0.12], [0.5, -0.45, 5.55, 0.3, 1, 0.9, 1, 0.12],
    [0.45, 0.15, 6.1, 0.1, 1, 0.95, 1, 0.1], [0.4, 0.55, 6.3, -0.2, 1, 0.95, 1, 0.1],
  ]);
  const birchH3 = g.build();
  g = new GB(1032);
  g.cyl(0.1, 0.15, 3.2, 5, P.birchTrunk, 0, 1.6, 0);
  g.ico(1.0, bc3[0], 0, 4.0, 0, 0.9, 1.0, 0.9, 0.1, 1);
  out[2] = { high: markShared(bakeShade(birchH3, 0.5, 6.2, 0.68, 1.14)), low: markShared(bakeShade(g.build(), 0.5, 5.0, 0.7, 1.1)) };
  // Древний исполин v3: мощнейший ствол с 8 контрфорсами, 4 ветви, крона в 3 яруса, ~11 м
  const ac3 = [0x3f8f38, 0x4aa040, 0x36803a, 0x55a848, 0x449242];
  g = new GB(1041);
  g.cyl(0.6, 1.1, 2.6, 9, P.ancientTrunk, 0, 1.3, 0, 0, 0, 0, 0.08);
  g.cyl(0.44, 0.72, 2.6, 9, P.ancientTrunk, 0, 3.6, 0, 0, 0, 0, 0.06);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.cone(0.3, 1.6, 5, shade(P.ancientTrunk, 0.88), Math.cos(a) * 1.0, 0.5, Math.sin(a) * 1.0, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1); }
  g.cyl(0.16, 0.3, 2.8, 6, P.ancientTrunk, 1.3, 5.0, 0, 0.1, 0, -0.9);
  g.cyl(0.16, 0.3, 2.6, 6, P.ancientTrunk, -1.25, 5.1, 0.2, -0.12, 0, 0.85);
  g.cyl(0.14, 0.26, 2.4, 6, P.ancientTrunk, 0.15, 5.2, -1.2, -0.85, 0, 0.05);
  g.cyl(0.14, 0.26, 2.3, 6, P.ancientTrunk, -0.1, 5.0, 1.25, 0.8, 0, 0.05);
  crown(g, ac3, [
    [3.0, 0, 7.4, 0, 1.2, 0.62, 1.2, 0.26],
    [2.3, 1.7, 6.6, 0.5, 1.1, 0.66, 1.1, 0.22], [2.25, -1.7, 6.7, -0.55, 1.1, 0.66, 1.1, 0.22],
    [2.0, 2.3, 7.6, -0.5, 1.1, 0.62, 1.1, 0.2], [1.95, -2.35, 7.7, 0.45, 1.1, 0.62, 1.1, 0.2],
    [1.7, 0.2, 8.6, 0.7, 1.05, 0.6, 1.05, 0.18], [1.65, -0.25, 8.7, -0.75, 1.05, 0.6, 1.05, 0.18],
    [1.3, 1.4, 9.5, 0.3, 1.0, 0.7, 1.0, 0.15], [1.25, -1.45, 9.6, -0.35, 1.0, 0.7, 1.0, 0.15],
    [0.9, 0.1, 10.4, 0, 1.05, 0.85, 1.05, 0.12],
  ]);
  const ancH3 = g.build();
  g = new GB(1042);
  g.cyl(0.5, 0.75, 4.4, 6, P.ancientTrunk, 0, 2.2, 0);
  g.ico(2.9, ac3[0], 0, 6.8, 0, 1.15, 0.75, 1.15, 0.18, 1);
  out[3] = { high: markShared(bakeShade(ancH3, 0, 10.6, 0.5, 1.16)), low: markShared(bakeShade(g.build(), 0, 9.2, 0.55, 1.12)) };
  return out;
}
// ---- «Версия 5 — шедевр»: деревья с нуля.
// Формат { high, low } и индексы прежние (0 дуб, 1 сосна, 2 берёза, 3 исполин).
// Кроны: перекошенные кристаллоидные «капели» (ico det 1), для дуба/берёзы — завязи,
// сосна — 9-гранные рожки со шпинделями, исполин — раскидистые веерные ветки.
function treeGeometriesV5() {
  const P = PALETTE, out = {};
  // дуб: перекошенный ствол, горизонтальные завязи-ветки, 7 капель кроны
  let g = new GB(511);
  g.cyl(0.27, 0.46, 2.6, 8, P.trunk, 0, 1.3, 0, 0.1, 0.15, 0, 0.05);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.5, la = a * 0.8;
    g.cyl(0.16, 0.12, 1.25, 6, shade(P.trunk, 0.92), Math.cos(la) * 0.5, 1.95, Math.sin(la) * 0.5, 0, 0, -a, Math.sin(a) * 0.4); }
  const oak5 = [0x54a238, 0x68b748, 0x469430, 0x7cc452];
  const oakB = [[1.5, 0.1, 3.7, 0.15, 1.1, 0.95, 1.1, 0.2], [1.25, 0.9, 3.3, 0.5, 1, 1, 1, 0.16], [1.15, -0.85, 3.4, -0.3, 1, 1, 1, 0.16],
    [1.0, 0.25, 4.6, -0.2, 1, 1, 1, 0.14], [0.85, -0.35, 3.15, 1.0, 1, 0.95, 1, 0.14], [0.72, 0.6, 3.0, -0.95, 1, 0.95, 1, 0.12], [0.62, -0.15, 5.2, 0.25, 1, 1, 1, 0.1]];
  for (const [r, x, y, z, sx, sy, sz, j] of oakB) g.ico(r, oak5[Math.floor((y * 3 + z) % 4)], x, y, z, sx, sy, sz, j, 1);
  const oh = g.build();
  g = new GB(512); g.cyl(0.26, 0.4, 2.4, 7, P.trunk, 0, 1.2, 0, 0.12, 0, 0, 0.04);
  g.ico(1.6, oak5[0], 0, 3.8, 0, 1.1, 1, 1.1, 0.12, 1);
  out[0] = { high: markShared(bakeShade(oh, 0, 5.7, 0.66, 1.18)), low: markShared(bakeShade(g.build(), 0, 5.7, 0.66, 1.18)) };
  // сосна: ровный ствол, 9 узких рожков с длинными шпинделями (высокий узор)
  const pn = [0x2a7044, 0x348650, 0x24663c, 0x3c9a58];
  g = new GB(513);
  g.cyl(0.17, 0.28, 2.1, 7, P.trunk, 0, 1.05, 0);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + 0.2, y = 1.2 + Math.floor(i / 3) * 1.55;
    g.cone(0.55 + (i % 2) * 0.08, 1.3, 9, pn[i % 4], Math.cos(a) * 0.82, y, Math.sin(a) * 0.82, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.09); }
  g.cone(0.24, 0.8, 6, pn[3], 0, 6.5, 0, 0, 0.3, 0, 0.1);
  const ph = g.build();
  g = new GB(514); g.cyl(0.2, 0.26, 1.9, 6, P.trunk, 0, 0.95, 0);
  g.cone(1.6, 5.6, 7, pn[0], 0, 4.0, 0, 0, 0.2, 0, 0.08);
  out[1] = { high: markShared(bakeShade(ph, 0.35, 7.0, 0.55, 1.18)), low: markShared(bakeShade(g.build(), 0.35, 7.0, 0.55, 1.18)) };
  // берёза: бледный ствол с румянцем-почвой, ромбовидная крона
  const br = [0x9ecf4a, 0xb6da58, 0x86bd42];
  g = new GB(515);
  g.cyl(0.12, 0.19, 4.0, 8, P.birchTrunk, 0, 2.0, 0, 0.05, 0, 0, 0.03);
  for (let i = 0; i < 7; i++) g.box(0.09, 0.05, 0.18, 0x3a3832, 0.12 * (i % 2 ? 1 : -1), 0.4 + i * 0.5, 0.04 * (i % 3 - 1), 0, i * 1.4, 0);
  const brB = [[1.1, 0.15, 4.5, 0, 1, 0.8, 1, 0.16], [0.85, 0.6, 3.7, 0.2, 1, 0.9, 1, 0.14], [0.78, -0.5, 3.8, -0.1, 1, 0.9, 1, 0.14], [0.7, 0.0, 5.3, 0.1, 1, 0.85, 1, 0.12], [0.66, 0.35, 4.7, -0.4, 1, 0.85, 1, 0.12], [0.6, -0.25, 4.8, 0.45, 1, 0.85, 1, 0.1]];
  for (const [r, x, y, z, sx, sy, sz, j] of brB) g.oct(r, br[Math.floor((z * 2 + x) % 3)], x, y, z, 0.5, sx, sz, j);
  const bh = g.build();
  g = new GB(516); g.cyl(0.13, 0.17, 3.7, 6, P.birchTrunk, 0, 1.85, 0, 0.06, 0, 0, 0.03);
  g.ico(1.15, br[0], 0, 4.4, 0, 0.95, 0.9, 0.95, 0.1, 1);
  out[2] = { high: markShared(bakeShade(bh, 0.4, 5.9, 0.7, 1.14)), low: markShared(bakeShade(g.build(), 0.4, 5.9, 0.7, 1.14)) };
  // исполин: трёхъярусный вееро-каркас, каждый ярус — по 6 ветвей со шпинделями
  const ac = [0x378a3c, 0x449c44, 0x2f7436, 0x56a54e];
  g = new GB(517);
  g.cyl(0.6, 1.0, 5.0, 9, P.ancientTrunk, 0, 2.5, 0, 0.08, 0.1, 0, 0.12);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.2;
    g.cone(0.45, 2.1, 6, shade(P.ancientTrunk, 0.9), Math.cos(a) * 1.0, 0.5, Math.sin(a) * 1.0, Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2, 0.12); }
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, y = 4.4 + (i % 2) * 0.4;
    g.cone(0.62, 2.6, 7, ac[i % 4], Math.cos(a) * 2.1, y, Math.sin(a) * 2.1, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 0.14); }
  g.ico(2.6, ac[0], 0, 7.4, 0, 1.25, 0.75, 1.25, 0.22, 1);
  const ahn = g.build();
  g = new GB(518); g.cyl(0.6, 0.9, 4.7, 7, P.ancientTrunk, 0, 2.35, 0);
  g.ico(3.0, ac[0], 0, 7.0, 0, 1.25, 0.75, 1.25, 0.2, 1);
  out[3] = { high: markShared(bakeShade(ahn, 0, 10.0, 0.55, 1.16)), low: markShared(bakeShade(g.build(), 0, 10.0, 0.55, 1.16)) };
  return out;
}

function rockGeometriesBase() {
  const P = PALETTE, out = {};
  const pebbles = (g, n, col, R = 1.5) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + 0.5, rr = R * (0.85 + (i % 3) * 0.15); g.dodec(0.16 + (i % 3) * 0.06, col, Math.cos(a) * rr, 0.06, Math.sin(a) * rr, 1, 0.6, 1, 0.05, i); } };
  // валун: крупная глыба из нескольких сколов + галька
  let g = new GB(51);
  g.ico(1.25, P.rock[0], 0, 0.62, 0, 1.25, 0.82, 1.05, 0.4, 1);
  g.dodec(0.85, P.rock[1], 0.95, 0.38, 0.55, 1, 0.8, 1, 0.25, 0.7);
  g.dodec(0.62, P.rock[2], -0.85, 0.3, -0.45, 1, 0.9, 1, 0.2, 0.3);
  g.dodec(0.45, shade(P.rock[0], 0.92), -0.3, 0.22, 0.95, 1, 0.8, 1, 0.12, 1.1);
  pebbles(g, 5, P.rock[1], 1.75);
  const rh = g.build();
  g = new GB(52); g.dodec(1.4, P.rock[0], 0, 0.6, 0, 1.2, 0.8, 1, 0);
  out[4] = { high: markShared(bakeMoss(rh, 0x6f9d40, 0.6)), low: markShared(bakeMoss(g.build())) };
  // железо: тёмная скала с ржаво-рыжими вкраплениями-кубиками
  g = new GB(61);
  g.ico(1.15, P.rockDark, 0, 0.6, 0, 1.15, 0.85, 1, 0.35, 1);
  g.dodec(0.72, P.rock[1], -0.85, 0.32, 0.4, 1, 0.8, 1, 0.2);
  g.dodec(0.5, P.rockDark, 0.75, 0.25, -0.65, 1, 0.8, 1, 0.15);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.box(0.26 + (i % 3) * 0.07, 0.2 + (i % 2) * 0.08, 0.22, i % 2 ? P.ironVein : 0xe0915a, Math.cos(a) * 0.98, 0.45 + (i % 3) * 0.28, Math.sin(a) * 0.85, a, i * 0.7, 0.5); }
  pebbles(g, 4, 0x8a6a52, 1.6);
  const ih = g.build();
  g = new GB(62); g.dodec(1.3, P.rockDark, 0, 0.6, 0, 1.15, 0.85, 1, 0); g.oct(0.5, P.ironVein, 0.8, 0.8, 0);
  out[5] = { high: markShared(bakeMoss(ih, 0x6f9440, 0.3)), low: markShared(bakeMoss(g.build(), 0x6f9440, 0.35)) };
  // золото: светлая скала с самородками и жилой
  g = new GB(71);
  g.ico(1.05, P.rock[2], 0, 0.55, 0, 1.15, 0.85, 1, 0.3, 1);
  g.dodec(0.6, P.rock[0], 0.8, 0.3, -0.3, 1, 0.8, 1, 0.2);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + 0.3; g.dodec(0.16 + (i % 3) * 0.07, i % 3 ? P.goldVein : 0xffe08a, Math.cos(a) * 0.9, 0.42 + (i % 4) * 0.22, Math.sin(a) * 0.78, 1.2, 0.8, 1, 0.04, a); }
  g.box(1.6, 0.09, 0.14, 0xe9b93a, 0, 0.75, 0.62, 0, 0.3, 0.35);
  pebbles(g, 4, 0xe8c25a, 1.55);
  const gh = g.build();
  g = new GB(72); g.dodec(1.2, P.rock[2], 0, 0.55, 0, 1.15, 0.85, 1, 0); g.oct(0.5, P.goldVein, 0.7, 0.8, 0);
  out[6] = { high: markShared(bakeMoss(gh, 0x6f9440, 0.3)), low: markShared(bakeMoss(g.build(), 0x6f9440, 0.35)) };
  // изумруд: тёмная скала с друзой шестигранных кристаллов
  g = new GB(101);
  g.ico(1.1, P.rockDark, 0, 0.5, 0, 1.15, 0.8, 1, 0.3, 1);
  g.dodec(0.6, P.rock[1], 0.85, 0.28, -0.35, 1, 0.8, 1, 0.2);
  crystal(g, P.emeraldVein, 0x9dffc8, 0, 1.45, 0, 1.3, 0.24, 0.1, -0.1);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.2, t = 0.55 + (i % 3) * 0.12; crystal(g, i % 2 ? P.emeraldVein : 0x22b868, 0x8dffbe, Math.cos(a) * 0.72, 0.85 + (i % 3) * 0.12, Math.sin(a) * 0.62, 0.55 + (i % 3) * 0.25, 0.13 + (i % 2) * 0.04, Math.sin(a) * t, -Math.cos(a) * t); }
  const eh = g.build();
  g = new GB(102); g.dodec(1.25, P.rockDark, 0, 0.55, 0, 1.15, 0.85, 1, 0); g.oct(0.5, P.emeraldVein, 0.5, 1.1, 0, 0, 0, 0, 0.8, 2, 0.8);
  out[10] = { high: markShared(bakeMoss(eh, 0x6f9440, 0.2)), low: markShared(bakeMoss(g.build(), 0x6f9440, 0.25)) };
  // алмаз: светлая скала с крупными голубыми кристаллами
  g = new GB(111);
  g.ico(1.1, 0x6d6c68, 0, 0.5, 0, 1.15, 0.8, 1, 0.3, 1);
  crystal(g, P.diamondVein, 0xf2fdff, 0.05, 1.6, 0, 1.5, 0.3, -0.08, 0.12);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, t = 0.5 + (i % 2) * 0.2; crystal(g, i % 2 ? P.diamondVein : 0xbff4fb, 0xffffff, Math.cos(a) * 0.7, 0.9 + (i % 3) * 0.12, Math.sin(a) * 0.6, 0.7 + (i % 3) * 0.25, 0.16 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }
  const dh = g.build();
  g = new GB(112); g.dodec(1.25, 0x6d6c68, 0, 0.55, 0, 1.15, 0.85, 1, 0); g.oct(0.6, P.diamondVein, 0, 1.5, 0, 0, 0, 0, 0.9, 1.7, 0.9);
  out[11] = { high: markShared(bakeMoss(dh, 0x6f9440, 0.12)), low: markShared(bakeMoss(g.build(), 0x6f9440, 0.15)) };
  // обсидиан (в горах): тёмная чёрно-фиолетовая порода с острыми светящимися фиолетовыми кристаллами
  g = new GB(121);
  g.ico(1.12, 0x1a1224, 0, 0.52, 0, 1.18, 0.84, 1.05, 0.28, 1);
  g.dodec(0.75, 0x28173d, 0.55, 0.44, 0.35, 1.05, 0.72, 1, 0.14);
  crystal(g, P.obsidianVein, 0xc7a0ff, 0, 1.65, 0, 1.55, 0.28, 0.08, -0.06);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3, t = 0.52 + (i % 2) * 0.18; crystal(g, i % 2 ? P.obsidianVein : 0x3b1f5e, 0xd9b8ff, Math.cos(a) * 0.72, 0.9 + (i % 3) * 0.12, Math.sin(a) * 0.62, 0.68 + (i % 3) * 0.22, 0.15 + (i % 2) * 0.04, Math.sin(a) * t, -Math.cos(a) * t); }
  const oh = g.build();
  g = new GB(122); g.dodec(1.26, 0x1f142e, 0, 0.55, 0, 1.15, 0.85, 1, 0); g.oct(0.6, P.obsidianVein, 0, 1.48, 0, 0, 0, 0, 0.85, 1.75, 0.85);
  out[12] = { high: markShared(oh), low: markShared(g.build()) };
  // куст (несколько скруглённых «облаков» листвы)
  g = new GB(81);
  g.ico(0.75, P.bush, 0, 0.58, 0, 1.2, 0.8, 1.1, 0.14, 1);
  g.ico(0.55, 0x5aa646, 0.55, 0.46, 0.3, 1, 0.82, 1, 0.1, 1);
  g.ico(0.5, 0x478f35, -0.5, 0.42, -0.25, 1, 0.82, 1, 0.1, 1);
  g.ico(0.42, 0x4f9a3c, 0.08, 0.4, -0.62, 1, 0.8, 1, 0.08, 1);
  const bh = g.build();
  // ягоды: лучами ищем реальную поверхность кроны, чтобы ни одна не висела в воздухе и не тонула в листве
  const berryPts = [];
  {
    const probe = new THREE.Mesh(bh, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    probe.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(), dir = new THREE.Vector3(), org = new THREE.Vector3();
    for (let i = 0; i < 26 && berryPts.length < 14; i++) {
      const a = i * 2.39996, yv = 0.12 + 0.7 * ((i * 0.618034) % 1);
      const hr = Math.sqrt(1 - yv * yv);
      dir.set(Math.cos(a) * hr, yv, Math.sin(a) * hr).normalize();
      org.set(0, 0.5, 0).addScaledVector(dir, 4);
      rc.set(org, dir.clone().negate());
      const hit = rc.intersectObject(probe, false)[0];
      if (!hit || hit.point.y < 0.22) continue;
      berryPts.push(hit.point.clone().addScaledVector(dir, 0.015));
    }
  }
  g = new GB(82); g.ico(0.85, P.bush, 0, 0.5, 0, 1.2, 0.75, 1.1, 0);
  out[7] = { high: markShared(bakeShade(bh, 0, 1.2, 0.7, 1.12)), low: markShared(bakeShade(g.build(), 0, 1.2, 0.7, 1.12)) };
  // ягоды (отдельный слой, скрываются при сборе)
  g = new GB(83);
  for (let i = 0; i < berryPts.length; i++) { const p = berryPts[i]; g.oct(0.085 + (i % 3) * 0.012, i % 4 ? P.berry : 0xd8283e, p.x, p.y, p.z, i, i * 0.7, 0); }
  out.berries = { high: markShared(g.build()) };
  // саженец
  g = new GB(91);
  g.cyl(0.04, 0.06, 0.7, 5, P.trunk, 0, 0.35, 0);
  g.ico(0.22, P.oak[1], 0.12, 0.7, 0, 1.4, 0.6, 0.8);
  g.ico(0.2, P.oak[0], -0.12, 0.82, 0.05, 1.4, 0.6, 0.8);
  g.cyl(0.35, 0.4, 0.08, 7, PALETTE.dirt, 0, 0.03, 0);
  out[9] = { high: markShared(g.build()) };
  return out;
}

// ---- «Версия 3»: скалы и рудные узлы с нуля; индексы и {high, low} сохранены ----
function rockGeometriesV3() {
  const base = rockGeometriesBase(), P = PALETTE;
  // валун-кластер: 5 гранёных глыб + пласт породы
  let g = new GB(2051);
  g.ico(1.35, P.rock[0], 0, 0.75, 0, 1.3, 0.9, 1.15, 0.35, 1);
  g.dodec(0.95, P.rock[1], 1.05, 0.5, 0.6, 1.05, 0.85, 1, 0.2, 0.6);
  g.dodec(0.8, P.rock[2], -0.95, 0.45, -0.5, 1.1, 0.9, 1.05, 0.18, 1.2);
  g.dodec(0.62, shade(P.rock[0], 0.9), -0.35, 0.32, 1.1, 1, 0.8, 1, 0.12, 0.3);
  g.dodec(0.5, shade(P.rock[1], 0.94), 0.55, 0.28, -1.05, 1, 0.85, 1, 0.1, 0.9);
  g.box(2.6, 0.14, 0.5, shade(P.rock[2], 0.97), 0.3, 1.15, 0.35, 0, 0.5, 0.18);
  base[4] = { high: markShared(bakeMoss(g.build(), 0x6f9d40, 0.5)), low: base[4].low };
  // железо: тёмный кряж с ржавыми пластинами
  g = new GB(2053);
  g.ico(1.3, P.rockDark, 0, 0.72, 0, 1.2, 0.92, 1.05, 0.32, 1);
  g.dodec(0.85, shade(P.rockDark, 0.9), -0.9, 0.4, 0.45, 1, 0.85, 1, 0.16, 0.5);
  g.dodec(0.7, P.rock[1], 0.85, 0.32, -0.6, 1, 0.85, 1, 0.14, 0.8);
  for (let i = 0; i < 11; i++) { const a = i / 11 * Math.PI * 2; g.box(0.3 + (i % 3) * 0.08, 0.24 + (i % 2) * 0.1, 0.26, i % 2 ? P.ironVein : 0xe0915a, Math.cos(a) * 1.05, 0.5 + (i % 3) * 0.3, Math.sin(a) * 0.92, a, i * 0.7, 0.5); }
  g.box(0.9, 0.16, 0.5, shade(P.rockDark, 1.12), -0.15, 1.5, 0.15, 0.2, 0.4, 0.1);
  base[5] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.28)), low: base[5].low };
  // золото: светлая скала-«крепость» с самородками и тремя жилами
  g = new GB(2055);
  g.ico(1.25, P.rock[2], 0, 0.68, 0, 1.2, 0.9, 1.1, 0.3, 1);
  g.dodec(0.75, P.rock[0], 0.9, 0.4, -0.35, 1, 0.85, 1, 0.16, 0.4);
  g.dodec(0.6, shade(P.rock[2], 0.92), -0.8, 0.35, 0.55, 1, 0.8, 1, 0.14, 1.1);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.3; g.dodec(0.17 + (i % 3) * 0.07, i % 3 ? P.goldVein : 0xffe08a, Math.cos(a) * 0.95, 0.45 + (i % 4) * 0.24, Math.sin(a) * 0.85, 1.2, 0.8, 1, 0.04, a); }
  g.box(1.9, 0.09, 0.15, 0xe9b93a, 0.1, 0.9, 0.7, 0, 0.3, 0.35);
  g.box(1.6, 0.09, 0.15, 0xd8a52e, -0.55, 0.62, -0.62, 0, -0.8, 0.3);
  base[6] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.28)), low: base[6].low };
  // изумруд: тёмная порода + большая друза из 7 кристаллов
  g = new GB(2057);
  g.ico(1.25, P.rockDark, 0, 0.6, 0, 1.2, 0.85, 1.1, 0.3, 1);
  g.dodec(0.7, P.rock[1], 0.9, 0.35, -0.4, 1, 0.85, 1, 0.16, 0.6);
  crystal(g, P.emeraldVein, 0x9dffc8, 0, 1.7, 0, 1.6, 0.28, 0.06, -0.08);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.2, t = 0.55 + (i % 3) * 0.12; crystal(g, i % 2 ? P.emeraldVein : 0x22b868, 0x8dffbe, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.7, 0.65 + (i % 3) * 0.3, 0.15 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }
  base[10] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.2)), low: base[10].low };
  // алмаз: бледная порода + 7 голубых кристаллов с белыми остриями
  g = new GB(2059);
  g.ico(1.2, 0x6d6c68, 0, 0.58, 0, 1.2, 0.85, 1.1, 0.3, 1);
  crystal(g, P.diamondVein, 0xf2fdff, 0.05, 1.85, 0, 1.7, 0.32, -0.06, 0.1);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, t = 0.5 + (i % 2) * 0.2; crystal(g, i % 2 ? P.diamondVein : 0xbff4fb, 0xffffff, Math.cos(a) * 0.78, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.68, 0.8 + (i % 3) * 0.3, 0.18 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }
  base[11] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.12)), low: base[11].low };
  // обсидиан: чёрный монолит-«клык» + фиолетовые светящиеся кристаллы
  g = new GB(2061);
  g.ico(1.2, 0x1a1224, 0, 0.6, 0, 1.25, 0.9, 1.1, 0.26, 1);
  g.dodec(0.85, 0x28173d, 0.6, 0.5, 0.4, 1.05, 0.75, 1, 0.12, 0.5);
  g.box(0.85, 2.6, 0.85, 0x201532, -0.3, 1.6, -0.1, 0.12, 0.5, 0.2);
  crystal(g, P.obsidianVein, 0xc7a0ff, 0.35, 3.0, 0.1, 1.2, 0.24, 0.14, -0.1);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3, t = 0.52 + (i % 2) * 0.18; crystal(g, i % 2 ? P.obsidianVein : 0x3b1f5e, 0xd9b8ff, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.7, 0.75 + (i % 3) * 0.26, 0.16 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }
  base[12] = { high: markShared(g.build()), low: base[12].low };
  return base;
}
// ---- «Версия 5 — шедевр»: скалы с нуля. Индексация прежняя (4 валун, 5 железо, 6 золото,
// 7 куст, 8 саженец, 9/10/11/12 рудные узлы). out.berries сохраняется — сбор ягод не ломается.
function rockGeometriesV5() {
  const base = rockGeometriesBase(), P = PALETTE;
  const u = (col, r, x, y, z, sx, sy, sz, j) => { const g = new GB(1); g.dodec(r, col, x, y, z, sx, sy, sz, j); return g.build(); };
  // 4 валун: кристалл-ядро + сплетение глыб с поддержками
  let g = new GB(601);
  g.oct(1.05, P.rock[0], 0, 0.75, 0, 0.9, 0.7, 0.9, 0.12, 1);
  g.dodec(0.78, P.rock[1], 0.95, 0.5, 0.6, 1.1, 0.75, 1, 0.16, 0.5);
  g.dodec(0.66, P.rock[2], -0.85, 0.4, -0.5, 1.05, 0.8, 1, 0.14, 0.7);
  g.dodec(0.5, shade(P.rock[0], 0.9), -0.3, 0.25, 1.0, 1, 0.75, 1, 0.1, 0.9);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.3; g.dodec(0.22 + (i % 2) * 0.06, shade(P.rock[1], 0.95), Math.cos(a) * 1.6, 0.08, Math.sin(a) * 1.6, 1, 0.7, 1, 0.05, i); }
  base[4] = { high: markShared(bakeMoss(g.build(), 0x70a040, 0.55)), low: base[4].low };
  // 5 железо: обсидиан-ядро + ржавые жилки
  g = new GB(602);
  g.oct(1.1, P.rockDark, 0, 0.65, 0, 0.85, 0.75, 0.85, 0.14, 1);
  g.dodec(0.8, P.rock[1], -0.8, 0.4, 0.45, 1.1, 0.75, 1, 0.12, 0.4);
  g.dodec(0.6, P.rockDark, 0.75, 0.3, -0.6, 1, 0.75, 1, 0.1, 0.6);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.box(0.3, 0.22, 0.26, i % 2 ? P.ironVein : 0xe29a60, Math.cos(a) * 1.0, 0.5 + (i % 3) * 0.3, Math.sin(a) * 0.9, a, i * 0.6, 0.5); }
  base[5] = { high: markShared(g.build()), low: base[5].low };
  // 6 золото: тело с «золотой жилой» и зёрнами
  g = new GB(603);
  g.dodec(1.2, P.rock[0], 0, 0.7, 0, 1.15, 0.8, 1.05, 0.15, 1);
  g.oct(0.62, P.rock[2], 0.9, 0.45, -0.5, 1.1, 0.75, 1, 0.12, 0.5);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.cyl(0.08, 0.1, 0.4 + (i % 2) * 0.15, 6, P.goldVein, Math.cos(a) * 0.9, 0.35 + (i % 3) * 0.35, Math.sin(a) * 0.85, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 0.05); }
  base[6] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.25)), low: base[6].low };
  // 7 куст: переползанная куча с плавными шариками
  g = new GB(604);
  g.dodec(0.95, shade(P.oak[0], 0.95), 0, 0.5, 0, 1.1, 0.7, 1.1, 0.1, 0.4);
  g.oct(0.7, P.oak[1], 0.65, 0.42, 0.35, 1, 0.8, 1, 0.08, 0.7);
  g.oct(0.62, shade(P.oak[0], 0.88), -0.6, 0.4, -0.3, 1, 0.8, 1, 0.08, 0.9);
  g.oct(0.45, P.oak[1], 0.1, 0.35, -0.8, 1, 0.75, 1, 0.06, 1.1);
  const bushH = g.build();
  g = new GB(605); g.dodec(1.0, shade(P.oak[0], 0.95), 0, 0.5, 0, 1.1, 0.7, 1.1, 0, 0);
  base[7] = { high: markShared(bakeShade(bushH, 0, 1.25, 0.72, 1.14)), low: markShared(bakeShade(g.build(), 0, 1.25, 0.72, 1.14)) };
  // 8 саженец: бледный колодец с порослью
  g = new GB(606);
  g.cyl(0.06, 0.09, 0.8, 6, P.trunk, 0, 0.4, 0);
  g.oct(0.26, P.oak[1], 0.12, 0.78, 0, 0.4, 1.3, 0.4, 0);
  g.oct(0.22, P.oak[0], -0.14, 0.9, 0.06, 0.4, 1.3, 0.4, 0);
  g.cyl(0.4, 0.45, 0.1, 7, PALETTE.dirt, 0, 0.03, 0);
  base[8] = { high: markShared(g.build()) };
  // 9 изумруд: жёлоб руды со сверкающими призмами
  g = new GB(607);
  g.dodec(1.3, shade(P.rock[0], 0.9), 0, 0.6, 0, 1.2, 0.85, 1.1, 0.14, 1);
  crystal(g, P.emeraldVein, 0x9fffd2, 0, 1.5, 0, 1.35, 0.26, 0.1, -0.1);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.15; g.cyl(0.13, 0.17, 0.5 + (i % 3) * 0.12, 6, i % 2 ? P.emeraldVein : 0x24b868, Math.cos(a) * 0.85, 0.9 + (i % 3) * 0.14, Math.sin(a) * 0.75, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8, 0.04); }
  base[9] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.15)), low: base[9].low };
  // 10 алмаз: геодезия с гранеными шипами
  g = new GB(608);
  g.oct(1.0, P.rock[0], 0, 0.8, 0, 0.95, 0.8, 0.95, 0.12, 1);
  crystal(g, P.diamondVein, 0xf4fdff, 0.05, 1.7, 0, 1.55, 0.3, -0.08, 0.12);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, t = 0.5 + (i % 2) * 0.22; g.cone(0.16 + (i % 3) * 0.04, 0.6 + (i % 3) * 0.22, 6, i % 2 ? P.diamondVein : 0xbff4fb, Math.cos(a) * 0.75, 1.0 + t * 0.5, Math.sin(a) * 0.65, Math.sin(a) * t, 0, -Math.cos(a) * t, 0.04); }
  base[10] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.12)), low: base[10].low };
  // 11 обсидиан: вулканическая стена с подсвечивающими шипами
  g = new GB(609);
  g.box(2.4, 2.2, 1.6, 0x241b2e, 0, 1.1, 0);
  g.box(2.2, 0.5, 1.4, 0x352845, 0, 0.4, 0.05, 0, 0.2, 0);
  crystal(g, P.obsidianVein, 0xc9a4ff, 0, 1.7, 0, 1.5, 0.26, 0.08, -0.06);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.cone(0.2, 0.85, 6, i % 2 ? P.obsidianVein : 0x3b1f5e, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.15, Math.sin(a) * 0.7, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.05); }
  base[11] = { high: markShared(g.build()), low: base[11].low };
  // 12 рудный узел: плит-стела с рубиновым ядром и гранеными кристаллами
  g = new GB(610);
  g.box(2.5, 3.0, 1.7, shade(P.rock[0], 0.9), 0, 1.5, 0);
  g.box(2.3, 0.4, 1.5, shade(P.rock[1], 0.94), 0, 0.35, 0.05, 0, 0.15, 0);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.2; g.cone(0.18 + (i % 2) * 0.05, 0.8 + (i % 3) * 0.22, 6, i % 2 ? P.goldVein : P.ironVein, Math.cos(a) * 0.9, 1.2 + (i % 3) * 0.2, Math.sin(a) * 0.8, Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6, 0.05); }
  g.oct(0.34, 0xff3b5c, 0, 2.5, 0, 0.3, 1.4, 0.3, 0.08);
  base[12] = { high: markShared(g.build()), low: base[12].low };
  return base;
}

export function rockGeometries() { return SKIN5 ? rockGeometriesV5() : (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }

// ---------------------------------------------------------------- шахта
export function createMineModel(m, oreType, world) {
  const P = PALETTE;
  const g = new GB(Math.floor(m.x * 13 + m.z * 7));
  const r = g.rand;
  const L = MINE_LEN, HW = MINE_HALF_W, H = 3.2;
  const inner = 0x5f5850, inner2 = 0x6d655b;
  // туннель: пол, стены, потолок, торец — замкнутая коробка без дыр
  const FY = 0.07;                                          // пол чуть выше рельефа (рельеф под шахтой ровно на h0)
  g.box(HW * 2 + 1.2, 0.5, L + 1.4, 0x4a443d, 0, FY - 0.25, L / 2 - 0.7);
  g.box(HW * 2 - 0.2, 0.04, L - 0.4, 0x544c43, 0, FY + 0.005, L / 2 - 0.1);
  g.box(0.6, H + 0.8, L, inner, -HW - 0.3, H / 2, L / 2);
  g.box(0.6, H + 0.8, L, inner2, HW + 0.3, H / 2, L / 2);
  g.box(HW * 2 + 1.2, 0.6, L, inner, 0, H + 0.3, L / 2);
  g.box(HW * 2 + 1.2, H + 0.8, 0.6, inner2, 0, H / 2, L + 0.3);
  // неровности стен (внутри туннеля, не перекрывают проход)
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, z = 1.5 + (i / 10) * (L - 2.5);
    g.dodec(0.35 + r() * 0.2, inner2, side * (HW - 0.05), 0.6 + r() * 2, z, 0.6, 1, 1, 0.1);
  }
  // крепь
  for (let z = 1.2; z < L - 0.5; z += 2.4) {
    g.box(0.24, H - 0.1, 0.24, P.mineWood, -HW + 0.25, (H - 0.1) / 2, z);
    g.box(0.24, H - 0.1, 0.24, P.mineWood, HW - 0.25, (H - 0.1) / 2, z);
    g.box(HW * 2, 0.26, 0.28, 0x7a5430, 0, H - 0.15, z);
  }
  // рельсы и шпалы
  for (let z = -0.5; z < L - 0.4; z += 0.8) g.box(1.3, 0.08, 0.22, 0x6b4a2a, 0, FY + 0.06, z);
  g.box(0.08, 0.1, L - 0.2 + 0.8, 0x8a8f96, -0.45, FY + 0.15, L / 2 - 0.5);
  g.box(0.08, 0.1, L - 0.2 + 0.8, 0x8a8f96, 0.45, FY + 0.15, L / 2 - 0.5);
  // руда на стенах и в забое
  const oreCol = oreType === 'gold' ? P.goldVein : oreType === 'iron' ? P.ironVein : oreType === 'emerald' ? P.emeraldVein : oreType === 'diamond' ? P.diamondVein : oreType === 'obsidian' ? P.obsidianVein : 0xb9b7ae;
  const oreCol2 = oreType === 'gold' ? 0xffe08a : oreType === 'iron' ? 0xd88a4a : oreType === 'emerald' ? 0x8dffbe : oreType === 'diamond' ? 0xeafcff : oreType === 'obsidian' ? 0xc59eff : 0xa4a29a;
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1, z = 5 + r() * (L - 5.6);
    g.oct(0.18 + r() * 0.16, i % 3 ? oreCol : oreCol2, side * (HW - 0.12), 0.5 + r() * 2.3, z, r() * 3, r() * 3, 0, 0.7, 1.3, 0.7);
  }
  for (let i = 0; i < 9; i++) g.oct(0.22 + r() * 0.2, i % 2 ? oreCol : oreCol2, (r() - 0.5) * 2.6, 0.4 + r() * 2.4, L - 0.15, r() * 3, r() * 3, 0, 0.8, 1.2, 0.8);
  // фонари (эмиссия)
  // вагонетка
  g.box(1.0, 0.55, 1.3, 0x5c636b, 0, FY + 0.6, 2.4);
  g.box(0.9, 0.12, 1.2, oreCol, 0, FY + 0.9, 2.4);
  for (const sx of [-0.45, 0.45]) for (const sz of [1.95, 2.85]) g.cyl(0.16, 0.16, 0.08, 8, 0x3d3a35, sx, FY + 0.27, sz, 0, 0, Math.PI / 2);
  if (!(SKIN3 || SKIN4)) {
    // портал (классика)
    g.box(0.5, H + 1.0, 0.5, 0x7a5430, -HW - 0.1, (H + 1.0) / 2, 0.1);
    g.box(0.5, H + 1.0, 0.5, 0x7a5430, HW + 0.1, (H + 1.0) / 2, 0.1);
    g.box(HW * 2 + 1.6, 0.55, 0.6, 0x6b4a2a, 0, H + 0.6, 0.1);
    g.box(1.6, 0.6, 0.12, 0xc9a66b, 0, H + 1.25, -0.1);
    g.oct(0.2, oreCol, 0, H + 1.25, -0.2, 0, 0, 0, 1, 1, 0.4);
  } else if (SKIN5) {
    // «Версия 5»: монументальная арка — обрамление из тёмного камня, перекладина, руда-подсветка
    g.cyl(0.3, 0.42, H + 2.2, 8, 0x4a3a33, -HW - 0.18, (H + 2.2) / 2, 0.1, 0, 0, 0.04);
    g.cyl(0.3, 0.42, H + 2.2, 8, 0x4a3a33, HW + 0.18, (H + 2.2) / 2, 0.1, 0, 0, 0.04);
    g.box(HW * 2 + 2.4, 0.42, 0.5, 0x4a3a33, 0, H + 2.0, 0.1);
    g.box(HW * 2 + 2.5, 0.16, 2.1, 0x3a2d26, 0, H + 2.3, 0.45);
    g.box(HW * 2 + 2.5, 0.16, 2.1, 0x5c463b, 0, H + 2.58, 0.35, 0.62, 0, 0);
    g.box(2.3, 0.6, 0.16, oreCol, 0, H + 1.7, -0.35);
    g.oct(0.26, oreCol2, 0, H + 1.7, -0.5, 0, 0, 0, 1, 1, 0.4);
    g.oct(0.16, oreCol, 0.28, H + 1.84, -0.46, 0, 0.5, 0, 1, 1, 0.3);
    g.box(0.16, H, 0.05, 0x5a4636, -HW - 0.16, H / 2 + 0.2, 0.16);
    g.box(0.16, H, 0.05, 0x5a4636, HW + 0.16, H / 2 + 0.2, 0.16);
  } else if (SKIN3 || SKIN4) {
    // «Версия 3/4»: арочный оголовок с двускатной крышей, вывеской руды и фонарями
    g.cyl(0.26, 0.36, H + 1.7, 7, 0x6e4a2c, -HW - 0.15, (H + 1.7) / 2, 0.1);
    g.cyl(0.26, 0.36, H + 1.7, 7, 0x6e4a2c, HW + 0.15, (H + 1.7) / 2, 0.1);
    g.box(HW * 2 + 2.0, 0.3, 0.34, 0x7a5430, 0, H + 1.4, 0.1);
    g.box(HW * 2 + 2.1, 0.14, 1.9, 0x8a6136, 0, H + 1.72, 0.45);
    g.box(HW * 2 + 2.1, 0.14, 1.9, 0x5e3f26, 0, H + 1.98, 0.35, 0.62, 0, 0);
    g.box(1.9, 0.5, 0.12, 0xc9a66b, 0, H + 1.55, -0.3);
    g.oct(0.24, oreCol, 0, H + 1.55, -0.42, 0, 0, 0, 1, 1, 0.4);
    g.oct(0.14, oreCol2, 0.24, H + 1.68, -0.38, 0, 0.5, 0, 1, 1, 0.3);
    for (const sx of [-HW - 0.55, HW + 0.55]) {
      g.box(0.22, 0.5, 0.22, 0x4d443c, sx, 0.65, 0.3);
      g.box(0.3, 0.24, 0.3, 0xffe9b0, sx, 1.0, 0.3);
    }
  }
  // камни-«ступени» по бокам портала (стоят на земле, не перекрывают проход)
  for (const sd of [-1, 1]) {
    g.dodec(1.05 + r() * 0.25, pick(P.rock, r), sd * (HW + 1.45), 0.35, -0.55, 1.1, 0.8, 1.0, 0.12, r() * 3);
    g.dodec(0.6 + r() * 0.2, pick(P.rock, r), sd * (HW + 2.6), 0.2, -1.4, 1, 0.75, 1, 0.1, r() * 3);
  }
  if (SKIN5) {
    // «Версия 5»: террикон-друза — уступы руды и граненые кристаллы входа
    g.dodec(1.55, shade(P.rock[1], 0.88), -(HW + 3.7), 0.45, 1.9 + r(), 1.3, 0.75, 1.1, 0.12, r() * 3);
    g.dodec(1.15, shade(P.rock[0], 0.9), HW + 3.9, 0.36, 2.3 + r(), 1.15, 0.7, 1.05, 0.1, r() * 3);
    g.dodec(0.85, shade(P.rock[2], 0.94), -(HW + 2.8), 0.28, -2.1, 1.15, 0.65, 1, 0.08, r() * 3);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + r();
      crystal(g, oreCol, oreCol2, Math.cos(a) * (HW + 1.0), 0.55 + (i % 3) * 0.28, 1.4 + Math.sin(a) * 0.5, 0.55 + (i % 2) * 0.3, 0.14 + (i % 2) * 0.04, Math.sin(a) * 0.45, -Math.cos(a) * 0.45);
    }
  } else if (SKIN3 || SKIN4) {
    // «Версия 3/4»: террикончики отвалов и друза руды, подсвечивающая вход
    g.dodec(1.5 + r() * 0.3, shade(P.rock[1], 0.9), -(HW + 3.6), 0.42, 1.8 + r(), 1.25, 0.75, 1.1, 0.12, r() * 3);
    g.dodec(1.1 + r() * 0.25, shade(P.rock[0], 0.92), HW + 3.8, 0.34, 2.2 + r(), 1.15, 0.7, 1.05, 0.1, r() * 3);
    g.dodec(0.8, shade(P.rock[2], 0.95), -(HW + 2.7), 0.26, -2.0, 1.1, 0.65, 1, 0.08, r() * 3);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + r();
      crystal(g, oreCol, oreCol2, Math.cos(a) * (HW + 0.9), 0.5 + (i % 3) * 0.25, 1.35 + Math.sin(a) * 0.5, 0.5 + (i % 2) * 0.3, 0.12 + (i % 2) * 0.04, Math.sin(a) * 0.4, -Math.cos(a) * 0.4);
    }
  }
  if (m.custom) {
    // основание для неровного рельефа и пандус
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; const rr = 3; const cx = Math.sin(a) * 7.5, cz = L / 2 + Math.cos(a) * 7.5; if (cz < 1 && Math.abs(cx) < 4) continue; g.dodec(rr, pick(P.rock, r), cx, -1.8, cz, 1.2, 1, 1.2, 0.4); }
    // пандус ровно по полу (как у сервера): от земли перед входом до пола туннеля
    let RL = 4.2, D = 0.9;
    if (world && world.mineRamp) { RL = world.mineRamp(m); D = Math.max(0.15, m.h0 - world.height(m.x - m.dx * RL, m.z - m.dz * RL)); }
    g.box(HW * 2, 0.25, Math.hypot(RL, D) + 0.3, 0x8a6136, 0, -D / 2 - 0.06, -RL / 2, -Math.atan2(D, RL), 0, 0);
  }
  const mesh = g.mesh();
  const grp = new THREE.Group();
  grp.add(mesh);
  // фонари: одна запечённая сетка без освещения
  const lg = new GB(3);
  for (let z = 3.6; z < L - 1; z += 4.8) for (const s of [-1, 1]) { lg.box(0.18, 0.26, 0.18, 0xffd27a, s * (HW - 0.45), 2.3, z); lg.box(0.24, 0.05, 0.24, 0x3a3328, s * (HW - 0.45), 2.45, z); }
  const lamps = new THREE.Mesh(lg.build(), lampMat);
  grp.add(lamps);
  grp.add(mineMound(m, r));
  grp.position.set(m.x, m.h0, m.z);
  grp.rotation.y = Math.atan2(m.dx, m.dz);
  return grp;
}

// Холм шахты: цельная low-poly «горка» (карта высот в локальных осях: x — поперёк, z — вглубь),
// с отвесной скальной стеной вокруг портала, проёмом под вход и травой на пологой вершине.
function mineMound(m, r) {
  const P = PALETTE, L = MINE_LEN, HW = MINE_HALF_W, H = 3.2;
  const cz = MOUND.CZ, RX = MOUND.RX, RZ = MOUND.RZ, HM = MOUND.HM;   // общая форма с сервером (коллизии)
  const lin = (a, b, n) => { const o = []; for (let i = 0; i <= n; i++) o.push(a + (b - a) * i / n); return o; };
  const OX = HW + 0.3;                                     // половина проёма входа
  const XE = RX + 1.6;
  const xs = [...lin(-XE, -OX, 13), ...lin(-OX, OX, 4).slice(1, -1), ...lin(OX, XE, 13)];
  const zs = [...lin(-3, 0.3, 5), ...lin(0.3, cz + RZ * 1.12, 26).slice(1)];
  const seed = (m.x * 0.37 + m.z * 0.61);
  const nz = (x, z) => Math.sin(x * 1.31 + seed) * Math.cos(z * 1.07 - seed * 0.7) * 0.5 + Math.sin(x * 0.53 - z * 0.71 + seed * 2.1) * 0.5;
  const front = moundFront;                              // линия скального фасада (изгибается назад по бокам)
  const hAt = (x, z) => {
    const ex = x / RX, ez = (z - cz) / RZ, d = Math.sqrt(ex * ex + ez * ez);
    let h = d < 1 ? HM * Math.pow(1 - d * d, 0.7) : -3 * Math.min(1, (d - 1) / 0.12);
    h += nz(x, z) * 0.55 * Math.max(0, Math.min(1, h / 3));
    const zf = front(x);
    if (z < zf) { const t = Math.max(0, Math.min(1, (z - (zf - 1.7)) / 1.7)); h = -2.6 + (h + 2.6) * t * t * (3 - 2 * t); }
    // над входом — пологая ниша: склон поднимается от балки портала назад и в стороны, без отвесной «плиты»
    if (z > -2) h = Math.min(h, H + 1.25 + Math.max(0, z - 0.3) * 1.15 + Math.max(0, Math.abs(x) - OX) * 1.25);
    if (Math.abs(x) < HW + 0.9 && z > 0.25 && z < L + 0.9) h = Math.max(h, H + 1.05 + nz(x, z) * 0.15);
    return h;
  };
  const NX = xs.length, NZ = zs.length, Hs = new Float32Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) Hs[j * NX + i] = hAt(xs[i], zs[j]);
  const pos = [], col = [];
  const cGrass = P.grassDark.map(h => new THREE.Color(h)), cRock = P.rock.map(h => new THREE.Color(h));
  const cDark = new THREE.Color(P.rockDark), cDirt = new THREE.Color(P.dirt), cc = new THREE.Color();
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vn = new THREE.Vector3();
  const tri = (a, b, c) => {
    va.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); vb.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    vn.crossVectors(va, vb).normalize();
    if (vn.y < 0) return;                                  // только лицевые к небу/фасаду грани
    const cy = (a[1] + b[1] + c[1]) / 3, k = Math.abs(Math.floor((a[0] * 7.3 + a[2] * 3.1) * 13)) % 3;
    if (vn.y > 0.8 && cy > 1.2) cc.copy(cGrass[k]).lerp(cRock[k], 0.08);
    else if (vn.y > 0.62 && cy > 1.0) cc.copy(cRock[k]).lerp(cGrass[k], 0.45);
    else cc.copy(cRock[k]).lerp(cDark, vn.y < 0.3 ? 0.35 : 0.1);
    if (cy < 0.5) cc.lerp(cDirt, 0.35);
    for (const v of [a, b, c]) { pos.push(v[0], v[1], v[2]); col.push(cc.r, cc.g, cc.b); }
  };
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    if (Math.abs(mx) < OX && mz < 0.3) continue;            // проём входа
    const h00 = Hs[j * NX + i], h10 = Hs[j * NX + i + 1], h01 = Hs[(j + 1) * NX + i], h11 = Hs[(j + 1) * NX + i + 1];
    if (h00 < -2.4 && h10 < -2.4 && h01 < -2.4 && h11 < -2.4) continue;
    const A = [x0, h00, z0], B = [x1, h10, z0], C = [x0, h01, z1], D = [x1, h11, z1];
    tri(A, C, B); tri(B, C, D);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, moundMat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  // скальная перемычка над порталом (закрывает щель между балкой и склоном)
  const hw = new GB(77);
  hw.box(OX * 2 + 0.4, 0.95, 0.9, P.rock[0], 0, H + 1.0, 0.6);
  hw.dodec(0.62, P.rock[1], -OX + 0.1, H + 1.45, 0.75, 1.4, 0.6, 1, 0.08);
  hw.dodec(0.58, P.rock[2], OX - 0.1, H + 1.4, 0.8, 1.4, 0.6, 1, 0.08);
  const grp = new THREE.Group();
  grp.add(mesh, hw.mesh());
  return grp;
}

// ---------------------------------------------------------------- мост
// горная лестница: деревянные ступени на каменной подсыпке по склону, верёвочные перила
function createMtnLadderModel(b) {
  const g = new GB(Math.floor(b.ax * 3 + b.bz));
  const N = b.samples.length - 1, rot = Math.atan2(b.dx, b.dz), HW = (b.hw || 2) - 0.5;
  const yAt = (t) => { const f = t * N, i = Math.min(N - 1, Math.floor(f)), u = f - i; return b.samples[i] * (1 - u) + b.samples[i + 1] * u; };
  const at = (t, lat, dy = 0) => [b.ax + b.dx * b.len * t - b.dz * lat, yAt(t) + dy, b.az + b.dz * b.len * t + b.dx * lat];
  const step = 0.7, count = Math.max(2, Math.floor(b.len / step));
  for (let k = 0; k < count; k++) {
    const t0 = k / count, t1 = (k + 1) / count;
    const y0 = yAt(t0), y1 = yAt(t1), top = Math.max(y0, y1);
    const [x, , z] = at((t0 + t1) / 2, 0);
    const h = top - Math.min(y0, y1) + 0.6;
    // подсыпка (камень) и ступень (доска)
    g.box(HW * 2 + 0.3, h, b.len / count + 0.02, 0x7d7a73, x, top - h / 2 + 0.05, z, 0, rot, 0);
    g.box(HW * 2 + 0.1, 0.12, b.len / count * 0.9, k % 2 ? 0xa57a4b : 0x93683d, x, top + 0.1, z, 0, rot, 0);
  }
  const posts = Math.max(2, Math.round(b.len / 2.4));
  for (const side of [-1, 1]) {
    const lat = side * (HW + 0.2);
    for (let k = 0; k <= posts; k++) { const [x, y, z] = at(k / posts, lat, 0.1); g.box(0.16, 1.1, 0.16, 0x6b4a2a, x, y + 0.55, z, 0, rot, 0); }
    for (let k = 0; k < posts; k++) {
      const a = at(k / posts, lat, 1.0), c = at((k + 1) / posts, lat, 1.0);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const geo = new THREE.BoxGeometry(0.07, 0.07, len + 0.05);
      geo.rotateX(-Math.atan2(c[1] - a[1], Math.hypot(c[0] - a[0], c[2] - a[2]))); geo.rotateY(rot);
      g.add(geo, 0xc9b27a, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
    }
  }
  return g.mesh();
}
export function createBridgeModel(b) {
  if (b.lad) return createMtnLadderModel(b);
  const g = new GB(Math.floor(b.ax * 3 + b.bz));
  const r = g.rand;
  const N = b.samples.length - 1;
  const rot = Math.atan2(b.dx, b.dz);
  const HW = BRIDGE_HALF_W;
  const at = (t, lat, dy = 0) => {
    const px = b.ax + b.dx * b.len * t - b.dz * lat, pz = b.az + b.dz * b.len * t + b.dx * lat;
    const f = t * N, i = Math.min(N - 1, Math.floor(f)), u = f - i;
    return [px, b.samples[i] * (1 - u) + b.samples[i + 1] * u + dy, pz];
  };
  // настил: доски поперёк
  const plankStep = 0.55;
  const count = Math.floor(b.len / plankStep);
  for (let k = 0; k <= count; k++) {
    const t = Math.min(1, k / count);
    const [x, y, z] = at(t, 0, 0.12);
    const t2 = Math.min(1, t + 0.02), t1 = Math.max(0, t - 0.02);
    const pitch = Math.atan2(at(t2, 0)[1] - at(t1, 0)[1], b.len * (t2 - t1));
    g.add(new THREE.BoxGeometry(HW * 2 + 0.2, 0.2, plankStep * 0.92), k % 2 ? 0xa57a4b : 0x9a6f42, 0, 0, 0);
    const geo = g.parts.pop();
    geo.rotateX(-pitch);
    geo.rotateY(rot);
    geo.translate(x, y, z);
    g.parts.push(geo);
  }
  // продольные балки
  for (const lat of [-HW + 0.3, 0, HW - 0.3]) {
    for (let k = 0; k < N; k++) {
      const a = at(k / N, lat, -0.08), c = at((k + 1) / N, lat, -0.08);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const geo = new THREE.BoxGeometry(0.25, 0.25, len + 0.05);
      const pitch = Math.atan2(c[1] - a[1], Math.hypot(c[0] - a[0], c[2] - a[2]));
      geo.rotateX(-pitch); geo.rotateY(rot);
      g.add(geo, 0x6b4a2a, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
    }
  }
  // ограждения: столбы и поручни
  const posts = Math.max(2, Math.round(b.len / 2.2));
  for (const side of [-1, 1]) {
    const lat = side * (HW + 0.05);
    for (let k = 0; k <= posts; k++) {
      const [x, y, z] = at(k / posts, lat, 0.22);
      g.box(0.22, 1.2, 0.22, 0x7a5430, x, y + 0.6, z, 0, rot, 0);
    }
    for (let k = 0; k < posts; k++) {
      const a = at(k / posts, lat, 1.1), c = at((k + 1) / posts, lat, 1.1);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const geo = new THREE.BoxGeometry(0.14, 0.14, len + 0.1);
      const pitch = Math.atan2(c[1] - a[1], Math.hypot(c[0] - a[0], c[2] - a[2]));
      geo.rotateX(-pitch); geo.rotateY(rot);
      g.add(geo, 0x8a6136, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
    }
  }
  // опоры в воду
  const piles = Math.max(1, Math.round(b.len / 5));
  for (let k = 1; k < piles; k++) {
    for (const side of [-1, 1]) {
      const [x, y, z] = at(k / piles, side * (HW - 0.4), 0);
      const h = y + 5;
      g.cyl(0.24, 0.3, h, 6, 0x5e4127, x, y - h / 2, z);
    }
    const [x, y, z] = at(k / piles, 0, -0.25);
    g.box(HW * 2 + 0.4, 0.3, 0.35, 0x5e4127, x, y, z, 0, rot, 0);
  }
  return g.mesh();
}

// ---------------------------------------------------------------- инструменты (сетка: хват в 0, рукоять по +Y)
export function toolMesh(id) {
  const it = ITEMS[id];
  if (!it) return null;
  const g = new GB(5);
  const c = MAT_COLOR[it.mat] || 0xa0703c;
  const handle = 0x7a5232, dark = 0x4a3220;
  if (it.kind === 'pickaxe') {
    g.cyl(0.035, 0.04, 1.05, 6, handle, 0, 0.35, 0);
    g.box(0.1, 0.12, 0.12, dark, 0, 0.82, 0);
    g.box(0.07, 0.09, 0.42, c, 0, 0.84, 0.22, -0.28, 0, 0);
    g.box(0.07, 0.09, 0.42, c, 0, 0.84, -0.22, 0.28, 0, 0);
    g.cone(0.045, 0.14, 4, c, 0, 0.74, 0.47, Math.PI / 2 + 0.6, 0, 0);
    g.cone(0.045, 0.14, 4, c, 0, 0.74, -0.47, -Math.PI / 2 - 0.6, 0, 0);
  } else if (it.kind === 'axe') {
    g.cyl(0.035, 0.042, 1.0, 6, handle, 0, 0.32, 0);
    g.box(0.09, 0.14, 0.12, dark, 0, 0.78, 0);
    g.box(0.05, 0.2, 0.22, c, 0, 0.79, 0.15);
    g.box(0.04, 0.34, 0.1, c, 0, 0.79, 0.29);
    g.box(0.06, 0.1, 0.1, c, 0, 0.79, -0.1);
  } else if (it.kind === 'sword') {
    g.cyl(0.035, 0.035, 0.22, 6, dark, 0, 0, 0);
    g.oct(0.06, c, 0, -0.14, 0);
    g.box(0.06, 0.05, 0.34, it.mat === 'gold' ? 0xb8860b : it.mat === 'obsidian' ? 0x3b1f5e : it.mat === 'akuragney' ? 0x8a0f2e : 0x6b6b6b, 0, 0.13, 0);
    g.box(0.025, 0.78, 0.09, c, 0, 0.55, 0);
    g.cone(0.065, 0.16, 4, it.mat === 'akuragney' ? 0xff7090 : c, 0, 1.02, 0, 0, Math.PI / 4, 0);
  } else if (it.kind === 'bow') {
    // дуга лука: хват в 0, плечи по ±Y, изгиб к стрелку (-Z)
    const segs = 8;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs - 0.5) * 1.9, a1 = ((i + 1) / segs - 0.5) * 1.9;
      const R = 0.7 + (it.tier || 1) * 0.08;
      const y0 = Math.sin(a0) * R, z0 = (Math.cos(a0) - 1) * R * 0.55, y1 = Math.sin(a1) * R, z1 = (Math.cos(a1) - 1) * R * 0.55;
      const len = Math.hypot(y1 - y0, z1 - z0);
      const geo = new THREE.BoxGeometry(0.05, len + 0.02, 0.06);
      geo.rotateX(Math.atan2(z1 - z0, y1 - y0) * -1);
      g.add(geo, i === 3 || i === 4 ? dark : (it.mat === 'gold' ? 0xc8952a : it.mat === 'iron' ? 0x8a6136 : 0xa0703c), 0, (y0 + y1) / 2, (z0 + z1) / 2);
    }
    const R = 0.7 + (it.tier || 1) * 0.08;
    const ty = Math.sin(0.95) * R, tz = (Math.cos(0.95) - 1) * R * 0.55;
    g.box(0.012, ty * 2, 0.012, 0xeee8d5, 0, 0, tz);
    if (it.mat !== 'wood') { g.box(0.07, 0.08, 0.08, c, 0, ty * 0.6, tz * 0.4); g.box(0.07, 0.08, 0.08, c, 0, -ty * 0.6, tz * 0.4); }
  } else if (it.kind === 'rod') {
    // удочка: длинное удилище, катушка, леска с поплавком
    g.cyl(0.04, 0.045, 0.4, 6, dark, 0, 0.0, 0);
    g.cyl(0.018, 0.035, 1.9, 6, c, 0, 1.15, 0);
    g.cyl(0.08, 0.08, 0.06, 8, 0x5c636b, 0.07, 0.12, 0, 0, 0, Math.PI / 2);
    g.box(0.006, 1.2, 0.006, 0xeeeeee, 0, 1.5, 0.2, 0.18, 0, 0);
    g.ico(0.05, 0xd23a4a, 0, 0.9, 0.32);
  } else return null;
  const m = g.mesh();
  m.castShadow = true;
  return m;
}
export function hammerMesh() {
  const g = new GB(6);
  g.cyl(0.03, 0.035, 0.55, 6, 0x7a5232, 0, 0.18, 0);
  g.box(0.12, 0.12, 0.28, 0x6f757c, 0, 0.45, 0);
  return g.mesh();
}

// ---------------------------------------------------------------- юнит
const SKIN = 0xf1c9a0, PANTS = 0x4d5a6a, BOOTS = 0x3b2a1e, HAIR = [0x3b2a1e, 0x6b4423, 0xd9b36a, 0x222222, 0x8a3b1e];
const partCache = new Map();
function cachedPart(key, fn) { let g = partCache.get(key); if (!g) { g = markShared(fn()); partCache.set(key, g); } return g; }

function shade(hex, f) { _c.set(hex); return new THREE.Color(Math.min(1, _c.r * f), Math.min(1, _c.g * f), Math.min(1, _c.b * f)).getHex(); }

export function unitPartGeos(color, hairIdx = 0) {
  const shirt = new THREE.Color(color).getHex();
  const dark = shade(shirt, 0.7);
  // «Версия 4»: живая кожа — оттенок зависит от причёски (детерминированно по кэшу)
  const sk = SKIN4 ? shade(SKIN, 0.9 + (hairIdx % 3) * 0.06) : SKIN;
  return cachedPart('u' + shirt + '_' + hairIdx + (SKIN4 ? '_v4' : ''), () => {
    const body = new GB(1);
    body.box(0.5, 0.58, 0.3, shirt, 0, 1.2, 0);
    body.box(0.52, 0.12, 0.32, 0x5c3a1e, 0, 0.94, 0);
    body.box(0.08, 0.08, 0.04, 0xd9a520, 0, 0.94, 0.17);
    body.box(0.46, 0.18, 0.28, PANTS, 0, 0.84, 0);
    body.box(0.18, 0.1, 0.31, dark, 0, 1.44, 0);
    body.box(0.12, 0.1, 0.12, sk, 0, 1.52, 0);
    body.box(0.36, 0.36, 0.34, sk, 0, 1.74, 0);
    body.box(0.38, 0.12, 0.36, HAIR[hairIdx], 0, 1.95, -0.01);
    body.box(0.38, 0.22, 0.08, HAIR[hairIdx], 0, 1.82, -0.16);
    body.box(0.06, 0.06, 0.02, 0x2a2a2a, -0.08, 1.76, 0.175);
    body.box(0.06, 0.06, 0.02, 0x2a2a2a, 0.08, 1.76, 0.175);
    body.box(0.06, 0.08, 0.06, shade(sk, 0.9), 0, 1.7, 0.19);
    const leg = new GB(2);
    leg.box(0.19, 0.62, 0.21, PANTS, 0, -0.31, 0);
    leg.box(0.21, 0.24, 0.28, BOOTS, 0, -0.7, 0.03);
    const arm = new GB(3);
    arm.box(0.16, 0.4, 0.17, shirt, 0, -0.18, 0);
    arm.box(0.14, 0.2, 0.15, sk, 0, -0.48, 0);
    arm.box(0.15, 0.12, 0.16, sk, 0, -0.63, 0.01);
    // низкий LOD: цельная фигура
    const low = new GB(4);
    low.box(0.5, 0.6, 0.3, shirt, 0, 1.2, 0);
    low.box(0.46, 0.85, 0.26, PANTS, 0, 0.45, 0);
    low.box(0.36, 0.36, 0.34, sk, 0, 1.72, 0);
    low.box(0.16, 0.62, 0.17, shirt, -0.33, 1.15, 0);
    low.box(0.16, 0.62, 0.17, shirt, 0.33, 1.15, 0);
    if (SKIN5) {
      // «Версия 5»: новаторская одежда — веерообразные рукава, чёткие наплечники,
      // кожаная перевязь, кайма, сумка, чёлка, капюшон-плащ
      body.box(0.55, 0.14, 0.35, dark, 0, 1.02, 0);                      // кайма ворота
      body.box(0.08, 0.55, 0.025, 0x5a3d24, 0.1, 1.18, 0.18, 0.3, 0, 0.1); // перевязь
      body.box(0.07, 0.09, 0.05, 0xe8b83a, 0.18, 1.15, 0.17);            // пряжка
      body.box(0.18, 0.1, 0.34, dark, -0.26, 1.52, 0, 0, 0, 0.3);        // наплечник
      body.box(0.18, 0.1, 0.34, dark, 0.26, 1.52, 0, 0, 0, -0.3);
      body.box(0.14, 0.17, 0.08, 0x6b4a2a, -0.21, 0.95, 0.2);            // сумка
      body.box(0.38, 0.07, 0.05, HAIR[hairIdx], 0, 1.9, 0.14);           // чёлка
      body.box(0.48, 0.32, 0.07, shade(shirt, 0.5), 0, 1.3, -0.2);       // плащ-капелюш
      arm.box(0.19, 0.08, 0.19, dark, 0, -0.32, 0);                      // манжеты
      leg.box(0.23, 0.15, 0.25, shade(BOOTS, 1.22), 0, -0.5, 0.01);      // верх сапога
      leg.box(0.24, 0.06, 0.32, 0x2c241d, 0, -0.79, 0.03);               // подошва
    }
    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };
  });
}
function armorGeos(id) {
  return cachedPart('armor_' + id, () => {
    const it = ITEMS[id];
    const c = MAT_COLOR[it.mat], d = shade(c, 0.75);
    const b = new GB(7);
    b.box(0.56, 0.5, 0.36, c, 0, 1.22, 0);
    b.box(0.58, 0.08, 0.38, d, 0, 1.0, 0);
    b.box(0.08, 0.36, 0.02, d, 0, 1.24, 0.19);
    b.box(0.42, 0.14, 0.4, c, 0, 2.0, 0);
    b.box(0.44, 0.06, 0.42, d, 0, 1.93, 0);
    if (it.tier >= 2) { b.box(0.06, 0.2, 0.06, d, 0, 1.78, 0.2); b.box(0.42, 0.24, 0.06, c, 0, 1.84, -0.19); }
    if (it.tier >= 3) b.cone(0.08, 0.2, 4, it.mat === 'akuragney' ? 0xffb3c1 : it.mat === 'cinubium' ? 0x9cc6ff : it.mat === 'fluorite' ? 0xffc0e0 : it.tier >= 5 ? 0xeafcff : it.tier >= 4 ? 0x8dffbe : 0xd9534f, 0, 2.17, 0);
    if (it.tier >= 4) { b.box(0.6, 0.06, 0.4, shade(c, 1.15), 0, 1.45, 0); b.oct(0.06, shade(c, 1.3), 0, 1.3, 0.2); }
    if (it.mat === 'fluorite') { b.oct(0.075, 0xffd2ea, -0.14, 1.35, 0.2, 0.2, 0.4, 0.2, 0.7, 1.6, 0.7); b.oct(0.075, 0xffd2ea, 0.14, 1.35, 0.2, -0.2, -0.4, -0.2, 0.7, 1.6, 0.7); }
    else if (it.mat === 'cinubium') { b.cyl(0.11, 0.11, 0.04, 6, 0x9cc6ff, 0, 1.24, 0.2, Math.PI / 2, 0, 0); b.box(0.58, 0.04, 0.39, 0xd8e8ff, 0, 1.48, 0); }
    else if (it.mat === 'akuragney') {
      b.cone(0.065, 0.2, 4, 0xff2b55, -0.16, 2.15, 0); b.cone(0.065, 0.2, 4, 0xff2b55, 0.16, 2.15, 0);
      b.oct(0.085, 0xffb3c1, 0, 1.26, 0.21, 0, 0, 0, 0.85, 1.6, 0.65);
      b.box(0.6, 0.05, 0.41, 0xff7090, 0, 1.49, 0);
      b.box(0.48, 0.62, 0.04, 0x8a0f2e, 0, 1.18, -0.2, 0.12, 0, 0);
    }
    const s = new GB(8);
    s.box(0.24, 0.12, 0.24, c, 0, 0.02, 0);
    s.box(0.2, 0.06, 0.22, d, 0, -0.06, 0);
    if (it.tier >= 6) s.cone(0.055, 0.14, 4, it.mat === 'akuragney' ? 0xff7090 : it.mat === 'cinubium' ? 0xd8e8ff : 0xffc0e0, 0, 0.13, 0);
    return { body: b.build(), shoulder: s.build() };
  });
}
function packGeo(id) {
  return cachedPart('pack_' + id, () => {
    const it = ITEMS[id];
    const t = it.tier;
    const col = [0x9c6a3c, 0x8a5a32, 0x7a4a2a, 0x6b3f22, 0x6a4bc8, 0xb8467e, 0x2a5cc4, 0x8a0f2e][t - 1] || 0x6b3f22;
    const w = Math.min(0.84, 0.34 + t * 0.05), h = Math.min(1.08, 0.36 + t * 0.08), d = Math.min(0.46, 0.16 + t * 0.035);
    const g = new GB(9);
    g.box(w, h, d, col, 0, 1.2, -0.15 - d / 2);
    g.box(w * 0.9, h * 0.3, 0.04, shade(col, 0.8), 0, 1.2 + h * 0.3, -0.15 - d - 0.01);
    g.box(0.06, 0.06, 0.02, 0xd9a520, 0, 1.2 + h * 0.18, -0.15 - d - 0.035);
    g.box(0.05, 0.5, 0.04, 0x4a3220, -0.17, 1.25, 0.02);
    g.box(0.05, 0.5, 0.04, 0x4a3220, 0.17, 1.25, 0.02);
    if (t >= 2) g.cyl(0.09, 0.09, w + 0.06, 8, it.mat === 'fluorite' ? 0xf3d2e4 : it.mat === 'cinubium' ? 0x9fb4d6 : 0x5f8a6a, 0, 1.2 + h / 2 + 0.08, -0.15 - d / 2, 0, 0, Math.PI / 2);
    if (t >= 3) { g.box(0.12, 0.18, 0.1, shade(col, 1.1), -w / 2 - 0.05, 1.1, -0.15 - d / 2); g.box(0.12, 0.18, 0.1, shade(col, 1.1), w / 2 + 0.05, 1.1, -0.15 - d / 2); }
    if (t >= 4) g.cyl(0.03, 0.03, 0.7, 5, 0x7a5232, w / 2 - 0.05, 1.5, -0.15 - d / 2);
    const zc = -0.15 - d / 2, zb = -0.15 - d;   // центр рюкзака и его задняя стенка
    if (it.mat === 'fluorite') {
      // флюрит: розовые кристаллы-друзы торчат из клапана, кристалл-брошь и розовая окантовка
      g.box(w + 0.04, 0.05, d + 0.04, 0xff8cc6, 0, 1.2 - h / 2 + 0.05, zc);
      g.box(w + 0.04, 0.04, d + 0.04, 0xff8cc6, 0, 1.2 + h * 0.12, zc);
      g.oct(0.07, 0xff6fb5, -w * 0.28, 1.2 + h / 2 + 0.16, zc - 0.02, 0, 0.3, 0.25, 0.8, 2.6, 0.8);
      g.oct(0.09, 0xffa8d6, 0, 1.2 + h / 2 + 0.24, zc + 0.02, 0, 0.7, 0, 0.85, 3.0, 0.85);
      g.oct(0.06, 0xd94a92, w * 0.3, 1.2 + h / 2 + 0.13, zc - 0.03, 0, 0.2, -0.3, 0.8, 2.4, 0.8);
      g.oct(0.12, 0xff6fb5, 0, 1.2 - h * 0.12, zb - 0.06, 0, 0, 0, 0.8, 1.5, 0.6);
      g.oct(0.05, 0xffe0f0, 0, 1.2 - h * 0.12, zb - 0.12, 0, 0, 0, 0.7, 1.2, 0.5);
    } else if (it.mat === 'cinubium') {
      // цинубий: синий корпус в серебряной раме, шестигранная пластина с рунами на спине, синие светящиеся кассеты по бокам
      const fr = 0xc9d6e8;
      g.box(0.05, h + 0.06, 0.05, fr, -w / 2 - 0.01, 1.2, zb - 0.01); g.box(0.05, h + 0.06, 0.05, fr, w / 2 + 0.01, 1.2, zb - 0.01);
      g.box(w + 0.06, 0.05, 0.05, fr, 0, 1.2 + h / 2 + 0.01, zb - 0.01); g.box(w + 0.06, 0.05, 0.05, fr, 0, 1.2 - h / 2 - 0.01, zb - 0.01);
      g.cyl(0.17, 0.17, 0.05, 6, 0x1f5fd6, 0, 1.2 - h * 0.08, zb - 0.04, Math.PI / 2, 0, 0);
      g.cyl(0.12, 0.12, 0.06, 6, 0x7fb4ff, 0, 1.2 - h * 0.08, zb - 0.06, Math.PI / 2, 0, 0);
      g.box(0.16, 0.025, 0.02, 0xd8e8ff, 0, 1.2 - h * 0.08 + 0.04, zb - 0.1); g.box(0.16, 0.025, 0.02, 0xd8e8ff, 0, 1.2 - h * 0.08 - 0.04, zb - 0.1);
      g.box(0.025, 0.16, 0.02, 0xd8e8ff, 0, 1.2 - h * 0.08, zb - 0.1);
      for (const sx of [-1, 1]) {
        const cx = sx * (w / 2 + 0.17);
        g.cyl(0.065, 0.065, h * 0.5, 6, 0x2f7dff, cx, 1.15, zc);
        g.cyl(0.08, 0.08, 0.05, 6, fr, cx, 1.15 + h * 0.27, zc); g.cyl(0.08, 0.08, 0.05, 6, fr, cx, 1.15 - h * 0.27, zc);
        g.box(0.12, 0.04, 0.03, fr, sx * (w / 2 + 0.07), 1.15, zc);
      }
      g.box(w * 0.5, 0.08, 0.14, fr, 0, 1.2 + h / 2 + 0.06, zc);
      g.oct(0.07, 0x7fb4ff, 0, 1.2 + h / 2 + 0.16, zc, 0, Math.PI / 4, 0, 1, 1.4, 1);
    } else if (it.mat === 'obsidian') {
      g.box(w + 0.06, 0.05, d + 0.05, 0x7b3fe4, 0, 1.2 + h * 0.15, zc);
      g.oct(0.1, 0xc7a0ff, 0, 1.2 + h / 2 + 0.2, zc, 0, 0.4, 0, 0.85, 2.2, 0.85);
    } else if (it.mat === 'akuragney') {
      g.box(w + 0.08, 0.06, d + 0.06, 0xff2b55, 0, 1.2 + h * 0.16, zc);
      g.oct(0.12, 0xff7090, 0, 1.2 + h / 2 + 0.24, zc, 0, 0.2, 0, 0.9, 2.5, 0.9);
      g.oct(0.08, 0xffb3c1, -w * 0.3, 1.2 + h / 2 + 0.14, zc, 0, 0, 0.3, 0.7, 1.6, 0.7);
      g.oct(0.08, 0xffb3c1, w * 0.3, 1.2 + h / 2 + 0.14, zc, 0, 0, -0.3, 0.7, 1.6, 0.7);
    } else if (t >= 5) { g.oct(0.09, 0xc9a8ff, 0, 1.2 + h * 0.05, -0.15 - d - 0.05); g.box(w + 0.04, 0.05, d + 0.04, 0xb894ff, 0, 1.2 - h / 2 + 0.05, -0.15 - d / 2); }
    return g.build();
  });
}
const sackGeo = markShared((() => { const g = new GB(10); g.ico(0.22, 0xc9a66b, 0, 0, 0, 1.1, 1, 0.9, 0.05); g.box(0.08, 0.1, 0.08, 0x8a6136, 0, 0.2, 0); return g.build(); })());
const ringGeo = markShared(new THREE.RingGeometry(0.55, 0.68, 28).rotateX(-Math.PI / 2));

// 0.16.1: юнит рисуется ОДНИМ вызовом отрисовки. Все части (тело, ноги, руки, броня, рюкзак, шлёпанцы, инструмент)
// слиты в одну геометрию с «жёсткой» привязкой вершин к костям-группам (inner, ноги, руки, кисти).
// Кости — те же группы, что и раньше, поэтому анимация не меняется. Было ~10–14 мешей на юнита (и столько же в тенях).
// Геометрия зависит только от цвета/причёски/снаряжения — кэшируется и делится между юнитами.
const BONES = ['inner', 'legL', 'legR', 'armL', 'armR', 'handR', 'handL'];
const _boneInv = BONES.map(() => new THREE.Matrix4());
const skinCache = new Map();
function withBone(geo, bone, dx = 0, dy = 0, dz = 0) {
  const g = geo.clone();
  if (dx || dy || dz) g.translate(dx, dy, dz);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}
function toolGeo(id) { return cachedPart('toolgeo_' + id, () => { const t = toolMesh(id); return t ? t.geometry : null; }); }
function unitSkinGeo(geos, key, hand, armor, pack, feet) {
  const k = key + '|' + (hand || '') + '|' + (armor || '') + '|' + (pack || '') + '|' + (feet || '');
  let g = skinCache.get(k);
  if (g) return g;
  const parts = [withBone(geos.body, 0), withBone(geos.leg, 1), withBone(geos.leg, 2), withBone(geos.arm, 3), withBone(geos.arm, 4)];
  if (feet && ITEMS[feet]) { parts.push(withBone(slipperGeo, 1), withBone(slipperGeo, 2)); }
  if (armor && ITEMS[armor]) { const a = armorGeos(armor); parts.push(withBone(a.body, 0), withBone(a.shoulder, 3, 0, -0.02, 0), withBone(a.shoulder, 4, 0, -0.02, 0)); }
  if (pack && ITEMS[pack]) parts.push(withBone(packGeo(pack), 0));
  if (hand && ITEMS[hand]) { const tg = toolGeo(hand); if (tg) parts.push(withBone(tg, ITEMS[hand].kind === 'bow' ? 6 : 5)); }
  g = mergeGeometries(parts, false);
  parts.forEach(p => p.dispose());
  g.computeBoundingSphere();
  skinCache.set(k, markShared(g));
  return g;
}
function rebuildSkin(m) {
  const geo = unitSkinGeo(m.geos, m.geoKey, m.toolId, m.armorId, m.packId, m.feetId);
  if (m.skin) { if (m.skin.geometry === geo) return; m.skin.geometry = geo; return; }
  const sk = new THREE.SkinnedMesh(geo, vcMat);
  sk.castShadow = true; sk.receiveShadow = false;
  sk.frustumCulled = false;   // отсечение по видимости делает Entities.update (по позиции юнита)
  sk.bind(new THREE.Skeleton(BONES.map(b => m[b]), _boneInv), new THREE.Matrix4());
  m.root.add(sk);
  m.skin = sk;
}
export function createUnitModel(color, cls, uid) {
  const hair = uid % HAIR.length;
  const geos = unitPartGeos(color, hair);
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  const mk = (x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); inner.add(p); return p; };
  const legL = mk(-0.12, 0.82, 0), legR = mk(0.12, 0.82, 0);
  const armL = mk(-0.33, 1.45, 0), armR = mk(0.33, 1.45, 0);
  const handR = new THREE.Group(); handR.position.set(0, -0.63, 0.03); handR.rotation.x = 2.09; armR.add(handR);
  const handL = new THREE.Group(); handL.position.set(0, -0.63, 0.03); handL.rotation.x = Math.PI / 2; armL.add(handL);
  const low = new THREE.Mesh(geos.low, vcMat); low.visible = false; root.add(low);
  const sack = new THREE.Mesh(sackGeo, vcMat); sack.position.set(0, 1.25, -0.3); sack.visible = false; inner.add(sack);
  const ringMat = ringPull(new THREE.MeshBasicMaterial({ color: 0x7dff7d, transparent: true, opacity: 0.9, depthWrite: false }), 0.4);
  const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.06; ring.visible = false; ring.renderOrder = 2; root.add(ring);
  const s = cls && cls !== 'wolf' ? ({ mini: 0.72, normal: 1, brute: 1.5, leader: 2, general: 2.7, commander: 3.4, boss: 3 })[cls] || 1 : 1;
  root.scale.set(cls === 'general' ? 3.15 : s, s, cls === 'general' ? 3.15 : s);
  if (cls === 'general' || cls === 'commander') {
    const cg = new GB(cls === 'commander' ? 92 : 91);
    const capeC = cls === 'commander' ? 0x991638 : 0x3a2a6a;
    cg.box(0.56, 0.75, 0.05, capeC, 0, 1.1, -0.22, 0.14, 0, 0);
    cg.box(0.62, 0.1, 0.14, 0xf2c24a, -0.28, 1.52, 0); cg.box(0.62, 0.1, 0.14, 0xf2c24a, 0.28, 1.52, 0);
    if (cls === 'commander') {
      cg.cyl(0.23, 0.23, 0.08, 6, 0xf5c84c, 0, 2.04, 0);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; cg.cone(0.045, 0.14, 4, 0xff2b55, Math.cos(a) * 0.17, 2.13, Math.sin(a) * 0.17); }
    } else {
      cg.cone(0.08, 0.22, 4, 0xf5c84c, 0, 2.12, 0);
    }
    const badge = cg.mesh(); inner.add(badge);
  } else if (cls === 'mini') {
    const mg = new GB(90); mg.cyl(0.03, 0.035, 1.1, 5, 0x8a5a32, 0, 0.38, 0); mg.cone(0.06, 0.16, 4, 0xb589ff, 0, 0.96, 0);
    const stick = mg.mesh(); handR.add(stick);
  }
  const m = { root, inner, body: null, legL, legR, armL, armR, handR, handL, low, sack, ring, ringMat, tool: null, toolId: null, armor: null, armorId: null, pack: null, packId: null, feetId: null, hammer: null, scale: s, geos, geoKey: new THREE.Color(color).getHex() + '_' + hair, skin: null };
  rebuildSkin(m);
  return m;
}
const slipperGeo = markShared((() => {
  // плетёные шлёпанцы: светлая плетёная подошва с перемычкой поверх ботинка
  const g = new GB(44), c = 0xd8b26a, d = 0xa57f3c;
  g.box(0.25, 0.05, 0.36, c, 0, -0.82, 0.05);
  for (let i = 0; i < 4; i++) g.box(0.26, 0.012, 0.03, d, 0, -0.795, -0.1 + i * 0.09);
  g.box(0.23, 0.07, 0.06, d, 0, -0.74, 0.12);
  return g.build();
})());
export function setUnitEquipment(m, hand, armor, pack, feet) {
  if (m.boss) return;
  hand = hand || null; armor = armor || null; pack = pack || null; feet = feet || null;
  if (m.toolId === hand && m.armorId === armor && m.packId === pack && m.feetId === feet && m.skin) return;
  m.toolId = hand; m.armorId = armor; m.packId = pack; m.feetId = feet;
  m.pack = pack && ITEMS[pack] ? true : null;
  rebuildSkin(m);
}
// ---------------------------------------------------------------- боссы (0.15): та же «кукла», что у юнита (тело, ноги, руки), свой облик
const BOSS_LOOK = {
  golem:  { a: 0x8f8b80, b: 0x6f6b62, c: 0x5f8a3a, eye: 0xffa040 },
  treant: { a: 0x6b4a2a, b: 0x4f3720, c: 0x4f8a2e, eye: 0xd8ff6a },
  troll:  { a: 0x9cc8dc, b: 0xeef6fb, c: 0x6fb5e0, eye: 0x2a6ad9 },
  drake:  { a: 0xb0442c, b: 0x6e2a1c, c: 0xf2a23a, eye: 0xffe14a },
  shadow: { a: 0x2e2440, b: 0x4b3a6b, c: 0xd9a520, eye: 0xc77dff }
};
function bossGeos(bk) {
  return cachedPart('boss_' + bk, () => {
    const L = BOSS_LOOK[bk] || BOSS_LOOK.golem, A = L.a, B = L.b, C = L.c, E = L.eye;
    const body = new GB(40), leg = new GB(41), arm = new GB(42), low = new GB(43);
    if (bk === 'golem') {
      body.box(0.78, 0.66, 0.5, A, 0, 1.22, 0); body.box(0.6, 0.3, 0.42, B, 0, 0.9, 0);
      body.box(0.32, 0.3, 0.3, B, -0.2, 1.48, 0.04, 0, 0, 0.2); body.box(0.32, 0.3, 0.3, A, 0.24, 1.5, -0.02, 0, 0, -0.15);
      body.box(0.42, 0.36, 0.4, A, 0, 1.78, 0.04);
      body.box(0.1, 0.06, 0.03, E, -0.1, 1.8, 0.25); body.box(0.1, 0.06, 0.03, E, 0.1, 1.8, 0.25);
      body.box(0.44, 0.08, 0.42, B, 0, 1.98, 0.04);
      body.ico(0.14, C, -0.25, 1.62, -0.12, 1.4, 0.6, 1.2); body.ico(0.12, C, 0.28, 1.08, 0.2, 1, 0.6, 1);
      leg.box(0.3, 0.5, 0.32, B, 0, -0.25, 0); leg.box(0.34, 0.3, 0.42, A, 0, -0.66, 0.05);
      arm.box(0.3, 0.36, 0.3, A, 0, -0.16, 0); arm.box(0.26, 0.26, 0.28, B, 0, -0.44, 0); arm.box(0.36, 0.3, 0.36, A, 0, -0.66, 0.02);
    } else if (bk === 'treant') {
      body.cyl(0.3, 0.38, 0.95, 7, A, 0, 1.25, 0); body.box(0.12, 0.6, 0.04, B, 0.08, 1.2, 0.3);
      body.box(0.1, 0.06, 0.03, E, -0.1, 1.55, 0.31); body.box(0.1, 0.06, 0.03, E, 0.1, 1.55, 0.31);
      body.ico(0.52, C, 0, 2.0, 0, 1.2, 0.8, 1.1); body.ico(0.36, shade(C, 0.8), -0.35, 1.85, -0.1); body.ico(0.34, shade(C, 1.15), 0.36, 1.9, 0.08);
      body.ico(0.1, 0xd9534f, 0.2, 2.25, 0.35); body.ico(0.1, 0xd9534f, -0.3, 2.05, 0.3);
      body.cyl(0.04, 0.06, 0.5, 5, B, 0.3, 1.55, 0, 0, 0, -0.9);
      leg.cyl(0.11, 0.16, 0.62, 6, A, 0, -0.31, 0); leg.box(0.34, 0.12, 0.42, B, 0, -0.72, 0.06);
      arm.cyl(0.08, 0.11, 0.55, 6, A, 0, -0.25, 0); arm.cyl(0.03, 0.05, 0.3, 4, B, 0.06, -0.62, 0.06, 0.4, 0, -0.4); arm.cyl(0.03, 0.05, 0.3, 4, B, -0.06, -0.62, 0.06, 0.4, 0, 0.4);
      arm.ico(0.12, C, 0, -0.42, -0.08);
    } else if (bk === 'troll') {
      body.box(0.66, 0.6, 0.44, A, 0, 1.2, 0.04); body.box(0.72, 0.24, 0.5, B, 0, 1.5, -0.02); body.box(0.5, 0.2, 0.36, 0x6b5a48, 0, 0.92, 0);
      body.box(0.36, 0.32, 0.36, A, 0, 1.72, 0.12); body.box(0.28, 0.12, 0.14, shade(A, 0.85), 0, 1.66, 0.32);
      body.cone(0.035, 0.14, 4, 0xfff8e8, -0.1, 1.62, 0.38, -0.4, 0, 0); body.cone(0.035, 0.14, 4, 0xfff8e8, 0.1, 1.62, 0.38, -0.4, 0, 0);
      body.box(0.08, 0.05, 0.03, E, -0.09, 1.78, 0.31); body.box(0.08, 0.05, 0.03, E, 0.09, 1.78, 0.31);
      for (let i = 0; i < 4; i++) body.cone(0.07, 0.34, 4, C, -0.24 + i * 0.16, 1.6 + (i % 2) * 0.06, -0.25, -0.5, 0, 0);
      leg.box(0.24, 0.6, 0.26, A, 0, -0.3, 0); leg.box(0.28, 0.2, 0.34, B, 0, -0.72, 0.04);
      arm.box(0.22, 0.42, 0.22, A, 0, -0.2, 0); arm.box(0.24, 0.14, 0.24, B, 0, -0.04, 0); arm.box(0.26, 0.3, 0.28, A, 0, -0.6, 0.02);
    } else if (bk === 'drake') {
      body.box(0.56, 0.62, 0.62, A, 0, 1.18, -0.02); body.box(0.46, 0.44, 0.08, C, 0, 1.12, 0.31);
      body.box(0.26, 0.34, 0.3, A, 0, 1.6, 0.18, 0.4, 0, 0); body.box(0.3, 0.24, 0.5, A, 0, 1.8, 0.32);
      body.box(0.22, 0.08, 0.3, C, 0, 1.7, 0.42); body.box(0.08, 0.05, 0.03, E, -0.1, 1.86, 0.55); body.box(0.08, 0.05, 0.03, E, 0.1, 1.86, 0.55);
      body.cone(0.05, 0.3, 4, 0xe8dcc0, -0.12, 2.0, 0.18, -0.9, 0, 0); body.cone(0.05, 0.3, 4, 0xe8dcc0, 0.12, 2.0, 0.18, -0.9, 0, 0);
      for (let i = 0; i < 5; i++) body.cone(0.06, 0.2, 4, B, 0, 1.52 - i * 0.12, -0.3 - i * 0.05, -0.9, 0, 0);
      body.box(0.26, 0.24, 0.6, A, 0, 0.92, -0.55, -0.35, 0, 0); body.box(0.16, 0.16, 0.55, B, 0, 0.66, -1.0, -0.2, 0, 0); body.cone(0.1, 0.3, 4, B, 0, 0.6, -1.36, -Math.PI / 2, 0, 0);
      body.box(0.04, 0.5, 0.7, shade(B, 1.2), -0.36, 1.55, -0.3, 0.2, 0, 0.5); body.box(0.04, 0.5, 0.7, shade(B, 1.2), 0.36, 1.55, -0.3, 0.2, 0, -0.5);
      leg.box(0.24, 0.5, 0.3, A, 0, -0.24, 0.04); leg.box(0.26, 0.18, 0.44, B, 0, -0.7, 0.1); leg.cone(0.04, 0.12, 4, 0xe8dcc0, 0, -0.72, 0.36, Math.PI / 2, 0, 0);
      arm.box(0.18, 0.4, 0.2, A, 0, -0.2, 0); arm.box(0.2, 0.24, 0.22, B, 0, -0.52, 0.02); arm.cone(0.03, 0.12, 4, 0xe8dcc0, 0, -0.7, 0.08, Math.PI, 0, 0);
    } else {   // shadow
      body.cyl(0.24, 0.5, 1.0, 8, A, 0, 1.0, 0); body.box(0.6, 0.45, 0.38, B, 0, 1.38, 0);
      body.box(0.82, 0.12, 0.42, A, 0, 1.58, 0); body.box(0.36, 0.38, 0.36, 0x14101c, 0, 1.8, 0.02);
      body.box(0.08, 0.05, 0.03, E, -0.08, 1.82, 0.2); body.box(0.08, 0.05, 0.03, E, 0.08, 1.82, 0.2);
      body.box(0.4, 0.06, 0.4, C, 0, 2.02, 0.02);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; body.cone(0.05, 0.18, 4, C, Math.sin(a) * 0.17, 2.13, Math.cos(a) * 0.17); }
      body.oct(0.08, E, 0, 1.4, 0.2); body.box(0.7, 0.9, 0.06, shade(A, 0.8), 0, 1.05, -0.24, 0.12, 0, 0);
      leg.box(0.16, 0.5, 0.18, A, 0, -0.3, 0); leg.box(0.2, 0.16, 0.28, 0x14101c, 0, -0.66, 0.03);
      arm.box(0.18, 0.44, 0.2, B, 0, -0.2, 0); arm.box(0.22, 0.12, 0.24, A, 0, -0.4, 0); arm.box(0.14, 0.24, 0.16, 0x14101c, 0, -0.58, 0.02); arm.oct(0.06, E, 0, -0.74, 0.06);
    }
    low.box(0.7, 0.7, 0.5, A, 0, 1.2, 0); low.box(0.5, 0.85, 0.36, B, 0, 0.45, 0); low.box(0.4, 0.4, 0.4, A, 0, 1.8, 0);
    low.box(0.22, 0.7, 0.22, A, -0.42, 1.15, 0); low.box(0.22, 0.7, 0.22, A, 0.42, 1.15, 0);
    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };
  });
}
export function createBossModel(bk, scale = 6) {
  const geos = bossGeos(bk);
  const root = new THREE.Group();
  const inner = new THREE.Group(); root.add(inner);
  const body = new THREE.Mesh(geos.body, vcMat); body.castShadow = true; inner.add(body);
  const mk = (geo, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); const m = new THREE.Mesh(geo, vcMat); m.castShadow = true; p.add(m); inner.add(p); return p; };
  const wide = bk === 'golem' || bk === 'troll' ? 0.46 : 0.36;
  const legL = mk(geos.leg, -0.16, 0.82, 0), legR = mk(geos.leg, 0.16, 0.82, 0);
  const armL = mk(geos.arm, -wide, 1.48, 0), armR = mk(geos.arm, wide, 1.48, 0);
  const handR = new THREE.Group(); handR.position.set(0, -0.63, 0.03); armR.add(handR);
  const handL = new THREE.Group(); handL.position.set(0, -0.63, 0.03); armL.add(handL);
  const low = new THREE.Mesh(geos.low, vcMat); low.visible = false; root.add(low);
  const sack = new THREE.Group(); sack.visible = false;
  // светящаяся аура под ногами (ярость — краснеет)
  const auraMat = new THREE.MeshBasicMaterial({ color: BOSS_LOOK[bk] ? BOSS_LOOK[bk].eye : 0xff6b6b, transparent: true, opacity: 0.35, depthWrite: false });
  const aura = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.75, 32).rotateX(-Math.PI / 2), auraMat); aura.position.y = 0.05; root.add(aura);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 0.9, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.06; ring.visible = false; root.add(ring);
  root.scale.setScalar(scale);
  return { root, inner, body, legL, legR, armL, armR, handR, handL, low, sack, ring, ringMat, aura, auraMat, tool: null, toolId: null, armor: null, armorId: null, pack: null, packId: null, hammer: null, scale, boss: bk };
}

export function ensureHammer(m) {
  if (!m.hammer) { m.hammer = hammerMesh(); m.handR.add(m.hammer); }
  return m.hammer;
}

// ---------------------------------------------------------------- волк
const wolfGeos = (() => {
  const b = new GB(13), c = 0x7d7f84, d = 0x5f6166, l = 0xb8bbc0;
  b.box(0.5, 0.5, 1.2, c, 0, 0.75, 0);
  b.box(0.52, 0.4, 0.5, d, 0, 0.82, 0.35);
  b.box(0.38, 0.36, 0.42, c, 0, 1.0, 0.8);
  b.box(0.22, 0.18, 0.3, l, 0, 0.92, 1.1);
  b.box(0.08, 0.06, 0.04, 0x222222, 0, 0.98, 1.26);
  b.cone(0.07, 0.2, 4, d, -0.12, 1.26, 0.72);
  b.cone(0.07, 0.2, 4, d, 0.12, 1.26, 0.72);
  b.box(0.05, 0.05, 0.02, 0xffd24a, -0.1, 1.08, 1.01);
  b.box(0.05, 0.05, 0.02, 0xffd24a, 0.1, 1.08, 1.01);
  const leg = new GB(14); leg.box(0.13, 0.55, 0.14, d, 0, -0.27, 0);
  const tail = new GB(15); tail.box(0.12, 0.12, 0.6, c, 0, 0, -0.3);
  return markShared({ body: b.build(), leg: leg.build(), tail: tail.build() });
})();
export function createWolfModel() {
  const root = new THREE.Group();
  const inner = new THREE.Group(); root.add(inner);
  const body = new THREE.Mesh(wolfGeos.body, vcMat); body.castShadow = true; inner.add(body);
  const legs = [];
  for (const [x, z] of [[-0.17, 0.4], [0.17, 0.4], [-0.17, -0.42], [0.17, -0.42]]) {
    const p = new THREE.Group(); p.position.set(x, 0.55, z);
    const m = new THREE.Mesh(wolfGeos.leg, vcMat); m.castShadow = true; p.add(m); inner.add(p); legs.push(p);
  }
  const tail = new THREE.Group(); tail.position.set(0, 0.9, -0.6); tail.rotation.x = 0.5;
  tail.add(new THREE.Mesh(wolfGeos.tail, vcMat)); inner.add(tail);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 0.9, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.06; ring.visible = false; root.add(ring);
  return { root, inner, body, legs, tail, ring, ringMat, wolf: true, scale: 1 };
}

// ---------------------------------------------------------------- постройки
function flagPole(g, color, x, y, z, h = 2.4) {
  g.cyl(0.05, 0.05, h, 5, 0x6b4a2a, x, y + h / 2, z);
  g.box(0.04, 0.6, 0.9, color, x, y + h - 0.35, z + 0.47);
}
export function heartStoneGeometry() {
  if (SKIN5) {
    // «Версия 5»: сияющий шестигранный кристалл — пояс, ореол, остриё и подножный диск
    const pts = [];
    const top = new THREE.Vector3(0, 3.0, 0), bot = new THREE.Vector3(0, -1.8, 0);
    const ring = [], ring2 = [];
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15)); ring2.push(new THREE.Vector3(Math.cos(a + 0.5) * 0.78, 1.4, Math.sin(a + 0.5) * 0.78)); }
    const tri = (a, b, c) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 6; i++) {
      const a = ring[i], b = ring[(i + 1) % 6], c = ring2[i], d = ring2[(i + 1) % 6];
      tri(a, c, b); tri(b, c, d);
      tri(c, top, d);
      tri(bot, a, b);
    }
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const o = new THREE.Vector3(Math.cos(a) * 2.15, 0.9, Math.sin(a) * 2.15), o2 = new THREE.Vector3(Math.cos(a) * 2.15, -0.35, Math.sin(a) * 2.15);
      tri(o, o2, new THREE.Vector3(Math.cos(a + 0.5) * 0.95, 1.5, Math.sin(a + 0.5) * 0.95));
      tri(o, new THREE.Vector3(Math.cos(a) * 0.6, -0.1, Math.sin(a) * 0.6), o2);
    }
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, s = new THREE.Vector3(Math.cos(a) * 1.5, -1.75, Math.sin(a) * 1.5);
      tri(s, new THREE.Vector3(Math.cos(a + 0.52) * 0.55, -1.75, Math.sin(a + 0.52) * 0.55), new THREE.Vector3(Math.cos(a + 1.04) * 1.5, -1.75, Math.sin(a + 1.04) * 1.5)); }
    const g5 = new THREE.BufferGeometry();
    g5.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g5.computeVertexNormals();
    return g5;
  } else if (SKIN3 || SKIN4) {
    // «Версия 3/4»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше
    const pts = [];
    const top = new THREE.Vector3(0, 2.75, 0), bot = new THREE.Vector3(0, -1.7, 0);
    const ring = [], ring2 = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05)); ring2.push(new THREE.Vector3(Math.cos(a + 0.4) * 0.72, 1.25, Math.sin(a + 0.4) * 0.72)); }
    const tri = (a, b, c) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 8; i++) {
      const a = ring[i], b = ring[(i + 1) % 8], c = ring2[i], d = ring2[(i + 1) % 8];
      tri(a, c, b); tri(b, c, d);
      tri(c, top, d);
      tri(bot, a, b);
    }
    const g3 = new THREE.BufferGeometry();
    g3.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g3.computeVertexNormals();
    return g3;
  }
  const pts = [];
  const top = new THREE.Vector3(0, 2.3, 0), bot = new THREE.Vector3(0, -1.5, 0);
  const ring = [], ring2 = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95)); ring2.push(new THREE.Vector3(Math.cos(a + 0.52) * 0.7, 1.1, Math.sin(a + 0.52) * 0.7)); }
  const tri = (a, b, c) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < 6; i++) {
    const a = ring[i], b = ring[(i + 1) % 6], c = ring2[i], d = ring2[(i + 1) % 6];
    tri(a, c, b); tri(b, c, ring2[(i + 1) % 6]);
    tri(c, top, d);
    tri(bot, a, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}
const heartGeo = markShared(heartStoneGeometry());
export const fireMat = markShared(new THREE.MeshBasicMaterial({ vertexColors: true }));
export const heartMat = markShared(new THREE.MeshStandardMaterial({ color: 0x4a90d9, emissive: 0x14365e, emissiveIntensity: 0.35, roughness: 0.35, metalness: 0.05, flatShading: true }));

// 0.16: фронтоны (треугольные стены под двускатной крышей) — конёк вдоль X; W — расстояние между фронтонами, D — ширина основания
function gable(g, W, D, y0, h, color, thick = 0.25) {
  const sh = new THREE.Shape(); sh.moveTo(-D / 2, 0); sh.lineTo(D / 2, 0); sh.lineTo(0, h); sh.lineTo(-D / 2, 0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, -thick / 2);
  for (const sx of [-1, 1]) g.add(geo, color, sx * (W / 2 - thick / 2), y0, 0, 0, Math.PI / 2, 0);
  geo.dispose();
}
// двускатная кровля: скаты точно сходятся на коньке (без щелей и взаимных пересечений сверху), свес ov по краям,
// рядки черепицы/дранки — тонкие планки чуть над скатом
function roofSlabs(g, L, D, y0, h, ov, t, c1, c2, cRow, rowStep = 0.45) {
  const hd = D / 2, a = Math.atan2(h, hd), len = Math.hypot(hd, h) + ov;
  for (const sz of [-1, 1]) {
    const nx = Math.sin(a) * sz, ny = Math.cos(a);           // нормаль ската
    const cz = sz * (len / 2 - 0.02) * Math.cos(a), cy = y0 + h - (len / 2 - 0.02) * Math.sin(a);
    g.box(L, t, len, sz > 0 ? c1 : c2, 0, cy + ny * t / 2, cz + nx * t / 2, sz * a, 0, 0);
    for (let d = rowStep; d < len - 0.1; d += rowStep) {
      const pz = sz * d * Math.cos(a), py = y0 + h - d * Math.sin(a);
      g.box(L + 0.02, 0.05, 0.1, cRow, 0, py + ny * (t + 0.025), pz + nx * (t + 0.025), sz * a, 0, 0);
    }
  }
}
export function createBuildingModel(type, o = {}) {
  const P = PALETTE;
  const color = o.color || '#cccccc';
  const fc = new THREE.Color(color).getHex();
  const grp = new THREE.Group();
  const parts = {};
  const g = new GB(7 + (o.seed || 0));
  const r = g.rand;
  const stone = () => pick([0xa6a59e, 0x9b9a93, 0xb1afa7, 0x8f8e87], r);
  switch (type) {
    case 'base': {
      const L = o.level || 1;
      const R = BASE_RADIUS;
      g.cyl(R, R + 0.3, 0.7, 8, 0x9b9a93, 0, 0.1, 0, 0, Math.PI / 8, 0);
      g.cyl(R - 1.2, R - 0.9, 0.5, 8, 0xb1afa7, 0, 0.65, 0, 0, Math.PI / 8, 0);
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; g.box(1.6, 0.25, 0.8, 0x8f8e87, Math.sin(a) * (R + 0.2), 0.12, Math.cos(a) * (R + 0.2), 0, a, 0); }
      g.cyl(1.25, 1.5, 1.2, 6, 0x8f8e87, 0, 1.45, 0);
      g.cyl(1.45, 1.45, 0.25, 6, 0xc9c6bb, 0, 2.15, 0);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.box(0.3, 0.3, 0.06, 0x6fb5f0, Math.sin(a) * 1.38, 1.45, Math.cos(a) * 1.38, 0, a, 0); }
      g.box(R * 2 - 1, 0.04, 0.5, fc, 0, 0.92, 0);
      if (L >= 2) for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + Math.PI / 4, x = Math.sin(a) * (R - 0.6), z = Math.cos(a) * (R - 0.6);
        g.box(0.7, 2.2, 0.7, stone(), x, 1.5, z); g.box(0.9, 0.3, 0.9, 0x8f8e87, x, 2.7, z);
        g.cyl(0.35, 0.25, 0.35, 6, 0x5c3a1e, x, 3.0, z); g.cone(0.28, 0.5, 5, 0xffa040, x, 3.4, z);
      }
      if (L >= 4) for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; flagPole(g, fc, Math.sin(a) * (R + 0.6), 0.4, Math.cos(a) * (R + 0.6), 3.4); }
      if (L >= 6) for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + Math.PI / 8; if (i % 2 === 0) continue;
        g.box(2.6, 1.0, 0.5, stone(), Math.sin(a) * (R + 0.1), 0.9, Math.cos(a) * (R + 0.1), 0, a, 0);
      }
      if (L >= 8) for (let i = 0; i < 2; i++) {
        const a = i * Math.PI;
        g.box(0.6, 3.2, 0.6, stone(), Math.sin(a) * 2.6 + Math.cos(a) * 1.6, 2.1, Math.cos(a) * 2.6 - Math.sin(a) * 1.6);
        g.box(0.6, 3.2, 0.6, stone(), Math.sin(a) * 2.6 - Math.cos(a) * 1.6, 2.1, Math.cos(a) * 2.6 + Math.sin(a) * 1.6);
        g.box(4.0, 0.5, 0.7, 0x8f8e87, Math.sin(a) * 2.6, 3.9, Math.cos(a) * 2.6, 0, a + Math.PI / 2, 0);
      }
      if (L >= 10) for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; g.cyl(0.25, 0.5, 4.5, 4, 0xd8d5ca, Math.sin(a) * (R + 1.8), 2.4, Math.cos(a) * (R + 1.8)); g.oct(0.35, 0x6fb5f0, Math.sin(a) * (R + 1.8), 4.9, Math.cos(a) * (R + 1.8)); }
      if (L >= 12) { g.cyl(R - 0.85, R - 0.85, 0.12, 8, 0xf2c24a, 0, 0.92, 0, 0, Math.PI / 8, 0); g.cyl(1.5, 1.5, 0.1, 6, 0xf2c24a, 0, 2.3, 0); }
      if (L >= 15) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.oct(0.3, 0x8cc4f5, Math.sin(a) * (R + 0.2), 1.3, Math.cos(a) * (R + 0.2), 0, a, 0, 0.6, 1.6, 0.6); }
      if (L >= 20) for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; g.cyl(0.28, 0.45, 5.2, 6, 0x2f1848, Math.sin(a) * (R + 1.4), 2.7, Math.cos(a) * (R + 1.4)); g.oct(0.4, 0x7b3fe4, Math.sin(a) * (R + 1.4), 5.6, Math.cos(a) * (R + 1.4)); }
      if (L >= 25) { g.cyl(R - 0.5, R - 0.5, 0.14, 8, 0xff2b55, 0, 0.98, 0, 0, Math.PI / 8, 0); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.oct(0.28, 0xff2b55, Math.sin(a) * (R + 0.3), 1.9, Math.cos(a) * (R + 0.3), 0, a, 0, 0.65, 1.9, 0.65); } }
      const crystal = new THREE.Mesh(heartGeo, heartMat);
      crystal.castShadow = true;
      crystal.position.y = 4.1 + Math.min(L, 25) * 0.04;
      crystal.scale.setScalar(1 + (L - 1) * 0.025);
      grp.add(crystal);
      parts.crystal = crystal;
      if (L >= 5) {
        const shards = new THREE.Group();
        for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(heartGeo, heartMat); s.scale.setScalar(0.22); const a = i / 3 * Math.PI * 2; s.position.set(Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9); shards.add(s); }
        shards.position.y = crystal.position.y;
        grp.add(shards); parts.shards = shards;
      }
      break;
    }
    case 'wh_wood': {
      // 0.16: бревенчатый склад — бревна сцеплены «в чашу» на углах, фронтоны-треугольники, кровля без щелей и пересечений
      const W = 6.2, D = 5.0, LR = 0.24, N = 7, wallH = 0.42 + N * 0.44;
      g.box(W + 0.9, 0.34, D + 0.9, 0x85837c, 0, 0.17, 0, 0, 0, 0, 0.02);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.dodec(0.22, 0x8f8d86, Math.cos(a) * (W / 2 + 0.38), 0.3, Math.sin(a) * (D / 2 + 0.38), 1.3, 0.5, 1, 0.04, a); }
      g.box(W - 0.24, wallH - 0.3, D - 0.24, 0x6e4526, 0, 0.34 + (wallH - 0.3) / 2, 0);     // конопатка между бревнами
      const logC = [0xa0703c, 0x96663a, 0xa8784a, 0x9a6a38];
      for (let i = 0; i < N; i++) {
        const y = 0.6 + i * 0.44, c = logC[i % 4];
        // бревна вдоль X (передняя/задняя стены) и вдоль Z (боковые) — через одно по высоте, концы выступают за угол
        g.cyl(LR, LR, W + 0.62, 8, c, 0, y, D / 2, 0, 0, Math.PI / 2);
        g.cyl(LR, LR, W + 0.62, 8, shade(c, 0.94), 0, y, -D / 2, 0, 0, Math.PI / 2);
        g.cyl(LR, LR, D + 0.62, 8, shade(c, 0.97), W / 2, y + 0.22, 0, Math.PI / 2, 0, 0);
        g.cyl(LR, LR, D + 0.62, 8, shade(c, 0.9), -W / 2, y + 0.22, 0, Math.PI / 2, 0, 0);
        // торцы бревен — светлые спилы
        for (const sx of [-1, 1]) { g.cyl(LR * 0.78, LR * 0.78, 0.04, 8, 0xd9b07a, sx * (W / 2 + 0.31), y, D / 2, 0, 0, Math.PI / 2); g.cyl(LR * 0.78, LR * 0.78, 0.04, 8, 0xd9b07a, sx * (W / 2 + 0.31), y, -D / 2, 0, 0, Math.PI / 2); }
      }
      for (const sz of [-1, 1]) g.cyl(LR, LR, W + 0.62, 8, 0x8e6034, 0, 0.6 + (N - 1) * 0.44 + 0.22, sz * D / 2, 0, 0, Math.PI / 2);   // верхний венец
      const y0 = 0.6 + (N - 1) * 0.44 + 0.22 + LR, rh = 1.9;
      gable(g, W - 0.1, D + 0.5, y0, rh, 0x9a6a38, 0.24);                  // фронтоны (бревенчатые треугольники)
      for (let k = 1; k <= 3; k++) { const yy = y0 + k * rh / 4.2, hw = (D / 2 + 0.25) * (1 - k / 4.2); for (const sx of [-1, 1]) g.box(0.06, 0.05, hw * 2, 0x6e4526, sx * (W / 2 - 0.05 + 0.13), yy, 0); }
      roofSlabs(g, W + 1.0, D + 0.5, y0, rh, 0.42, 0.16, 0x7a4a2a, 0x6f4426, 0x5c3a1e);
      g.cyl(0.16, 0.16, W + 1.1, 8, 0x5c3a1e, 0, y0 + rh + 0.13, 0, 0, 0, Math.PI / 2);   // конёк
      // дверь с наличником, засов; окошко с ставнями
      g.box(1.7, 2.3, 0.14, 0x5c3a1e, 0, 1.5, D / 2 + LR + 0.08);
      for (let k = 0; k < 4; k++) g.box(0.36, 2.2, 0.05, k % 2 ? 0x6b4426 : 0x7a4f2a, -0.6 + k * 0.4, 1.48, D / 2 + LR + 0.17);
      g.box(1.9, 0.18, 0.2, 0x4a2e18, 0, 2.72, D / 2 + LR + 0.12);
      for (const sx of [-1, 1]) g.box(0.16, 2.5, 0.2, 0x4a2e18, sx * 0.93, 1.5, D / 2 + LR + 0.12);
      g.box(1.5, 0.12, 0.08, 0x3a4249, 0, 1.55, D / 2 + LR + 0.22);
      g.box(0.9, 0.7, 0.1, 0x2a1a10, W / 2 + LR + 0.05, 2.2, 0, 0, Math.PI / 2, 0);
      for (const sz of [-1, 1]) g.box(0.46, 0.76, 0.06, 0x7a4f2a, W / 2 + LR + 0.1, 2.2, sz * 0.7, 0, Math.PI / 2 + sz * 0.5, 0);
      // поклажа у входа: бочка и ящик
      g.cyl(0.32, 0.32, 0.8, 10, 0x8a5a32, W / 2 - 0.3, 0.74, D / 2 + 0.75); g.cyl(0.34, 0.34, 0.06, 10, 0x3a4249, W / 2 - 0.3, 0.55, D / 2 + 0.75); g.cyl(0.34, 0.34, 0.06, 10, 0x3a4249, W / 2 - 0.3, 0.93, D / 2 + 0.75);
      g.box(0.7, 0.6, 0.6, 0xa8784a, -W / 2 + 0.5, 0.64, D / 2 + 0.72, 0, 0.2, 0); g.box(0.72, 0.06, 0.62, 0x7a4f2a, -W / 2 + 0.5, 0.95, D / 2 + 0.72, 0, 0.2, 0);
      flagPole(g, fc, W / 2 + 0.25, y0 + rh * 0.5, 0, 1.6);
      break;
    }
    case 'wh_stone': {
      // 0.16: каменный склад — сплошная кладка с выступающими камнями (без наложений), угловые камни, карниз, черепичная крыша
      const W = 7.2, D = 6.0, H = 3.5;
      g.box(W + 0.7, 0.45, D + 0.7, 0x7d7c76, 0, 0.22, 0, 0, 0, 0, 0.02);
      g.box(W, H, D, 0x9b9a93, 0, 0.45 + H / 2, 0);
      // выступающие камни кладки на гранях (не доходят до углов — там угловые блоки)
      for (let row = 0; row < 5; row++) {
        const y = 0.8 + row * 0.66, off = row % 2 ? 0.55 : 0;
        for (let x = -W / 2 + 1.45 + off; x < W / 2 - 1.4; x += 1.12) { if (Math.abs(x) < 1.55 && row < 4) continue; g.box(1.02, 0.56, 0.08, stone(), x, y, D / 2 + 0.04); g.box(1.02, 0.56, 0.08, stone(), x, y, -D / 2 - 0.04); }
        for (let z = -D / 2 + 1.45 + off; z < D / 2 - 1.4; z += 1.12) { if (Math.abs(z) < 0.85 && (row === 2 || row === 3)) continue; g.box(0.08, 0.56, 1.02, stone(), W / 2 + 0.04, y, z); g.box(0.08, 0.56, 1.02, stone(), -W / 2 - 0.04, y, z); }
      }
      for (let row = 0; row < 5; row++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const y = 0.8 + row * 0.66, a = row % 2;
        g.box(a ? 0.62 : 0.9, 0.6, a ? 0.9 : 0.62, 0xb7b4ac, sx * (W / 2 - (a ? 0.21 : 0.35) + 0.1), y, sz * (D / 2 - (a ? 0.35 : 0.21) + 0.1));
      }
      const y0 = 0.45 + H;
      g.box(W + 0.4, 0.28, D + 0.4, 0x8b8a84, 0, y0 + 0.02, 0);         // карниз
      const rh = 2.1;
      gable(g, W - 0.1, D + 0.2, y0 + 0.16, rh, 0x9b9a93, 0.3);
      roofSlabs(g, W + 1.0, D + 0.2, y0 + 0.16, rh, 0.55, 0.2, 0xa14b38, 0x8f3f2f, 0x7a3426, 0.5);
      g.box(W + 1.1, 0.24, 0.36, 0x7a3426, 0, y0 + 0.16 + rh + 0.12, 0);    // коньковая черепица
      g.box(0.8, 1.8, 0.8, 0x8b8a84, W / 2 - 1.4, y0 + 1.5, -1.0); g.box(0.95, 0.18, 0.95, 0x6f6e68, W / 2 - 1.4, y0 + 2.45, -1.0);  // труба
      // ворота: арка из клинчатых камней и дубовые створки с оковкой
      g.box(2.0, 2.6, 0.12, 0x5c3a1e, 0, 1.75, D / 2 + 0.08);
      for (let k = 0; k < 5; k++) g.box(0.36, 2.5, 0.05, k % 2 ? 0x6b4426 : 0x7a4f2a, -0.8 + k * 0.4, 1.72, D / 2 + 0.16);
      for (const y of [1.0, 2.5]) g.box(2.0, 0.1, 0.06, 0x3a4249, 0, y, D / 2 + 0.2);
      for (let k = 0; k < 7; k++) { const a = Math.PI * (k / 6); g.box(0.42, 0.32, 0.22, 0xb7b4ac, Math.cos(a) * 1.22, 3.05 + Math.sin(a) * 0.5, D / 2 + 0.12, 0, 0, a - Math.PI / 2); }
      for (const sx of [-1, 1]) g.box(0.36, 2.6, 0.24, 0xb7b4ac, sx * 1.2, 1.75, D / 2 + 0.12);
      g.box(2.8, 0.2, 0.9, 0x6f6e68, 0, 0.34, D / 2 + 0.6);                // ступень
      for (const sx of [-1, 1]) { g.box(0.12, 0.7, 0.5, 0x2a2a2e, sx * W / 2 + sx * 0.03, 2.6, 0); g.box(0.16, 0.12, 0.62, 0x6f6e68, sx * W / 2 + sx * 0.05, 2.22, 0); }
      for (let k = 0; k < 3; k++) g.box(0.7, 0.5, 0.6, 0xa8784a, -W / 2 + 0.55 + k * 0.05, 0.7 + k * 0.5, D / 2 + 0.55, 0, k * 0.3, 0);
      flagPole(g, fc, W / 2 - 0.4, 0.45, D / 2 + 0.75, 4.4);
      break;
    }
    case 'wh_iron': {
      const W = 8.4, D = 7.4;
      g.box(W + 0.6, 0.6, D + 0.6, 0x8f8e87, 0, 0.3, 0);
      g.box(W, 4.2, D, 0xaeb5bd, 0, 2.7, 0);
      for (let i = 0; i < 5; i++) { g.box(0.2, 4.3, 0.15, 0x7c838c, -W / 2 + 0.6 + i * (W - 1.2) / 4, 2.7, D / 2 + 0.05); g.box(0.2, 4.3, 0.15, 0x7c838c, -W / 2 + 0.6 + i * (W - 1.2) / 4, 2.7, -D / 2 - 0.05); }
      for (let i = 0; i < 4; i++) { g.box(0.15, 4.3, 0.2, 0x7c838c, W / 2 + 0.05, 2.7, -D / 2 + 0.8 + i * (D - 1.6) / 3); g.box(0.15, 4.3, 0.2, 0x7c838c, -W / 2 - 0.05, 2.7, -D / 2 + 0.8 + i * (D - 1.6) / 3); }
      g.box(W + 0.2, 0.25, D + 0.2, 0x6c757e, 0, 1.2, 0);
      g.box(W + 0.2, 0.25, D + 0.2, 0x6c757e, 0, 4.2, 0);
      g.box(W + 0.8, 0.4, D + 0.8, 0x5a636c, 0, 5.0, 0);
      g.box(W - 1.5, 1.2, D - 1.5, 0x6c757e, 0, 5.7, 0);
      g.box(W - 2.6, 0.4, D - 2.6, 0x59626b, 0, 6.5, 0);
      g.box(3.0, 3.0, 0.25, 0x4b545c, 0, 2.1, D / 2 + 0.15);
      g.box(0.15, 3.0, 0.3, 0x3a4249, 0, 2.1, D / 2 + 0.2);
      for (let i = 0; i < 6; i++) g.box(0.12, 0.12, 0.08, 0x3a4249, -1.2 + i * 0.48, 3.4, D / 2 + 0.3);
      flagPole(g, fc, 0, 6.7, 0, 2.2);
      break;
    }
    case 'wh_obsidian': {
      const W = 9.4, D = 8.4;
      g.box(W + 0.8, 0.65, D + 0.8, 0x1a1224, 0, 0.32, 0);
      g.box(W, 4.8, D, 0x241536, 0, 3.0, 0);
      for (let i = 0; i < 5; i++) {
        const bx = -W / 2 + 0.7 + i * (W - 1.4) / 4;
        g.box(0.28, 4.9, 0.22, 0x3b1f5e, bx, 3.0, D / 2 + 0.06);
        g.box(0.28, 4.9, 0.22, 0x3b1f5e, bx, 3.0, -D / 2 - 0.06);
      }
      for (let i = 0; i < 4; i++) {
        const bz = -D / 2 + 0.9 + i * (D - 1.8) / 3;
        g.box(0.22, 4.9, 0.28, 0x3b1f5e, W / 2 + 0.06, 3.0, bz);
        g.box(0.22, 4.9, 0.28, 0x3b1f5e, -W / 2 - 0.06, 3.0, bz);
      }
      // светящиеся фиолетовые обсидиановые пояса и угловые башенки
      g.box(W + 0.25, 0.25, D + 0.25, 0x7b3fe4, 0, 1.3, 0);
      g.box(W + 0.25, 0.25, D + 0.25, 0x7b3fe4, 0, 4.8, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        g.box(0.85, 5.4, 0.85, 0x171020, sx * (W / 2 + 0.1), 3.1, sz * (D / 2 + 0.1));
        g.oct(0.28, 0x9c64ff, sx * (W / 2 + 0.1), 6.0, sz * (D / 2 + 0.1), 0, 0, 0, 0.8, 1.7, 0.8);
      }
      g.box(W + 0.9, 0.45, D + 0.9, 0x2f1848, 0, 5.65, 0);
      g.box(W - 1.6, 1.3, D - 1.6, 0x1e1130, 0, 6.45, 0);
      g.box(W - 3.0, 0.45, D - 3.0, 0x4b247a, 0, 7.3, 0);
      g.oct(0.45, 0xc7a0ff, 0, 7.9, 0, 0, Math.PI / 4, 0, 0.85, 1.8, 0.85);
      // ворота склада
      g.box(3.4, 3.4, 0.28, 0x120a1c, 0, 2.35, D / 2 + 0.16);
      g.box(0.2, 3.4, 0.34, 0x7b3fe4, 0, 2.35, D / 2 + 0.22);
      g.box(3.7, 0.24, 0.34, 0x7b3fe4, 0, 4.1, D / 2 + 0.22);
      flagPole(g, fc, 0, 8.2, 0, 2.4);
      break;
    }
    case 'farm': case 'farm_good': case 'farm_best': {
      // три вида фермы: пшеница (1 еда), овощи с колодцем (2), богатая с амбаром и каменной оградой (3)
      const S = 8.6, v = type === 'farm_best' ? 3 : type === 'farm_good' ? 2 : 1;
      g.box(S, 0.3, S, v === 3 ? 0x7a5a38 : 0x8a6a42, 0, 0.1, 0);
      const rows = v === 3 ? 6 : 7;
      for (let i = 0; i < rows; i++) {
        const x = -S / 2 + 0.8 + i * ((v === 3 ? S - 3.4 : S - 1.6)) / (rows - 1);
        g.box(0.6, 0.15, S - 1, 0x6f5232, x, 0.3, 0);
        for (let j = 0; j < 7; j++) {
          const z = -S / 2 + 1 + j * (S - 2) / 6;
          if (v === 1) g.cone(0.18, 0.9, 4, j % 2 ? 0xe8c45a : 0xd9b34a, x, 0.8, z, 0, j, 0);
          else if (v === 2) { g.ico(0.22, i % 2 ? 0x5fae3e : 0x4f9a37, x, 0.55, z, 1, 0.7, 1, 0.1); if (j % 2) g.ico(0.12, 0xe0702a, x + 0.12, 0.62, z, 1, 1, 1, 0.05); }
          else { g.cyl(0.04, 0.05, 1.1, 4, 0x6f9440, x, 0.9, z); g.ico(0.2, i % 2 ? 0xd23a4a : 0xf2c24a, x, 1.45, z, 1, 1, 1, 0.08); }
        }
      }
      if (v === 3) {
        // амбар
        g.box(2.2, 1.8, 2.6, 0xa14b38, S / 2 - 1.5, 1.15, -S / 2 + 1.8); g.box(2.5, 0.12, 2.9, 0x6b3f22, S / 2 - 1.5, 2.1, -S / 2 + 1.8);
        g.cone(1.85, 1.0, 4, 0x6b3f22, S / 2 - 1.5, 2.65, -S / 2 + 1.8, 0, Math.PI / 4, 0);
        g.box(0.9, 1.2, 0.06, 0xe9e4d8, S / 2 - 1.5, 0.85, -S / 2 + 3.13);
      }
      if (v >= 2) {
        // колодец
        const wx = v === 3 ? S / 2 - 1.5 : S / 2 - 1.2, wz = v === 3 ? S / 2 - 1.6 : -S / 2 + 1.2;
        g.cyl(0.5, 0.55, 0.6, 8, 0x9b9a93, wx, 0.55, wz); g.cyl(0.38, 0.38, 0.05, 8, 0x3a7ea8, wx, 0.86, wz);
        g.box(0.08, 1.0, 0.08, 0x7a5232, wx - 0.45, 1.3, wz); g.box(0.08, 1.0, 0.08, 0x7a5232, wx + 0.45, 1.3, wz); g.box(1.1, 0.08, 0.5, 0x8a6136, wx, 1.85, wz);
      }
      const post = v === 3 ? 0x9b9a93 : 0x7a5232, rail = v === 3 ? 0x8b8a84 : 0x8a6136;
      for (let i = 0; i <= 8; i++) {
        const t = -S / 2 + i * S / 8;
        for (const [x, z] of [[t, -S / 2], [t, S / 2], [-S / 2, t], [S / 2, t]]) g.box(v === 3 ? 0.24 : 0.15, 0.9, v === 3 ? 0.24 : 0.15, post, x, 0.45, z);
      }
      for (const [x, z, ry] of [[0, -S / 2, 0], [0, S / 2, 0], [-S / 2, 0, Math.PI / 2], [S / 2, 0, Math.PI / 2]]) { g.box(S, 0.1, 0.08, rail, x, 0.7, z, 0, ry, 0); g.box(S, 0.1, 0.08, rail, x, 0.35, z, 0, ry, 0); }
      g.box(0.1, 2, 0.1, 0x7a5232, S / 2 - 1.2, 1, S / 2 - 1.2); g.box(1.2, 0.1, 0.1, 0x7a5232, S / 2 - 1.2, 1.5, S / 2 - 1.2);
      g.box(0.4, 0.5, 0.25, fc, S / 2 - 1.2, 1.5, S / 2 - 1.2); g.ico(0.2, 0xe8c45a, S / 2 - 1.2, 2.0, S / 2 - 1.2); g.cone(0.3, 0.25, 6, 0x8a6136, S / 2 - 1.2, 2.2, S / 2 - 1.2);
      break;
    }
    case 'wall_stone': case 'wall_iron': case 'wall_obsidian': {
      const iron = type === 'wall_iron', obs = type === 'wall_obsidian';
      const H = BUILDINGS[type].height;
      const bodyC = obs ? 0x181022 : iron ? 0x9b9a93 : 0xa6a59e;
      const obsBlock = (i) => [0x1c122a, 0x26173a, 0x140d1e][i % 3];
      g.box(4.0, H, 1.22, bodyC, 0, H / 2, 0);
      const rows = obs ? 5 : 4;
      for (let y = 0; y < rows; y++) for (let x = 0; x < 3; x++) {
        const off = y % 2 ? 0.65 : 0; const bx = -1.35 + x * 1.3 + off; if (bx > 1.6) continue;
        const bc = obs ? obsBlock(x + y) : stone();
        g.box(1.22, 0.78, 0.09, bc, bx, 0.44 + y * 0.84, 0.62); g.box(1.22, 0.78, 0.09, bc, bx, 0.44 + y * 0.84, -0.62);
      }
      if (obs) {
        // обсидиановый цоколь, вертикальные контрфорсы и прожилки фиолетового кристалла
        g.box(4.02, 0.75, 1.36, 0x110a1a, 0, 0.37, 0);
        g.box(3.98, 0.14, 1.32, 0x7b3fe4, 0, 1.65, 0);
        g.box(3.98, 0.14, 1.32, 0x622cc2, 0, H - 0.9, 0);
        for (const px of [-1.45, 0, 1.45]) {
          g.box(0.42, H - 0.2, 1.42, 0x291840, px, H / 2, 0);
          g.oct(0.11, 0x9c64ff, px, H * 0.56, 0.72, 0, 0, 0, 0.8, 1.5, 0.6);
          g.oct(0.11, 0x9c64ff, px, H * 0.56, -0.72, 0, 0, 0, 0.8, 1.5, 0.6);
        }
      }
      // зубцы — отдельной сеткой: под платформой их прячут, а стена получает каменный пояс-опору
      const mg = new GB(9 + (o.seed || 0));
      for (let i = 0; i < 3; i++) mg.box(obs ? 0.86 : 0.8, obs ? 0.72 : 0.6, 1.34, obs ? 0x241536 : iron ? 0x9b9a93 : stone(), -1.4 + i * 1.4, H + (obs ? 0.36 : 0.3), 0);
      if (iron) for (let i = 0; i < 5; i++) mg.cone(0.08, 0.4, 4, 0x8a9199, -1.6 + i * 0.8, H + 0.8, 0);
      if (obs) for (let i = 0; i < 3; i++) {
        mg.box(0.88, 0.1, 1.36, 0x7b3fe4, -1.4 + i * 1.4, H + 0.72, 0);
        mg.cone(0.11, 0.48, 4, 0xb589ff, -1.4 + i * 1.4, H + 0.98, 0);
      }
      parts.merlons = mg.mesh(); parts.merlons.castShadow = true; grp.add(parts.merlons);
      const bg = new GB(11);
      bg.box(4.02, 0.35, 1.34, obs ? 0x2f1848 : iron ? 0x7c838c : 0x8f8e87, 0, H - 0.18, 0);
      for (let i = 0; i < 4; i++) bg.box(0.5, 0.5, 1.38, obs ? 0x201033 : iron ? 0x6c757e : 0x85827a, -1.5 + i * 1.0, H - 0.6, 0);
      parts.band = bg.mesh(); parts.band.visible = false; grp.add(parts.band);
      if (iron) {
        g.box(3.98, 1.0, 1.28, 0xaeb5bd, 0, 1.2, 0);
        for (let i = 0; i < 5; i++) g.box(0.1, 0.1, 1.34, 0x59626b, -1.6 + i * 0.8, 1.2, 0);
      }
      break;
    }
    case 'gate': {
      const H = 4;
      g.box(0.9, H, 1.4, 0xa6a59e, -1.75, H / 2, 0); g.box(0.9, H, 1.4, 0xa6a59e, 1.75, H / 2, 0);
      g.box(4.4, 0.7, 1.4, 0x9b9a93, 0, H - 0.35, 0);
      g.box(1.1, 0.5, 1.5, 0x8f8e87, -1.75, H + 0.25, 0); g.box(1.1, 0.5, 1.5, 0x8f8e87, 1.75, H + 0.25, 0);
      flagPole(g, fc, -1.75, H + 0.5, 0, 1.6);
      const door = (side) => {
        const pv = new THREE.Group(); pv.position.set(side * 1.3, 0, 0);
        const d = new GB(3);
        d.box(1.28, 3.2, 0.25, 0x8a5a32, -side * 0.65, 1.6, 0);
        for (let i = 0; i < 3; i++) d.box(1.3, 0.16, 0.3, 0x5c3a1e, -side * 0.65, 0.5 + i * 1.1, 0);
        d.box(0.12, 0.12, 0.34, 0x3a4249, -side * 1.15, 1.6, 0);
        const m = d.mesh(); pv.add(m); grp.add(pv); return pv;
      };
      parts.doorL = door(-1); parts.doorR = door(1);
      break;
    }
    case 'gate_iron': {
      const H = BUILDINGS.gate_iron.height;
      g.box(0.9, H, 1.4, 0x8f969e, -1.75, H / 2, 0); g.box(0.9, H, 1.4, 0x8f969e, 1.75, H / 2, 0);
      for (const sx of [-1.75, 1.75]) for (let y = 0; y < 4; y++) g.box(0.96, 0.1, 1.46, 0x59626b, sx, 0.6 + y * 1.0, 0);
      g.box(4.4, 0.8, 1.5, 0x7c838c, 0, H - 0.4, 0);
      for (let i = 0; i < 6; i++) g.cone(0.09, 0.45, 4, 0xaeb5bd, -1.9 + i * 0.76, H + 0.2, 0);
      g.box(1.1, 0.5, 1.6, 0x6c757e, -1.75, H + 0.25, 0); g.box(1.1, 0.5, 1.6, 0x6c757e, 1.75, H + 0.25, 0);
      flagPole(g, fc, 1.75, H + 0.5, 0, 1.6);
      const door = (side) => {
        const pv = new THREE.Group(); pv.position.set(side * 1.3, 0, 0);
        const d = new GB(4);
        d.box(1.28, 3.5, 0.22, 0x5c636b, -side * 0.65, 1.75, 0);
        for (let i = 0; i < 4; i++) d.box(0.08, 3.5, 0.3, 0xb9c0c8, -side * (0.12 + i * 0.36), 1.75, 0);
        for (let i = 0; i < 3; i++) d.box(1.3, 0.14, 0.3, 0x3a4249, -side * 0.65, 0.5 + i * 1.25, 0);
        d.box(0.14, 0.14, 0.36, 0xd9a520, -side * 1.15, 1.7, 0);
        const m = d.mesh(); pv.add(m); grp.add(pv); return pv;
      };
      parts.doorL = door(-1); parts.doorR = door(1);
      break;
    }
    case 'gate_obsidian': {
      const H = BUILDINGS.gate_obsidian.height;
      g.box(0.95, H, 1.48, 0x1a1126, -1.75, H / 2, 0); g.box(0.95, H, 1.48, 0x1a1126, 1.75, H / 2, 0);
      for (const sx of [-1.75, 1.75]) {
        for (let y = 0; y < 4; y++) g.box(1.02, 0.12, 1.54, 0x7b3fe4, sx, 0.7 + y * 1.08, 0);
        g.box(1.18, 0.55, 1.68, 0x2b1844, sx, H + 0.28, 0);
        g.oct(0.24, 0xb589ff, sx, H + 0.8, 0, 0, 0, 0, 0.85, 1.7, 0.85);
      }
      g.box(4.5, 0.9, 1.58, 0x241438, 0, H - 0.45, 0);
      g.box(4.54, 0.14, 1.62, 0x7b3fe4, 0, H - 0.88, 0);
      for (let i = 0; i < 5; i++) g.cone(0.11, 0.5, 4, 0x9c64ff, -1.6 + i * 0.8, H + 0.25, 0);
      flagPole(g, fc, 1.75, H + 0.6, 0, 1.8);
      const door = (side) => {
        const pv = new THREE.Group(); pv.position.set(side * 1.3, 0, 0);
        const d = new GB(5);
        d.box(1.28, 4.1, 0.24, 0x130b1d, -side * 0.65, 2.05, 0);
        for (let i = 0; i < 4; i++) d.box(0.08, 4.1, 0.32, 0x4b247a, -side * (0.14 + i * 0.35), 2.05, 0);
        for (let i = 0; i < 3; i++) d.box(1.3, 0.16, 0.32, 0x7b3fe4, -side * 0.65, 0.6 + i * 1.35, 0);
        d.oct(0.16, 0xc7a0ff, -side * 1.1, 2.05, 0);
        const m = d.mesh(); pv.add(m); grp.add(pv); return pv;
      };
      parts.doorL = door(-1); parts.doorR = door(1);
      break;
    }
    case 'tower': {
      g.cyl(1.9, 2.2, 6.2, 8, 0xa6a59e, 0, 3.1, 0, 0, Math.PI / 8, 0);
      for (let y = 0; y < 6; y++) g.cyl(2.0 + (6 - y) * 0.04, 2.0 + (6 - y) * 0.04, 0.06, 8, 0x8f8e87, 0, 0.6 + y, 0, 0, Math.PI / 8, 0);
      g.box(0.9, 1.6, 0.1, 0x3d2614, 0, 0.8, 2.12);
      g.cyl(2.5, 2.4, 0.35, 8, 0x8a5a32, 0, 6.35, 0, 0, Math.PI / 8, 0);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.box(0.3, 0.8, 0.3, 0x7a5232, Math.cos(a) * 2.3, 6.9, Math.sin(a) * 2.3); }
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; g.box(0.2, 2.2, 0.2, 0x6b4a2a, Math.cos(a) * 2.1, 7.6, Math.sin(a) * 2.1); }
      g.cone(3.1, 2.0, 8, 0xa14b38, 0, 9.6, 0, 0, Math.PI / 8, 0);
      flagPole(g, fc, 0, 10.4, 0, 1.4);
      for (let i = 0; i < 7; i++) g.box(0.9, 0.08, 0.1, 0x8a6136, 0, 0.5 + i * 0.85, -2.25);
      g.box(0.08, 6.2, 0.1, 0x6b4a2a, -0.45, 3.1, -2.25); g.box(0.08, 6.2, 0.1, 0x6b4a2a, 0.45, 3.1, -2.25);
      break;
    }
    case 'spikes': {
      // полоса шипов во всю длину стены (4 × 1.4): два бруса и частокол заострённых кольев
      g.box(4, 0.22, 0.28, 0x6b4a2a, 0, 0.14, 0.42); g.box(4, 0.22, 0.28, 0x6b4a2a, 0, 0.14, -0.42);
      g.cyl(0.2, 0.2, 4.1, 6, 0x7a5232, 0, 0.32, 0, 0, 0, Math.PI / 2);
      for (let i = 0; i < 9; i++) {
        const x = -1.8 + i * 0.45;
        g.cyl(0.02, 0.13, 1.9, 5, i % 2 ? 0xb07a45 : 0xa0703c, x, 0.9, 0.3, 0.55, 0, 0);
        g.cyl(0.02, 0.13, 1.9, 5, i % 2 ? 0xa0703c : 0xb07a45, x + 0.22, 0.9, -0.3, -0.55, 0, 0);
        g.cyl(0.02, 0.1, 1.2, 5, 0x9a6a38, x + 0.1, 0.75, 0, 0, 0, (i % 2 ? 1 : -1) * 0.15);
      }
      break;
    }
    case 'medic': {
      // медпункт: белый шатёр с красным крестом
      g.box(6, 0.3, 5, 0x9b9a93, 0, 0.15, 0);
      g.box(5.4, 2.4, 4.4, 0xeeeae0, 0, 1.5, 0);
      g.box(5.8, 0.18, 2.9, 0xd9d4c6, 0, 3.15, 1.15, 0.55, 0, 0);
      g.box(5.8, 0.18, 2.9, 0xcfcabb, 0, 3.15, -1.15, -0.55, 0, 0);
      for (const sx of [-1, 1]) { g.box(0.12, 1.1, 0.42, 0xd23a3a, sx * 2.72, 1.8, 0); g.box(0.12, 0.42, 1.1, 0xd23a3a, sx * 2.72, 1.8, 0); }
      g.box(1.1, 0.42, 0.12, 0xd23a3a, 0, 2.0, 2.22); g.box(0.42, 1.1, 0.12, 0xd23a3a, 0, 2.0, 2.22);
      g.box(1.2, 1.7, 0.1, 0x8a5a32, 1.6, 0.95, 2.22);
      flagPole(g, fc, -2.5, 0.3, 2.0, 3.6);
      break;
    }
    case 'outpost': {
      // аванпост: каменная башня-опора с малым кристаллом и флагами владельца (растёт с уровнем)
      const L = o.level || 1;
      g.cyl(3.3, 3.5, 0.6, 8, 0x9b9a93, 0, 0.3, 0, 0, Math.PI / 8, 0);
      g.cyl(2.2, 2.6, 4.2, 8, 0xa6a59e, 0, 2.7, 0, 0, Math.PI / 8, 0);
      for (let y = 0; y < 4; y++) g.cyl(2.35 + (4 - y) * 0.06, 2.35 + (4 - y) * 0.06, 0.07, 8, 0x8f8e87, 0, 1.2 + y, 0, 0, Math.PI / 8, 0);
      g.cyl(2.8, 2.6, 0.4, 8, 0x8f8e87, 0, 5.0, 0, 0, Math.PI / 8, 0);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.box(0.5, 0.7, 0.5, stone(), Math.cos(a) * 2.55, 5.5, Math.sin(a) * 2.55); }
      g.box(4.6, 0.06, 0.6, fc, 0, 3.4, 0);
      g.box(1.0, 1.8, 0.1, 0x3d2614, 0, 1.4, 2.45);
      for (let i = 0; i < L + 1; i++) { const a = i / (L + 1) * Math.PI * 2 + 0.4; flagPole(g, fc, Math.cos(a) * 3.0, 0.6, Math.sin(a) * 3.0, 3.6); }
      if (L >= 2) for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; g.box(0.6, 2.6, 0.6, stone(), Math.cos(a) * 3.2, 1.6, Math.sin(a) * 3.2); g.oct(0.3, 0x6fb5f0, Math.cos(a) * 3.2, 3.2, Math.sin(a) * 3.2); }
      if (L >= 3) g.cyl(2.9, 2.9, 0.12, 8, 0xf2c24a, 0, 5.25, 0, 0, Math.PI / 8, 0);
      const crystal = new THREE.Mesh(heartGeo, heartMat);
      crystal.castShadow = true; crystal.position.y = 6.8; crystal.scale.setScalar(0.55 + L * 0.08);
      grp.add(crystal); parts.crystal = crystal;
      break;
    }
    case 'mine_flag': {
      // флаг владельца у входа в вырытую шахту
      g.cyl(0.5, 0.6, 0.3, 6, 0x8f8e87, 0, 0.15, 0);
      g.cyl(0.08, 0.1, 3.4, 6, 0x6b4a2a, 0, 1.8, 0);
      g.box(1.3, 0.8, 0.05, fc, 0.68, 3.0, 0);
      g.box(0.3, 0.3, 0.06, 0xf2c24a, 0.68, 3.0, 0);
      break;
    }
    case 'platform_stone': case 'platform_iron': case 'platform_slab': case 'platform_slab_iron': {
      const iron = type === 'platform_iron' || type === 'platform_slab_iron', slab = !!BUILDINGS[type].legless, H = BUILDINGS[type].height;
      const c1 = iron ? (slab ? 0xb8bfc7 : 0xaeb5bd) : slab ? 0x9c9a92 : 0xa6a59e, c2 = iron ? 0x7c838c : 0x8f8e87;
      // настил на высоте H; столбы уходят глубоко вниз — до земли под платформой (лишнее скрыто рельефом/стеной).
      // Платформа на стене/платформе — столбы ровно до опоры; настил без опор — без столбов
      const PL = o.onTop ? H : H + 9;
      if (!slab) for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) g.box(0.5, PL, 0.5, c2, x, H - PL / 2, z);
      else for (const x of [-1.2, 0, 1.2]) g.box(0.25, 0.12, 3.8, c2, x, 0.06, 0);
      g.box(4, 0.4, 4, c1, 0, H - 0.2, 0);
      for (let i = 0; i < 4; i++) g.box(4, 0.02, 0.06, c2, 0, H + 0.005, -1.5 + i * 1.0);
      // бортики — отдельно: у соседних платформ общий край открыт
      const rails = [];
      for (const [x, z, ry] of [[0, 1.9, 0], [0, -1.9, 0], [1.9, 0, Math.PI / 2], [-1.9, 0, Math.PI / 2]]) {
        const rg = new GB(13); rg.box(4, 0.45, 0.2, c2, 0, 0, 0); const m = rg.mesh(vcMat); m.position.set(x, H + 0.22, z); m.rotation.y = ry; grp.add(m); rails.push(m);
      }
      parts.rails = rails;
      if (iron && !slab) for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) g.box(0.12, 0.12, 0.7, 0x59626b, x, H - 0.7, z);
      if (iron && slab) for (const [x, z] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) g.cyl(0.09, 0.09, 0.05, 6, 0x59626b, x, H + 0.02, z);
      break;
    }
    case 'ladder': {
      const H = 3.6;
      g.box(0.12, H + 0.3, 0.12, 0x7a5232, -0.42, H / 2, 0, -0.18, 0, 0);
      g.box(0.12, H + 0.3, 0.12, 0x7a5232, 0.42, H / 2, 0, -0.18, 0, 0);
      for (let i = 0; i < 8; i++) { const y = 0.3 + i * 0.45; g.box(0.84, 0.08, 0.1, 0x9a6a38, 0, y, -Math.tan(0.18) * (y - H / 2)); }
      break;
    }
    case 'forge_1': {
      // 0.16: Горн — каменный очаг с купольной кладкой, ручные меха, наковальня и тигель
      g.box(4.2, 0.4, 3.8, 0x7d7c76, 0, 0.2, 0, 0, 0, 0, 0.02);
      g.box(2.8, 1.3, 2.4, 0x8b8a84, 0, 1.05, -0.3);
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.box(0.5, 0.36, 0.32, stone(), Math.cos(a) * 1.15, 1.85, -0.3 + Math.sin(a) * 1.0, 0, -a, 0); }
      g.add(new THREE.SphereGeometry(1.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x9b9a93, 0, 1.95, -0.3, 0, 0, 0, 1, 0.95, 0.9, 0.03);
      g.cyl(0.32, 0.4, 1.9, 8, 0x8b8a84, 0, 3.6, -0.5); g.cyl(0.42, 0.42, 0.18, 8, 0x6f6e68, 0, 4.55, -0.5);
      g.box(1.0, 0.8, 0.3, 0x1a1210, 0, 1.25, 0.92);                       // устье горна
      g.box(1.3, 0.16, 0.5, 0x6f6e68, 0, 1.72, 0.95);
      // меха: кожаный мешок между досками и рычаг
      g.box(0.7, 0.12, 1.3, 0x8a5a32, -1.82, 0.9, -0.2, 0, 0, 0.1); g.box(0.64, 0.4, 1.2, 0x6b3f22, -1.82, 1.1, -0.2, 0, 0, 0.1); g.box(0.7, 0.1, 1.3, 0x8a5a32, -1.82, 1.32, -0.2, 0, 0, 0.18);
      g.cyl(0.06, 0.06, 0.5, 6, 0x59626b, -1.48, 1.05, -0.2, 0, 0, Math.PI / 2); g.box(0.1, 0.1, 1.6, 0x6b4426, -1.82, 1.85, 0.3, -0.5, 0, 0);
      // наковальня и тигель с расплавом
      g.box(0.5, 0.6, 0.5, 0x6b4426, 1.4, 0.7, 1.1); g.box(0.9, 0.22, 0.4, 0x3f434a, 1.4, 1.1, 1.1); g.cone(0.2, 0.42, 4, 0x3f434a, 1.95, 1.12, 1.1, 0, 0, -Math.PI / 2);
      g.cyl(0.32, 0.24, 0.42, 10, 0x4b545c, -0.9, 0.62, 1.3);
      g.box(0.9, 0.5, 0.06, fc, 1.6, 2.0, -1.5);
      const f = new GB(81);
      f.box(0.8, 0.5, 0.06, 0xff6a1a, 0, 1.2, 1.08); f.cone(0.3, 0.6, 5, 0xffb347, -0.15, 1.2, 1.0); f.cone(0.22, 0.45, 5, 0xffe08a, 0.2, 1.15, 1.02);
      f.cyl(0.24, 0.24, 0.05, 10, 0xff8a2a, -0.9, 0.85, 1.3);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'forge_2': {
      // Кузнечный горн: кирпичная печь с железными обручами, высокая труба, двое мехов, изумрудные вставки
      g.box(4.8, 0.45, 4.2, 0x6f6e68, 0, 0.22, 0, 0, 0, 0, 0.02);
      g.box(3.2, 2.0, 2.6, 0x9a5a44, 0, 1.45, -0.4);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) g.box(0.74, 0.34, 0.06, (x + y) % 2 ? 0xa86650 : 0x8e4e3a, -1.15 + x * 0.78 + (y % 2) * 0.2 - 0.1, 0.65 + y * 0.4, 0.93);
      for (const y of [0.9, 1.7, 2.4]) g.box(3.3, 0.1, 2.7, 0x4b545c, 0, y, -0.4);
      g.box(3.4, 0.3, 2.8, 0x6f6e68, 0, 2.6, -0.4);
      g.cyl(0.42, 0.52, 2.4, 8, 0x8e4e3a, 0.8, 3.9, -0.9); g.cyl(0.55, 0.55, 0.22, 8, 0x4b545c, 0.8, 5.1, -0.9);
      g.box(1.2, 1.0, 0.3, 0x150e0c, 0, 1.4, 0.98); g.box(1.5, 0.2, 0.5, 0x4b545c, 0, 2.0, 1.0);
      for (const sx of [-1, 1]) { g.box(0.8, 0.12, 1.3, 0x8a5a32, sx * 2.05, 0.95, -0.3, 0, 0, sx * 0.1); g.box(0.74, 0.44, 1.2, 0x6b3f22, sx * 2.05, 1.17, -0.3, 0, 0, sx * 0.1); g.box(0.8, 0.1, 1.3, 0x8a5a32, sx * 2.05, 1.42, -0.3, 0, 0, sx * 0.16); g.cyl(0.06, 0.06, 0.6, 6, 0x59626b, sx * 1.62, 1.1, -0.3, 0, 0, Math.PI / 2); }
      for (const sx of [-1, 1]) g.oct(0.16, 0x2fcf7a, sx * 1.0, 2.25, 0.95);
      g.box(0.6, 0.7, 0.6, 0x6b4426, 1.6, 0.8, 1.45); g.box(1.0, 0.24, 0.44, 0x3f434a, 1.6, 1.27, 1.45); g.cone(0.22, 0.45, 4, 0x3f434a, 2.2, 1.29, 1.45, 0, 0, -Math.PI / 2);
      g.cyl(0.36, 0.28, 0.46, 10, 0x4b545c, -1.4, 0.68, 1.5);
      g.box(0.9, 0.5, 0.06, fc, -1.0, 2.2, -1.72);
      const f = new GB(82);
      f.box(1.0, 0.6, 0.06, 0xff5a1a, 0, 1.35, 1.14); f.cone(0.34, 0.7, 5, 0xffb347, -0.2, 1.4, 1.05); f.cone(0.25, 0.5, 5, 0xffe08a, 0.22, 1.3, 1.08);
      f.cyl(0.28, 0.28, 0.05, 10, 0xff8a2a, -1.4, 0.93, 1.5); f.cyl(0.4, 0.4, 0.06, 8, 0xff7a2a, 0.8, 5.22, -0.9);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'forge_3': {
      // Древний горн: круглое святилище — колонны с рунами, чаша-тигель с сиянием цинубия и флюрита, алмазный шпиль
      g.cyl(3.3, 3.4, 0.5, 16, 0x5a5468, 0, 0.25, 0);
      g.cyl(2.9, 3.0, 0.3, 16, 0x6c6680, 0, 0.62, 0);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2, x = Math.cos(a) * 2.55, z = Math.sin(a) * 2.55;
        g.cyl(0.24, 0.3, 4.2, 8, 0x7a7490, x, 2.85, z); g.box(0.6, 0.24, 0.6, 0x5a5468, x, 5.05, z, 0, a, 0);
        g.box(0.06, 0.5, 0.2, i % 2 ? 0x2f7dff : 0xff6fb5, x * 1.11, 2.4, z * 1.11, 0, -a, 0);
      }
      g.cyl(2.95, 2.95, 0.3, 16, 0x5a5468, 0, 5.3, 0);
      g.cone(2.8, 1.2, 16, 0x4a4060, 0, 6.05, 0);
      g.oct(0.4, 0x8be9f5, 0, 6.95, 0, 0, 0, 0, 0.8, 1.6, 0.8);
      g.cyl(1.1, 0.7, 1.0, 12, 0x3a3448, 0, 1.25, 0); g.cyl(1.25, 1.25, 0.16, 12, 0x8a8298, 0, 1.78, 0);   // чаша
      g.cyl(0.18, 0.18, 3.5, 6, 0x3a3448, 0, 3.55, 0);                    // цепь-вытяжка
      g.box(0.9, 0.5, 0.06, fc, 0, 4.0, 2.9);
      const f = new GB(83);
      f.cyl(1.0, 1.0, 0.06, 12, 0x2f7dff, 0, 1.8, 0); f.cone(0.45, 0.9, 6, 0xff6fb5, 0.3, 2.2, 0.1); f.cone(0.35, 0.7, 6, 0x7fb4ff, -0.3, 2.15, -0.15); f.cone(0.22, 0.55, 6, 0xffe0f0, 0, 2.15, 0.25);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'catapult': {
      // 0.16: катапульта — массивная рама на 4 колёсах; поворотная часть (parts.barrel) с А-стойками,
      // метательный рычаг на оси (parts.arm) с ковшом и противовесом; parts.load — камень в ковше
      const wood = 0x8a5a32, dark = 0x6b4426, iron = 0x3f434a;
      for (const sx of [-1.75, 1.75]) g.box(0.4, 0.4, 5.2, dark, sx, 0.75, 0);
      for (const sz of [-2.2, -0.7, 0.7, 2.2]) g.box(3.9, 0.3, 0.34, wood, 0, 0.8, sz);
      for (const sx of [-2.0, 2.0]) for (const sz of [-1.7, 1.7]) { g.cyl(0.62, 0.62, 0.22, 14, 0x5c3a1e, sx, 0.62, sz, 0, 0, Math.PI / 2); g.cyl(0.18, 0.18, 0.3, 8, iron, sx, 0.62, sz, 0, 0, Math.PI / 2); for (let k = 0; k < 4; k++) g.box(0.06, 1.1, 0.1, dark, sx, 0.62, sz, k * Math.PI / 4, 0, 0); }
      g.cyl(1.3, 1.3, 0.2, 14, 0x7a4f2a, 0, 1.05, 0);
      const T = new GB(84);
      T.box(3.0, 0.3, 3.4, wood, 0, 0.15, 0);
      for (const sx of [-1, 1]) {
        T.box(0.3, 3.0, 0.3, dark, sx * 1.0, 1.65, -0.55, 0.32, 0, 0); T.box(0.3, 3.0, 0.3, dark, sx * 1.0, 1.65, 0.75, -0.42, 0, 0);
        T.box(0.34, 0.4, 0.5, iron, sx * 1.0, 3.05, 0.05);
      }
      T.box(2.3, 0.22, 0.3, wood, 0, 3.2, 0.05);                         // перекладина-упор
      T.cyl(0.13, 0.13, 2.4, 8, iron, 0, 2.55, 0.05, 0, 0, Math.PI / 2);   // ось рычага
      T.box(0.5, 0.4, 0.6, dark, 0, 0.5, -1.4);                           // ворот
      T.cyl(0.25, 0.25, 1.6, 8, 0x5c3a1e, 0, 0.75, -1.4, 0, 0, Math.PI / 2);
      for (let k = 0; k < 3; k++) T.ico(0.3, k % 2 ? 0x5a4a40 : 0x8a8780, -1.1 + k * 0.35, 0.5, 1.45, 1, 0.85, 1, 0.05);   // запас снарядов
      const turret = new THREE.Group(); turret.position.y = 1.1;
      const tm = T.mesh(); turret.add(tm);
      const A = new GB(85);
      A.box(0.34, 0.34, 4.0, wood, 0, 0, -0.6);                           // рычаг: короткое плечо вперёд, длинное назад
      A.box(0.42, 0.1, 3.6, iron, 0, 0.2, -0.6);
      A.box(1.0, 0.9, 0.9, 0x6f6e68, 0, -0.55, 1.35);                     // противовес (ящик с камнями)
      for (const y of [-0.2, -0.9]) A.box(1.06, 0.08, 0.96, iron, 0, y, 1.35);
      A.cyl(0.5, 0.36, 0.4, 10, dark, 0, 0.18, -2.6);                    // ковш
      const arm = A.mesh(); const armG = new THREE.Group(); armG.add(arm); armG.position.set(0, 2.55, 0.05); turret.add(armG);
      const ld = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshLambertMaterial({ color: 0x8a8780, flatShading: true }));
      ld.position.set(0, 0.5, -2.6); ld.castShadow = true; arm.add(ld);
      grp.add(turret);
      parts.barrel = turret; parts.arm = armG; parts.load = ld;
      flagPole(g, fc, -1.75, 0.95, -2.3, 2.2);
      break;
    }
    case 'pile': {
      // 0.16: балка-свая: брус вбит в дно, верх — у самой воды; оковка и скобы под настил
      g.box(0.9, 4.2, 0.9, 0x7a4f2a, 0, -2.0, 0);
      for (let k = 0; k < 3; k++) g.box(0.05, 4.0, 0.05, 0x5c3a1e, -0.3 + k * 0.3, -2.0, 0.46);
      g.box(0.98, 0.14, 0.98, 0x3f434a, 0, 0.0, 0);
      g.box(1.1, 0.1, 1.1, 0x8a5a32, 0, 0.12, 0);
      g.box(0.96, 0.08, 0.96, 0x2e5f80, 0, -0.32, 0);                     // мокрый тёмный пояс у воды
      break;
    }
    case 'cannon': {
      g.box(1.3, 0.5, 2.0, 0x8a5a32, 0, 0.55, 0);
      g.box(0.25, 0.7, 1.4, 0x7a4a2a, -0.55, 0.95, -0.1); g.box(0.25, 0.7, 1.4, 0x7a4a2a, 0.55, 0.95, -0.1);
      for (const sx of [-0.75, 0.75]) for (const sz of [-0.6, 0.6]) { g.cyl(0.42, 0.42, 0.14, 10, 0x5c3a1e, sx, 0.42, sz, 0, 0, Math.PI / 2); g.cyl(0.12, 0.12, 0.18, 6, 0x3a4249, sx, 0.42, sz, 0, 0, Math.PI / 2); }
      for (let i = 0; i < 4; i++) g.ico(0.13, 0x2b2b2b, -0.4 + (i % 2) * 0.28, 0.2, -1.3 - Math.floor(i / 2) * 0.25);
      const b = new GB(4);
      b.cyl(0.24, 0.3, 2.0, 10, 0x3a4249, 0, 0, 0.5, Math.PI / 2, 0, 0);
      b.cyl(0.32, 0.32, 0.18, 10, 0x2b3137, 0, 0, 1.45, Math.PI / 2, 0, 0);
      b.cyl(0.34, 0.34, 0.25, 10, 0x2b3137, 0, 0, -0.45, Math.PI / 2, 0, 0);
      b.ico(0.22, 0x2b3137, 0, 0, -0.65);
      const barrel = b.mesh(vcMat); barrel.position.set(0, 1.25, 0); barrel.rotation.x = -0.15;
      const pivot = new THREE.Group(); pivot.add(barrel); grp.add(pivot);
      parts.barrel = pivot;
      break;
    }
    case 'workbench': {
      // ---- верстак: массивная столешница из досок, тиски, стойка с инструментами, точило
      const TW = 3.2, TD = 1.7, TY = 1.02;
      const plank = [0xb88250, 0xa8743f, 0xc08a56, 0xae7a46];
      for (let i = 0; i < 4; i++) g.box(TW, 0.14, TD / 4 - 0.02, plank[i], 0, TY, -TD / 2 + TD / 8 + i * TD / 4);
      g.box(TW + 0.06, 0.1, 0.12, 0x7a4f2a, 0, TY - 0.11, TD / 2 - 0.02);     // фартук
      g.box(TW + 0.06, 0.1, 0.12, 0x7a4f2a, 0, TY - 0.11, -TD / 2 + 0.02);
      for (const [x, z] of [[-1.42, -0.7], [1.42, -0.7], [-1.42, 0.7], [1.42, 0.7]]) {
        g.box(0.2, TY - 0.07, 0.2, 0x7a4f2a, x, (TY - 0.07) / 2, z);
        g.box(0.26, 0.08, 0.26, 0x5c3a1e, x, 0.04, z);
      }
      g.box(0.12, 0.12, TD - 0.2, 0x6b4426, -1.42, 0.32, 0); g.box(0.12, 0.12, TD - 0.2, 0x6b4426, 1.42, 0.32, 0);
      g.box(TW - 0.3, 0.12, 0.12, 0x6b4426, 0, 0.32, 0.7); g.box(TW - 0.3, 0.12, 0.12, 0x6b4426, 0, 0.32, -0.7);
      for (let i = 0; i < 5; i++) g.box(TW - 0.4, 0.05, 0.26, i % 2 ? 0x9a6a38 : 0x8f6034, 0, 0.4, -0.56 + i * 0.28);   // нижняя полка
      // на полке: доски и ящик с гвоздями
      g.box(1.3, 0.08, 0.22, 0xd2a06a, -0.6, 0.47, 0.2, 0, 0.05, 0); g.box(1.2, 0.08, 0.22, 0xc8955e, -0.55, 0.55, 0.22, 0, -0.08, 0);
      g.box(0.5, 0.22, 0.36, 0x8a5a32, 0.85, 0.54, -0.1); g.box(0.44, 0.04, 0.3, 0x5c3a1e, 0.85, 0.66, -0.1);
      for (let i = 0; i < 6; i++) g.box(0.03, 0.08, 0.03, 0x9aa1aa, 0.7 + (i % 3) * 0.1, 0.69, -0.18 + Math.floor(i / 3) * 0.14);
      // тиски на переднем правом углу
      g.box(0.36, 0.3, 0.26, 0x6c757e, 1.25, TY + 0.22, TD / 2 - 0.1);
      g.box(0.36, 0.3, 0.08, 0x59626b, 1.25, TY + 0.22, TD / 2 + 0.12);
      g.cyl(0.04, 0.04, 0.5, 6, 0x9aa1aa, 1.25, TY + 0.18, TD / 2 + 0.3, Math.PI / 2, 0, 0);
      g.cyl(0.025, 0.025, 0.46, 6, 0x9aa1aa, 1.25, TY + 0.18, TD / 2 + 0.52, 0, 0, Math.PI / 2);
      g.ico(0.04, 0x6c757e, 1.02, TY + 0.18, TD / 2 + 0.52); g.ico(0.04, 0x6c757e, 1.48, TY + 0.18, TD / 2 + 0.52);
      // на столешнице: заготовка, молоток, стамески, рубанок, стружка
      g.box(1.1, 0.12, 0.3, 0xd8a870, -0.3, TY + 0.13, 0.25, 0, 0.12, 0);
      g.box(0.36, 0.14, 0.16, 0x9a6a38, 0.45, TY + 0.14, 0.38, 0, -0.3, 0); g.box(0.12, 0.08, 0.06, 0x5c3a1e, 0.45, TY + 0.25, 0.38, 0, -0.3, 0); g.box(0.08, 0.04, 0.12, 0xb9c0c8, 0.32, TY + 0.08, 0.42, 0, -0.3, 0);
      g.cyl(0.035, 0.035, 0.55, 6, 0x6b4426, -1.0, TY + 0.1, 0.45, 0, 0.4, Math.PI / 2); g.box(0.16, 0.12, 0.08, 0x7c838c, -0.74, TY + 0.1, 0.34, 0, 0.4, 0);
      for (let i = 0; i < 3; i++) { g.cyl(0.025, 0.025, 0.22, 5, 0x8a5a32, -1.1 + i * 0.1, TY + 0.09, -0.35, Math.PI / 2, 0, 0); g.box(0.04, 0.02, 0.14, 0xb9c0c8, -1.1 + i * 0.1, TY + 0.09, -0.2); }
      for (let i = 0; i < 7; i++) g.box(0.1, 0.02, 0.05, 0xf0d2a0, -0.6 + r() * 1.0, TY + 0.08, 0.05 + r() * 0.5, 0, r() * 3, 0);
      // задняя стойка с инструментами
      g.box(0.14, 2.3, 0.14, 0x6b4426, -1.45, 1.15, -TD / 2 - 0.05); g.box(0.14, 2.3, 0.14, 0x6b4426, 1.45, 1.15, -TD / 2 - 0.05);
      g.box(TW - 0.1, 1.0, 0.06, 0xa0703c, 0, 1.68, -TD / 2 - 0.05);
      for (let i = 0; i < 4; i++) g.box(TW - 0.1, 0.02, 0.07, 0x8a5a32, 0, 1.25 + i * 0.28, -TD / 2 - 0.04);
      g.box(TW + 0.3, 0.1, 0.36, 0x7a4f2a, 0, 2.28, -TD / 2 + 0.05);     // козырёк-полка
      g.box(0.3, 0.26, 0.22, 0xb07a45, -1.0, 2.46, -TD / 2 + 0.05); g.box(0.24, 0.32, 0.22, 0x9c6a3c, -0.6, 2.49, -TD / 2 + 0.05);
      // пила
      g.box(0.62, 0.2, 0.015, 0xc9ced6, -0.75, 1.75, -TD / 2 + 0.0); g.box(0.16, 0.2, 0.05, 0x7a4f2a, -0.36, 1.78, -TD / 2 + 0.0);
      // молот
      g.cyl(0.03, 0.03, 0.6, 6, 0x8a5a32, -0.05, 1.7, -TD / 2 + 0.01); g.box(0.26, 0.12, 0.12, 0x6c757e, -0.05, 2.02, -TD / 2 + 0.03);
      // топор
      g.cyl(0.03, 0.03, 0.62, 6, 0x8a5a32, 0.35, 1.7, -TD / 2 + 0.01); g.box(0.2, 0.18, 0.04, 0xb9c0c8, 0.44, 1.94, -TD / 2 + 0.02);
      // клещи и угольник
      g.box(0.03, 0.4, 0.03, 0x59626b, 0.72, 1.75, -TD / 2 + 0.01, 0, 0, 0.12); g.box(0.03, 0.4, 0.03, 0x59626b, 0.78, 1.75, -TD / 2 + 0.01, 0, 0, -0.12);
      g.box(0.4, 0.04, 0.02, 0xd9a520, 1.12, 1.55, -TD / 2 + 0.0); g.box(0.04, 0.3, 0.02, 0xd9a520, 0.94, 1.68, -TD / 2 + 0.0);
      for (const x of [-0.75, -0.05, 0.35, 0.75, 1.1]) g.cyl(0.02, 0.02, 0.08, 4, 0x3a4249, x, 2.08, -TD / 2 + 0.03, Math.PI / 2, 0, 0);
      // фонарь
      g.box(0.04, 0.04, 0.3, 0x3a4249, 1.3, 2.2, -TD / 2 + 0.2);
      g.box(0.16, 0.22, 0.16, 0x3a4249, 1.3, 2.02, -TD / 2 + 0.35); g.box(0.12, 0.16, 0.12, 0xffd36b, 1.3, 2.02, -TD / 2 + 0.35);
      // цветная лента фракции
      g.box(0.5, 0.22, 0.02, fc, 1.15, 2.02, -TD / 2 - 0.1);
      // точило сбоку
      g.box(0.1, 0.7, 0.1, 0x6b4426, -1.85, 0.35, -0.25); g.box(0.1, 0.7, 0.1, 0x6b4426, -1.85, 0.35, 0.25);
      g.box(0.12, 0.08, 0.6, 0x7a4f2a, -1.85, 0.7, 0);
      g.cyl(0.32, 0.32, 0.1, 12, 0xa9a59a, -1.85, 0.95, 0, Math.PI / 2, 0, 0);
      g.cyl(0.03, 0.03, 0.66, 6, 0x59626b, -1.85, 0.95, 0, Math.PI / 2, 0, 0);
      g.box(0.04, 0.2, 0.04, 0x8a5a32, -1.85, 0.85, 0.36);
      break;
    }
    case 'furnace_basic': {
      // ---- простая печь: купол из колотого камня, арка топки, дымоход, поленница
      const rings = [[1.55, 0.0], [1.5, 0.42], [1.42, 0.84], [1.3, 1.26], [1.12, 1.68], [0.88, 2.1], [0.6, 2.5]];
      g.cyl(1.7, 1.8, 0.25, 10, 0x7d7c76, 0, 0.12, 0);
      rings.forEach(([R, y], li) => {
        const n = Math.max(6, Math.round(R * 6.5));
        for (let i = 0; i < n; i++) {
          const a = (i + (li % 2) * 0.5) / n * Math.PI * 2;
          const front = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)) - Math.PI / 2) < 0.55;
          if (front && li < 3) continue;           // проём топки (спереди, +z)
          const w = 2 * Math.PI * R / n * 1.02;
          g.box(w, 0.44, 0.42, stone(), Math.cos(a) * R, 0.46 + y, Math.sin(a) * R, 0, -a + Math.PI / 2, 0, 0.04);
        }
      });
      g.cyl(0.95, 1.25, 1.3, 10, 0x2a1f1a, 0, 0.9, 0);                 // тёмное нутро
      g.cyl(0.5, 0.62, 0.3, 8, 0x8e8e88, 0, 2.95, 0);
      // арка
      g.box(1.2, 0.3, 0.5, 0x8b8a84, 0, 1.62, 1.42); g.box(0.28, 1.3, 0.5, 0x8b8a84, -0.6, 0.92, 1.42); g.box(0.28, 1.3, 0.5, 0x8b8a84, 0.6, 0.92, 1.42);
      g.box(0.36, 0.3, 0.55, 0x9b9a93, 0, 1.82, 1.4);
      // дымоход
      g.cyl(0.32, 0.38, 0.9, 8, 0x8b8a84, 0, 3.4, 0); g.cyl(0.4, 0.4, 0.12, 8, 0x6f6e68, 0, 3.86, 0);
      // поленница и кочерга
      for (let i = 0; i < 3; i++) g.cyl(0.11, 0.11, 0.8, 6, i % 2 ? 0x9a6a38 : 0x8a5a32, -1.25 + i * 0.22, 0.38, 1.35, Math.PI / 2, 0.5, 0);
      g.cyl(0.11, 0.11, 0.8, 6, 0xa0703c, -1.14, 0.58, 1.38, Math.PI / 2, 0.5, 0);
      g.cyl(0.025, 0.025, 1.4, 5, 0x3a4249, 1.05, 0.75, 1.3, 0, 0, 0.35);
      g.box(0.4, 0.06, 0.3, fc, 0, 2.3, 1.32, -0.3, 0, 0);
      const f = new GB(71);
      f.box(0.85, 0.06, 0.5, 0xff5a1a, 0, 0.36, 1.05);
      f.cone(0.22, 0.6, 5, 0xff8a2a, -0.2, 0.68, 1.05); f.cone(0.26, 0.8, 5, 0xffb347, 0.08, 0.78, 1.0); f.cone(0.16, 0.45, 5, 0xffe08a, 0.25, 0.6, 1.1);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'furnace_improved': {
      // ---- улучшенная печь: кирпичный горн с железной дверцей, мехами и высокой трубой
      const W = 2.8, D = 2.6, H = 2.4;
      g.box(W + 0.4, 0.3, D + 0.4, 0x7d7c76, 0, 0.15, 0);
      const brick = () => pick([0xa5503a, 0x97472f, 0xb05a42, 0x8f4430], r);
      for (let y = 0; y < 8; y++) {
        const yy = 0.45 + y * 0.3, off = y % 2 ? 0.25 : 0;
        for (let x = -W / 2 + 0.25 + off; x < W / 2 - 0.1; x += 0.5) {
          const front = Math.abs(x) < 0.6 && y < 5;
          if (!front) g.box(0.48, 0.28, 0.1, brick(), x, yy, D / 2);
          g.box(0.48, 0.28, 0.1, brick(), x, yy, -D / 2);
        }
        for (let z = -D / 2 + 0.25 + off; z < D / 2 - 0.1; z += 0.5) { g.box(0.1, 0.28, 0.48, brick(), W / 2, yy, z); g.box(0.1, 0.28, 0.48, brick(), -W / 2, yy, z); }
      }
      g.box(W - 0.1, H, D - 0.1, 0x6e3424, 0, 0.3 + H / 2, 0);
      g.box(1.2, 1.5, 0.2, 0x2a1f1a, 0, 1.05, D / 2 - 0.02);
      g.box(W + 0.3, 0.22, D + 0.3, 0x5a636c, 0, 0.32 + H + 0.1, 0);                 // железная плита-крышка
      for (const y of [0.9, 1.9]) g.box(W + 0.14, 0.1, D + 0.14, 0x59626b, 0, y, 0);  // стяжные обручи
      for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.box(0.16, H + 0.1, 0.16, 0x4b545c, x * (W / 2 + 0.04), 0.3 + H / 2, z * (D / 2 + 0.04));
      // железная дверца с решёткой (приоткрыта)
      g.box(0.06, 1.3, 0.9, 0x4b545c, -0.7, 1.05, D / 2 + 0.45, 0, 0, 0);
      for (let i = 0; i < 4; i++) g.box(0.08, 0.06, 0.92, 0x6c757e, -0.68, 0.6 + i * 0.3, D / 2 + 0.45);
      g.box(0.1, 0.1, 0.18, 0xd9a520, -0.65, 1.05, D / 2 + 0.85);
      // зольник
      g.box(1.0, 0.25, 0.3, 0x3a4249, 0, 0.45, D / 2 + 0.12);
      // труба
      g.box(0.8, 2.6, 0.8, 0x97472f, 0.7, 0.32 + H + 1.4, -0.6);
      for (let y = 0; y < 8; y++) g.box(0.84, 0.03, 0.84, 0x7a3a28, 0.7, 0.32 + H + 0.3 + y * 0.32, -0.6);
      g.box(1.0, 0.2, 1.0, 0x5a636c, 0.7, 0.32 + H + 2.75, -0.6);
      // мехи
      g.box(0.2, 0.5, 0.9, 0x8a5a32, -W / 2 - 0.4, 0.75, 0.2, 0, 0, 0.1);
      g.box(0.5, 0.36, 0.86, 0x6b3f22, -W / 2 - 0.4, 0.92, 0.2, 0, 0, 0.1);
      g.cyl(0.06, 0.06, 0.5, 6, 0x59626b, -W / 2 - 0.05, 0.9, 0.2, 0, 0, Math.PI / 2);
      g.cyl(0.03, 0.03, 0.7, 5, 0x8a5a32, -W / 2 - 0.5, 1.3, 0.65, 0.5, 0, 0);
      // ящик угля и ведро руды
      g.box(0.7, 0.4, 0.6, 0x7a4f2a, W / 2 + 0.45, 0.5, 0.8); for (let i = 0; i < 6; i++) g.ico(0.12, 0x2b2a29, W / 2 + 0.3 + (i % 3) * 0.15, 0.75, 0.68 + Math.floor(i / 3) * 0.2, 1, 0.8, 1, 0.1);
      g.cyl(0.24, 0.2, 0.4, 8, 0x6c757e, W / 2 + 0.45, 0.5, -0.4); for (let i = 0; i < 3; i++) g.ico(0.1, 0xb5683c, W / 2 + 0.4 + i * 0.07, 0.74, -0.4 + (i - 1) * 0.08, 1, 0.8, 1, 0.1);
      flagPole(g, fc, -W / 2 + 0.2, 0.32 + H + 0.2, -D / 2 + 0.2, 1.3);
      const f = new GB(72);
      f.box(1.0, 0.06, 0.4, 0xff5a1a, 0, 0.42, D / 2 - 0.1);
      f.cone(0.24, 0.7, 5, 0xff8a2a, -0.25, 0.8, D / 2 - 0.12); f.cone(0.3, 0.95, 5, 0xffb347, 0.05, 0.9, D / 2 - 0.15); f.cone(0.18, 0.55, 5, 0xffe08a, 0.3, 0.7, D / 2 - 0.08);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'furnace_fast': {
      // ---- быстрая печь: доменная башня с золотыми обручами, фурмами, двумя мехами и желобом расплава
      const segs = 12;
      g.cyl(2.3, 2.4, 0.35, segs, 0x6f6e68, 0, 0.17, 0);
      g.cyl(1.8, 2.05, 1.6, segs, 0x8b8a84, 0, 1.15, 0, 0, Math.PI / segs, 0, 0.03);
      g.cyl(1.35, 1.8, 2.2, segs, 0x7a7872, 0, 3.05, 0, 0, Math.PI / segs, 0, 0.03);
      g.cyl(1.0, 1.35, 1.6, segs, 0x6f6d68, 0, 4.95, 0, 0, Math.PI / segs, 0, 0.03);
      g.cyl(1.1, 1.0, 0.35, segs, 0x4b545c, 0, 5.92, 0);
      g.cyl(0.75, 0.85, 0.5, segs, 0x3a4249, 0, 6.35, 0);
      for (const [y, R] of [[0.45, 2.08], [1.9, 1.84], [3.0, 1.6], [4.15, 1.38], [5.5, 1.14]]) g.cyl(R + 0.04, R + 0.04, 0.16, segs, 0xd9a520, 0, y, 0);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; g.box(0.18, 4.6, 0.18, 0x4b545c, Math.cos(a) * 1.7, 2.75, Math.sin(a) * 1.7, -Math.sin(a) * 0.15, 0, Math.cos(a) * 0.15); }
      // фурмы (трубы подачи воздуха) по кругу
      g.cyl(2.15, 2.15, 0.14, segs, 0x59626b, 0, 1.55, 0);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < 0.6) continue; g.cyl(0.08, 0.08, 0.5, 6, 0x59626b, Math.cos(a) * 2.0, 1.3, Math.sin(a) * 2.0); }
      // лётка и желоб с расплавом спереди
      g.box(1.0, 1.0, 0.5, 0x2a1f1a, 0, 0.85, 1.85);
      g.box(1.3, 0.25, 0.6, 0x5a636c, 0, 1.45, 1.9);
      g.box(0.5, 0.2, 1.3, 0x6f6e68, 0, 0.42, 2.55, 0.12, 0, 0);
      g.cyl(0.42, 0.38, 0.4, 10, 0x4b545c, 0, 0.3, 3.05);                 // изложница
      // два больших меха
      for (const sx of [-1, 1]) {
        g.box(0.9, 0.18, 1.2, 0x8a5a32, sx * 2.3, 0.45, -0.6, 0, 0, sx * 0.08);
        g.box(0.84, 0.5, 1.1, 0x6b3f22, sx * 2.3, 0.75, -0.6, 0, 0, sx * 0.08);
        g.box(0.9, 0.12, 1.2, 0x8a5a32, sx * 2.3, 1.05, -0.6, 0, 0, sx * 0.14);
        g.cyl(0.07, 0.07, 0.6, 6, 0x59626b, sx * 1.95, 0.8, -0.6, 0, 0, Math.PI / 2);
        g.cyl(0.03, 0.03, 1.2, 5, 0x6b4426, sx * 2.5, 1.5, -0.6, 0, 0, sx * 0.6);
      }
      // загрузочный мостик
      g.box(0.7, 0.1, 2.4, 0x7a4f2a, 0, 5.6, -2.0, -0.95, 0, 0); g.box(0.08, 5.3, 0.08, 0x6b4426, -0.3, 2.65, -2.9); g.box(0.08, 5.3, 0.08, 0x6b4426, 0.3, 2.65, -2.9);
      for (let i = 0; i < 7; i++) g.box(0.68, 0.06, 0.06, 0x8a5a32, 0, 0.6 + i * 0.7, -2.92);
      g.box(0.9, 0.5, 0.06, fc, 0, 4.2, 1.42, -0.15, 0, 0);
      g.oct(0.18, 0xffd36b, 0, 6.75, 0);
      const f = new GB(73);
      f.box(0.8, 0.08, 0.3, 0xff5a1a, 0, 0.5, 2.05);
      f.box(0.3, 0.05, 1.2, 0xff9a3a, 0, 0.54, 2.55, 0.12, 0, 0);
      f.cyl(0.34, 0.34, 0.06, 10, 0xffc04a, 0, 0.5, 3.05);
      f.cone(0.3, 0.8, 5, 0xffb347, 0, 0.85, 1.72); f.cone(0.18, 0.5, 5, 0xffe08a, 0.2, 0.7, 1.75);
      f.cyl(0.62, 0.62, 0.08, 10, 0xff8a2a, 0, 6.62, 0);
      parts.fire = f.mesh(fireMat); parts.fire.castShadow = false; grp.add(parts.fire);
      break;
    }
    case 'trap': {
      // капкан: кованое кольцо-основание на кольях, две зубчатые челюсти на шарнирах (parts.jawL/jawR), тарелка-спуск, цепь к колу
      const ir = 0x5d6168, irD = 0x3f434a, irL = 0x8d939b;
      g.cyl(0.78, 0.82, 0.08, 14, irD, 0, 0.05, 0);
      g.cyl(0.18, 0.2, 0.06, 10, irL, 0, 0.11, 0);
      g.box(1.5, 0.06, 0.14, ir, 0, 0.09, 0);
      for (const s of [-1, 1]) { g.cyl(0.1, 0.1, 0.18, 8, irD, s * 0.74, 0.12, 0, 0, 0, Math.PI / 2); g.box(0.08, 0.24, 0.42, irL, s * 0.86, 0.12, 0); }
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; g.cone(0.05, 0.35, 4, 0x6b4a2a, Math.cos(a) * 0.7, -0.08, Math.sin(a) * 0.7, Math.PI, 0, 0); }
      for (let i = 0; i < 6; i++) g.box(0.06, 0.05, 0.13, irL, 0.82 + i * 0.1, 0.04, -0.55 - i * 0.06, 0, i * 0.7, 0);
      g.cyl(0.05, 0.08, 0.5, 6, 0x6b4a2a, 1.4, 0.15, -0.9);
      const jaw = (side) => {
        const jg = new GB(70 + side);
        const R = 0.72;
        for (let i = 0; i < 8; i++) {
          const a0 = i / 8 * Math.PI, a1 = (i + 1) / 8 * Math.PI;
          const x0 = Math.cos(a0) * R, z0 = Math.sin(a0) * R, x1 = Math.cos(a1) * R, z1 = Math.sin(a1) * R;
          jg.box(Math.hypot(x1 - x0, z1 - z0) * 1.1, 0.08, 0.07, ir, (x0 + x1) / 2, 0, (z0 + z1) / 2, 0, -Math.atan2(z1 - z0, x1 - x0), 0);
          const am = (a0 + a1) / 2;
          jg.cone(0.06, 0.24, 4, irL, Math.cos(am) * (R - 0.02), 0.13, Math.sin(am) * (R - 0.02));
        }
        const m = jg.mesh(bldMat);
        const piv = new THREE.Group(); piv.add(m); piv.position.y = 0.12;
        m.rotation.y = side > 0 ? 0 : Math.PI;
        piv.rotation.x = 0; grp.add(piv);
        return piv;
      };
      parts.jawL = jaw(1); parts.jawR = jaw(-1);
      break;
    }
    case 'trophy_flag': case 'trophy_skull': case 'trophy_shield': case 'trophy_banner': {
      // трофеи: цвет поверженного врага (o.tro.c) на постаменте с латунной табличкой
      const tc = new THREE.Color((o.tro && o.tro.c) || '#b04040').getHex();
      const brass = 0xd4a84a, ped = 0x8f8e87;
      if (type === 'trophy_flag') {
        g.box(1.1, 0.25, 1.1, ped, 0, 0.12, 0); g.box(0.8, 0.2, 0.8, shade(ped, 1.1), 0, 0.34, 0);
        g.cyl(0.06, 0.07, 3.1, 6, 0x5c3a1e, 0, 1.95, 0);
        g.oct(0.12, brass, 0, 3.55, 0);
        // рваное полотнище свисает с перекладины, с прорехами
        g.box(1.25, 0.06, 0.06, 0x5c3a1e, 0.6, 3.3, 0);
        for (let i = 0; i < 5; i++) { const hgt = 1.2 - (i % 2) * 0.35 - i * 0.05; g.box(0.22, hgt, 0.04, i % 2 ? tc : shade(tc, 0.85), 0.15 + i * 0.24, 3.27 - hgt / 2, 0.02, 0, 0, (i - 2) * 0.03); }
        g.box(1.0, 0.07, 0.05, brass, 0.6, 2.7, 0.04);
        g.box(0.5, 0.18, 0.04, brass, 0, 0.34, 0.41);
      } else if (type === 'trophy_skull') {
        // кол с черепом башни: каменный «череп» из обломков зубцов, пустые глазницы светятся цветом врага
        g.cyl(0.55, 0.7, 0.4, 8, ped, 0, 0.2, 0); g.cyl(0.45, 0.5, 0.15, 8, shade(ped, 1.12), 0, 0.47, 0);
        g.cyl(0.07, 0.09, 1.6, 6, 0x6b4a2a, 0, 1.2, 0);
        const bone = 0xe8e0c8;
        g.ico(0.48, bone, 0, 2.15, 0, 1, 0.95, 1.05, 0.02, 1);
        g.box(0.62, 0.3, 0.45, shade(bone, 0.95), 0, 1.82, 0.12);
        g.box(0.16, 0.16, 0.08, 0x1d1d1d, 0.17, 2.18, 0.45); g.box(0.16, 0.16, 0.08, 0x1d1d1d, -0.17, 2.18, 0.45);
        g.box(0.07, 0.07, 0.09, tc, 0.17, 2.18, 0.47); g.box(0.07, 0.07, 0.09, tc, -0.17, 2.18, 0.47);
        g.cone(0.06, 0.14, 3, 0x1d1d1d, 0, 2.0, 0.48, Math.PI, 0, 0);
        for (let i = 0; i < 5; i++) g.box(0.07, 0.11, 0.05, bone, -0.16 + i * 0.08, 1.7, 0.36);
        // обломки зубцов башни вокруг постамента и лента врага
        for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.6; g.box(0.3, 0.28, 0.3, stone(), Math.cos(a) * 0.72, 0.14, Math.sin(a) * 0.72, 0, a, 0.2); }
        g.box(0.14, 0.5, 0.03, tc, 0.1, 1.15, 0.1, 0, 0, 0.25); g.box(0.14, 0.42, 0.03, tc, -0.06, 1.12, 0.1, 0, 0, -0.3);
      } else if (type === 'trophy_shield') {
        // расколотый щит ворот на подставке с двумя скрещёнными мечами
        g.box(1.4, 0.22, 0.7, ped, 0, 0.11, 0);
        g.box(0.12, 1.1, 0.12, 0x5c3a1e, 0.45, 0.75, -0.15); g.box(0.12, 1.1, 0.12, 0x5c3a1e, -0.45, 0.75, -0.15);
        g.cyl(0.7, 0.7, 0.1, 12, tc, 0, 1.4, 0, Math.PI / 2, 0, 0);
        g.cyl(0.74, 0.74, 0.07, 12, 0x6b7078, 0, 1.4, -0.02, Math.PI / 2, 0, 0);
        g.cyl(0.18, 0.2, 0.12, 8, brass, 0, 1.4, 0.07, Math.PI / 2, 0, 0);
        g.box(0.05, 0.9, 0.12, 0x2a2a2a, 0.2, 1.42, 0.03, 0, 0, 0.35);
        for (const s of [-1, 1]) { g.box(0.07, 1.5, 0.02, 0xc9ccd2, s * 0.25, 1.35, -0.1, 0, 0, s * 0.6); g.box(0.32, 0.06, 0.06, brass, s * 0.63, 0.87, -0.1, 0, 0, s * 0.6); }
      } else {
        // знамя павшего Камня сердца: высокий штандарт, тусклый осколок сверху, цепи
        g.cyl(1.0, 1.2, 0.35, 8, ped, 0, 0.17, 0); g.cyl(0.8, 0.9, 0.3, 8, shade(ped, 1.1), 0, 0.5, 0);
        g.cyl(0.09, 0.1, 4.5, 6, 0x4a3018, 0, 2.9, 0);
        g.box(1.9, 0.09, 0.09, 0x4a3018, 0, 4.7, 0);
        g.box(1.7, 2.3, 0.05, tc, 0, 3.5, 0.06);
        g.box(1.7, 0.18, 0.06, brass, 0, 4.55, 0.07); g.cone(0.25, 0.45, 3, tc, -0.55, 2.15, 0.06, Math.PI, 0, 0); g.cone(0.25, 0.45, 3, tc, 0.55, 2.15, 0.06, Math.PI, 0, 0); g.cone(0.25, 0.45, 3, tc, 0, 2.15, 0.06, Math.PI, 0, 0);
        g.oct(0.32, 0x5b6b7d, 0, 3.6, 0.12, 0, 0, 0, 0.8, 1.3, 0.3);
        g.oct(0.2, 0x4a90d9, 0, 5.1, 0, 0, 0, 0, 0.8, 1.6, 0.8);
        for (const s of [-1, 1]) for (let i = 0; i < 6; i++) g.box(0.05, 0.1, 0.05, 0x8d939b, s * 0.85, 4.6 - i * 0.12, 0.08, 0, 0, i % 2 * 0.6);
      }
      break;
    }
    case 'mine_dig': case 'mine_dig_2': case 'mine_dig_3': {
      const L = 14;
      const tier = type === 'mine_dig_3' ? 3 : type === 'mine_dig_2' ? 2 : 1;
      const beamC = tier === 3 ? 0xd9a520 : tier === 2 ? 0xa3782c : 0x7a5430;
      const capC = tier === 3 ? 0x62c4ff : tier === 2 ? 0xf5c654 : 0x6b4a2a;
      g.box(3.6, 0.3, L, 0x8a6a42, 0, 0.1, 0);
      for (let z = -L / 2 + 1; z < L / 2; z += 2.4) { g.box(0.24, 3.0, 0.24, beamC, -1.5, 1.5, z); g.box(0.24, 3.0, 0.24, beamC, 1.5, 1.5, z); g.box(3.4, 0.26, 0.28, capC, 0, 3.0, z); }
      for (let i = 0; i < 6; i++) g.dodec(1 + r() * 0.6, PALETTE.dirt, (i % 2 ? 1 : -1) * 3.5, 0.4, -L / 2 + 2 + i * 2.2, 1.2, 0.6, 1, 0.3);
      g.cyl(0.5, 0.5, 0.8, 8, beamC, 2.6, 0.4, -L / 2 - 0.5);
      break;
    }
    default: {
      if (CARRIAGES[type]) return createCarriageModel(type, color);
      g.box(2, 2, 2, 0xff00ff, 0, 1, 0);
    }
  }
  if (g.parts.length) { const m = g.mesh(); grp.add(m); parts.main = m; }
  return { group: grp, parts };
}

// ---------------------------------------------------------------- транспорт
function animalGeos(kind) {
  return cachedPart('animal_' + kind, () => {
    const ox = kind === 'ox';
    const c = ox ? 0x8c6a4a : kind === 'horse2' ? 0xe9e4d8 : 0x7a5232;
    const d = shade(c, 0.75);
    const b = new GB(17);
    b.box(0.7, 0.75, 1.8, c, 0, 1.3, 0);
    b.box(0.35, 0.8, 0.45, c, 0, 1.75, 0.95, -0.6, 0, 0);
    b.box(0.32, 0.38, 0.7, c, 0, 2.05, 1.35, 0.3, 0, 0);
    b.box(0.08, 0.5, 0.6, d, 0, 2.05, 0.95, -0.6, 0, 0);
    if (ox) { b.cone(0.07, 0.4, 4, 0xe9e4d8, -0.22, 2.3, 1.2, 0, 0, 1.2); b.cone(0.07, 0.4, 4, 0xe9e4d8, 0.22, 2.3, 1.2, 0, 0, -1.2); }
    b.box(0.1, 0.5, 0.1, d, 0, 1.3, -0.95, 0.5, 0, 0);
    b.box(0.74, 0.1, 0.5, 0x5c3a1e, 0, 1.68, 0.3);
    const leg = new GB(18); leg.box(0.18, 0.95, 0.2, d, 0, -0.47, 0); leg.box(0.2, 0.15, 0.22, 0x2b2b2b, 0, -0.93, 0);
    return { body: b.build(), leg: leg.build() };
  });
}
export function createCarriageModel(type, color) {
  const def = CARRIAGES[type];
  if (def && def.ram) return createRamModel(type, color);
  const fc = new THREE.Color(color || '#cccccc').getHex();
  const grp = new THREE.Group();
  const g = new GB(23);
  const wheels = [];
  const wheel = (x, y, z, R) => {
    const w = new GB(24);
    w.cyl(R, R, 0.14, 12, 0x6d4a2a, 0, 0, 0, 0, 0, Math.PI / 2);
    w.cyl(R * 0.25, R * 0.25, 0.2, 8, 0x3a4249, 0, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) w.box(0.06, R * 1.9, 0.08, 0x8a6136, 0, 0, 0, i * Math.PI / 4, 0, 0);
    const m = w.mesh(vcMat); m.position.set(x, y, z); grp.add(m); wheels.push(m);
  };
  let seats = [], animals = [], turret = null;
  switch (type) {
    case 'cart_hand':
      g.box(1.2, 0.5, 1.4, 0xb07a45, 0, 0.9, 0);
      g.box(1.3, 0.1, 1.5, 0x8a5a32, 0, 0.62, 0);
      g.box(0.08, 0.08, 1.6, 0x7a5232, -0.45, 0.8, 1.4); g.box(0.08, 0.08, 1.6, 0x7a5232, 0.45, 0.8, 1.4);
      g.box(0.08, 0.6, 0.08, 0x7a5232, 0, 0.35, -0.6);
      wheel(0, 0.45, 0.1, 0.45);
      seats = [[0, 0, 2.1, true]];
      break;
    case 'cart_ox':
      g.box(1.8, 0.15, 2.8, 0x9c6a3c, 0, 1.0, 0);
      g.box(0.1, 0.5, 2.8, 0xb07a45, -0.9, 1.3, 0); g.box(0.1, 0.5, 2.8, 0xb07a45, 0.9, 1.3, 0);
      g.box(1.8, 0.5, 0.1, 0xb07a45, 0, 1.3, -1.4);
      g.box(0.1, 0.1, 2.4, 0x7a5232, 0, 0.9, 2.4);
      g.box(1.4, 0.14, 0.14, 0x7a5232, 0, 1.6, 3.4);
      g.box(0.4, 0.06, 0.6, fc, 0.6, 1.1, -0.9);
      wheel(-1.0, 0.6, 0, 0.6); wheel(1.0, 0.6, 0, 0.6);
      seats = [[0, 1.1, 1.0], [-0.45, 1.1, -0.2], [0.45, 1.1, -0.2], [0, 1.1, -0.9]];
      animals = [['ox', 0, 0, 3.6]];
      break;
    case 'wagon':
      g.box(2.0, 0.2, 3.6, 0x9c6a3c, 0, 1.1, 0);
      g.box(0.1, 0.8, 3.6, 0xa0703c, -1.0, 1.55, 0); g.box(0.1, 0.8, 3.6, 0xa0703c, 1.0, 1.55, 0);
      for (let i = 0; i < 5; i++) { const z = -1.6 + i * 0.8; g.box(0.08, 1.6, 0.08, 0x7a5232, -0.98, 2.6, z, 0, 0, -0.35); g.box(0.08, 1.6, 0.08, 0x7a5232, 0.98, 2.6, z, 0, 0, 0.35); }
      g.cyl(1.25, 1.25, 3.4, 10, 0xefe3c6, 0, 2.55, 0, Math.PI / 2, 0, 0);
      g.box(2.1, 0.25, 0.5, fc, 0, 3.3, 1.5);
      g.box(1.6, 0.2, 0.6, 0x8a5a32, 0, 1.5, 2.0);
      g.box(0.1, 0.1, 2.4, 0x7a5232, 0, 1.0, 3.0);
      wheel(-1.1, 0.65, 1.2, 0.65); wheel(1.1, 0.65, 1.2, 0.65); wheel(-1.1, 0.65, -1.2, 0.65); wheel(1.1, 0.65, -1.2, 0.65);
      seats = [[0, 1.6, 2.0], [-0.5, 1.2, 0.6], [0.5, 1.2, 0.6], [-0.5, 1.2, -0.4], [0.5, 1.2, -0.4], [0, 1.2, -1.3]];
      animals = [['horse', -0.5, 0, 4.0], ['horse', 0.5, 0, 4.0]];
      break;
    case 'chariot':
      g.box(1.4, 0.15, 1.2, 0x9c6a3c, 0, 0.95, 0);
      g.box(1.4, 0.9, 0.12, 0xd9a520, 0, 1.45, 0.6, -0.15, 0, 0);
      g.box(0.12, 0.7, 1.2, 0xc8952a, -0.7, 1.35, 0); g.box(0.12, 0.7, 1.2, 0xc8952a, 0.7, 1.35, 0);
      g.box(0.5, 0.3, 0.1, fc, 0, 1.6, 0.68, -0.15, 0, 0);
      g.box(0.1, 0.1, 2.6, 0x7a5232, 0, 0.9, 1.9);
      g.cone(0.08, 0.5, 4, 0xc9ced6, -1.0, 0.75, 0, 0, 0, Math.PI / 2); g.cone(0.08, 0.5, 4, 0xc9ced6, 1.0, 0.75, 0, 0, 0, -Math.PI / 2);
      wheel(-0.85, 0.75, 0, 0.75); wheel(0.85, 0.75, 0, 0.75);
      seats = [[0, 1.0, 0.2], [0, 1.0, -0.35]];
      animals = [['horse2', -0.5, 0, 3.1], ['horse2', 0.5, 0, 3.1]];
      break;
    case 'coach':
      g.box(2.2, 0.25, 4.0, 0x5c2a30, 0, 1.25, 0);
      g.box(2.0, 1.8, 2.6, 0x7b2f3a, 0, 2.35, -0.3);
      g.box(2.2, 0.2, 2.8, 0xf2c24a, 0, 3.3, -0.3);
      g.box(1.8, 0.4, 2.4, 0x6a2832, 0, 3.6, -0.3);
      for (const s of [-1, 1]) { g.box(0.05, 0.7, 0.8, 0xf3e3c3, s * 1.01, 2.6, -0.8); g.box(0.05, 0.7, 0.8, 0xf3e3c3, s * 1.01, 2.6, 0.3); g.box(0.06, 0.12, 2.6, 0xf2c24a, s * 1.02, 1.6, -0.3); }
      g.box(1.8, 0.25, 0.8, 0x5c2a30, 0, 2.1, 1.6);
      g.box(0.6, 0.3, 0.05, fc, 0, 2.8, 1.01);
      for (const [x, z] of [[-0.95, 0.95], [0.95, 0.95], [-0.95, -1.55], [0.95, -1.55]]) g.ico(0.12, 0xf2c24a, x, 3.85, z);
      g.box(0.1, 0.1, 2.6, 0x7a5232, 0, 1.1, 3.1);
      wheel(-1.2, 0.75, 1.3, 0.75); wheel(1.2, 0.75, 1.3, 0.75); wheel(-1.2, 0.85, -1.4, 0.85); wheel(1.2, 0.85, -1.4, 0.85);
      seats = [[0, 2.25, 1.6], [-0.5, 1.4, 0.4], [0.5, 1.4, 0.4], [-0.5, 1.4, -0.4], [0.5, 1.4, -0.4], [-0.5, 1.4, -1.2], [0.5, 1.4, -1.2], [0, 3.85, -0.3], [0, 3.85, -1.0]];
      animals = [['horse2', -0.55, 0, 4.4], ['horse2', 0.55, 0, 4.4], ['horse2', -0.55, 0, 6.3], ['horse2', 0.55, 0, 6.3]];
      break;
    case 'ballista': {
      // баллиста на колёсах: окованная железом рама, поворотная ложа с луком и болтом, расчёт толкает сзади
      const IRON = 0x5c636b, IRL = 0x8a929b, WD = 0x7a5232, WL = 0x9c6a3c;
      g.box(1.7, 0.22, 3.2, WD, 0, 0.95, 0);
      g.box(1.8, 0.08, 0.16, IRON, 0, 1.08, 1.45); g.box(1.8, 0.08, 0.16, IRON, 0, 1.08, -1.45); g.box(0.12, 0.1, 3.2, IRON, -0.86, 1.0, 0); g.box(0.12, 0.1, 3.2, IRON, 0.86, 1.0, 0);
      g.cyl(0.32, 0.38, 0.3, 8, IRON, 0, 1.2, 0.1);
      g.box(0.1, 0.1, 1.2, WD, -0.55, 0.85, -2.0); g.box(0.1, 0.1, 1.2, WD, 0.55, 0.85, -2.0); g.box(1.2, 0.1, 0.1, WD, 0, 0.85, -2.55);
      g.box(0.5, 0.4, 0.06, fc, 0.6, 1.3, -1.55);
      for (const sx of [-0.6, 0.6]) g.box(0.36, 0.3, 0.5, 0x6b4a2a, sx, 1.22, -1.1);
      g.ico(0.08, 0x2a2a2a, -0.6, 1.42, -1.1); g.ico(0.08, 0x2a2a2a, 0.6, 1.42, -1.1);
      wheel(-1.0, 0.7, 0.95, 0.7); wheel(1.0, 0.7, 0.95, 0.7); wheel(-1.0, 0.7, -0.95, 0.7); wheel(1.0, 0.7, -0.95, 0.7);
      const t = new GB(25);
      t.box(0.32, 0.22, 2.8, WL, 0, 0.0, 0.2); t.box(0.36, 0.06, 2.8, IRON, 0, 0.13, 0.2);
      t.box(0.5, 0.5, 0.36, WD, 0, 0.1, 1.1); t.box(0.56, 0.08, 0.4, IRON, 0, 0.38, 1.1);
      for (const sd of [-1, 1]) { t.box(1.25, 0.12, 0.14, IRL, sd * 0.85, 0.1, 1.05, 0, sd * -0.32, 0); t.box(0.1, 0.14, 0.18, IRON, sd * 1.45, 0.1, 0.82); }
      t.box(2.9, 0.025, 0.025, 0xeee8d5, 0, 0.12, 0.3);
      t.box(0.06, 0.06, 1.7, 0x4a3220, 0, 0.18, 0.95); t.cone(0.07, 0.3, 4, IRL, 0, 0.18, 1.95, Math.PI / 2, 0, 0);
      t.box(0.02, 0.12, 0.18, 0xd9534f, 0, 0.24, 0.2); t.cyl(0.1, 0.1, 0.5, 8, IRON, 0, 0.0, -0.95, 0, 0, Math.PI / 2);
      turret = new THREE.Group(); turret.position.set(0, 1.45, 0.1);
      const tm = t.mesh(vcMat); turret.add(tm); grp.add(turret);
      seats = [[-0.55, 0, -2.25, true], [0.55, 0, -2.25, true]];
      break;
    }
  }
  const main = g.mesh(); grp.add(main);
  const animalParts = [];
  for (const [kind, x, y, z] of animals) {
    const ag = animalGeos(kind);
    const a = new THREE.Group(); a.position.set(x, y, z);
    const body = new THREE.Mesh(ag.body, vcMat); body.castShadow = true; a.add(body);
    const legs = [];
    for (const [lx, lz] of [[-0.22, 0.6], [0.22, 0.6], [-0.22, -0.6], [0.22, -0.6]]) { const p = new THREE.Group(); p.position.set(lx, 0.95, lz); const m = new THREE.Mesh(ag.leg, vcMat); m.castShadow = true; p.add(m); a.add(p); legs.push(p); }
    grp.add(a); animalParts.push({ group: a, legs });
  }
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dff7d, transparent: true, opacity: 0.8, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(def.r + 0.2, def.r + 0.45, 32).rotateX(-Math.PI / 2), ringMat);
  ring.position.y = 0.08; ring.visible = false; grp.add(ring);
  return { group: grp, parts: { main, wheels, animals: animalParts, seats, ring, ringMat, turret } };
}

// ---------------------------------------------------------------- монумент в центре карты
// Круглая площадка-арена радиусом r, кольцо обелисков и висящий над пьедесталом древний Камень сердца.
// parts.crystal вращается, parts.flag перекрашивается в цвет владельца, parts.zone — кольцо зоны захвата.
// hf(x, z) — высота земли относительно центра монумента (колонны и круг зоны ложатся на рельеф, без провалов)
export function conformRing(geo, hf, lift) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, hf(pos.getX(i), pos.getZ(i)) + lift);
  pos.needsUpdate = true; geo.computeBoundingSphere();
  return geo;
}
export function createMonumentModel(r = 14, hf = () => 0) {
  const grp = new THREE.Group();
  const g = new GB(501), rr = g.rand;
  const st = [0xa6a59e, 0x9b9a93, 0xb1afa7, 0x8f8e87];
  // цоколь уходит глубоко в землю расширяющейся «юбкой» — на склоне не висит в воздухе
  g.cyl(5.4, 7.2, 8.0, 12, 0x8f8e87, 0, -3.4, 0);
  g.cyl(4.0, 4.4, 0.5, 12, 0xb1afa7, 0, 0.85, 0);
  g.cyl(2.6, 3.0, 0.5, 8, 0xc9c6bb, 0, 1.35, 0);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.box(1.6, 0.35, 0.9, st[i % 4], Math.sin(a) * 5.5, 0.6, Math.cos(a) * 5.5, 0, a, 0); }
  // четыре лестницы
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; for (let k = 0; k < 3; k++) g.box(1.8, 0.25, 0.6, 0xc9c6bb, Math.sin(a) * (5.9 - k * 0.6 + 0.3), 0.15 + k * 0.4, Math.cos(a) * (5.9 - k * 0.6 + 0.3), 0, a, 0); }
  // пьедестал-обелиск с рунами
  g.cyl(1.2, 1.6, 2.2, 6, 0x8f8e87, 0, 2.7, 0);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; g.box(0.5, 1.4, 0.05, 0x6fb5f0, Math.sin(a) * 1.36, 2.7, Math.cos(a) * 1.36, 0, a, 0); }
  g.cyl(1.7, 1.4, 0.35, 6, 0xb1afa7, 0, 3.95, 0);
  // кольцо колонн по границе зоны, часть — разрушена
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2, x = Math.sin(a) * (r - 0.6), z = Math.cos(a) * (r - 0.6);
    const broken = i % 3 === 1, h = broken ? 1.6 + rr() * 1.2 : 4.6;
    let hy = 1e9; for (let k = 0; k < 4; k++) hy = Math.min(hy, hf(x + (k & 1 ? 0.6 : -0.6), z + (k & 2 ? 0.6 : -0.6)));
    g.box(1.2, 4.4, 1.2, 0x8f8e87, x, hy - 1.8, z, 0, a, 0);
    g.cyl(0.42, 0.5, h, 8, st[i % 4], x, hy + 0.4 + h / 2, z, 0, 0, broken ? (rr() - 0.5) * 0.12 : 0, 0.03);
    if (!broken) { g.box(1.1, 0.35, 1.1, 0xb1afa7, x, hy + 0.4 + h + 0.17, z, 0, a, 0); g.oct(0.22, 0x6fb5f0, x, hy + 0.4 + h + 0.6, z); }
    else { const dx = x + Math.cos(a) * 1.1, dz = z - Math.sin(a) * 1.1; g.dodec(0.4, st[(i + 1) % 4], dx, hf(dx, dz) + 0.3, dz, 1, 0.6, 1, 0.08); }
  }
  const main = g.mesh(bldMat); grp.add(main);
  const crystal = new THREE.Mesh(heartGeo, new THREE.MeshStandardMaterial({ color: 0xd9c06a, emissive: 0x5e4a14, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2, flatShading: true }));
  crystal.castShadow = true; crystal.scale.setScalar(1.25); crystal.position.y = 6.6; grp.add(crystal);
  const orbit = new THREE.Group(); orbit.position.y = 6.6;
  for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(heartGeo, crystal.material); s.scale.setScalar(0.2); const a = i / 5 * Math.PI * 2; s.position.set(Math.cos(a) * 2.4, Math.sin(a * 2) * 0.3, Math.sin(a) * 2.4); orbit.add(s); }
  grp.add(orbit);
  // флаг владельца на пьедестале
  const fg = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 5), new THREE.MeshLambertMaterial({ color: 0x5c3a1e, flatShading: true })); pole.position.set(1.15, 5.7, 0); fg.add(pole);
  const flagMat = new THREE.MeshLambertMaterial({ color: 0xdddddd, flatShading: true, side: THREE.DoubleSide });
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.85), flagMat); flag.position.set(1.85, 6.85, 0); fg.add(flag);
  grp.add(fg);
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0xf2c24a, transparent: true, opacity: 0.35, depthWrite: false });
  const zone = new THREE.Mesh(conformRing(new THREE.RingGeometry(r - 0.25, r, 96).rotateX(-Math.PI / 2), hf, 0.2), zoneMat); zone.renderOrder = 2; grp.add(zone);
  const capMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  const cap = new THREE.Mesh(conformRing(new THREE.RingGeometry(r - 0.9, r - 0.3, 64, 1, 0, 0.001).rotateX(-Math.PI / 2), hf, 0.24), capMat); cap.renderOrder = 2; grp.add(cap);
  return { group: grp, parts: { crystal, orbit, flag, flagMat, fg, zone, zoneMat, cap, capMat, r, hf } };
}

// ---------------------------------------------------------------- тараны
// Ось тарана — локальная +z (нос спереди). Бревно — отдельная группа parts.beam: её поднимают носильщики
// (RAM_HOLD над землёй), без носильщиков таран лежит на козлах (parts.rest).
export const RAM_HOLD = 2.2, RAM_REST = 0.62;
const metalMat = markShared(enhance(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.35, roughness: 0.42 }), { detail: 0.05 }));
// кольцо из коротких цилиндров (обвязка, обод, ручка) в плоскости XY вокруг оси z
function ringZ(g, R, r, color, z, seg = 10, y = 0, x = 0) {
  for (let i = 0; i < seg; i++) {
    const a = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
    const x1 = Math.cos(a) * R, y1 = Math.sin(a) * R, x2 = Math.cos(a2) * R, y2 = Math.sin(a2) * R;
    const len = Math.hypot(x2 - x1, y2 - y1) * 1.08;
    g.cyl(r, r, len, 5, color, x + (x1 + x2) / 2, y + (y1 + y2) / 2, z, 0, 0, Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2);
  }
}
// изогнутый рог: цепочка конусов/цилиндров по спирали
function horn(g, side, color, tipColor) {
  let x = side * 0.32, y = 0.28, z = 3.55;
  const N = 9;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), a = t * Math.PI * 1.55;
    const R = 0.42 - t * 0.2;
    const nx = side * (0.32 + Math.sin(a) * R + t * 0.22), ny = 0.28 + (1 - Math.cos(a)) * R * 0.55 - t * 0.35, nz = 3.55 - Math.sin(a * 0.9) * 0.55 + t * 0.05;
    if (i > 0) {
      const dx = nx - x, dy = ny - y, dz = nz - z, L = Math.hypot(dx, dy, dz);
      const rad = 0.13 * (1 - t * 0.7);
      const geo = new THREE.CylinderGeometry(rad * 0.85, rad, L * 1.15, 6);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
      const e = new THREE.Euler().setFromQuaternion(q);
      g.add(geo, t > 0.75 ? tipColor : color, (x + nx) / 2, (y + ny) / 2, (z + nz) / 2, e.x, e.y, e.z);
    }
    x = nx; y = ny; z = nz;
  }
}
export function createRamModel(type, color) {
  const fc = new THREE.Color(color || '#cccccc').getHex();
  const grp = new THREE.Group();
  const beam = new THREE.Group();
  const w = new GB(91), m = new GB(92), dark = new GB(93);
  const r = w.rand;
  const kind = type === 'ram_iron' ? 'iron' : type === 'ram_stone' ? 'stone' : 'wood';
  const bark = kind === 'wood' ? 0x7a5232 : kind === 'stone' ? 0x6b4426 : 0x5a3a22;
  const R = kind === 'wood' ? 0.36 : kind === 'stone' ? 0.31 : 0.33;
  const z0 = kind === 'wood' ? -3.75 : -3.7, z1 = kind === 'wood' ? 3.1 : kind === 'stone' ? 2.75 : 2.9;
  // ствол: несколько граней коры разного оттенка + торец со срезом годовых колец
  const L = z1 - z0, zc = (z0 + z1) / 2;
  w.cyl(R, R * 1.04, L, 9, bark, 0, 0, zc, Math.PI / 2, 0, 0, 0.025);
  for (let i = 0; i < 7; i++) { const a = r() * Math.PI * 2, zz = z0 + 0.5 + r() * (L - 1); w.box(0.12, 0.05, 0.5 + r() * 0.9, shade(bark, 0.82 + r() * 0.1), Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98, zz, 0, 0, a + Math.PI / 2); }
  for (let i = 0; i < 4; i++) { const a = r() * Math.PI * 2, zz = z0 + 0.8 + r() * (L - 1.6); w.dodec(0.09 + r() * 0.05, shade(bark, 0.7), Math.cos(a) * R, Math.sin(a) * R, zz); }
  w.cyl(R * 0.97, R * 0.97, 0.05, 9, 0xd8b07a, 0, 0, z0 - 0.01, Math.PI / 2, 0, 0);
  w.cyl(R * 0.62, R * 0.62, 0.06, 9, 0xc4955c, 0, 0, z0 - 0.02, Math.PI / 2, 0, 0);
  w.cyl(R * 0.28, R * 0.28, 0.07, 7, 0xa87842, 0, 0, z0 - 0.03, Math.PI / 2, 0, 0);
  // ручки-перекладины на местах носильщиков (за них держат поднятыми руками)
  const seatsZ = [2.7, 0.9, -0.9, -2.7];
  for (const sz of seatsZ) {
    const peg = kind === 'iron' ? m : w;
    peg.box(1.9, 0.11, 0.13, kind === 'iron' ? 0x4c5158 : 0x8a6136, 0, -R * 0.35, sz);
    peg.cyl(0.075, 0.075, 0.22, 6, kind === 'iron' ? 0x6b7078 : 0x6b4a2a, 0.95, -R * 0.35, sz, 0, 0, Math.PI / 2);
    peg.cyl(0.075, 0.075, 0.22, 6, kind === 'iron' ? 0x6b7078 : 0x6b4a2a, -0.95, -R * 0.35, sz, 0, 0, Math.PI / 2);
    // обмотка ремнём вокруг ствола у ручки
    ringZ(w, R + 0.03, 0.035, kind === 'iron' ? 0x3d2a1c : 0xc9a46a, sz - 0.12, 10);
    ringZ(w, R + 0.03, 0.035, kind === 'iron' ? 0x3d2a1c : 0xc9a46a, sz + 0.12, 10);
  }
  // флажок владельца на заднем торце
  w.cyl(0.04, 0.04, 1.3, 5, 0x5c3a1e, 0, R + 0.6, z0 + 0.25);
  w.box(0.04, 0.42, 0.7, fc, 0, R + 1.05, z0 - 0.08, 0, 0, 0);
  w.cone(0.07, 0.16, 5, 0xf2c24a, 0, R + 1.32, z0 + 0.25);
  if (kind === 'wood') {
    // заострённый нос, обожжённый для твёрдости, и верёвочные обвязки
    w.cone(R * 1.02, 1.05, 9, 0x8c6038, 0, 0, z1 + 0.52, Math.PI / 2, 0, 0);
    dark.cone(R * 0.55, 0.55, 9, 0x2e231b, 0, 0, z1 + 0.8, Math.PI / 2, 0, 0);
    for (const zz of [z1 - 0.25, z1 - 0.45, -1.8, 1.8, z0 + 0.4]) ringZ(w, R + 0.025, 0.04, 0xc9a46a, zz, 11);
    // сучья-обрубки сверху
    w.cyl(0.07, 0.1, 0.25, 6, shade(bark, 0.9), 0.12, R + 0.08, -1.3, 0.2, 0, -0.3);
    w.cyl(0.06, 0.09, 0.2, 6, shade(bark, 0.9), -0.15, R + 0.06, 1.4, -0.2, 0, 0.4);
  } else if (kind === 'stone') {
    // тёсаная каменная голова, привязанная верёвками крест-накрест; каменные кольца-грузы вдоль ствола
    const st = 0x9b9a93;
    w.box(0.98, 0.98, 1.05, st, 0, 0, z1 + 0.45, 0, 0, 0, 0.06);
    w.box(0.78, 0.78, 0.35, shade(st, 0.92), 0, 0, z1 + 1.08, 0, 0, 0, 0.05);
    w.dodec(0.36, shade(st, 1.08), 0, 0, z1 + 1.25, 1, 1, 0.85, 0.04);
    w.box(1.02, 0.06, 0.08, 0x8a6a42, 0, 0.5, z1 + 0.15); w.box(1.02, 0.06, 0.08, 0x8a6a42, 0, -0.5, z1 + 0.15);
    for (const s of [-1, 1]) { w.box(0.06, 1.02, 0.08, 0xc9a46a, s * 0.5, 0, z1 + 0.2); w.box(0.07, 0.07, 1.3, 0xc9a46a, s * 0.5, 0.49, z1 - 0.2, -0.35, 0, 0); w.box(0.07, 0.07, 1.3, 0xc9a46a, s * 0.5, -0.49, z1 - 0.2, 0.35, 0, 0); }
    // руны цвета владельца на гранях головы
    w.box(0.04, 0.32, 0.08, fc, 0.5, 0.05, z1 + 0.45); w.box(0.04, 0.08, 0.3, fc, 0.5, 0.18, z1 + 0.45);
    w.box(0.04, 0.32, 0.08, fc, -0.5, 0.05, z1 + 0.45); w.box(0.04, 0.08, 0.3, fc, -0.5, -0.08, z1 + 0.45);
    for (const zz of [1.8, 0, -1.8]) { w.cyl(R + 0.14, R + 0.14, 0.32, 8, shade(st, 0.95), 0, 0, zz, Math.PI / 2, 0, 0, 0.03); ringZ(w, R + 0.15, 0.03, 0xc9a46a, zz, 10); }
    w.box(0.82, 0.82, 0.5, shade(st, 0.88), 0, 0, z0 + 0.4, 0, 0, 0, 0.05);
  } else {
    // кованая голова барана: морда, лоб, глаза, закрученные рога; железные обручи с заклёпками
    const ir = 0x6b7078, irD = 0x4a4f57, irL = 0x9aa0a8;
    m.cyl(R + 0.08, R + 0.12, 0.55, 10, irD, 0, 0, z1 + 0.05, Math.PI / 2, 0, 0);
    m.box(0.72, 0.7, 0.8, ir, 0, 0.04, z1 + 0.6);
    m.box(0.62, 0.5, 0.55, ir, 0, -0.06, z1 + 1.05, 0.12, 0, 0);
    m.box(0.5, 0.36, 0.22, irL, 0, -0.1, z1 + 1.33, 0.12, 0, 0);
    m.box(0.76, 0.22, 0.5, irD, 0, 0.42, z1 + 0.62, -0.18, 0, 0);
    for (const s of [-1, 1]) {
      m.box(0.08, 0.1, 0.1, 0x2a2d31, s * 0.18, -0.12, z1 + 1.44);       // ноздри
      m.box(0.06, 0.14, 0.4, irD, s * 0.33, -0.25, z1 + 1.0, 0, s * 0.12, 0); // скулы
      m.cone(0.08, 0.3, 4, irL, s * 0.38, 0.22, z1 + 0.25, 0, 0, -s * 0.9); // уши-шипы
    }
    horn(m, -1, irD, irL); horn(m, 1, irD, irL);
    for (let i = 0; i < 7; i++) { const zz = z0 + 0.35 + i * ((z1 - z0 - 0.5) / 6); m.cyl(R + 0.045, R + 0.045, 0.16, 10, irD, 0, 0, zz, Math.PI / 2, 0, 0); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + i; m.oct(0.035, irL, Math.cos(a) * (R + 0.06), Math.sin(a) * (R + 0.06), zz); } }
    m.cyl(R + 0.07, R + 0.07, 0.3, 10, irD, 0, 0, z0 + 0.1, Math.PI / 2, 0, 0);
    // свисающая цепь у шеи
    for (let i = 0; i < 4; i++) m.box(0.05, 0.12, 0.05, irL, 0.2, -R - 0.08 - i * 0.12, z1 - 0.1 + (i % 2) * 0.04, 0, 0, (i % 2) * 0.5);
  }
  const wm = w.mesh(vcMat); beam.add(wm);
  if (m.parts.length) { const mm = m.mesh(metalMat); beam.add(mm); }
  if (dark.parts.length) { const dm = dark.mesh(vcMat); beam.add(dm); }
  // глаза железного барана светятся
  if (kind === 'iron') {
    const em = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), em); e.position.set(s * 0.37, 0.16, z1 + 0.85); beam.add(e); }
  }
  beam.position.y = RAM_REST;
  grp.add(beam);
  // козлы: на них таран лежит, пока его не подняли
  const rg = new GB(94);
  for (const zz of [-2.2, 2.0]) {
    for (const s of [-1, 1]) rg.box(0.12, 1.0, 0.12, 0x7a5232, s * 0.32, 0.35, zz, 0, 0, s * 0.55);
    rg.box(0.9, 0.1, 0.16, 0x6b4a2a, 0, 0.12, zz);
  }
  const rest = rg.mesh(vcMat); grp.add(rest);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dff7d, transparent: true, opacity: 0.8, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.25, 32).rotateX(-Math.PI / 2), ringMat);
  ring.scale.set(1.5, 1, 3.7); ring.position.y = 0.15; ring.visible = false; grp.add(ring);
  return { group: grp, parts: { main: wm, wheels: [], animals: [], seats: [], ring, ringMat, beam, rest, ram: kind } };
}

// ---------------------------------------------------------------- лут, облака, леса
export function lootGeometry() {
  const g = new GB(31);
  g.ico(0.45, 0xc9a66b, 0, 0.4, 0, 1.1, 0.9, 1, 0.08);
  g.box(0.1, 0.15, 0.1, 0x8a6136, 0, 0.82, 0);
  g.box(0.6, 0.5, 0.6, 0xa0703c, 0.6, 0.25, 0.2, 0, 0.4, 0);
  g.box(0.62, 0.06, 0.62, 0x6b4a2a, 0.6, 0.45, 0.2, 0, 0.4, 0);
  g.oct(0.18, 0xf2c24a, -0.5, 0.15, 0.3); g.oct(0.16, 0x9b9a93, -0.4, 0.12, -0.35); g.oct(0.15, 0xc06a3a, 0.2, 0.1, -0.5);
  return g.build();
}
export function cloudGeometry(seed) {
  const g = new GB(seed);
  const r = g.rand;
  for (let i = 0; i < 6; i++) g.ico(4 + r() * 4, 0xffffff, (i - 2.5) * 4.5 + r() * 2, r() * 2, (r() - 0.5) * 6, 1, 0.6, 1, 0.8);
  return g.build();
}

// ---------------------------------------------------------------- призрак постройки
export function ghostify(obj, valid) {
  const m = new THREE.MeshBasicMaterial({ color: valid ? 0x6dff8a : 0xff5a5a, transparent: true, opacity: 0.42, depthWrite: false });
  obj.traverse(o => { if (o.isMesh) { o.material = m; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 5; } });
  return m;
}

// Кольца выделения: в вершинном шейдере кольцо «подтягивается» к камере на небольшое расстояние,
// поэтому неровности рельефа (бугры, рёбра треугольников) его не перекрывают,
// а стволы, стены и юниты перед кольцом по-прежнему его закрывают.
export function ringPull(mat, pull = 0.55) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      mvPosition.xyz += normalize(-mvPosition.xyz) * ${pull.toFixed(2)};
      gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => 'ring-pull-' + pull;
  return mat;
}

// Фундамент под постройкой: уходит в землю, закрывает щели, когда постройка стоит на склоне
const _fMats = {};
const _fGeos = new Map();
export function addFoundation(group, type, shape) {
  if (!shape || type === 'path' || type === 'spikes' || type === 'mine_dig' || type === 'mine_dig_2' || type === 'mine_dig_3' || type === 'sapling_plant' || type === 'ladder') return null;
  const col = type.startsWith('farm') ? 0x6e5236 : type.includes('obsidian') ? 0x261a36 : 0x85827a;
  const mat = _fMats[col] || (_fMats[col] = markShared(new THREE.MeshLambertMaterial({ color: col, flatShading: true })));
  const H = 9;
  const wl = type === 'wall_stone' || type === 'wall_iron' || type === 'wall_obsidian' || type === 'gate' || type === 'gate_iron' || type === 'gate_obsidian';
  const gkey = shape.shape === 'rect'
    ? `R:${wl ? 1 : 0}:${Math.round(shape.w * 20)}:${Math.round(shape.d * 20)}`
    : `C:${type === 'base' ? 1 : 0}:${Math.round((shape.r || 1) * 20)}`;
  let geo = _fGeos.get(gkey);
  if (!geo) {
    if (shape.shape === 'rect') geo = new THREE.BoxGeometry(wl ? shape.w - 0.004 : shape.w * 0.97, H, wl ? shape.d - 0.02 : shape.d * 0.97);
    else { geo = new THREE.CylinderGeometry(shape.r * (type === 'base' ? 1.0 : 0.8), shape.r * (type === 'base' ? 1.02 : 0.82), H, type === 'base' ? 8 : 10); if (type === 'base') geo.rotateY(Math.PI / 8); }
    _fGeos.set(gkey, markShared(geo));
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.y = -H / 2 + 0.04;
  m.receiveShadow = true;
  m.userData.foundation = true;
  group.add(m);
  return m;
}

export { armorGeos, packGeo };
