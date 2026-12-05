// Клиентская проверка размещения (мгновенный отклик призрака; финальная проверка — на сервере)
import { BUILDINGS, CARRIAGES, K, NODE, WORLD_SIZE, BUILD_RADIUS, WAREHOUSE_RADIUS, BASE_MIN_DIST, BASE_RADIUS, rotWorldToLocal, whRadius, buildRadius, OUTPOST, boxOf, boxSamples, isDigMine, territoryErr, TERR } from '../shared/data.js';
import { MINE_LEN, MINE_MOUND_R } from '../shared/terrain.js';
import { inMound } from '../shared/mine.js';
import { WALL_TYPES } from '../shared/deck.js';
import { G } from './state.js';
import * as THREE from 'three';

const CELL = 2;
const tmp = [];

export function circleSamples(x, z, r) {
  const out = [x, z];
  for (let rr = 0.5; rr <= r; rr += 0.7) {
    const steps = Math.max(6, Math.ceil(rr * 6));
    for (let s = 0; s < steps; s++) { const a = s / steps * Math.PI * 2; out.push(x + Math.cos(a) * rr, z + Math.sin(a) * rr); }
  }
  return out;
}
export function rectSamples(x, z, w, d, rot) {
  const out = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  const nx = Math.max(2, Math.ceil(w / 0.6)), nz = Math.max(2, Math.ceil(d / 0.6));
  for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
    const lx = -w / 2 + w * a / nx, lz = -d / 2 + d * b / nz;
    out.push(x + lx * c + lz * s, z - lx * s + lz * c);
  }
  return out;
}
export function wallGroundOk(x, z) {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL), n = Math.floor(WORLD_SIZE / CELL);
  if (i < 4 || j < 4 || i >= n - 4 || j >= n - 4) return false;
  return G.world.height(x, z) > -0.9;
}
export function terrainOk(x, z) {
  const W = G.world;
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  const n = Math.floor(WORLD_SIZE / CELL);
  if (i < 4 || j < 4 || i >= n - 4 || j >= n - 4) return false;
  const cx = (i + 0.5) * CELL, cz = (j + 0.5) * CELL;
  return W.height(cx, cz) >= 0.35 && W.slope(cx, cz) <= 0.85;
}
const collR = (r) => r.k <= K.ANCIENT ? NODE[r.k].r * r.s * 0.55 : r.k === K.BUSH ? 0.7 * r.s : r.k === K.SAPLING ? 0.4 : NODE[r.k].r * (r.s || 1) * 0.8;
export function shapeOfBuilding(b) {
  if (b.type === 'base') return { shape: 'circle', r: BASE_RADIUS };
  const d = BUILDINGS[b.type]; if (d) return d;
  const c = CARRIAGES[b.type]; return { shape: 'circle', r: c ? c.r : 2 };
}
export function distToB(b, x, z) {
  const s = shapeOfBuilding(b);
  if (s.shape === 'rect') {
    const [lx, lz] = rotWorldToLocal(x - b.x, z - b.z, b.rot || 0);
    const qx = Math.max(Math.abs(lx) - s.w / 2, 0), qz = Math.max(Math.abs(lz) - s.d / 2, 0);
    return Math.sqrt(qx * qx + qz * qz);
  }
  return Math.max(0, Math.hypot(x - b.x, z - b.z) - (s.r || 1));
}
export function myBase() { return G.me && G.me.baseId ? G.buildings.get(G.me.baseId) : null; }

