// Сценарий 6 из ТЗ: 400 юнитов в движении — время тика сервера не растёт.
// Тик в процессе (PATH_WORKER=0), периодические новые приказы как в живой игре.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL } from '../server/pathcore.js';
import { WORLD_SIZE } from '../public/shared/data.js';
import { Game } from '../server/game.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

test('ТЗ-6: 400 юнитов в движении — тик не деградирует', () => {
  const g = makeGame();
  const p = g.ensurePlayer('uP', 'Stress', '#ff0000');
  // 400 юнитов в проходимых точках карты (равномерно, без привязки к одной площадке)
  const units = [];
  let guard = 0;
  while (units.length < 400 && guard < 60000) {
    guard++;
    const x = 120 + Math.random() * (WORLD_SIZE - 240);
    const z = 120 + Math.random() * (WORLD_SIZE - 240);
    const c = g.nav.cellOf(x, z);
    if (c < 0 || !g.nav.passIdx(c) && !g.nav.standIdx(c)) continue;
    if (g.nav.terrain[c] !== 0 || g.nav.occ[c] !== 0) continue;
    const u = g.spawnUnit(p, 'normal', x, z);
    u.shieldUntil = 0;
    units.push(u);
  }
  assert.equal(units.length, 400, 'набрали 400 юнитов (было ' + units.length + ')');
  const farTarget = (u) => {
    for (let k = 0; k < 200; k++) {
      const a = Math.random() * Math.PI * 2, R = 300 + Math.random() * 800;
      const x = Math.max(60, Math.min(WORLD_SIZE - 60, u.x + Math.sin(a) * R));
      const z = Math.max(60, Math.min(WORLD_SIZE - 60, u.z + Math.cos(a) * R));
      const c = g.nav.cellOf(x, z);
      if (c >= 0 && g.nav.terrain[c] === 0 && g.nav.occ[c] === 0) return [x, z];
    }
    return [u.x + 40, u.z];
  };
  const order = (u) => {
    const [tx, tz] = farTarget(u);
    g.setTask(u, { type: 'move', tx, tz });
    g.moveTo(u, tx, tz, 0, false);
  };
  for (const u of units) order(u);
  const times = [];
  for (let t = 0; t < 130; t++) {
    const t0 = process.hrtime.bigint();
    g.tick();
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    // живой трафик: каждые 8 тиков ~8% юнитов меняют цель
    if (t % 8 === 0) for (const u of units) if (Math.random() < 0.08 && g.units.has(u.id)) order(u);
  }
  const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const warm = avg(times.slice(10, 50));      // после разогрева путей
  const late = avg(times.slice(90, 130));     // под концу
  console.log('perf: warm=' + warm.toFixed(1) + 'ms late=' + late.toFixed(1) + 'ms max=' + Math.max(...times).toFixed(1) + 'ms unitsAlive=' + [...g.units.values()].length);
  assert.ok(late <= warm * 1.6 + 5, 'тик не растёт: начало ' + warm.toFixed(1) + ' мс → конец ' + late.toFixed(1) + ' мс');
  assert.ok(late < 150, 'абсолютный потолок тика: ' + late.toFixed(1) + ' мс');
});
