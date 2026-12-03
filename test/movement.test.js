// Проблемы 1–3 из ТЗ: юниты не проходят сквозь стены (радиус-чувствительные пути
// и безопасный выход из застревания), стройка резервирует площадь с запрета установки,
// недостижимые цели не зацикливают перепланирования.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PathCore, CELL, sharedArray } from '../server/pathcore.js';
import { WORLD_SIZE } from '../public/shared/data.js';
import { Game } from '../server/game.js';

function makeGrid(n = 32) {
  return new PathCore({
    n,
    terrain: sharedArray(Uint8Array, n * n),
    occ: sharedArray(Uint16Array, n * n),
    road: sharedArray(Uint8Array, n * n),
    bmask: sharedArray(Uint8Array, n * n),
    ver: sharedArray(Int32Array, 1),
    hgt: sharedArray(Float32Array, n * n)
  });
}

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

// ровная площадка: все клетки terrain 0 и проходимы (ресурсы движению не мешают)
function findFlatArea(g, span = 26) {
  const n = g.nav.n;
  for (let j = 40; j < n - span - 40; j += 3) {
    for (let i = 40; i < n - span - 40; i += 3) {
      let ok = true;
      for (let dj = 0; dj < span && ok; dj++) for (let di = 0; di < span; di++) {
        const c = (j + dj) * n + (i + di);
        if (g.nav.terrain[c] !== 0) { ok = false; break; }
      }
      if (ok) return { i: i + 6, j: j + 6 };   // отступ от края площадки
    }
  }
  assert.fail('не найдена ровная площадка');
}

// убрать ресурсы возле точки (как clearResUnderBuilding): проверка размещения «Мешают деревья или камни»
function clearResourcesNear(g, x, z, rr = 8) {
  for (const o of g.world.resources) {
    if (o.k === undefined) continue;
    if (!g.resAlive(o) || Math.hypot(o.x - x, o.z - z) >= rr) continue;
    g.unregisterResource(o); o.amt = 0; g.markRes(o);
  }
}

const cx = (i) => (i + 0.5) * CELL;
const cz = (j) => (j + 0.5) * CELL;

test('lineClear учитывает радиус: сегмент в полуметре от стены проходит с 0.45 и блокируется с 0.6', () => {
  const g = makeGrid(32);
  for (let i = 0; i <= 20; i++) g.occ[10 * 32 + i] = 1;   // стена — ряд j=10
  // линия по z=22.5 (ряд 11, свободный): ближайшая проба при pad 0.45 — z=22.05 (ряд 11) — свободно
  assert.equal(g.lineClear(0, 22.5, 40, 22.5), true, 'дефолтный допуск 0.45');
  // при pad 0.6 проба z=21.9 попадает в занятый ряд 10 — сегмент должен быть запрещён
  assert.equal(g.lineClear(0, 22.5, 40, 22.5, 0.6), false, 'радиус 0.6 требует обхода');
});

test('застрявший внахлёст со стеной юнит выходит наружу и не протискивается сквозь неё', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uM1', 'StuckTester', '#ff0000');
  const wx = cx(i + 10), wz = cz(j);
  const wall = g.makeBuilding(p.uid, 'wall_stone', wx, wz, Math.PI / 2);   // вертикальная: вдоль z
  wall.built = true; wall.progress = 1;
  g.addBuilding(wall, false);
  const u = g.spawnUnit(p, 'normal', cx(i + 4), cz(j));
  const r = g.unitCollR(u);
  u.x = wx - 0.4;   // внахлёст с западной гранью стены (как после давки)
  assert.equal(g.collides(u.x, u.z, r, u), true, 'precondition: юнит пересекается со стеной');
  const tx = cx(i - 8), tz = cz(j);
  g.setTask(u, { type: 'move', tx, tz });
  g.moveTo(u, tx, tz, 0, false);
  let repaths = 0; const origRepath = g.repath.bind(g); g.repath = (e) => { repaths++; return origRepath(e); };
  for (let k = 0; k < 240; k++) { g.time += 0.1; g.updateUnit(u, 0.1); g.processPaths(); }
  assert.equal(g.collides(u.x, u.z, r, u), false, 'юнит вышел из пересечения со стеной');
  assert.ok(u.x < wx - 2, 'юнит остался по западную сторону (не протиснулся сквозь): x=' + u.x.toFixed(1));
  assert.equal(u.task.type, 'idle', 'дошёл до западной цели');
  assert.ok(repaths < 40, 'перепланирования ограничены: ' + repaths);
});