export function checkPlacement(type, x, z, rot) {
  const W = G.world, ents = G.ents;
  const def = BUILDINGS[type] || CARRIAGES[type];
  if (!def) return 'Неизвестная постройка';
  if (x < 30 || z < 30 || x > WORLD_SIZE - 30 || z > WORLD_SIZE - 30) return 'Слишком близко к краю мира';
  const base = myBase();
  if (!base && type !== 'sapling_plant') return 'Сначала установите базу';
  if (def.lvl && base && base.level < def.lvl) return 'Требуется уровень базы ' + def.lvl;
  if (type === 'sapling_plant') {
    if (!G.me || !(G.me.inventory.sapling > 0)) return 'Нет саженцев — создайте их в меню крафта';
    if (!terrainOk(x, z) || W.height(x, z) < 1.2) return 'Здесь нельзя посадить дерево';
    for (const r of ents.resNear(x, z, 12, tmp)) {
      if (r.k === K.MINE) { const mm = G.world.mines[r.mine]; if (Math.hypot(r.x - x, r.z - z) < MINE_MOUND_R + 1 || (mm && inMound(mm, x, z, 1))) return 'Мешает шахта'; continue; }
      if (!r._gone && (r.amt > 0 || r.k === K.SAPLING) && Math.hypot(r.x - x, r.z - z) < collR(r) + 1.2) return 'Слишком близко к другому объекту';
    }
    for (const b of G.buildings.values()) if (b.type !== 'path' && distToB(b, x, z) < 1.2) return 'Мешает постройка';
    return null;
  }
  if (def.removed) return 'Эта постройка убрана из игры';
  if (def.outpost) {
    if ((G.me && G.me.outposts || 0) >= OUTPOST.max) return 'Не больше ' + OUTPOST.max + ' аванпостов';
    for (const o of G.buildings.values()) if (o.owner !== G.uid && (o.type === 'base' || o.type === 'outpost') && Math.hypot(o.x - x, o.z - z) < OUTPOST.minDist) return 'Слишком близко к чужой базе или аванпосту (нужно ' + OUTPOST.minDist + ' бл.)';
  } else if (!isDigMine(type)) {
    if (def.warehouse) {
      // склады: прежний баланс от базы/аванпостов
      const zones = (G.me && G.me.zones && G.me.zones.length) ? G.me.zones : [{ x: base.x, z: base.z, rw: whRadius(base.level) }];
      if (!zones.some(zn => Math.hypot(x - zn.x, z - zn.z) <= zn.rw)) {
        const lim = whRadius(base.level);
        return 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')';
      }
    } else {
      // территории: та же чистая функция, что на сервере (списки с сервера — G.me.terr)
      const terr = G.me && G.me.terr;
      if (terr) {
        const shape0 = CARRIAGES[type] ? { shape: 'circle', r: def.r } : def;
        const fsamples = shape0.shape === 'rect' ? rectSamples(x, z, shape0.w, shape0.d, rot) : circleSamples(x, z, shape0.r);
        const terrE = territoryErr(fsamples, terr.mine, terr.foes);
        if (terrE) return terrE;
      }
    }
  }
  const shape = CARRIAGES[type] ? { shape: 'circle', r: def.r } : def;
  const samples = shape.shape === 'rect' ? rectSamples(x, z, shape.w, shape.d, rot) : circleSamples(x, z, shape.r);
  let hmin = 1e9, hmax = -1e9;
  for (let i = 0; i < samples.length; i += 2) {
    const sx = samples[i], sz = samples[i + 1];
    if (!isDigMine(type) && !terrainOk(sx, sz) && !(WALL_TYPES.has(type) && wallGroundOk(sx, sz))) return 'Нельзя строить в воде или на крутом склоне';
    const h = W.height(sx, sz); if (h < hmin) hmin = h; if (h > hmax) hmax = h;
  }
  if (!isDigMine(type) && hmax - hmin > (WALL_TYPES.has(type) ? 8 : def.warehouse || def.foodEvery ? 2.2 : 3)) return 'Слишком неровная поверхность';
  const rr = shape.shape === 'rect' ? Math.hypot(shape.w, shape.d) / 2 : shape.r;
  for (const r of ents.resNear(x, z, rr + 14, tmp)) {
    if (r.k === K.MINE) { const mm = G.world.mines[r.mine]; if (Math.hypot(r.x - x, r.z - z) < MINE_MOUND_R + rr + 1 || (mm && inMound(mm, x, z, rr + 1))) return 'Мешает шахта'; continue; }
    if (r._gone || (!(r.amt > 0) && r.k !== K.SAPLING)) continue;
    if (def.warehouse) continue;
    const cr = collR(r);
    for (let i = 0; i < samples.length; i += 2) if (Math.hypot(samples[i] - r.x, samples[i + 1] - r.z) < cr + 0.4) return 'Мешают деревья или камни';
  }
  const wallish = TIGHT.has(type);
  const isamp = wallish ? rectSamples(x, z, shape.w - 0.16, shape.d - 0.16, rot) : null;
  for (const b of G.buildings.values()) {
    if (b.type === 'path') continue;
    if (Math.hypot(b.x - x, b.z - z) > rr + 14) continue;
    if (wallish && TIGHT.has(b.type)) {
      for (let i = 0; i < isamp.length; i += 2) if (distToB(b, isamp[i], isamp[i + 1]) < 0.02) return 'Место занято другой постройкой';
      continue;
    }
    for (let i = 0; i < samples.length; i += 2) if (distToB(b, samples[i], samples[i + 1]) < (type === 'ladder' ? 0.05 : 0.3)) return 'Место занято другой постройкой';
  }
  for (const b of W.bridges) for (let i = 0; i < samples.length; i += 6) if (W.bridgeY(b, samples[i], samples[i + 1]) !== null) return 'Нельзя строить на мосту';
  for (const c of G.carriages.values()) if (Math.hypot(c.rx - x, c.rz - z) < rr + CARRIAGES[c.type].r) return 'Мешает транспорт';
  if (def.needSupport) {
    let ok = false;
    for (const b of G.buildings.values()) {
      if (b.owner !== G.uid || !b.built) continue;
      const bd = BUILDINGS[b.type]; if (!bd || !bd.support) continue;
      if (distToB(b, x, z) - rr < (type === 'ladder' ? 1.2 : 5)) { ok = true; break; }
    }
    if (!ok) return type === 'ladder' ? 'Лестницу ставят вплотную к стене, башне или платформе' : 'Платформе нужна опора рядом (стена, башня или платформа)';
  }
  return null;
}

