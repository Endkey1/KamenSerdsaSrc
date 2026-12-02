import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BUILDINGS, SLAB_CHAIN, PILE_TOP } from '../public/shared/data.js';
import { NOT_ON_DECK } from '../public/shared/deck.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const io = { to: () => ({ emit() {} }) };
  return new Game(io, null, null);
}

function setupRiverPlayer(game) {
  const p = game.ensurePlayer('uR', 'RiverTester', '#4aa3df');
  const W = game.world;
  const nav = game.nav;
  const n = nav.n;

  // Find a river cell (terrain === 1, height < -1) adjacent to dry land (terrain === 0, height >= 0.4)
  let shoreX = 0, shoreZ = 0, dirX = 1, dirZ = 0;
  outer: for (let j = 30; j < n - 30; j += 2) {
    for (let i = 30; i < n - 30; i += 2) {
      const c = j * n + i;
      if (nav.terrain[c] !== 0) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = (j + dz * 4) * n + (i + dx * 4);
        const cx2 = (i + dx * 4 + 0.5) * 2, cz2 = (j + dz * 4 + 0.5) * 2;
        if (c2 >= 0 && c2 < n * n && nav.terrain[c2] === 1 && W.height(cx2, cz2) < -1.0) {
          // Ensure >= 34m of water ahead so 5 chained slabs stay over water
          let wideWater = true;
          for (let distM = 8; distM <= 34; distM += 4) {
            const wc = nav.cellOf((i + 0.5) * 2 + dx * distM, (j + 0.5) * 2 + dz * distM);
            if (wc < 0 || nav.terrain[wc] !== 1) { wideWater = false; break; }
          }
          if (!wideWater) continue;
          // Verify flat dry land for base a bit inland
          const bx = (i - dx * 12 + 0.5) * 2, bz = (j - dz * 12 + 0.5) * 2;
          if (game.validBaseSpot(p, bx, bz) === null) {
            shoreX = (i + 0.5) * 2;
            shoreZ = (j + 0.5) * 2;
            dirX = dx;
            dirZ = dz;
            break outer;
          }
        }
      }
    }
  }
  assert.ok(shoreX > 0, 'Found river shore');

  const bx = shoreX - dirX * 24, bz = shoreZ - dirZ * 24;
  const base = game.makeBuilding(p.uid, 'base', bx, bz, 0, { level: 25 });
  p.baseId = base.id; p.needsBase = false;
  game.addBuilding(base, false);

  // Give plenty of building items
  for (const k of ['pile', 'platform_slab', 'platform_slab_iron', 'platform_stone', 'wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'ladder', 'cannon', 'wh_obsidian']) {
    p.binv[k] = 50;
  }
  return { p, shoreX, shoreZ, dirX, dirZ };
}

