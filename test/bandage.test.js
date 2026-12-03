// Общий кулдаун бинтов на игрока: применять можно не чаще BANDAGE_CD секунд,
// независимо от того, на кого лечит. Сервер — авторитет, клиент только показывает таймер.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BANDAGE_CD } from '../public/shared/data.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

function woundedUnit(g, p, x, z, frac = 0.4) {
  const u = g.spawnUnit(p, 'normal', x, z);
  u.hp = Math.max(1, Math.round(u.maxHp * frac));
  return u;
}

test('bandage: heals the most wounded first and returns cooldown', () => {
  const g = makeGame();
  const p = g.ensurePlayer('uB1', 'BandageUser', '#ff0000');
  p.inventory.bandage = 2;
  const u1 = woundedUnit(g, p, 1220, 1220, 0.3);
  const u2 = woundedUnit(g, p, 1226, 1220, 0.7);
  const r = g.cmdBandage(p, { units: [u1.id, u2.id] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.n, 2, 'оба раненых перевязаны за одно применение');
  assert.equal(r.cd, BANDAGE_CD, 'в ответе объявлен общий кулдаун');
  assert.equal(u1.hp, u1.maxHp);
  assert.equal(u2.hp, u2.maxHp);
  assert.ok(!p.inventory.bandage, 'бинты списаны (ключ удалён при нуле)');
  assert.ok(p.bandageCd > g.time, 'кулдаун установлен');
});

test('bandage: shared cooldown blocks any target until it expires', () => {
  const g = makeGame();
  const p = g.ensurePlayer('uB2', 'BandageCd', '#ff0000');
  p.inventory.bandage = 5;
  const u1 = woundedUnit(g, p, 1220, 1230, 0.5);
  const r1 = g.cmdBandage(p, { units: [u1.id] });
  assert.equal(r1.ok, true);
  // второй юнит ранен тоже, но кулдаун общий — даже на другого юнита нельзя
  const u2 = woundedUnit(g, p, 1240, 1230, 0.5);
  const r2 = g.cmdBandage(p, { units: [u2.id] });
  assert.equal(r2.ok, false, 'кулдаун общий, не на юнита');
  assert.ok(r2.cd >= 1 && r2.cd <= BANDAGE_CD, 'в отказе передан остаток кулдауна');
  // половина кулдауна прошла — всё ещё нельзя
  g.time += BANDAGE_CD / 2;
  const r3 = g.cmdBandage(p, { units: [u2.id] });
  assert.equal(r3.ok, false);
  // кулдаун истёк — можно
  g.time += BANDAGE_CD;
  const u3 = woundedUnit(g, p, 1250, 1230, 0.5);
  const r4 = g.cmdBandage(p, { units: [u3.id] });
  assert.equal(r4.ok, true, 'после истечения кулдауна применение проходит');
  assert.equal(r4.cd, BANDAGE_CD);
});

test('bandage: failed uses do not start the cooldown', () => {
  const g = makeGame();
  const p = g.ensurePlayer('uB3', 'BandageNoItems', '#ff0000');
  const u = woundedUnit(g, p, 1220, 1240, 0.5);
  const r1 = g.cmdBandage(p, { units: [u.id] });   // бинтов нет
  assert.equal(r1.ok, false);
  assert.equal(p.bandageCd || 0, 0, 'безуспешное применение не ставит кулдаун');
  p.inventory.bandage = 1;
  const r2 = g.cmdBandage(p, { units: [u.id] });
  assert.equal(r2.ok, true);
  const healthy = g.spawnUnit(p, 'normal', 1230, 1240);
  g.time += BANDAGE_CD;
  const r3 = g.cmdBandage(p, { units: [healthy.id] });   // все здоровы
  assert.equal(r3.ok, false, 'здоровые юниты — отказ');
  assert.equal(p.bandageCd, g.time, 'кулдаун от прошлого успеха не продлился (истёк к моменту вызова)');
});

test('bandage: one bandage heals exactly one unit even with several wounded', () => {
  const g = makeGame();
  const p = g.ensurePlayer('uB4', 'BandageScarce', '#ff0000');
  p.inventory.bandage = 1;
  const us = [woundedUnit(g, p, 1215, 1250, 0.2), woundedUnit(g, p, 1222, 1250, 0.6), woundedUnit(g, p, 1229, 1250, 0.8)];
  const r = g.cmdBandage(p, { units: us.map(u => u.id) });
  assert.equal(r.ok, true);
  assert.equal(r.n, 1, 'бинт лечит одного');
  const healed = us.filter(u => u.hp === u.maxHp).length;
  assert.equal(healed, 1, 'вылечен самый раненый');
  assert.equal(us[0].hp, us[0].maxHp, 'это самый раненый юнит');
});
