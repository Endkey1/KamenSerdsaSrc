// =====================================================================
//  Объёмные иконки: постройки, транспорт, инструменты, броня, рюкзаки,
//  ресурсы и узлы карты рендерятся из настоящих 3D-моделей игры
//  в отдельном маленьком рендерере и подменяют плоские SVG в интерфейсе.
// =====================================================================
import * as THREE from 'three';
import { ITEMS, BUILDINGS, CARRIAGES, MAT_COLOR } from '../shared/data.js';
import { createBuildingModel, createCarriageModel, toolMesh, armorGeos, packGeo, treeGeometries, rockGeometries, heartStoneGeometry, heartMat, GB, vcMat, rockMat, disposeObject3D } from './models.js';
import { seasonUniforms } from './seasons.js';
import { ICONS, ITEM_IMG } from './icons.js';

export const THUMB_URL = {};          // ключ -> blob:URL
// «Версия 2» оформления меняет мир — иконки перегенерируются в свой кэш (v3-v2)
const SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();
// «Версия 3» — свой кэш (v3-v3): новые модели меняют превью
const SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();
// «Версия 4» — свой кэш (v3-v4)
const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();
// «Версия 5 — шедевр»: абсолютно новые модели — кэш отдельный
const SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();
const ITEM_THUMB = ITEM_IMG;           // id предмета -> <img>
const SVG_BACKUP = {};
let started = false;

const img = (url, cls = '') => `<img class="ico ico3d${cls}" src="${url}" alt="" draggable="false">`;

