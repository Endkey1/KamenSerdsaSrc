// Дистанция новых баз по зонам МАКСИМАЛЬНОГО уровня (TERR.MAX_LVL):
// две базы, поставленные по правилу, никогда не пересекутся зонами в будущем.
// Касание зон запрещено (dist <= minBD — отказ). «Кто первый»: cmdPlaceBase
// проверяет и добавляет базу синхронно — вторая из двух одновременных получает отказ.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.PATH_WORKER = '0';
const { Game } = await import('../server/game.js');

test('дистанция баз: зоны максимального уровня не пересекаются и не касаются; кто первый — тот и поставил', async () => {
  const g = new Game({ to: () => ({ emit() {} }) }, null, null);
  const TERR = (await import('../public/shared/data.js')).TERR;
  // маленькие радиусы: зона ядра на 1 ур. = 30, MAX_LVL=3 → buildRadius(3)=170 → coreMax=80, minBD=160
  const saved = { R_BUILD: TERR.R_BUILD, R_BUILD_CORE: TERR.R_BUILD_CORE, R_CORE: TERR.R_CORE, MIN_BASE_DIST: TERR.MIN_BASE_DIST, MAX_LVL: TERR.MAX_LVL };
  Object.assign(TERR, { R_BUILD: 12, R_BUILD_CORE: 30, R_CORE: 25, MAX_LVL: 3 });
  try {
    const mkP = (uid, name) => ({ uid, name, color: '#c96a3a', inventory: {}, binv: {}, stats: {}, ach: {}, wins: [], squads: [], unitOrder: [], shards: 0, needsBase: true });
    const p1 = mkP('u1', 'First'); const p2 = mkP('u2', 'Second');
    g.players.set(p1.uid, p1); g.players.set(p2.uid, p2);
    const { buildRadius } = await import('../public/shared/data.js');
    const expected = Math.max(100, TERR.MIN_BASE_DIST, 2 * (TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1))));
    // 1) «кто первый»: обе команды «одновременно» — сервер обработал p1, потом p2
    //    точки подбираем на плоской суше (окно поиска вокруг равнины)
    const flat = (() => {
      const nav = g.nav, W = g.world, N = nav.n;
      for (let j = 100; j < N - 100; j += 4) for (let i = 100; i < N - 100; i += 4) {
        const x = (i + 8) * 2, z = (j + 8) * 2;
        if (g.monBlockErr(x, z, 8) !== null) continue;
        let ok = true, hmin = 1e9, hmax = -1e9;
        for (let dj = -7; dj <= 7 && ok; dj += 2) for (let di = -7; di <= 7; di += 2) {
          const c = nav.cellOf(x + di * 2, z + dj * 2);
          if (c < 0 || nav.terrain[c] !== 0) { ok = false; break; }
          const h = W.height(x + di * 2, z + dj * 2);
          hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
        }
        if (ok && hmax - hmin <= 2.5 && hmin >= 1 && W.height(x + expected + 20, z) >= 1) {
          // и точка на расстоянии expected+20 вдоль x тоже суша
          let ok2 = true;
          for (let t = -10; t <= expected + 30 && ok2; t += 5) {
            const c = nav.cellOf(x + t, z);
            if (c < 0 || nav.terrain[c] !== 0) ok2 = false;
          }
          if (ok2) return { x, z };
        }
      }
      return null;
    })();
    assert.ok(flat, 'не найдена длинная плоская площадка для теста дистанций');
    // ресурсы занимают клетки навсетки — чищу полосу вдоль луча проверок
    for (const o of g.world.resources) {
      if (o.k === undefined || !g.resAlive(o)) continue;
      if (o.x >= flat.x - 16 && o.x <= flat.x + expected + 40 && Math.abs(o.z - flat.z) <= 16) { g.unregisterResource(o); o.amt = 0; g.markRes(o); }
    }
    const r1 = g.cmdPlaceBase(p1, { x: flat.x, z: flat.z });
    assert.equal(r1.ok, true, 'первая база должна ставиться: ' + JSON.stringify(r1));
    const r2near = g.cmdPlaceBase(p2, { x: flat.x + 5, z: flat.z });
    assert.equal(r2near.ok, false, 'вторая база рядом обязана получить отказ сразу');
    assert.match(String(r2near.err), /Слишком близко/, 'причина отказа: слишком близко, в сообщении дистанция');
    assert.match(String(r2near.err), new RegExp(String(expected)), 'в сообщении должна быть вычисленная дистанция ' + expected);
    // 2) касание зон запрещено: dist == minBD → отказ (проверка minBD идёт раньше рельефа — точный текст гарантирован)
    const r2touch = g.validBaseSpot(p2, flat.x + expected, flat.z);
    assert.equal(r2touch, 'Слишком близко к базе игрока First (нужно минимум ' + expected + ' блоков между ядрами — зоны на ' + TERR.MAX_LVL + ' уровне не должны пересекаться)', 'касание зон (dist == minBD) должно быть запрещено');
    // 3) чуть дальше касания — можно (перебираем кандидатов; принимаем первый, прошедший все проверки)
    const nav = g.nav;
    let r2ok = null, far = null;
    for (let a = 0; a < 32 && r2ok === null; a++) for (const extra of [14, 26, 40, 70, 110]) {
      const x = flat.x + Math.cos(a / 32 * 6.2832) * (expected + extra), z = flat.z + Math.sin(a / 32 * 6.2832) * (expected + extra);
      if (g.monBlockErr(x, z, 8) !== null) continue;
      let ok = true, hmin = 1e9, hmax = -1e9;
      for (let dj = -6; dj <= 6 && ok; dj += 3) for (let di = -6; di <= 6; di += 3) {
        const c = nav.cellOf(x + di * 3, z + dj * 3);
        if (c < 0 || nav.terrain[c] !== 0) { ok = false; break; }
        const h = g.world.height(x + di * 3, z + dj * 3);
        hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
      }
      if (!ok || hmax - hmin > 2.5 || hmin < 1) continue;
      for (const o of g.world.resources) {
        if (o.k === undefined || !g.resAlive(o)) continue;
        if (Math.hypot(o.x - x, o.z - z) < 12) { g.unregisterResource(o); o.amt = 0; g.markRes(o); }
      }
      const err = g.validBaseSpot(p2, x, z);
      if (err === null) { far = { x, z }; r2ok = err; break; }
    }
    assert.ok(far, 'на расстоянии чуть больше minBD ставить можно (не нашлось ни одной допустимой точки)');
    // 4) вторая база на допустимом расстоянии ставится
    const r2far = g.cmdPlaceBase(p2, far);
    assert.equal(r2far.ok, true, 'вторая база на допустимом расстоянии ставится: ' + JSON.stringify(r2far));
  } finally {
    Object.assign(TERR, saved);
  }
});
