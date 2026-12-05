// Правило реки (жёсткое требование): в воде допустимы ТОЛЬКО мост и балки,
// а всё остальное — только стоя на них (настил/платформа на балках).
// База и постройки в воде запрещены. Мост строится отдельной командой (world.bridges),
// здесь проверяется балочная ветка validPlacement.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.PATH_WORKER = '0';
const { Game } = await import('../server/game.js');

function clearResourcesNear(g, x, z, rr = 8) {
  for (const o of g.world.resources) {
    if (o.k === undefined) continue;
    if (!g.resAlive(o) || Math.hypot(o.x - x, o.z - z) >= rr) continue;
    g.unregisterResource(o); o.amt = 0; g.markRes(o);
  }
}

test('Правило реки: база/постройки в воде запрещены; балки — только в воду; постройка на воде — только на платформе над балками', async () => {
  const g = new Game({ to: () => ({ emit() {} }) }, null, null);
  const nav = g.nav, W = g.world, N = nav.n;
  // 1) ищем глубокую воду вдали от краёв (центр реки: 5×5 клеток — вся вода)
  let water = null;
  outer:
  for (let j = 80; j < N - 80; j += 3) for (let i = 80; i < N - 80; i += 3) {
    const c = j * N + i;
    if (nav.terrain[c] !== 1 || W.height((i + 0.5) * 2, (j + 0.5) * 2) >= -0.6) continue;
    let ok = true;
    for (let dj = -2; dj <= 2 && ok; dj++) for (let di = -2; di <= 2; di++) if (nav.terrain[(j + dj) * N + (i + di)] !== 1) { ok = false; break; }
    if (ok) { water = { x: (i + 0.5) * 2, z: (j + 0.5) * 2 }; break outer; }
  }
  assert.ok(water, 'на карте не нашлась река (5×5 клеток глубокой воды) — сид без реки?');
  // 2) сухая точка в 40–150 м (зона базы 4 ур. — 195 м с запасом покрывает точку воды).
  // Сначала ровная плита 13×13 (эстетика), фолбэк — любая суша в центре (тест логики:
  // постройки ставятся напрямую, валидация размещения не задействована).
  let dry = null;
  for (let r = 40; r <= 150 && !dry; r += 6) for (let a = 0; a < 24 && !dry; a++) {
    const cx = water.x + Math.cos(a / 24 * 6.2832) * r, cz = water.z + Math.sin(a / 24 * 6.2832) * r;
    if (g.monBlockErr(cx, cz, 7) !== null) continue;
    const c0 = nav.cellOf(cx, cz);
    if (c0 < 0 || nav.terrain[c0] !== 0) continue;
    dry = { x: cx, z: cz };
    let ok = true, hmin = 1e9, hmax = -1e9;
    for (let dj = -6; dj <= 6 && ok; dj += 3) for (let di = -6; di <= 6; di += 3) {
      const c = nav.cellOf(cx + di * 3, cz + dj * 3);
      if (c < 0 || nav.terrain[c] !== 0) { ok = false; break; }
      const h = W.height(cx + di * 3, cz + dj * 3);
      hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
    }
    if (ok && hmax - hmin <= 3 && hmin >= 0.6) break;   // плита годится — выходим
    dry = { x: cx, z: cz };   // центр суши — достаточно
  }
  assert.ok(dry, 'не нашлась сухая точка в 40–150 м от реки');
  clearResourcesNear(g, dry.x, dry.z, 14);
  const p = { uid: 'u1', name: 'RW', color: '#c96a3a', inventory: {}, binv: {}, stats: {}, ach: {}, wins: [], squads: [], unitOrder: [], shards: 0 };
  g.players.set(p.uid, p);
  const base = g.makeBuilding(p.uid, 'base', dry.x, dry.z, 0);
  base.built = true; base.progress = 1; base.level = 4;
  g.addBuilding(base);
  p.baseId = base.id; p.needsBase = false;
  // 3) база в реке — запрещена
  assert.equal(g.validBaseSpot(p, water.x, water.z), 'Нельзя ставить базу в воде', 'база в реке должна быть запрещена');
  // 4) постройки в реке — запрещены
  assert.match(String(g.validPlacement(p, 'workbench', water.x, water.z, 0)), /воде/, 'верстак в реке должен быть запрещён');
  assert.match(String(g.validPlacement(p, 'furnace_basic', water.x, water.z, 0)), /воде/, 'печь в реке должна быть запрещена');
  // 5) балка: в воду — можно, на сушу — нельзя
  const iP = {};
  assert.equal(g.validPlacement(p, 'pile', water.x, water.z, 0, iP), null, 'балка в реке должна ставиться');
  let dryErr = '?';
  for (let r = 8; r < 120 && dryErr === '?'; r += 4) for (let a = 0; a < 12 && dryErr === '?'; a++) {
    const x = water.x + Math.cos(a / 12 * 6.2832) * r, z = water.z + Math.sin(a / 12 * 6.2832) * r;
    const c = nav.cellOf(x, z);
    if (c >= 0 && nav.terrain[c] === 0) dryErr = g.validPlacement(p, 'pile', x, z, 0);
  }
  assert.match(String(dryErr), /только в воду/, 'балка на суше должна быть запрещена');
  // 6) законный путь: балка в воде → платформа на балках → постройка на платформе
  const beam = g.makeBuilding(p.uid, 'pile', water.x, water.z, 0);
  beam.built = true; beam.progress = 1; beam.y = iP.y !== undefined ? iP.y : 0;
  g.addBuilding(beam);
  const sInfo = {};
  assert.equal(g.validPlacement(p, 'platform_stone', water.x + 1, water.z, 0, sInfo), null, 'платформа на балках должна ставиться');
  const slab = g.makeBuilding(p.uid, 'platform_stone', water.x + 1, water.z, 0);
  slab.built = true; slab.progress = 1; slab.y = sInfo.y;
  g.addBuilding(slab);
  const fInfo = {};
  assert.equal(g.validPlacement(p, 'furnace_basic', water.x + 1, water.z, 0, fInfo), null, 'печь на платформе над рекой должна ставиться');
  assert.equal(fInfo.ey, slab.y, 'печь на платформе должна встать на уровень платформы');
});