function mini(fn, seed = 3) { const g = new GB(seed); fn(g); const m = new THREE.Mesh(g.build(), vcMat); return m; }
// небольшие модели ресурсов (для панели валют и цен)
export const RES_MODELS = {
  wood: () => mini(g => {
    const L = [[-0.42, 0.3, 0], [0.42, 0.3, 0], [0, 1.0, 0]];
    for (const [x, y, z] of L) {
      g.cyl(0.4, 0.4, 2.2, 12, 0x9a6638, x, y, z, Math.PI / 2, 0, 0);
      g.cyl(0.34, 0.34, 2.24, 12, 0xe8bd84, x, y, z, Math.PI / 2, 0, 0);
      g.cyl(0.14, 0.14, 2.26, 10, 0xc9925a, x, y, z, Math.PI / 2, 0, 0);
    }
    g.cone(0.18, 0.5, 5, 0x5fae3c, 0.15, 1.45, -0.6, 0, 0, 0.3);
  }),
  stone: () => mini(g => { g.dodec(0.9, 0xa29f97, 0, 0.6, 0, 1.2, 0.85, 1, 0.12); g.dodec(0.6, 0x8b8880, 0.95, 0.35, 0.3, 1, 0.8, 1, 0.08, 0.6); g.dodec(0.45, 0xb8b5ad, -0.85, 0.28, 0.35, 1, 0.8, 1, 0.06, 1.2); }),
  iron: () => mini(g => {
    for (const [x, y, z, r] of [[-0.55, 0.22, 0, 0], [0.55, 0.22, 0, 0], [0, 0.66, 0, Math.PI / 2]]) {
      g.add(new THREE.CylinderGeometry(0.62, 0.82, 0.42, 4), 0xc5ccd6, x, y, z, 0, Math.PI / 4 + r, 0, 1, 1, 1.9);
      g.add(new THREE.CylinderGeometry(0.5, 0.62, 0.05, 4), 0xe8edf2, x, y + 0.23, z, 0, Math.PI / 4 + r, 0, 1, 1, 1.9);
    }
  }),
  gold: () => mini(g => {
    const st = [[0, 0, 7], [0.95, 0.1, 4], [-0.85, -0.25, 3]];
    for (const [x, z, n] of st) for (let i = 0; i < n; i++) { g.cyl(0.62, 0.62, 0.16, 18, i % 2 ? 0xe9b33a : 0xf6cd55, x + Math.sin(i * 2.1) * 0.03, 0.09 + i * 0.17, z + Math.cos(i * 1.7) * 0.03); g.cyl(0.46, 0.46, 0.17, 18, 0xffe28c, x, 0.09 + i * 0.17, z); }
  }),
  coins: () => RES_MODELS.gold(),
  food: () => mini(g => {
    for (const [x, y, z, r, c] of [[-0.45, 0.42, 0.1, 0.48, 0xd8384a], [0.42, 0.4, 0.15, 0.46, 0xc42d40], [0, 0.95, -0.05, 0.47, 0xe6485a], [0.05, 0.38, -0.5, 0.4, 0xb8283a]]) { g.ico(r, c, x, y, z, 1, 1, 1, 0, 2); g.ico(r * 0.25, 0xffb0b8, x - r * 0.35, y + r * 0.4, z + r * 0.55, 1, 1, 1, 0, 1); }
    g.cyl(0.03, 0.04, 0.4, 5, 0x5c3a1e, 0, 1.5, -0.05, 0, 0, 0.3);
    g.ico(0.24, 0x5fae3c, 0.22, 1.58, -0.05, 1.6, 0.4, 0.8, 0, 1);
  }),
  coal: () => mini(g => { g.dodec(0.75, 0x2b2b2e, 0, 0.5, 0, 1.15, 0.85, 1, 0.12); g.dodec(0.55, 0x3a3a3e, 0.85, 0.32, 0.2, 1, 0.8, 1, 0.08, 0.6); g.dodec(0.45, 0x222225, -0.75, 0.28, 0.3, 1, 0.85, 1, 0.08, 1.1); g.dodec(0.18, 0x55555c, 0.1, 1.05, 0.45); }),
  iron_ore: () => mini(g => { g.dodec(0.95, 0x6f6c66, 0, 0.62, 0, 1.15, 0.85, 1, 0.1); for (let i = 0; i < 7; i++) { const a = i * 0.9; g.box(0.32, 0.26, 0.28, i % 2 ? 0xc06a3a : 0xe0915a, Math.cos(a) * 0.82, 0.5 + (i % 3) * 0.25, Math.sin(a) * 0.72, a, i, 0.4); } }),
  gold_ore: () => mini(g => { g.dodec(0.95, 0x8e8b84, 0, 0.62, 0, 1.15, 0.85, 1, 0.1); for (let i = 0; i < 8; i++) { const a = i * 0.8; g.dodec(0.2 + (i % 3) * 0.06, i % 2 ? 0xf1c34a : 0xffe08a, Math.cos(a) * 0.82, 0.45 + (i % 3) * 0.28, Math.sin(a) * 0.72, 1.2, 0.8, 1); } }),
  emerald_ore: () => mini(g => { g.dodec(0.95, 0x5f5c58, 0, 0.6, 0, 1.15, 0.85, 1, 0.1); gem(g, 0x2fcf7a, 0x9dffc8, 0.2, 1.2, 0.2, 0.9, 0.24, 0.2, -0.2); gem(g, 0x22b868, 0x8dffbe, -0.45, 0.95, 0.4, 0.6, 0.16, -0.5, 0.3); }),
  emerald: () => mini(g => { gem(g, 0x2fcf7a, 0xaaffd0, 0, 0.9, 0, 1.4, 0.42, 0, 0.15); gem(g, 0x1fae64, 0x8dffbe, 0.55, 0.55, 0.2, 0.8, 0.24, 0, -0.5); gem(g, 0x27c06e, 0x8dffbe, -0.5, 0.5, 0.1, 0.7, 0.22, 0, 0.55); }),
  diamond: () => mini(g => { g.add(new THREE.CylinderGeometry(0.75, 0.9, 0.35, 8), 0xbff4fb, 0, 1.15, 0); g.add(new THREE.ConeGeometry(0.9, 1.1, 8), 0x8be9f5, 0, 0.42, 0, Math.PI, 0, 0); g.add(new THREE.CylinderGeometry(0.42, 0.75, 0.25, 8), 0xeafcff, 0, 1.45, 0); }),
  obsidian: () => mini(g => { g.dodec(0.8, 0x1b1326, 0, 0.35, 0, 1.2, 0.6, 1.1, 0.08); gem(g, 0x3b1f5e, 0x9c64ff, 0, 1.05, 0, 1.6, 0.32, 0, 0.12); gem(g, 0x26123f, 0x7b3fe4, 0.52, 0.75, 0.2, 1.1, 0.24, 0.2, -0.45); gem(g, 0x2f184d, 0xb589ff, -0.5, 0.7, -0.1, 1.0, 0.22, -0.25, 0.5); }),
  akuragney: () => mini(g => { for (const [x, y, z, r] of [[-0.5, 0.22, 0, 0], [0.5, 0.22, 0, 0], [0, 0.66, 0, Math.PI / 2]]) { g.add(new THREE.CylinderGeometry(0.6, 0.8, 0.42, 6), 0x8a0f2e, x, y, z, 0, r, 0, 1, 1, 1.8); g.add(new THREE.CylinderGeometry(0.42, 0.56, 0.06, 6), 0xff2b55, x, y + 0.23, z, 0, r, 0, 1, 1, 1.8); } gem(g, 0xff1744, 0xffb3c1, 0, 1.2, 0, 0.8, 0.18, 0, 0); }),
  tritonium: () => mini(g => { gem(g, 0x8a5cf0, 0xd9c6ff, 0, 0.9, 0, 1.5, 0.4, 0, 0); gem(g, 0x6a3fd0, 0xc9a8ff, 0.55, 0.6, 0.2, 0.9, 0.24, 0, -0.5); gem(g, 0x7a4ee0, 0xc9a8ff, -0.55, 0.55, 0.1, 0.8, 0.22, 0, 0.55); }),
  // 0.16: Флюрит — розовая друза острых кристаллов; Цинубий — синие шестигранные слитки-монеты (другая форма)
  fluorite: () => mini(g => { g.dodec(0.55, 0x6a5a66, 0, 0.25, 0, 1.6, 0.45, 1.2, 0.05); gem(g, 0xff6fb5, 0xffd2ea, 0, 1.0, 0, 1.6, 0.3, 0, 0); gem(g, 0xe0559c, 0xffc0e0, 0.45, 0.75, 0.15, 1.1, 0.22, 0.15, -0.55); gem(g, 0xf27ab8, 0xffd2ea, -0.45, 0.7, 0.2, 1.0, 0.2, 0.25, 0.6); gem(g, 0xd94a92, 0xffb0d8, 0.1, 0.6, -0.45, 0.8, 0.18, -0.6, 0.1); }),
  cinubium: () => mini(g => { for (let i = 0; i < 4; i++) { g.cyl(0.85, 0.85, 0.22, 6, i % 2 ? 0x1f5fd6 : 0x2f7dff, 0, 0.12 + i * 0.24, 0, 0, i * 0.12, 0); g.cyl(0.6, 0.6, 0.23, 6, 0x7fb4ff, 0, 0.12 + i * 0.24, 0, 0, i * 0.12, 0); } g.cyl(0.85, 0.85, 0.22, 6, 0x2f7dff, 1.15, 0.12, 0.35, 0, 0.3, 0); g.cyl(0.6, 0.6, 0.23, 6, 0x9cc6ff, 1.15, 0.12, 0.35, 0, 0.3, 0); }),
  firestone: () => mini(g => { g.dodec(0.85, 0x4a3c34, 0, 0.6, 0, 1.15, 0.9, 1, 0.12); for (let i = 0; i < 6; i++) { const a = i * 1.05; g.box(0.5, 0.07, 0.07, i % 2 ? 0xff7a2a : 0xffb347, Math.cos(a) * 0.72, 0.45 + (i % 3) * 0.25, Math.sin(a) * 0.62, 0, a, 0.5); } g.cone(0.42, 0.9, 7, 0xff6a1a, 0, 1.55, 0); g.cone(0.24, 0.6, 7, 0xffd34d, 0, 1.5, 0); }),
  boulder: () => mini(g => { g.dodec(1.0, 0x8a8780, 0, 0.8, 0, 1.1, 0.95, 1.05, 0.1); g.dodec(0.3, 0xa9a69e, 0.55, 1.35, 0.4, 1, 0.6, 1, 0.04); }),
  gunpowder: () => mini(g => { g.cyl(0.72, 0.62, 1.3, 14, 0x7a5232, 0, 0.65, 0); for (const y of [0.18, 0.65, 1.12]) g.cyl(0.75, 0.75, 0.1, 14, 0x3a3a3e, 0, y, 0); g.cyl(0.6, 0.6, 0.06, 14, 0x2a2a2e, 0, 1.31, 0); g.ico(0.42, 0x2f2f33, 0, 1.38, 0, 1.2, 0.5, 1.2, 0.05, 1); g.cyl(0.03, 0.03, 0.5, 5, 0xc9a66b, 0.25, 1.55, 0, 0, 0, -0.6); })
};
const _e = new THREE.Euler(), _v = new THREE.Vector3();
function gem(g, body, tip, x, y, z, len, rad, rx = 0, rz = 0) {
  _e.set(rx, 0, rz);
  g.add(new THREE.CylinderGeometry(rad, rad, len, 6), body, x, y, z, rx, 0, rz);
  _v.set(0, len / 2 + rad * 0.6, 0).applyEuler(_e); g.add(new THREE.ConeGeometry(rad, rad * 1.2, 6), tip, x + _v.x, y + _v.y, z + _v.z, rx, 0, rz);
  _v.set(0, -len / 2 - rad * 0.4, 0).applyEuler(_e); g.add(new THREE.ConeGeometry(rad, rad * 0.8, 6), body, x + _v.x, y + _v.y, z + _v.z, rx + Math.PI, 0, rz);
}

