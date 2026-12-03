// Шаг 7 задачника: территории от построек и ядра, союзники, миграция, рост/разрушение.
// Тесты работают на уменьшенных радиусах TERR (мутируются и восстанавливаются), чтобы
// вся геометрия помещалась в гарантированно ровную площадку 52×52 м.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TERR } from '../public/shared/data.js';
import { Game } from '../server/game.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

const CX = 2;   // CELL

function findFlatArea(g, span = 26, exclude = null) {
  const n = g.nav.n;
  const spots = [];
  for (let j = 40; j < n - span - 40; j += 3) {
    for (let i = 40; i < n - span - 40; i += 3) {
      let ok = true;
      for (let dj = 0; dj < span && ok; dj++) for (let di = 0; di < span; di++) {
        const c = (j + dj) * n + (i + di);
        if (g.nav.terrain[c] !== 0) { ok = false; break; }
      }
      if (ok) spots.push({ i: i + 6, j: j + 6 });
    }
  }
  for (const s of spots) {
    const x = (s.i + 13) * CX, z = (s.j + 13) * CX;   // центр площадки
    if (exclude && Math.hypot(x - exclude.x, z - exclude.z) < exclude.r) continue;
    return s;
  }
  assert.fail('не найдена ровная площадка');
}

const cx = (i) => (i + 0.5) * CX, cz = (j) => (j + 0.5) * CX;

function clearResourcesNear(g, x, z, rr = 8) {
  for (const o of g.world.resources) {
    if (o.k === undefined) continue;
    if (!g.resAlive(o) || Math.hypot(o.x - x, o.z - z) >= rr) continue;
    g.unregisterResource(o); o.amt = 0; g.markRes(o);
  }
}

function makeBase(g, p, x, z, level = 1) {
  const b = g.makeBuilding(p.uid, 'base', x, z, 0);
  b.built = true; b.progress = 1; b.level = level;
  g.addBuilding(b, false);
  p.baseId = b.id; p.needsBase = false;
  clearResourcesNear(g, x, z, 12);
  return b;
}

function build(g, p, type, x, z, rot = 0) {
  clearResourcesNear(g, x, z, 8);
  return g.validPlacement(p, type, x, z, rot);   // null = можно
}

function putBuilding(g, p, type, x, z, rot = 0) {
  const b = g.makeBuilding(p.uid, type, x, z, rot);
  b.built = true; b.progress = 1;
  g.addBuilding(b, false);
  clearResourcesNear(g, x, z, 8);
  return b;
}

// уменьшенные радиусы: вся геометрия в поле 52×52
function smallTerr() {
  const saved = { R_BUILD: TERR.R_BUILD, R_BUILD_CORE: TERR.R_BUILD_CORE, R_CORE: TERR.R_CORE };
  TERR.R_BUILD = 12; TERR.R_BUILD_CORE = 30; TERR.R_CORE = 25;
  return saved;
}
function restoreTerr(saved) { TERR.R_BUILD = saved.R_BUILD; TERR.R_BUILD_CORE = saved.R_BUILD_CORE; TERR.R_CORE = saved.R_CORE; }

