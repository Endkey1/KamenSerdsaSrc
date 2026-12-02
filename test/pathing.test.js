import test from 'node:test';
import assert from 'node:assert/strict';
import { PathCore, CELL, sharedArray } from '../server/pathcore.js';
import { PathService } from '../server/pathservice.js';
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

test('PathCore.reachable rejects trapped/unstandable start and handles mountain slopes safely', () => {
  const g = makeGrid(24);
  // Wall/water ring separating left island (i<10) from right island (i>12)
  for (let j = 0; j < 24; j++) {
    for (let i = 10; i <= 12; i++) g.terrain[j * 24 + i] = 1; // water
  }
  const trappedCell = 5 * 24 + 5;
  g.occ[trappedCell] = 1; // unit standing inside an occupied/blocked tile
  assert.equal(g.reachable(trappedCell, 18 * CELL, 18 * CELL, 0), false);

  // Mountain slope cell (terrain=5, occ=0) at height 20, goal across water at height 25 (higher)
  const slopeCell = 6 * 24 + 6;
  g.terrain[slopeCell] = 5;
  g.hgt[slopeCell] = 20;
  g.hgt[18 * 24 + 18] = 25;
  assert.equal(g.reachable(slopeCell, 18.5 * CELL, 18.5 * CELL, 0), false);

  // Same slope descending to height 5 (goal lower than start) -> reachable true
  g.hgt[18 * 24 + 18] = 5;
  assert.equal(g.reachable(slopeCell, 18.5 * CELL, 18.5 * CELL, 0), true);

  // Same slope reaching neighbor passable component on the SAME island -> reachable true
  g.hgt[4 * 24 + 4] = 22;
  assert.equal(g.reachable(slopeCell, 4.5 * CELL, 4.5 * CELL, 0), true);
});

test('PathService invalidates pending and recent paths on nav.ver bump', () => {
  const g = makeGrid(24);
  const prevWorkerEnv = process.env.PATH_WORKER;
  process.env.PATH_WORKER = '0';
  try {
    const ps = new PathService(g);
    const goal = { x: 20, z: 20, r: 0.5 };
    ps.pending.set(1, {
      q: { id: 1, sx: 10, sz: 10, gx: 20, gz: 20, stopR: 0.5, ver: g.ver[0] },
      e: { x: 10, z: 10, goal },
      goal,
      followers: [],
      t: 1
    });
    const probe = { x: 11, z: 11, goal: { x: 21, z: 21, r: 0.5 } };
    assert.ok(ps.findPending(probe), 'should match pending while nav.ver matches');

    g.bump();
    assert.equal(ps.findPending(probe), null, 'must reject pending after nav.ver changed');

    ps.addRecent({ sx: 10, sz: 10, gx: 20, gz: 20, r: 0.5, pts: [[20, 20]], t: 1, ver: g.ver[0] - 1 }, 1);
    assert.equal(ps.recent.length, 0, 'must reject stale recent entries');
  } finally {
    if (prevWorkerEnv === undefined) delete process.env.PATH_WORKER;
    else process.env.PATH_WORKER = prevWorkerEnv;
  }
});

test('Game.sharePath ignores cached paths built for an older nav.ver', () => {
  const prevWorkerEnv = process.env.PATH_WORKER;
  process.env.PATH_WORKER = '0';
  try {
    const game = new Game(null, null, null);
    const p = game.ensurePlayer('u1', 'Tester', '#4aa3df');
    let sx = 0, sz = 0;
    for (let x = 200; x <= 1300 && !sx; x += 20) {
      for (let z = 200; z <= 1300 && !sx; z += 20) {
        if (game.nav.lineClear(x, z, x + 6, z)) { sx = x; sz = z; }
      }
    }
    assert.ok(sx > 0, 'must find lineClear segment');
    const unit = game.makeUnit(p.uid, 'normal', sx, sz, 'U1');
    game.units.set(unit.id, unit);
    unit.goal = { x: sx + 6, z: sz, r: 0.5 };
    const staleRec = {
      sx, sz, gx: sx + 6, gz: sz, r: 0.5,
      pts: [[sx + 6, sz]], complete: true, unreach: false,
      t: game.time, ver: game.nav.ver[0]
    };
    assert.equal(game.sharePath(unit, staleRec), true);

    game.nav.bump();
    unit.path = null;
    assert.equal(game.sharePath(unit, staleRec), false);
    assert.equal(unit.path, null);
  } finally {
    if (prevWorkerEnv === undefined) delete process.env.PATH_WORKER;
    else process.env.PATH_WORKER = prevWorkerEnv;
  }
});