let R, scene, cam;
function setup(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  R = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  R.setPixelRatio(1); R.setSize(size, size, false);
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
  R.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe2efff, 0x6b5a42, 1.35));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.position.set(-3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fd0ff, 1.6); rim.position.set(3, 2.5, -4); scene.add(rim);
  cam = new THREE.PerspectiveCamera(24, 1, 0.05, 2000);
}
const _box = new THREE.Box3(), _sph = new THREE.Sphere();
function shot(obj, o = {}) {
  const yaw = o.yaw ?? 0.75, pitch = o.pitch ?? 0.5, pad = o.pad ?? 1.06;
  const holder = new THREE.Group(); holder.add(obj); scene.add(holder);
  holder.updateMatrixWorld(true);
  _box.setFromObject(holder, true); _box.getBoundingSphere(_sph);
  const r = _sph.radius, d = r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * pad;
  cam.position.set(_sph.center.x + Math.sin(yaw) * Math.cos(pitch) * d, _sph.center.y + Math.sin(pitch) * d, _sph.center.z + Math.cos(yaw) * Math.cos(pitch) * d);
  cam.near = d / 50; cam.far = d * 4; cam.updateProjectionMatrix();
  cam.lookAt(_sph.center);
  R.render(scene, cam);
  scene.remove(holder);
  disposeObject3D(obj);
  return new Promise(res => R.domElement.toBlob(b => res(b ? { url: URL.createObjectURL(b), blob: b } : null), 'image/png'));
}
const tick = () => new Promise(r => setTimeout(r, 0));

