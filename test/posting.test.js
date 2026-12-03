// «Готов к бою» для расчёта орудий (Проблема 4) и закрепление на посту (Проблема 5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

function flat(g, x, z) { return g.validPlacement ? null : null; }

function setup(g) {
  const p = g.ensurePlayer('uP' + (setup.n = (setup.n || 0) + 1), 'Poster' + setup.n, '#ff0000');
  // база, чтобы были buildZones и notify
  const bx = 1200 + setup.n * 300, bz = 1200;
  const base = g.makeBuilding(p.uid, 'base', bx, bz, 0);
  g.addBuilding(base, false);
  p.baseId = base.id;
  return { p, base };
}

test('cmdGuard включает расчёт катапульты (Проблема 4)', () => {
  const g = makeGame();
  const { p, base } = setup(g);
  const bx = base.x, bz = base.z;
  const cat = g.makeBuilding(p.uid, 'catapult', bx + 8, bz, 0);
  cat.built = true; cat.progress = 1; cat.hp = cat.maxHp;
  g.addBuilding(cat, false);
  const u = g.spawnUnit(p, 'normal', cat.x + 4, cat.z + 4);
  const rCrew = g.cmdCrew(p, { id: cat.id, units: [u.id] });
  assert.equal(rCrew.ok, true, JSON.stringify(rCrew));
  assert.equal(u.task.type, 'crew');
  // до фикса orderable отсекал crew-юнита молча; теперь «Готов к бою» на него действует
  const r = g.cmdGuard(p, { units: [u.id], on: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(u.guard, true, 'расчёт катапульты переведён в «Готов к бою»');
  assert.equal(u.post[0], u.x, 'пост — текущая точка у орудия');
  g.cmdGuard(p, { units: [u.id], on: false });
  assert.equal(u.guard, false);
});

test('закрепление: юнит игнорирует движение и атаку, снимается только явно (Проблема 5)', () => {
  const g = makeGame();
  const { p, base } = setup(g);
  const u = g.spawnUnit(p, 'normal', base.x + 6, base.z + 6);
  const r = g.cmdPin(p, { units: [u.id], on: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(u.pinned, true);
  assert.equal(u.task.type, 'idle');
  // приказ движения игнорируется
  const rMove = g.cmdMove(p, { units: [u.id], x: base.x + 40, z: base.z + 40 });
  assert.equal(rMove.ok, false, 'движение закреплённого отклонено, когда он один');
  assert.equal(u.task.type, 'idle', 'задача не изменилась');
  // приказ атаки игнорируется (цель — волк-дикарь)
  const wolf = [...g.units.values()].find(w => w.owner === '@wild' && w.cls === 'wolf');
  let rAtk = { ok: false };
  if (wolf) rAtk = g.cmdAttack(p, { units: [u.id], targets: [{ t: 'u', id: wolf.id }] });
  assert.equal(rAtk.ok, false, 'атака закреплённого отклонена, когда он один');
  // смешанное выделение: свободный идёт, закреплённый остаётся
  const u2 = g.spawnUnit(p, 'normal', base.x + 10, base.z + 6);
  const rMixed = g.cmdMove(p, { units: [u.id, u2.id], x: base.x + 50, z: base.z + 50 });
  assert.equal(rMixed.ok, true, 'смешанное выделение двигает свободных');
  assert.equal(u.task.type, 'idle', 'закреплённый остался');
  assert.equal(u2.task.type, 'move', 'свободный пошёл');
  // снятие закрепления явной командой
  const rOff = g.cmdPin(p, { units: [u.id], on: false });
  assert.equal(rOff.ok, true);
  assert.equal(u.pinned, false);
  const rMove2 = g.cmdMove(p, { units: [u.id], x: base.x + 60, z: base.z + 60 });
  assert.equal(rMove2.ok, true, 'после открепления движение проходит');
  assert.equal(u.task.type, 'move');
});

test('закрепление расчёта постройки одной кнопкой и сброс при разрушении', () => {
  const g = makeGame();
  const { p, base } = setup(g);
  const cat = g.makeBuilding(p.uid, 'catapult', base.x + 12, base.z, 0);
  cat.built = true; cat.progress = 1; cat.hp = cat.maxHp;
  g.addBuilding(cat, false);
  const u = g.spawnUnit(p, 'normal', cat.x + 4, cat.z + 4);
  g.cmdCrew(p, { id: cat.id, units: [u.id] });
  // расчёт «дошёл» до точки орудия — сервер ставит его в расчёт при updateUnit
  u.x = cat.x + 2.1; u.z = cat.z + 2.1; u.goal = null; u.path = [];
  g.updateUnit(u, 0.05);
  assert.equal(cat.crew, u.id, 'юнит назначен расчётом катапульты');
  const r = g.cmdPin(p, { id: cat.id, on: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.n, 1, 'расчёт закреплён через постройку');
  assert.equal(u.pinned, true);
  assert.equal(g.unitMeta(u).pn, 1, 'мета несёт закрепление клиенту');
  // закреплённый расчёт не уходит даже в «К базе»
  const rHome = g.cmdHome(p, { units: [u.id] });
  assert.equal(rHome.ok, false);
  assert.equal(u.task.type, 'crew', 'расчёт остался у орудия');
  // разрушение катапульты сбрасывает закрепление и снимает с орудия
  g.removeBuilding(cat, 'test');
  assert.equal(u.pinned, false, 'закрепление сброшено при разрушении постройки');
  assert.equal(u.task.type, 'idle', 'юнит больше не расчёт');
});