// Стены и ворота: «магнит» к ближайшей стене — продолжение по прямой или угол 90° вплотную, без зазоров
export const WALLISH = new Set(['wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian']);
// встают вплотную друг к другу (как на сервере): стены, ворота и шипы
export const TIGHT = new Set(['wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian', 'spikes']);
export function snapWall(type, x, z, rot, deckId) {
  const nd = BUILDINGS[type];
  if (!nd || !TIGHT.has(type)) return null;
  const onDeck = deckId !== undefined && deckId !== null;
  const deckY = onDeck ? (G.buildings.get(deckId) || {}).y : undefined;
  let best = null, bestD = 3.2;
  const wn = nd.w, dn = nd.d;
  // шипы примагничиваются к шипам (полоса, угол), стены и ворота — к стенам
  const grp = type === 'spikes' ? (t) => t === 'spikes' : (t) => WALLISH.has(t);
  let decks = null;
  const covered = (px, pz, r) => {
    if (!onDeck) return true;
    const sm = boxSamples(type, px, pz, r, 0.5);
    for (let i = 0; i < sm.length; i += 2) {
      let on = false;
      for (const d of decks) if (distToB(d, sm[i], sm[i + 1]) <= 0.04) { on = true; break; }
      if (!on) return false;
    }
    return true;
  };
  if (onDeck) {
    decks = [];
    for (const b of G.buildings.values()) { const od = BUILDINGS[b.type]; if (od && od.deck && b.built && b.y !== undefined && Math.abs(b.y - deckY) < 0.4 && Math.abs(b.x - x) < 20 && Math.abs(b.z - z) < 20) decks.push(b); }
  }
  for (const b of G.buildings.values()) {
    if (!grp(b.type) || Math.abs(b.x - x) > 12 || Math.abs(b.z - z) > 12) continue;
    if (onDeck ? (b.ey === undefined || Math.abs(b.ey - deckY) >= 0.4) : b.ey !== undefined) continue;
    const od = BUILDINGS[b.type], wo = od.w, dO = od.d, br = b.rot || 0;
    const c = Math.cos(br), s = Math.sin(br);
    // локальные оси постройки: ось X (вдоль стены) -> мир (c, -s), ось Z -> мир (s, c)
    const cand = [];
    for (const sx of [-1, 1]) {
      cand.push([sx * (wo / 2 + wn / 2), 0, br]);                              // продолжение
      for (const sz of [-1, 1]) cand.push([sx * (wo / 2 - dn / 2), sz * (dO / 2 + wn / 2), br + Math.PI / 2]);   // угол
      cand.push([sx * (wo / 2 + dn / 2), 0, br + Math.PI / 2]);               // торцом — Т-образно в конце
    }
    for (const [lx, lz, r] of cand) {
      const wx = b.x + lx * c + lz * s, wz = b.z - lx * s + lz * c;
      const d = Math.hypot(wx - x, wz - z);
      if (d < bestD && covered(wx, wz, r)) { bestD = d; best = { x: wx, z: wz, rot: r }; }
    }
  }
  if (onDeck && !best) {
    // примагничивание к краям и центру настила изнутри (вдоль осей X и Z платформы)
    for (const b of decks) {
      if (Math.abs(b.x - x) > 10 || Math.abs(b.z - z) > 10) continue;
      const od = BUILDINGS[b.type], br = b.rot || 0, c = Math.cos(br), s = Math.sin(br);
      const k = Math.round((rot - br) / QUARTER), nr = br + k * QUARTER;
      const [px, pz] = rotWorldToLocal(x - b.x, z - b.z, br);
      const alongX = (k & 1) === 0;
      const hw = od.w / 2, hd = od.d / 2;
      const cand = [];
      if (alongX) {
        const cx = Math.max(-(hw - wn / 2), Math.min(hw - wn / 2, px));
        for (const lx of [0, cx]) for (const lz of [0, hd - dn / 2, -(hd - dn / 2)]) cand.push([lx, lz, nr]);
      } else {
        const cz = Math.max(-(hd - wn / 2), Math.min(hd - wn / 2, pz));
        for (const lz of [0, cz]) for (const lx of [0, hw - dn / 2, -(hw - dn / 2)]) cand.push([lx, lz, nr]);
      }
      for (const [lx, lz, r] of cand) {
        const wx = b.x + lx * c + lz * s, wz = b.z - lx * s + lz * c;
        const d = Math.hypot(wx - x, wz - z);
        if (d < bestD && covered(wx, wz, r)) { bestD = d; best = { x: wx, z: wz, rot: r }; }
      }
    }
  }
  return best;
}