test('River pile supports 5 chained slabs, pile destruction collapses slabs, walls/gates/ladders work on river decks', () => {
  const game = makeGame();
  const { p, shoreX, shoreZ, dirX, dirZ } = setupRiverPlayer(game);

  // Place pile in deep water (8m out from shore)
  let px = shoreX + dirX * 8, pz = shoreZ + dirZ * 8;
  // Advance until valid pile spot
  while (game.validPlacement(p, 'pile', px, pz, 0) !== null && Math.hypot(px - shoreX, pz - shoreZ) < 30) {
    px += dirX * 2; pz += dirZ * 2;
  }
  const rPile = game.cmdPlaceBuilding(p, { type: 'pile', x: px, z: pz, rot: 0 });
  assert.equal(rPile.ok, true, rPile.err);
  const pileB = game.buildings.get(rPile.id);
  assert.equal(pileB.built, true);

  // Place slab #0 directly on top of the pile (sup = PILE_TOP = 0, y = 0.4)
  const r0 = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: px, z: pz, rot: 0 });
  assert.equal(r0.ok, true, r0.err);
  const s0 = game.buildings.get(r0.id);
  game.completeBuilding(s0);
  assert.equal(s0.sup, PILE_TOP);
  assert.equal(s0.y, PILE_TOP + BUILDINGS.platform_slab.height);
  assert.equal(s0.chain, undefined);

  // Chain 5 additional slabs outward across the river (chain = 1..5)
  let prev = s0;
  const chained = [];
  for (let n = 1; n <= SLAB_CHAIN; n++) {
    const nx = prev.x + dirX * 4, nz = prev.z + dirZ * 4;
    const rn = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: nx, z: nz, rot: 0 });
    assert.equal(rn.ok, true, `Slab #${n} failed: ${rn.err}`);
    const sn = game.buildings.get(rn.id);
    assert.equal(sn.chain, n);
    assert.equal(sn.y, s0.y);
    game.completeBuilding(sn);
    chained.push(sn);
    prev = sn;
  }

  // 6th chained slab must fail
  const r6 = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: prev.x + dirX * 4, z: prev.z + dirZ * 4, rot: 0 });
  assert.equal(r6.ok, false);

  // Place stone wall, iron wall, obsidian wall, and gate ON TOP of river slabs
  assert.equal(NOT_ON_DECK.has('wall_stone'), false);
  assert.equal(NOT_ON_DECK.has('wall_iron'), false);
  assert.equal(NOT_ON_DECK.has('wall_obsidian'), false);
  assert.equal(NOT_ON_DECK.has('gate'), false);

  const wRot = dirX !== 0 ? Math.PI / 2 : 0;
  const rWall = game.cmdPlaceBuilding(p, { type: 'wall_stone', x: s0.x, z: s0.z, rot: wRot });
  assert.equal(rWall.ok, true, rWall.err);
  const wallB = game.buildings.get(rWall.id);
  assert.equal(wallB.ey, s0.y);
  game.completeBuilding(wallB);

  // Gate on chained[0]..chained[1] (gate w=4.4 fits across two adjacent 4x4 slabs), openable/closable updating deck walkability
  const gx = (chained[0].x + chained[1].x) / 2, gz = (chained[0].z + chained[1].z) / 2;
  const gRot = dirX !== 0 ? 0 : Math.PI / 2;
  const rGate = game.cmdPlaceBuilding(p, { type: 'gate', x: gx, z: gz, rot: gRot });
  assert.equal(rGate.ok, true, rGate.err);
  const gateB = game.buildings.get(rGate.id);
  game.completeBuilding(gateB);
  assert.equal(game.deck.walkable(gateB.x, gateB.z), false);
  const gateOpen = game.cmdGate(p, { id: gateB.id });
  assert.equal(gateOpen.ok, true);
  assert.equal(gateOpen.open, true);
  assert.equal(game.deck.walkable(gateB.x, gateB.z), true);

  // Place upper deck on top of the wall that's on top of s0!
  const rUpper = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: s0.x, z: s0.z, rot: 0 });
  assert.equal(rUpper.ok, true, rUpper.err);
  const upperB = game.buildings.get(rUpper.id);
  const expectedTopY = s0.y + BUILDINGS.wall_stone.height + BUILDINGS.platform_slab.height;
  assert.ok(Math.abs(upperB.y - expectedTopY) < 0.05, `upperB.y=${upperB.y} expected=${expectedTopY}`);
  game.completeBuilding(upperB);

  // Place a ladder on chained[1] (which has clear cells) OR from chained[1] up to upperB if adjacent:
  // Put an upper platform_slab adjacent to upperB above chained[0] or chained[1], or put a ladder on s0 edge from chained[0]
  // Here s0 and chained[0] share an edge; upperB is centered on s0, so at edge between s0 and chained[0]:
  const lx = s0.x + dirX * 2.8, lz = s0.z + dirZ * 2.8;
  // ladderInward points toward -dirX, -dirZ (into upperB from chained[0])
  const lRot = Math.atan2(dirX, dirZ);
  // Move gate out of chained[0] or test on another clean slab (chained[1] -> upper at chained[1]? let's place upper2 on wall on chained[2])
  const rWall2 = game.cmdPlaceBuilding(p, { type: 'wall_iron', x: chained[2].x, z: chained[2].z, rot: wRot });
  assert.equal(rWall2.ok, true, rWall2.err);
  game.completeBuilding(game.buildings.get(rWall2.id));
  const rUpper2 = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: chained[2].x, z: chained[2].z, rot: 0 });
  assert.equal(rUpper2.ok, true, rUpper2.err);
  const upper2 = game.buildings.get(rUpper2.id);
  game.completeBuilding(upper2);

  // Place ladder on chained[3] leading up to upper2 (on chained[2])
  const ladX = chained[2].x + dirX * 2.8, ladZ = chained[2].z + dirZ * 2.8;
  const rLad = game.cmdPlaceBuilding(p, { type: 'ladder', x: ladX, z: ladZ, rot: lRot });
  assert.equal(rLad.ok, true, `Ladder on river deck failed: ${rLad.err}`);
  const ladB = game.buildings.get(rLad.id);
  assert.ok(Math.abs(ladB.by - chained[3].y) < 0.1);
  game.completeBuilding(ladB);

  // Verify deck component separation between lower tier (y=0.4) and upper2 (y=4.2)
  const compLow = game.deck.comp(chained[3].x, chained[3].z);
  const compHigh = game.deck.comp(upper2.x, upper2.z);
  assert.ok(compLow > 0 && compHigh > 0 && compLow !== compHigh);
  assert.equal(game.laddersOf(p.uid).some(L => L.fromComp === compLow && L.toComp === compHigh), true);

  // Destroy pile -> s0 and all chained slabs collapse!
  game.removeBuilding(pileB, 'destroyed');
  assert.equal(game.buildings.has(s0.id), false);
  for (const s of chained) assert.equal(game.buildings.has(s.id), false);
});