const THUMB_DB = 'kamen_thumbs';
const THUMB_STORE = 'icons';
function thumbSig() {
  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : SKIN4 ? '-v4' : SKIN5 ? '-v5' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);
}
function openThumbDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(THUMB_DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(THUMB_STORE)) req.result.createObjectStore(THUMB_STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
function idbLoadAll(db, sig) {
  if (!db) return Promise.resolve(new Map());
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readwrite');
      const st = tx.objectStore(THUMB_STORE);
      const sigReq = st.get('__sig');
      sigReq.onsuccess = () => {
        if (sigReq.result !== sig) {
          st.clear();
          st.put(sig, '__sig');
          tx.oncomplete = () => resolve(new Map());
          tx.onerror = () => resolve(new Map());
          return;
        }
        const out = new Map();
        const cur = st.openCursor();
        cur.onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) { resolve(out); return; }
          if (c.key !== '__sig' && c.value instanceof Blob) out.set(c.key, c.value);
          c.continue();
        };
        cur.onerror = () => resolve(new Map());
      };
      sigReq.onerror = () => resolve(new Map());
    } catch { resolve(new Map()); }
  });
}
function idbPutBatch(db, entries) {
  if (!db || !entries.length) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readwrite');
      const st = tx.objectStore(THUMB_STORE);
      for (const [k, b] of entries) st.put(b, k);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}
function applyThumbUrl(key, url) {
  THUMB_URL[key] = url;
  if (key.startsWith('item:')) ITEM_THUMB[key.slice(5)] = img(url);
  else if (typeof ICONS[key] === 'string' || ICONS[key] === undefined) { if (!(key in SVG_BACKUP)) SVG_BACKUP[key] = ICONS[key]; ICONS[key] = img(url); }
}