// Платформы: «магнит» к стенам (по центру стены или вровень с её внешней/внутренней гранью — прямые и диагональные стены),
// к балкам и к соседним платформам (сетка 4×4 в их повороте)
export function snapDeck(type, x, z, rot) {
  const nd = BUILDINGS[type];
  if (!nd || !nd.deck) return null;
  let best = null, bestD = 3.2;
  const try_ = (wx, wz, r, bias = 0) => { const d = Math.hypot(wx - x, wz - z) - bias; if (d < bestD) { bestD = d; best = { x: wx, z: wz, rot: r }; } };
  for (const b of G.buildings.values()) {
    if (Math.abs(b.x - x) > 12 || Math.abs(b.z - z) > 12) continue;
    const od = BUILDINGS[b.type]; if (!od) continue;
    const br = b.rot || 0, c = Math.cos(br), s = Math.sin(br);
    const at = (lx, lz) => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
    if (od.deck) {
      // рядом (сетка) и сверху (ровно над платформой — второй ярус)
      for (const [lx, lz] of [[nd.w, 0], [-nd.w, 0], [0, nd.d], [0, -nd.d], [0, 0]]) { const [wx, wz] = at(lx, lz); try_(wx, wz, br, 0.2); }
    } else if (od.pile) {
      // над балкой: по центру настила или с краем/углом на балке
      const k = Math.round((rot - br) / QUARTER), nr = br + k * QUARTER;
      const hx = nd.w / 2 - od.w / 2, hz = nd.d / 2 - od.d / 2;
      for (const [lx, lz] of [[0, 0], [hx, 0], [-hx, 0], [0, hz], [0, -hz], [hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) {
        const [wx, wz] = at(lx, lz);
        try_(wx, wz, nr, lx === 0 && lz === 0 ? 0.15 : 0);
      }
    } else if (od.shape === 'rect' && ['wall_stone', 'wall_iron', 'wall_obsidian'].includes(b.type)) {
      // по центру стены (сверху), вровень с гранями, и вдоль стены — встык с соседней платформой на этой же стене
      const off = nd.d / 2 - od.d / 2;
      for (const lz of [0, off, -off]) { const [wx, wz] = at(0, lz); try_(wx, wz, br); }
      for (const lx of [od.w / 2 - nd.w / 2, -(od.w / 2 - nd.w / 2)]) if (Math.abs(lx) > 0.05) { const [wx, wz] = at(lx, 0); try_(wx, wz, br); }
      // настил без опор — встык к боковой грани стены («консоль», до 5 подряд)
      if (nd.legless) for (const lz of [od.d / 2 + nd.d / 2, -(od.d / 2 + nd.d / 2)]) { const [wx, wz] = at(0, lz); try_(wx, wz, br); }
    }
  }
  return best;
}
// Балка: примагничивание к другим балкам (вплотную и с шагом 4м под настилы), под существующие настилы и вперёд под следующий настил
export function snapPile(type, x, z, rot) {
  const nd = BUILDINGS[type];
  if (!nd || !nd.pile) return null;
  let best = null, bestD = 2.6;
  const try_ = (wx, wz, r, bias = 0) => { const d = Math.hypot(wx - x, wz - z) - bias; if (d < bestD) { bestD = d; best = { x: wx, z: wz, rot: r }; } };
  for (const b of G.buildings.values()) {
    if (Math.abs(b.x - x) > 12 || Math.abs(b.z - z) > 12) continue;
    const od = BUILDINGS[b.type]; if (!od) continue;
    const br = b.rot || 0, c = Math.cos(br), s = Math.sin(br);
    const k = Math.round((rot - br) / QUARTER), nr = br + k * QUARTER;
    const at = (lx, lz) => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
    if (od.pile) {
      // вплотную к соседней балке или по сетке 4×4 (под следующий настил)
      for (const [lx, lz] of [[od.w, 0], [-od.w, 0], [0, od.d], [0, -od.d]]) { const [wx, wz] = at(lx, lz); try_(wx, wz, nr, 0.2); }
      for (const [lx, lz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) { const [wx, wz] = at(lx, lz); try_(wx, wz, nr, 0.1); }
    } else if (od.deck) {
      // ровно под центр или край/угол лежащего настила, либо на 4 м вперёд под следующий
      const hx = od.w / 2 - nd.w / 2, hz = od.d / 2 - nd.d / 2;
      for (const [lx, lz] of [[0, 0], [hx, 0], [-hx, 0], [0, hz], [0, -hz], [hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) {
        const [wx, wz] = at(lx, lz);
        try_(wx, wz, nr, lx === 0 && lz === 0 ? 0.25 : 0.1);
      }
      for (const [lx, lz] of [[od.w, 0], [-od.w, 0], [0, od.d], [0, -od.d]]) { const [wx, wz] = at(lx, lz); try_(wx, wz, nr, 0.1); }
    } else if (WALLISH.has(b.type) && b.ey === undefined) {
      const gz = od.d / 2 + 2.0, tz = od.d / 2 + nd.d / 2;
      for (const [lx, lz] of [[0, gz], [0, -gz], [0, tz], [0, -tz]]) { const [wx, wz] = at(lx, lz); try_(wx, wz, nr, 0); }
    }
  }
  return best;
}
// ---- «Магнит» для ЛЮБЫХ построек (печи, фермы, склады, верстаки, башни, пушки…): край в край
// к соседним постройкам (с выравниванием по центру и по краям или скольжением вдоль грани),
// а на платформе — к её краям изнутри и к другим постройкам на ней. Поворот подстраивается под соседа (шаг 90°).
export const NO_SNAP = new Set(['path', 'bridge', 'mine_dig', 'mine_dig_2', 'mine_dig_3', 'sapling_plant', 'base']);
const QUARTER = Math.PI / 2;
// габариты новой постройки в системе соседа при повороте на k·90°
function boxInRef(b, k) {
  const [x0, x1, z0, z1] = b;
  switch (((k % 4) + 4) % 4) {
    case 0: return [x0, x1, z0, z1];
    case 1: return [z0, z1, -x1, -x0];
    case 2: return [-x1, -x0, -z1, -z0];
    default: return [-z1, -z0, x0, x1];
  }
}
export function snapAny(type, x, z, rot, deckId) {
  const nd = BUILDINGS[type];
  if (!nd || NO_SNAP.has(type) || nd.deck || nd.ladder || nd.pile || TIGHT.has(type)) return null;
  const NB = boxOf(type);
  const onDeck = deckId !== undefined && deckId !== null;
  const deckY = onDeck ? (G.buildings.get(deckId) || {}).y : undefined;
  let best = null, bestS = 1.6, sink = null;
  const collect = (b, inside, arr) => { sink = arr; consider(b, inside); sink = null; };
  const consider = (b, inside) => {
    const od = BUILDINGS[b.type]; if (!od) return;
    const br = b.rot || 0, c = Math.cos(br), s = Math.sin(br);
    const R = od.deck ? [-od.w / 2, od.w / 2, -od.d / 2, od.d / 2] : boxOf(b.type);
    const [X0, X1, Z0, Z1] = R;
    // поворот новой постройки: ближайший к текущему из br + k·90°
    const k = Math.round((rot - br) / QUARTER);
    const nr = br + k * QUARTER;
    const [a0, a1, c0, c1] = boxInRef(NB, k);
    const [px, pz] = rotWorldToLocal(x - b.x, z - b.z, br);
    const cand = [];
    const span = (lo, hi, v) => Math.max(lo, Math.min(hi, v));
    if (!inside) {
      // снаружи: грань к грани; вдоль грани — центр, края вровень или свободное скольжение за курсором
      const zs = [span(Z0 - c1 + 0.4, Z1 - c0 - 0.4, pz), (Z0 + Z1) / 2 - (c0 + c1) / 2, Z0 - c0, Z1 - c1];
      const xs = [span(X0 - a1 + 0.4, X1 - a0 - 0.4, px), (X0 + X1) / 2 - (a0 + a1) / 2, X0 - a0, X1 - a1];
      for (let i = 0; i < 4; i++) { cand.push([X1 - a0, zs[i], i]); cand.push([X0 - a1, zs[i], i]); cand.push([xs[i], Z1 - c0, i]); cand.push([xs[i], Z0 - c1, i]); }
    } else {
      // на платформе: края постройки вровень с краями платформы изнутри (углы, стороны) или центр
      const xs = [span(X0 - a0, X1 - a1, px), X0 - a0, X1 - a1, (X0 + X1) / 2 - (a0 + a1) / 2];
      const zs = [span(Z0 - c0, Z1 - c1, pz), Z0 - c0, Z1 - c1, (Z0 + Z1) / 2 - (c0 + c1) / 2];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i || j) cand.push([xs[i], zs[j], i && j ? 2 : 1]);
    }
    for (const [lx, lz, kind] of cand) {
      // выровненные варианты (центр/края) чуть приоритетнее скольжения
      const sc = Math.hypot(lx - px, lz - pz) - (kind ? 0.3 : 0);
      if (sink) { sink.push({ s: sc, x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c, rot: nr }); continue; }
      if (sc < bestS) { bestS = sc; best = { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c, rot: nr }; }
    }
  };
  // на платформе: вариант годится, только если постройка целиком лежит на настилах этой высоты
  let decks = null;
  if (onDeck) {
    decks = [];
    for (const b of G.buildings.values()) { const od = BUILDINGS[b.type]; if (od && od.deck && b.built && b.y !== undefined && Math.abs(b.y - deckY) < 0.4 && Math.abs(b.x - x) < 20 && Math.abs(b.z - z) < 20) decks.push(b); }
  }
  const covered = (px, pz, r) => {
    const sm = boxSamples(type, px, pz, r, 0.5);
    for (let i = 0; i < sm.length; i += 2) { let on = false; for (const d of decks) if (distToB(d, sm[i], sm[i + 1]) <= 0.03) { on = true; break; } if (!on) return false; }
    return true;
  };
  if (onDeck) {
    const cands = [];
    // собираем все варианты, затем берём ближайший из тех, что целиком на настиле
    for (const b of G.buildings.values()) {
      if (Math.abs(b.x - x) > 14 || Math.abs(b.z - z) > 14) continue;
      const od = BUILDINGS[b.type]; if (!od || NO_SNAP.has(b.type) || b.type === 'ladder' || od.mineFlag || od.pile) continue;
      if (od.deck) { if (b.y !== undefined && Math.abs(b.y - deckY) < 0.4) collect(b, true, cands); }
      else if (b.ey !== undefined && Math.abs(b.ey - deckY) < 0.4) collect(b, false, cands);
    }
    cands.sort((p, q) => p.s - q.s);
    for (const c of cands) { if (c.s > 1.6) break; if (covered(c.x, c.z, c.rot)) return c; }
    if (covered(x, z, rot)) return null;
    // свисает за край — сдвигаем внутрь к ближайшему месту, где постройка целиком на платформе (вплотную к краю)
    for (let R = 0.25; R <= 4.01; R += 0.25) {
      let bb = null, bd = 1e9;
      const n = Math.max(8, Math.round(R * 8));
      for (let i = 0; i < n; i++) { const a2 = i / n * Math.PI * 2, px = x + Math.cos(a2) * R, pz = z + Math.sin(a2) * R; if (covered(px, pz, rot)) { const dd = Math.hypot(px - x, pz - z); if (dd < bd) { bd = dd; bb = { x: px, z: pz, rot }; } } }
      if (bb) {
        // дотянуть до самого края: короткий бинпоиск по направлению к курсору
        let lo = 0, hi = 1; const dx = x - bb.x, dz = z - bb.z;
        for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; if (covered(bb.x + dx * m, bb.z + dz * m, rot)) lo = m; else hi = m; }
        return { x: bb.x + dx * lo, z: bb.z + dz * lo, rot };
      }
    }
    return null;
  }
  for (const b of G.buildings.values()) {
    if (Math.abs(b.x - x) > 14 || Math.abs(b.z - z) > 14) continue;
    const od = BUILDINGS[b.type]; if (!od || NO_SNAP.has(b.type) || b.type === 'ladder' || od.mineFlag || od.pile) continue;
    if (b.ey === undefined) consider(b, false);
  }
  return best;
}
// Лестница: к краю своей платформы, наружу; скользит вдоль края за курсором
export function snapLadder(x, z, deckId) {
  const onDeck = deckId !== undefined && deckId !== null;
  const deckY = onDeck ? (G.buildings.get(deckId) || {}).y : undefined;
  let best = null, bestD = 3.6;
  for (const b of G.buildings.values()) {
    const od = BUILDINGS[b.type];
    if (!od || !od.deck || b.owner !== G.uid || Math.abs(b.x - x) > 10 || Math.abs(b.z - z) > 10) continue;
    const br = b.rot || 0, c = Math.cos(br), s = Math.sin(br);
    const ax = [c, -s], az = [s, c];          // локальные оси X и Z в мире
    const bias = onDeck && b.y !== undefined && b.y > deckY + 0.4 ? 1.2 : 0;
    for (const [n, t, half] of [[az, ax, od.d / 2], [[-az[0], -az[1]], ax, od.d / 2], [ax, az, od.w / 2], [[-ax[0], -ax[1]], az, od.w / 2]]) {
      const ex = b.x + n[0] * (half + 0.8), ez = b.z + n[1] * (half + 0.8);
      const along = Math.max(-1.4, Math.min(1.4, (x - ex) * t[0] + (z - ez) * t[1]));
      const lx = ex + t[0] * along, lz = ez + t[1] * along;
      const d = Math.hypot(lx - x, lz - z) - bias;
      if (d < bestD) { bestD = d; best = { x: lx, z: lz, rot: Math.atan2(n[0], n[1]) }; }
    }
  }
  return best;
}

// Своя шахта: точка входа + направление, снаппинг 45°
export function mineDigParams(x, z, rot, type = 'mine_dig') {
  const a = Math.round(rot / (Math.PI / 4)) * (Math.PI / 4);
  const dx = Math.round(Math.sin(a) * 100000) / 100000, dz = Math.round(Math.cos(a) * 100000) / 100000;
  const c = G.world.canDigMine(x, z, dx, dz);
  const mx = x + dx * MINE_LEN / 2, mz = z + dz * MINE_LEN / 2;
  let err = c.ok ? null : c.why;
  const base = myBase();
  const def = BUILDINGS[type] || BUILDINGS.mine_dig;
  if (!err && !base) err = 'Сначала установите базу';
  if (!err && base.level < def.lvl) err = 'Требуется уровень базы ' + def.lvl;
  if (!err) err = checkPlacement(type, mx, mz, 0);
  return { err, mx, mz, a };
}

export function checkBase(x, z) {
  const W = G.world;
  if (x < 70 || z < 70 || x > WORLD_SIZE - 70 || z > WORLD_SIZE - 70) return 'Слишком близко к краю мира';
  for (const p of G.players.values()) {
    if (p.uid === G.uid || !p.base) continue;
    // те же правила, что на сервере: дистанция по зонам максимального уровня, касание запрещено
    const coreMax = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));
    const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST, coreMax * 2);
    if (Math.hypot(p.base.x - x, p.base.z - z) <= minBD) return 'Слишком близко к базе игрока ' + p.name + ' (нужно минимум ' + minBD + ' блоков между ядрами)';
  }
  const s = circleSamples(x, z, BASE_RADIUS + 1);
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < s.length; i += 2) {
    const h = W.height(s[i], s[i + 1]);
    if (h < 0.8 || !terrainOk(s[i], s[i + 1])) return 'Нельзя ставить базу в воде';
    if (W.slope(s[i], s[i + 1]) > 0.42) return 'Слишком крутой склон';
    mn = Math.min(mn, h); mx = Math.max(mx, h);
  }
  if (mx - mn > 3) return 'Слишком крутой склон';
  for (const r of G.ents.resNear(x, z, BASE_RADIUS + 14, tmp)) {
    if (r.k === K.MINE) { if (Math.hypot(r.x - x, r.z - z) < MINE_MOUND_R + BASE_RADIUS + 3) return 'Слишком близко к шахте'; continue; }
    if (!r._gone && (r.amt > 0 || r.k === K.SAPLING) && Math.hypot(r.x - x, r.z - z) < BASE_RADIUS + collR(r) + 0.5) return 'Место занято деревьями или камнями';
  }
  for (const b of G.buildings.values()) if (b.type !== 'path' && distToB(b, x, z) < BASE_RADIUS + 1) return 'Место занято';
  for (const b of W.bridges) if (W.bridgeY(b, x, z) !== null || Math.hypot((b.ax + b.bx) / 2 - x, (b.az + b.bz) / 2 - z) < b.len / 2 + 12) return 'Слишком близко к мосту';
  return null;
}