test('стройка: размещение запрещено, пока на месте юниты; площадь резервируется до достройки', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uM2', 'BuilderRefuse', '#ff0000');
  const base = g.makeBuilding(p.uid, 'base', cx(i), cz(j + 18), 0);
  base.built = true; base.progress = 1; base.level = 2;   // wall_stone требует lvl 2
  g.addBuilding(base, false);
  p.baseId = base.id;   // зона строительства от базы
  const wx = cx(i + 4), wz = cz(j + 4);
  clearResourcesNear(g, wx, wz);
  const u = g.spawnUnit(p, 'normal', wx, wz);
  const err = g.validPlacement(p, 'wall_stone', wx, wz, 0);
  assert.ok(typeof err === 'string' && err.includes('стоят юниты'), 'отказ при юните на месте: ' + err);
  // юнит ушёл — размещение согласовано
  u.x = wx + 8; u.z = wz + 8;
  assert.equal(g.validPlacement(p, 'wall_stone', wx, wz, 0), null, 'после ухода юнита место свободно');
  // резерв: до достройки клетка непроходима, но постройка ещё не боевая цель
  const b = g.makeBuilding(p.uid, 'wall_stone', wx, wz, 0);
  g.addBuilding(b, false);
  assert.equal(b.built, false);
  assert.equal(g.nav.passable(wx, wz), false, 'площадь стройки зарезервирована');
  assert.equal(g.blocks(b), false, 'недострой не является боевой целью');
  // после достройки резерв сохраняется
  b.built = true; b.progress = 1;
  g.refreshBuildingNav(b);
  assert.equal(g.nav.passable(wx, wz), false, 'и после достройки стена непроходима');
  // проходимые постройки не резервируются
  const sp = g.makeBuilding(p.uid, 'spikes', wx + 8, wz, 0);
  g.addBuilding(sp, false);
  assert.equal(g.nav.passable(wx + 8, wz), true, 'шипы (passable) не занимают навсетку');
});

test('ворота: закрытые непроходимы, открытые проходимы (резерв корректно снимается)', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uM3', 'GateTester', '#ff0000');
  const base = g.makeBuilding(p.uid, 'base', cx(i), cz(j + 18), 0);
  g.addBuilding(base, false);
  const gx = cx(i + 4), gz = cz(j + 4);
  clearResourcesNear(g, gx, gz);   // деревья занимают клетки навсетки и дают флейк
  g.spawnUnit(p, 'normal', gx + 6, gz + 6);   // рядом, но не на месте
  const b = g.makeBuilding(p.uid, 'gate', gx, gz, 0);
  b.built = true; b.progress = 1;
  g.addBuilding(b, false);
  assert.equal(g.nav.passable(gx, gz), false, 'закрытые ворота непроходимы');
  const r = g.cmdGate(p, { id: b.id });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(g.nav.passable(gx, gz), true, 'открытые ворота проходимы');
});

test('приказ в закрытый карман завершается отказом, а не вечным движением', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const n = g.nav.n;
  const p = g.ensurePlayer('uM4', 'PocketTester', '#ff0000');
  const u = g.spawnUnit(p, 'normal', cx(i), cz(j));
  // замкнутое кольцо занятых клеток вокруг юнита (радиус 3)
  for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) === 3) g.nav.occ[(j + dj) * n + (i + di)] = 1;
  }
  g.nav.bump();
  g.prepare(u);
  g.setTask(u, { type: 'move', tx: cx(i + 40), tz: cz(j + 40) });
  g.moveTo(u, cx(i + 40), cz(j + 40));
  for (let k = 0; k < 120; k++) { g.time += 0.1; g.updateUnit(u, 0.1); g.processPaths(); }
  assert.equal(u.task.type, 'idle', 'приказ завершился (юнит дошёл до ближайшей точки и остановился)');
  assert.ok(dist(u.x, u.z, cx(i + 40), cz(j + 40)) > 20, 'юнит не телепортировался к цели');
});