test('Units can walk from shore onto river decks without a ladder and cross river via deck bridge', () => {
  const game = makeGame();
  const { p, shoreX, shoreZ, dirX, dirZ } = setupRiverPlayer(game);

  // Place first pile in deep water, then extend slabs both outward over river AND back onto shore
  let px = shoreX + dirX * 6, pz = shoreZ + dirZ * 6;
  while (game.validPlacement(p, 'pile', px, pz, 0) !== null && Math.hypot(px - shoreX, pz - shoreZ) < 30) {
    px += dirX * 2; pz += dirZ * 2;
  }
  const rp = game.cmdPlaceBuilding(p, { type: 'pile', x: px, z: pz, rot: 0 });
  assert.equal(rp.ok, true, rp.err);
  const rs0 = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: px, z: pz, rot: 0 });
  assert.equal(rs0.ok, true, rs0.err);
  const s0 = game.buildings.get(rs0.id);
  game.completeBuilding(s0);

  // Chain slabs back toward shore until overlapping shoreX (within 2m)
  const slabs = [s0];
  let cur = s0;
  while (Math.hypot(cur.x - shoreX, cur.z - shoreZ) > 2.0) {
    const nx = cur.x - dirX * 4, nz = cur.z - dirZ * 4;
    const rn = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: nx, z: nz, rot: 0 });
    if (!rn.ok) break;
    const sb = game.buildings.get(rn.id);
    game.completeBuilding(sb);
    slabs.push(sb);
    cur = sb;
  }
  // Ensure shore area around cur has no random tree blocking the walk-on test
  for (const r of game.world.resources) {
    if (r && r.amt > 0 && Math.hypot(r.x - shoreX, r.z - shoreZ) < 6) {
      game.unregisterResource(r); r.amt = 0;
    }
  }
  // Extend one slab further out into river from s0
  const rx = s0.x + dirX * 4, rz = s0.z + dirZ * 4;
  const rOut = game.cmdPlaceBuilding(p, { type: 'platform_slab', x: rx, z: rz, rot: 0 });
  assert.equal(rOut.ok, true, rOut.err);
  const sOut = game.buildings.get(rOut.id);
  game.completeBuilding(sOut);
  slabs.push(sOut);

  // Verify deckGroundLinks found shore -> deck walk-on link
  const links = game.deckGroundLinks();
  assert.ok(links.length > 0, 'Expected ground-to-deck walk-on link at river shore');

  // Verify cmdClimb succeeds WITHOUT a ladder because deck is reachable from shore
  const u = game.spawnUnit(p, 'normal', shoreX - dirX * 4, shoreZ - dirZ * 4);
  const climbRes = game.cmdClimb(p, { id: sOut.id, units: [u.id], x: sOut.x, z: sOut.z });
  assert.equal(climbRes.ok, true, climbRes.err);
  assert.ok(u.goal !== null, 'Unit should have active movement goal onto river deck');

  // Simulate ticks until unit reaches sOut on the river!
  for (let step = 0; step < 120; step++) {
    game.tick();
    if (u.task.type === 'idle' && Math.hypot(u.x - sOut.x, u.z - sOut.z) < 1.5) break;
  }
  assert.equal(u.elevated, -1, 'Unit should be on the deck tier over the river');
  assert.ok(Math.hypot(u.x - sOut.x, u.z - sOut.z) < 2.0, `Unit reached sOut over river (pos=${u.x.toFixed(1)},${u.z.toFixed(1)} target=${sOut.x.toFixed(1)},${sOut.z.toFixed(1)})`);
});