// ---- посадка постройки на рельеф: плоскость по методу наименьших квадратов под пятном постройки.
// Постройка наклоняется вместе со склоном (не более ~26°) и не утопает в нём.
const NO_TILT = new Set(['path', 'mine_dig', 'mine_dig_2', 'mine_dig_3', 'sapling_plant']);
const FLAT_AVG = new Set(['wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian']);   // стены не наклоняются: соседние секции стыкуются без щелей
const _yq = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _nv = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
const _hs = new Float32Array(25), _ls = new Float32Array(50);
export function fitToGround(obj, type, x, z, rot) {
  const W = G.world;
  const def = type === 'base' ? { shape: 'circle', r: BASE_RADIUS } : (BUILDINGS[type] || { shape: 'circle', r: 1.5 });
  _yq.setFromAxisAngle(_UP, rot || 0);
  if (NO_TILT.has(type) || def.needSupport || CARRIAGES[type]) {
    obj.position.set(x, W.height(x, z), z);
    obj.quaternion.copy(_yq);
    return;
  }
  if (FLAT_AVG.has(type)) {
    const c = Math.cos(rot || 0), s = Math.sin(rot || 0), hw = def.w / 2;
    let hs = 0, hmx = -1e9;
    for (let a = -2; a <= 2; a++) { const lx = hw * a / 2; const h = W.height(x + lx * c, z - lx * s); hs += h; if (h > hmx) hmx = h; }
    // на крутом склоне стена не «тонет» верхним краем в горе (низ прикрывает фундамент)
    obj.position.set(x, Math.max(hs / 5 - 0.05, hmx - 2.4), z);
    obj.quaternion.copy(_yq);
    return;
  }
  let hw, hd;
  const circ = def.shape !== 'rect';
  if (!circ) { hw = def.w / 2; hd = def.d / 2; } else { hw = hd = type === 'base' ? BASE_RADIUS + 0.3 : (def.r || 1.5) * 0.85; }
  const c = Math.cos(rot || 0), s = Math.sin(rot || 0);
  let sh = 0, sx = 0, sz = 0, sxx = 0, szz = 0, n = 0;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
    const lx = hw * a / 2, lz = hd * b / 2;
    if (circ && lx * lx + lz * lz > hw * hw * 1.02) continue;
    const h = W.height(x + lx * c + lz * s, z - lx * s + lz * c);
    _hs[n] = h; _ls[n * 2] = lx; _ls[n * 2 + 1] = lz;
    sh += h; sx += h * lx; sz += h * lz; sxx += lx * lx; szz += lz * lz; n++;
  }
  let B = sx / sxx, C = sz / szz;
  const A = sh / n;
  // наклон ограничен: база (большая площадка) почти не наклоняется — стоит на каменном цоколе,
  // остальные постройки — до ~14°. Остаток склона закрывает фундамент.
  const maxT = type === 'base' ? 0.07 : 0.25;
  const g = Math.hypot(B, C), gMax = Math.tan(maxT);
  if (g > gMax) { B *= gMax / g; C *= gMax / g; }
  // поднимаем плоскость так, чтобы рельеф нигде не протыкал низ постройки (ничего не «тонет» в склоне)
  let above = 0;
  for (let i = 0; i < n; i++) above = Math.max(above, _hs[i] - (A + B * _ls[i * 2] + C * _ls[i * 2 + 1]));
  _nv.set(-B, 1, -C).normalize();
  _tq.setFromUnitVectors(_UP, _nv);
  obj.quaternion.copy(_yq).multiply(_tq);
  obj.position.set(x, A + Math.min(above, 4) - 0.05, z);
}