test('автоатака: враг за стеной — юнит ломает блокирующую стену, не проходя сквозь неё', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p1 = g.ensurePlayer('uM5', 'Attacker', '#ff0000');
  const p2 = g.ensurePlayer('uM6', 'Defender', '#00ff00');
  const wx = cx(i + 10), wz = cz(j);
  const walls = [];
  for (let z = 34; z <= WORLD_SIZE - 34; z += 3.2) {   // стена через всю карту — обойти невозможно
    const w = g.makeBuilding(p2.uid, 'wall_stone', wx, z, Math.PI / 2);
    w.built = true; w.progress = 1; w.hp = w.maxHp;
    g.addBuilding(w, false);
    walls.push(w);   // все сегменты: юнит может переключиться на соседний
  }
  const wallIds = new Set(walls.map(w => w.id));
  const attacker = g.spawnUnit(p1, 'normal', cx(i + 4), cz(j));
  const victim = g.spawnUnit(p2, 'normal', cx(i + 16), cz(j));
  attacker.shieldUntil = 0; victim.shieldUntil = 0;
  const r = g.cmdAttack(p1, { units: [attacker.id], targets: [{ t: 'u', id: victim.id }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  for (let k = 0; k < 120; k++) { g.time += 0.1; g.updateUnit(attacker, 0.1); g.processPaths(); }
  assert.ok(attacker.x < wx, 'атакующий не прошёл сквозь стену: x=' + attacker.x.toFixed(1) + ' < ' + wx.toFixed(1));
  const t = attacker.task;
  assert.ok(t.type === 'attack' && t.cur && t.cur.t === 'b' && wallIds.has(t.cur.id),
    'атакующий переключился на блокирующую вражескую стену: ' + JSON.stringify(t.cur || t.type));
  const bw = walls.find(w => w.id === t.cur.id);
  assert.ok(bw.hp < bw.maxHp, 'стена получает урон: hp=' + bw.hp + '/' + bw.maxHp);
  assert.equal(victim.hp, victim.maxHp, 'жертва за стеной не получила урона');
});

function dist(x1, z1, x2, z2) { return Math.hypot(x2 - x1, z2 - z1); }

// ---- Сценарий 1 из ТЗ: враг за стеной, ГРУППА из 20 юнитов с автоатакой ----
test('ТЗ-1: 20 юнитов против врага за стеной — ни один не проходит сквозь', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p1 = g.ensurePlayer('uG1', 'Swarm', '#ff0000');
  const p2 = g.ensurePlayer('uG2', 'Holed', '#00ff00');
  const wx = cx(i + 10), wz = cz(j);
  const walls = [];
  for (let z = 34; z <= WORLD_SIZE - 34; z += 3.2) {
    const w = g.makeBuilding(p2.uid, 'wall_stone', wx, z, Math.PI / 2);
    w.built = true; w.progress = 1; w.hp = w.maxHp;
    g.addBuilding(w, false);
    walls.push(w);   // все сегменты: урон может уйти в соседний
  }
  const attackers = [];
  for (let k = 0; k < 20; k++) {
    const u = g.spawnUnit(p1, 'normal', cx(i + 4) + (k % 5) * 1.5, cz(j) + Math.floor(k / 5) * 1.5);
    u.shieldUntil = 0;
    attackers.push(u);
  }
  const victim = g.spawnUnit(p2, 'normal', cx(i + 16), cz(j));
  victim.shieldUntil = 0;
  const r = g.cmdAttack(p1, { units: attackers.map(u => u.id), targets: [{ t: 'u', id: victim.id }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  for (let k = 0; k < 160; k++) { g.time += 0.1; g.processPaths(); for (const u of attackers) if (g.units.has(u.id)) g.updateUnit(u, 0.1); }
  for (const u of attackers) {
    assert.ok(u.x < wx, 'юнит ' + u.id + ' не прошёл сквозь стену: x=' + u.x.toFixed(1));
  }
  const damaged = walls.some(w => w.hp < w.maxHp);
  assert.ok(damaged, 'стены колонны получают урон (сегменты: ' + walls.filter(w => w.hp < w.maxHp).length + '/' + walls.length + ' повреждено)');
  assert.equal(victim.hp, victim.maxHp, 'жертва за стеной не получает урона');
});

// ---- Сценарий 2 из ТЗ: стройка вплотную к постройкам — после завершения никто не застрял ----
test('ТЗ-2: достройка вплотную — все юниты на свободных клетках и могут уйти', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uG3', 'TightBuild', '#ff0000');
  const base = g.makeBuilding(p.uid, 'base', cx(i), cz(j + 18), 0);
  base.built = true; base.progress = 1; base.level = 2;
  g.addBuilding(base, false);
  p.baseId = base.id;
  // плотный ряд стен встык; юниты стоят между стенами и на будущих местах
  const spots = [];
  for (let k = 0; k < 4; k++) {
    const wx = cx(i + 4) + k * 4, wz = cz(j + 4);
    clearResourcesNear(g, wx, wz);
    spots.push([wx, wz]);
  }
  const units = spots.map(([wx, wz], k) => g.spawnUnit(p, 'normal', wx + (k % 2 ? 2.2 : -2.2), wz + (k < 2 ? -2.2 : 2.2)));
  const walls = spots.map(([wx, wz]) => {
    const w = g.makeBuilding(p.uid, 'wall_stone', wx, wz, 0);
    g.addBuilding(w, false);   // резерв площади + выталкивание на месте размещения
    return w;
  });
  for (const w of walls) { w.built = true; w.progress = 1; g.refreshBuildingNav(w); }
  for (const u of units) {
    assert.equal(g.collides(u.x, u.z, g.unitCollR(u), u), false, 'юнит не внутрь постройки: ' + u.x.toFixed(1) + ',' + u.z.toFixed(1));
  }
  // каждый может уйти на дальнюю точку (никто не застрял в щели)
  for (const u of units) {
    g.setTask(u, { type: 'move', tx: cx(i + 16), tz: cz(j + 14) });
    g.moveTo(u, cx(i + 16), cz(j + 14), 0, false);
    for (let k = 0; k < 220 && u.task.type !== 'idle'; k++) { g.time += 0.1; g.updateUnit(u, 0.1); g.processPaths(); }
    assert.equal(u.task.type, 'idle', 'юнит вышел из плотной застройки');
    assert.equal(g.collides(u.x, u.z, g.unitCollR(u), u), false, 'и не остался в пересечении');
  }
});

// ---- Сценарий 3 из ТЗ: помещённый в щель/внутрь постройки выводится наружу за короткое время ----
test('ТЗ-3: юнит в узкой щели между стенами выходит наружу', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uG4', 'CrackOut', '#ff0000');
  const gx = cx(i + 6), gz = cz(j);
  clearResourcesNear(g, gx, gz, 26);   // чистим весь коридор от деревьев/камней
  // коридор шириной 2.4 м: два ряда стен по обе стороны, выход на восток
  for (let k = -6; k <= 6; k++) {
    for (const dz of [-2, 2]) {
      const w = g.makeBuilding(p.uid, 'wall_stone', gx + k * 3.2, gz + dz, 0);
      w.built = true; w.progress = 1;
      g.addBuilding(w, false);
    }
  }
  const u = g.spawnUnit(p, 'normal', gx - 14, gz);
  const t0 = g.time;
  g.setTask(u, { type: 'move', tx: gx + 14, tz: gz });
  g.moveTo(u, gx + 14, gz, 0, false);
  let escaped = false;
  for (let k = 0; k < 220 && !escaped; k++) { g.time += 0.1; g.updateUnit(u, 0.1); g.processPaths(); escaped = u.task.type === 'idle' && u.x > gx + 10; }
  assert.ok(escaped, 'юнит прошёл щель и вышел наружу за ' + ((g.time - t0).toFixed(1)) + ' с: x=' + u.x.toFixed(1));
  assert.equal(g.collides(u.x, u.z, g.unitCollR(u), u), false);
});

test('ТЗ-3b: юнит, помещённый внутрь постройки, быстро оказывается в свободной клетке', () => {
  const g = makeGame();
  const { i, j } = findFlatArea(g);
  const p = g.ensurePlayer('uG5', 'InsideWall', '#ff0000');
  const wx = cx(i + 6), wz = cz(j);
  clearResourcesNear(g, wx, wz);
  const w = g.makeBuilding(p.uid, 'wall_stone', wx, wz, 0);
  w.built = true; w.progress = 1;
  g.addBuilding(w, false);
  const u = g.spawnUnit(p, 'normal', cx(i - 4), cz(j));
  u.x = wx; u.z = wz;   // искусственно внутрь постройки
  assert.equal(g.collides(u.x, u.z, g.unitCollR(u), u), true, 'precondition: юнит в пересечении');
  g.setTask(u, { type: 'move', tx: cx(i - 8), tz: cz(j) });
  g.moveTo(u, cx(i - 8), cz(j), 0, false);
  let free = false;
  for (let k = 0; k < 60 && !free; k++) { g.time += 0.1; g.updateUnit(u, 0.1); g.processPaths(); free = !g.collides(u.x, u.z, g.unitCollR(u), u); }
  assert.ok(free, 'юнит вышел из пересечения за ≤6 с симуляции');
  assert.equal(u.task.type === 'idle' || u.x <= wx, true, 'и не протиснулся сквозь стену дальше');
});