export async function buildThumbs(onDone) {
  if (started) return; started = true;
  try { if (localStorage.getItem('noThumbs') === '1') return; } catch { /* */ }   // для замеров производительности
  const jobs = [];
  // постройки
  for (const t of Object.keys(BUILDINGS)) {
    if (t === 'path' || (BUILDINGS[t] && BUILDINGS[t].dig) || t === 'sapling_plant' || t === 'bridge' || t === 'mtn_ladder') continue;
    jobs.push([t, () => { const m = createBuildingModel(t, { color: '#3b7dd8', level: 1, seed: 3 }); return m.group || m; }, { pitch: t.startsWith('farm') || t.startsWith('platform') ? 0.62 : t === 'trap' ? 0.9 : 0.42 }]);
  }
  for (const t of Object.keys(CARRIAGES)) jobs.push([t, () => { const m = createCarriageModel(t, '#3b7dd8'); return m.group || m; }, { pitch: 0.4 }]);
  jobs.push(['heart', () => { const m = new THREE.Mesh(heartStoneGeometry(), heartMat); return m; }, { pitch: 0.2, pad: 1.0 }]);
  // ресурсы
  for (const k of Object.keys(RES_MODELS)) jobs.push([k, RES_MODELS[k], { pitch: 0.55, pad: 0.98 }]);
  // узлы карты
  const node = (geo, mat) => () => new THREE.Mesh(geo, mat);
  jobs.push(['n_oak', null, { pitch: 0.3 }], ['n_pine', null, { pitch: 0.3 }], ['n_birch', null, { pitch: 0.3 }], ['n_ancient', null, { pitch: 0.3 }]);
  jobs.push(['n_rock', null, { pitch: 0.45 }], ['n_iron', null, { pitch: 0.45 }], ['n_gold', null, { pitch: 0.45 }], ['n_emerald', null, { pitch: 0.45 }], ['n_diamond', null, { pitch: 0.45 }], ['n_obsidian', null, { pitch: 0.45 }], ['n_bush', null, { pitch: 0.45 }]);
  // предметы
  for (const id of Object.keys(ITEMS)) {
    const it = ITEMS[id];
    if (['pickaxe', 'axe', 'sword', 'bow', 'rod'].includes(it.kind)) jobs.push(['item:' + id, () => { const m = toolMesh(id); if (!m) return null; m.rotation.set(0, Math.PI / 2, it.kind === 'bow' ? 0 : -0.75); return m; }, { yaw: 0.0, pitch: 0.15, pad: 1.0 }]);
    else if (it.kind === 'armor') jobs.push(['item:' + id, () => { const g = armorGeos(id); const grp = new THREE.Group(); grp.add(new THREE.Mesh(g.body, vcMat)); const sl = new THREE.Mesh(g.shoulder, vcMat); sl.position.set(-0.33, 1.43, 0); const sr = sl.clone(); sr.position.x = 0.33; grp.add(sl, sr); return grp; }, { yaw: 0.4, pitch: 0.2 }]);
    else if (it.kind === 'pack') jobs.push(['item:' + id, () => { const m = new THREE.Mesh(packGeo(id), vcMat); return m; }, { yaw: Math.PI - 0.6, pitch: 0.25 }]);
    else if (it.kind === 'sapling') jobs.push(['item:' + id, null, { pitch: 0.35 }]);
  }
  const db = await openThumbDb();
  const cached = await idbLoadAll(db, thumbSig());
  const missing = [];
  for (const j of jobs) {
    const b = cached.get(j[0]);
    if (b) applyThumbUrl(j[0], URL.createObjectURL(b));
    else missing.push(j);
  }
  if (missing.length) {
    let glOk = true;
    try { setup(128); } catch (e) { console.warn('thumbs: нет WebGL', e); glOk = false; }
    if (glOk) {
      let tg = null, rg = null;
      const needNodes = missing.some(([k]) => k.startsWith('n_') || k === 'item:sapling');
      if (needNodes) {
        tg = treeGeometries(); rg = rockGeometries();
        const nodeMap = {
          n_oak: node(tg[0].high, vcMat), n_pine: node(tg[1].high, vcMat), n_birch: node(tg[2].high, vcMat), n_ancient: node(tg[3].high, vcMat),
          n_rock: node(rg[4].high, rockMat), n_iron: node(rg[5].high, rockMat), n_gold: node(rg[6].high, rockMat), n_emerald: node(rg[10].high, rockMat), n_diamond: node(rg[11].high, rockMat), n_obsidian: node(rg[12].high, rockMat), n_bush: node(rg[7].high, rockMat),
          'item:sapling': node(rg[9].high, vcMat)
        };
        for (const j of missing) if (!j[1] && nodeMap[j[0]]) j[1] = nodeMap[j[0]];
      }
      const newBlobs = [];
      seasonUniforms.uSeasonOn.value = 0.0;
      try {
        for (const [key, make, o] of missing) {
          if (!make) continue;
          try {
            const obj = make(); if (!obj) continue;
            const res = await shot(obj, o); if (!res) continue;
            applyThumbUrl(key, res.url);
            newBlobs.push([key, res.blob]);
          } catch (e) { console.warn('thumb', key, e && e.message); }
          await tick();
        }
      } finally { seasonUniforms.uSeasonOn.value = 1.0; }
      await idbPutBatch(db, newBlobs);
      try { R.dispose(); R.forceContextLoss(); } catch { /* */ }
    }
  }
  if (db) try { db.close(); } catch { /* */ }
  window.dispatchEvent(new CustomEvent('thumbs-ready'));
  if (onDone) onDone();
}