test('Т1: две базы вплотную — каждый строит у своих, чужое ядро и буфер запрещены', () => {
  const saved = smallTerr();
  try {
    const g = makeGame();
    const { i, j } = findFlatArea(g);
    const p1 = g.ensurePlayer('t1a', 'Endkey', '#ff0000');
    const p2 = g.ensurePlayer('t1b', 'Riz', '#00ff00');
    const b1 = makeBase(g, p1, cx(i) - 20, cz(j), 2);
    const b2 = makeBase(g, p2, cx(i) + 40, cz(j), 2);   // вплотную: 60 между базами
    assert.equal(Math.hypot(b2.x - b1.x, b2.z - b1.z), 60);
    // R_core капается 0.45*дистанцией до чужого ядра при близком размещении
    const foes1 = g.territoryZones(p1).foes;
    const core2 = foes1.find(f => f.coreR > 0);
    assert.equal(core2.coreR, Math.min(TERR.R_CORE, 0.45 * 60), 'coreR базы p2 для p1: ' + core2.coreR);
    // каждый строит у своей базы — взаимной блокировки нет
    const rA = build(g, p1, 'workbench', b1.x + 10, b1.z);
    assert.equal(rA, null, 'p1 у своей базы: ' + rA);
    const rB = build(g, p2, 'workbench', b2.x - 10, b2.z);
    assert.equal(rB, null, 'p2 у своей базы: ' + rB);
    // чужая защищённая зона ядра: 25; точка в 20 от базы p2 — отказ
    const e1 = build(g, p1, 'workbench', b2.x - 20, b2.z);
    assert.ok(typeof e1 === 'string' && e1.includes('защищённой зоне'), 'p1 в зоне ядра p2: ' + e1);
    // буфер R_ban=30 от вражеской постройки: мастерская p2 ставится в 15 от базы1 (миграционно)
    putBuilding(g, p2, 'workbench', b1.x + 15, b1.z);
    const e3 = build(g, p1, 'workbench', b1.x + 18, b1.z);   // в 3 от чужой мастерской, вне core p2
    assert.ok(typeof e3 === 'string' && e3.includes('Слишком близко к вражеской постройке'), 'буфер 30 от постройки p2: ' + e3);
  } finally { restoreTerr(saved); }
});

test('Т2: три базы рядом + союзники — союзная территория общая, враг отрезан', () => {
  const saved = smallTerr();
  try {
    const g = makeGame();
    const { i, j } = findFlatArea(g);
    const p1 = g.ensurePlayer('t2a', 'A1', '#ff0000');
    const p2 = g.ensurePlayer('t2b', 'A2', '#ffaa00');
    const p3 = g.ensurePlayer('t2c', 'Enemy', '#0000ff');
    const b1 = makeBase(g, p1, cx(i) - 20, cz(j), 2);
    const b2 = makeBase(g, p2, cx(i) + 40, cz(j), 2);
    const b3 = makeBase(g, p3, cx(i) + 500, cz(j) + 500, 2);
    g.allyGroups.set(901, { id: 901, name: 'test', leader: p1.uid, members: [p1.uid, p2.uid], chat: [] });
    // постройка p2 вне зоны её базы (ядро 30): гипотенуза 24.7 > 30? нет — берём дальний угол поля
    const wb2 = putBuilding(g, p2, 'workbench', cx(i) + 20, cz(j) + 12);
    const d2 = Math.hypot(wb2.x - b2.x, wb2.z - b2.z);
    // союзник p1 строит у постройки p2 (влияние R_BUILD=12), вне зоны своего ядра (34.2 > 30)
    const ok1 = build(g, p1, 'workbench', wb2.x - 8, wb2.z + 2);
    assert.equal(ok1, null, 'p1 строит у постройки союзника (своё ядро в ' + Math.hypot(cx(i) + 12 - b1.x, cz(j) + 14 - b1.z).toFixed(1) + ' м): ' + ok1);
    // враг p3 у тех же построек — буфер/ядро
    const e1 = build(g, p3, 'workbench', wb2.x - 8, wb2.z + 2);
    assert.ok(typeof e1 === 'string' && (e1.includes('Слишком близко к вражеской постройке') || e1.includes('защищённой зоне')), 'p3 у построек союзников: ' + e1);
    // p3 на нейтральной земле (вторая площадка) — вне своей территории
    const far = findFlatArea(g, 26, { x: b1.x, z: b1.z, r: 220 });
    // исключить и p2/p3: рядом с найденной точкой не должно быть никого
    if (Math.hypot(cx(far.i + 13) - b2.x, cz(far.j + 13) - b2.z) < 120 || Math.hypot(cx(far.i + 13) - b3.x, cz(far.j + 13) - b3.z) < 120) {
      const alt = findFlatArea(g, 26, { x: b2.x, z: b2.z, r: 220 });
      far.i = alt.i; far.j = alt.j;
    }
    const fx = cx(far.i + 13), fz = cz(far.j + 13);
    assert.ok(Math.hypot(fx - b1.x, fz - b1.z) > 80 && Math.hypot(fx - b3.x, fz - b3.z) > 80, 'нейтральная точка далеко от всех баз');
    const e2 = build(g, p3, 'workbench', fx, fz);
    assert.ok(typeof e2 === 'string' && e2.includes('Вне вашей территории'), 'p3 в чистом поле: ' + e2);
    // у p1 та же нейтральная точка тоже вне территории (союзники не дают зон на чужом конце карты — там нет построек)
    const e3 = build(g, p1, 'workbench', fx, fz);
    assert.ok(typeof e3 === 'string' && e3.includes('Вне вашей территории'), 'и у p1 в чистом поле отказ: ' + e3);
  } finally { restoreTerr(saved); }
});

test('Т3: миграция — существующие постройки никуда не исчезают и не ревалидируются', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p1 = g.ensurePlayer('t3a', 'Old', '#ff0000');
  makeBase(g, p1, cx(i), cz(j), 1);
  // постройки, «оставшиеся от старых правил»: далеко от базы, вне любых новых зон
  const far = [];
  for (const [dx, dz] of [[400, 0], [-380, 120], [0, -420]]) {
    far.push(putBuilding(g, p1, 'wall_stone', cx(i) + dx, cz(j) + dz));
  }
  const before = g.buildings.size;
  for (let k = 0; k < 5; k++) g.tick();
  assert.equal(g.buildings.size, before, 'ничего не удалено миграцией');
  for (const w of far) assert.equal(g.buildings.has(w.id) && w.built, true, 'постройка на месте: id=' + w.id);
  // новая логика не пере-одобряет старые постройки: их площадь по-прежнему резервирована
  for (const w of far) assert.equal(g.nav.passable(w.x, w.z), false, 'резерв площади сохранён');
});

test('Т4: разрушение постройки и рост уровня ядра — территория корректно меняется', () => {
  const saved = smallTerr();
  try {
    const g = makeGame();
    const { i, j } = findFlatArea(g);
    const p1 = g.ensurePlayer('t4a', 'Grow', '#ff0000');
    const base = makeBase(g, p1, cx(i) - 20, cz(j), 1);   // ядро: зона 30
    // мастерская в зоне ядра (23 < 30), ставится легально
    const rw = build(g, p1, 'workbench', base.x + 23, base.z);
    assert.equal(rw, null, 'мастерская у ядра: ' + rw);
    const wb = putBuilding(g, p1, 'workbench', base.x + 23, base.z);
    // точка за границей ядра (углы 31.8..36.2 > 30), но в зоне мастерской (8.8 < 12)
    const wx = base.x + 34, wz = base.z;
    const r1 = build(g, p1, 'workbench', wx, wz);
    assert.equal(r1, null, 'влияние мастерской даёт стройку за границей ядра: ' + r1);
    // снос мастерской — территория сжимается, та же точка запрещена
    g.removeBuilding(wb, 'test');
    const e1 = build(g, p1, 'workbench', wx, wz);
    assert.ok(typeof e1 === 'string' && e1.includes('Вне вашей территории'), 'после сноса зоны нет: ' + e1);
    // рост уровня ядра: 1 ур. — зона 30, 2 ур. — 55; точка в 45 открывается с ростом
    base.level = 2;
    const r2 = build(g, p1, 'workbench', wx, wz);
    assert.equal(r2, null, 'зона ядра выросла до 55 и точка открылась: ' + r2);
  } finally { restoreTerr(saved); }
});

test('Т5: у игрока с постройками и свободной землёй нет «нельзя строить нигде»', () => {
  const saved = smallTerr();
  try {
    const g = makeGame();
    const { i, j } = findFlatArea(g);
    const p1 = g.ensurePlayer('t5a', 'Solo', '#ff0000');
    const base = makeBase(g, p1, cx(i), cz(j), 1);
    putBuilding(g, p1, 'workbench', base.x + 12, base.z + 6);
    let allowed = 0, checked = 0;
    for (let a = 0; a < 16; a++) {
      const ang = a / 16 * Math.PI * 2;
      for (const R of [15, 22, 25]) {   // R=8 не даёт: точки пересекаются с самой базой (r=6)
        const x = base.x + Math.cos(ang) * R, z = base.z + Math.sin(ang) * R;
        checked++;
        if (build(g, p1, 'workbench', x, z) === null) allowed++;
      }
    }
    assert.ok(allowed >= 20, 'свободных мест для стройки достаточно: ' + allowed + '/' + checked);
  } finally { restoreTerr(saved); }
});
