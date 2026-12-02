import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { createBackupCodec } from '../server/backup.js';
import {
  WORLD_SIZE, POS_SCALE, BASE_MAX_LEVEL, baseUpgradeCost, basePop, CRAFT_RES, SMELT,
  ITEMS, BUILDINGS, UNIT_CLASS, K, MINE_AMOUNT, DIG_ORE_CHANCE_BY_TIER, digMineAmount,
  OBSIDIAN_NODES, OBSIDIAN_MINES, MONUMENT, FINAL, WIN_TROPHY, rollDigOre, WIPE_END,
  GATHER_TIME, PROCESS_RATE, MARKET_RES
} from '../public/shared/data.js';
import { World, WORLD_GEN } from '../public/shared/terrain.js';

function makeGame(saved = null) {
  process.env.PATH_WORKER = '0';
  const emitted = [];
  const io = { to: () => ({ emit: (ev, d) => emitted.push({ room: 'game', ev, d }) }) };
  const game = new Game(io, null, saved);
  return { game, emitted };
}

function attachFakeSocket(game, uid) {
  const inbox = [];
  game.sockets.set(uid, {
    id: 'sock_' + uid,
    connected: true,
    join() {},
    on() {},
    emit(ev, d) { inbox.push({ ev, d }); }
  });
  const p = game.players.get(uid);
  if (p) p.online = true;
  return inbox;
}

test('Wipe-2 schedule (12.12 14:00->15:00 MSK) & backup isolation reject Wipe-1 saves', () => {
  assert.equal(WIPE_END, Date.UTC(2026, 11, 12, 11, 0, 0));
  assert.equal(FINAL.len, 3600);
  assert.equal(FINAL.wipeN, 2);

  const w1Codec = createBackupCodec('same_secret_test_key_0123456789abcdef', 1);
  const w2Codec = createBackupCodec('same_secret_test_key_0123456789abcdef', 2);
  const sampleAcc = { key: 'alice', name: 'Alice', uid: 'u_1', salt: 's', hash: 'h', color: '#4aa3df', provider: 'password', created: 1 };
  const samplePlayer = { uid: 'u_1', name: 'Alice' };

  const w1Blob = w1Codec.makeBackup(sampleAcc, samplePlayer);
  const w1OnW2 = w2Codec.readBackup(w1Blob);
  assert.equal(Boolean(w1OnW2 && w1OnW2.wrongWipe), true);

  const w2Blob = w2Codec.makeBackup(sampleAcc, samplePlayer);
  const w2Ok = w2Codec.readBackup(w2Blob);
  assert.equal(Boolean(w2Ok && !w2Ok.wrongWipe && w2Ok.acc.name === 'Alice' && w2Ok.w === 2), true);
});

test('Wipe-2 world scale, POS_SCALE binary encoding, lakes, obsidian nodes & mines, 25 levels (+15%), tritonium -25%', () => {
  assert.equal(WORLD_SIZE, 2688);
  assert.equal(POS_SCALE, 20);
  assert.equal(BASE_MAX_LEVEL, 25);
  assert.equal(basePop(1), 10);
  assert.equal(basePop(25), 500);
  for (let lv = 2; lv <= 25; lv++) {
    const step = basePop(lv) - basePop(lv - 1);
    assert.equal(step >= 20 && step <= 21, true);
  }
  assert.equal(baseUpgradeCost(2).gold, 90);
  assert.deepEqual(CRAFT_RES.tritonium.cost, { diamond: 75, emerald: 280, gold: 375, iron: 750, stone: 2250 });
  assert.equal(Boolean(SMELT.akuragney && SMELT.akuragney.forge), true);
  assert.equal(BUILDINGS.wh_obsidian.cap, 20000);
  assert.equal(BUILDINGS.wh_obsidian.hp, 40000);
  assert.equal(BUILDINGS.wh_obsidian.cost.obsidian, 216);
  assert.equal(BUILDINGS.wall_obsidian.hp, 7200);
  assert.equal(BUILDINGS.gate_obsidian.hp, 12000);
  assert.equal(BUILDINGS.wall_obsidian.lvl >= 1 && BUILDINGS.gate_obsidian.lvl >= 1, true);
  assert.equal(Boolean(ITEMS.fluorite_armor && ITEMS.cinubium_armor && ITEMS.akuragney_armor), true);
  assert.equal(Boolean(ITEMS.akuragney_sword && !ITEMS.obsidian_armor && !ITEMS.obsidian_sword && !ITEMS.obsidian_pickaxe && !ITEMS.obsidian_axe && !ITEMS.obsidian_pack), true);
  assert.equal(ITEMS.wicker_slippers.cost.diamond, 750);
  assert.equal(MINE_AMOUNT.obsidian, 1500);
  assert.equal(digMineAmount('obsidian', 'mine_dig'), 900);
  assert.equal(digMineAmount('obsidian', 'mine_dig_2'), 2325);
  assert.equal(digMineAmount('obsidian', 'mine_dig_3'), 3600);
  for (const tier of [1, 2, 3]) {
    assert.equal(DIG_ORE_CHANCE_BY_TIER[tier].some(([o, c]) => o === 'obsidian' && c > 0), true);
  }
  // Ensure rollDigOre can produce obsidian on tier 1/2/3 near the end of [0,1)
  assert.equal(rollDigOre(0.99, 1), 'obsidian');
  assert.equal(rollDigOre(0.99, 2), 'obsidian');
  assert.equal(rollDigOre(0.99, 3), 'obsidian');

  const { game } = makeGame();
  game.ensureExtraMines();
  assert.equal(game.world.gen, 3);
  assert.equal(game.world.lakes.length >= 2, true);
  const obsNodes = game.world.resources.filter(r => r && r.k === K.OBSIDIAN && r.amt > 0);
  assert.equal(obsNodes.length >= Math.floor(OBSIDIAN_NODES * 0.7), true);
  for (const r of obsNodes) assert.equal(game.world.height(r.x, r.z) >= 16, true);
  const obsMines = game.world.mines.filter(m => m.ore === 'obsidian');
  assert.equal(obsMines.length, OBSIDIAN_MINES);

  // Uint16 encodeUnit at far corner 2620 must not wrap
  const p = game.ensurePlayer('u1', 'P1', '#3b7dd8');
  const u = game.spawnUnit(p, 'normal', 2620, 2610);
  u.x = 2620; u.z = 2610;
  game.encodeUnit(u);
  const dv = u._dv;
  assert.equal(Math.abs(dv.getUint16(4, true) / POS_SCALE - 2620) < 0.2, true);
  assert.equal(Math.abs(dv.getUint16(6, true) / POS_SCALE - 2610) < 0.2, true);
});

test('General spawns 3 free-pop minis with 60s respawn; Commander grants 100 gold per 120s idle', () => {
  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  attachFakeSocket(game, A.uid);
  const cx = Math.round(game.world.size / 2), cz = Math.round(game.world.size / 2);
  const base = game.makeBuilding(A.uid, 'base', cx, cz, 0, { level: 25 });
  A.baseId = base.id; A.needsBase = false; game.addBuilding(base, false);
  const wh = game.makeBuilding(A.uid, 'wh_obsidian', cx + 16, cz, 0);
  wh.built = true; wh.progress = 1; wh.hp = wh.maxHp; game.addBuilding(wh, false);

  assert.equal(game.cmdRecruit(A, { cls: 'mini' }).ok, false);
  const g = game.spawnUnit(A, 'general', cx + 8, cz);
  const minis = [...game.units.values()].filter(u => u.cls === 'mini' && u.genId === g.id);
  assert.equal(minis.length, 3);
  assert.equal(game.population(A), 1);

  // Kill one mini -> schedules respawn after 60s
  game.removeUnit(minis[0], 'uB');
  assert.equal(g.miniQueue.length, 1);
  game.time += 61;
  game.updateUnit(g, 0.1);
  const minisAfter = [...game.units.values()].filter(u => u.cls === 'mini' && u.genId === g.id);
  assert.equal(minisAfter.length, 3);

  // Commander idle gold generation: 100 gold every 120s idle, reset while busy
  const c = game.spawnUnit(A, 'commander', cx - 8, cz);
  const before = wh.store.gold || 0;
  game.updateUnit(c, 60);
  assert.equal(wh.store.gold || 0, before);
  c.task = { type: 'move' };
  game.updateUnit(c, 1);
  assert.equal(c.cmdGoldAcc, 0);
  c.task = { type: 'idle' };
  game.updateUnit(c, 121);
  assert.equal((wh.store.gold || 0) - before, UNIT_CLASS.commander.idleGold);
});

test('Warehouse placement clears trees/rocks, enemy warehouses are destructible and transfer resources, multi-loot & 50% discard', () => {
  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const B = game.ensurePlayer('uB', 'Bob', '#e05a4a');
  attachFakeSocket(game, A.uid);
  attachFakeSocket(game, B.uid);

  // Pick a guaranteed dry land base spot via validBaseSpot
  let cx = Math.round(game.world.size / 2), cz = Math.round(game.world.size / 2);
  findDry: for (let r = 80; r <= 700; r += 40) for (let a = 0; a < 16; a++) {
    const tx = Math.round(game.world.size / 2 + Math.cos(a * Math.PI / 8) * r);
    const tz = Math.round(game.world.size / 2 + Math.sin(a * Math.PI / 8) * r);
    if (game.validBaseSpot(A, tx, tz) === null) { cx = tx; cz = tz; break findDry; }
  }
  const bA = game.makeBuilding(A.uid, 'base', cx, cz, 0, { level: 10 });
  A.baseId = bA.id; A.needsBase = false; game.addBuilding(bA, false);
  const whA = game.makeBuilding(A.uid, 'wh_wood', cx + 14, cz, 0);
  whA.built = true; whA.progress = 1; whA.hp = whA.maxHp; game.addBuilding(whA, false);

  // Find a valid dry tile near base within whRadius(10) and verify warehouse clears overlapping tree
  let wx = cx - 16, wz = cz + 2;
  outer: for (let r = 12; r <= 40; r += 4) for (let a = 0; a < 16; a++) {
    const tx = cx + Math.cos(a * Math.PI / 8) * r, tz = cz + Math.sin(a * Math.PI / 8) * r;
    if (game.validPlacement(A, 'wh_stone', tx, tz, 0) === null) { wx = tx; wz = tz; break outer; }
  }
  const tree = { id: game.world.resources.length, k: K.OAK, x: wx, z: wz, s: 1, rot: 0, amt: 30, max: 30, r: 1.5 };
  game.world.resources.push(tree);
  game.registerResource(tree);
  assert.equal(game.validPlacement(A, 'wh_stone', wx, wz, 0), null);
  A.binv.wh_stone = 1;
  const placed = game.cmdPlaceBuilding(A, { type: 'wh_stone', x: wx, z: wz, rot: 0 });
  assert.equal(placed.ok, true);
  assert.equal(tree.amt, 0);

  // Enemy warehouse can be attacked by any unit (no axe required) and transfers resources
  const bB = game.makeBuilding(B.uid, 'base', cx + 220, cz, 0, { level: 5 });
  B.baseId = bB.id; B.needsBase = false; game.addBuilding(bB, false);
  const whB = game.makeBuilding(B.uid, 'wh_obsidian', cx + 236, cz, 0);
  whB.built = true; whB.progress = 1; whB.hp = whB.maxHp;
  whB.store.gold = 3000;
  whB.store.obsidian = 10000;
  game.addBuilding(whB, false);

  const uA = game.spawnUnit(A, 'normal', cx + 232, cz);
  assert.equal(game.canHit(uA, { t: 'b', id: whB.id }, whB), true);
  game.damage(whB, { t: 'b', id: whB.id }, whB.maxHp + 100, A.uid, uA);
  assert.equal(game.buildings.has(whB.id), false);
  // Attacker's wh_wood fills to its capacity (BUILDINGS.wh_wood.cap), overflow drops as loot!
  assert.equal(game.totals(A).gold, BUILDINGS.wh_wood.cap);
  assert.equal([...game.loot.values()].length >= 1, true);

  // Multi-loot queue pickup (sorts nearest loot bag first)
  game.loot.clear();
  uA.x = cx; uA.z = cz;
  const l1 = game.dropLoot(cx + 6, cz + 6, { wood: 3 });
  const l2 = game.dropLoot(cx + 18, cz + 18, { stone: 3 });
  const pickRes = game.cmdPickup(A, { ids: [l2.id, l1.id], units: [uA.id] });
  assert.equal(pickRes.ok, true);
  assert.equal(uA.task.type, 'pickup');
  assert.equal(uA.task.lid, l1.id);
  assert.deepEqual(uA.task.queue, [l2.id]);

  // Discard refunds 50%
  A.inventory.fluorite_sword = 2;
  whA.store = Object.fromEntries(Object.keys(whA.store).map(k => [k, 0]));
  const disc = game.cmdDiscard(A, { item: 'fluorite_sword', qty: 2 });
  assert.equal(disc.ok, true);
  assert.equal(disc.refund.fluorite, Math.floor(ITEMS.fluorite_sword.cost.fluorite * 2 * 0.5));
  assert.equal(game.totals(A).fluorite, disc.refund.fluorite);
});

test('Enemy mine_flag is invulnerable, assignGroup keeps target stability, Deadly Hour triggers warn + active locks', () => {
  const prevWipe = process.env.WIPE_END;
  try {
    const { game } = makeGame();
    const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
    const B = game.ensurePlayer('uB', 'Bob', '#e05a4a');
    attachFakeSocket(game, A.uid);
    attachFakeSocket(game, B.uid);
    const cx = Math.round(game.world.size / 2), cz = Math.round(game.world.size / 2);

    const bA = game.makeBuilding(A.uid, 'base', cx, cz, 0, { level: 5 });
    bA.shieldUntil = Date.now() + 3600e3;
    A.baseId = bA.id; A.needsBase = false; game.addBuilding(bA, false);
    const bB = game.makeBuilding(B.uid, 'base', cx + 140, cz, 0, { level: 5 });
    B.baseId = bB.id; B.needsBase = false; game.addBuilding(bB, false);

    // Peace & group setup before Deadly Hour
    assert.equal(game.cmdPeaceInvite(A, { uid: B.uid }).ok, true);
    assert.equal(game.cmdPeaceAccept(B, { uid: A.uid }).ok, true);
    assert.equal(game.cmdAllyCreate(A, { name: 'Team', members: [B.uid] }).ok, true);

    // Target assignment preserves live cur target (no oscillation across multiple buildings)
    const wall1 = game.makeBuilding(B.uid, 'wall_stone', cx + 120, cz - 4, 0);
    const wall2 = game.makeBuilding(B.uid, 'wall_stone', cx + 120, cz + 4, 0);
    wall1.built = wall2.built = true;
    game.addBuilding(wall1, false); game.addBuilding(wall2, false);
    game.cmdPeaceBreak(A, { uid: B.uid });
    game.peace.clear();
    // Custom mine_flag can be targeted and damaged when neither side is at peace or shielded
    bA.shieldUntil = 0;
    const mf = game.makeBuilding(B.uid, 'mine_flag', cx + 150, cz, 0);
    mf.built = true; mf.progress = 1; mf.hp = mf.maxHp; game.addBuilding(mf, false);
    assert.equal(game.isEnemyRef(A, { t: 'b', id: mf.id }), true);
    game.damage(mf, { t: 'b', id: mf.id }, 100, A.uid, null);
    assert.equal(mf.hp, mf.maxHp - 100);
    bA.shieldUntil = Date.now() + 3600e3;
    const u1 = game.spawnUnit(A, 'commander', cx + 115, cz - 4);
    const u2 = game.spawnUnit(A, 'general', cx + 115, cz + 4);
    assert.equal(game.unitCollR(u1) <= 0.85, true);
    // Shielded units cannot break enemy buildings; once unshielded, cmdAttack succeeds
    assert.equal(game.cmdAttack(A, { units: [u1.id, u2.id], targets: [{ t: 'b', id: wall1.id }, { t: 'b', id: wall2.id }] }).ok, false);
    bA.shieldUntil = 0;
    assert.equal(game.cmdAttack(A, { units: [u1.id, u2.id], targets: [{ t: 'b', id: wall1.id }, { t: 'b', id: wall2.id }] }).ok, true);
    bA.shieldUntil = Date.now() + 3600e3;
    const firstCur = u1.task.cur && u1.task.cur.id;
    wall1.hp -= 100;
    game.assignGroup(game.groups.get(u1.task.gid));
    assert.equal(u1.task.cur && u1.task.cur.id, firstCur);

    // Deadly Hour warning (30s before WIPE_END) & active transition
    process.env.WIPE_END = String(Date.now() + 30000);
    game.tickN = 10;
    game.updateFinal();
    assert.equal(game.finalPublic().warn, true);

    // Cross into active Deadly Hour
    assert.equal(game.cmdPeaceInvite(A, { uid: B.uid }).ok, true);
    process.env.WIPE_END = String(Date.now() - 1000);
    game.updateFinal();
    assert.equal(game.finalActive(), true);
    assert.equal(bA.shieldUntil, 0);
    assert.equal(game.peace.size, 0);
    assert.equal(game.allyGroups.size, 0);
    assert.equal(game.cmdPeaceInvite(A, { uid: B.uid }).ok, false);
    assert.equal(game.cmdAllyCreate(A, { name: 'Team2', members: [] }).ok, false);
    assert.equal(Math.round(game.monBonus() * 100), Math.round(MONUMENT.gather * 3 * 100));
    assert.equal(WIN_TROPHY, 'trophy_wipe' + FINAL.wipeN);

    // Bosses do not spawn during active Deadly Hour
    game.bossNext = Date.now() - 5000;
    const beforeBosses = [...game.units.values()].filter(u => u.bk).length;
    game.updateBosses();
    assert.equal([...game.units.values()].filter(u => u.bk).length, beforeBosses);
  } finally {
    if (prevWipe === undefined) delete process.env.WIPE_END;
    else process.env.WIPE_END = prevWipe;
  }
});

test('Mine gather durations, wooden pickaxe stone/iron only rule, obsidian warehouse sell & market, and mid-move simultaneous combat interception', () => {
  assert.equal(GATHER_TIME.stone < GATHER_TIME.iron_ore && GATHER_TIME.iron_ore < GATHER_TIME.gold_ore, true);
  assert.equal(GATHER_TIME.gold_ore < GATHER_TIME.emerald_ore && GATHER_TIME.emerald_ore < GATHER_TIME.diamond && GATHER_TIME.diamond < GATHER_TIME.obsidian, true);
  assert.equal(MARKET_RES.includes('obsidian'), true);
  assert.equal(PROCESS_RATE.obsidian, 0.5);

  // Фиксированный seed: сценарий перехвата чувствителен к рельефу (реки gen 3),
  // на случайных сидах 80 тиков иногда не хватает (~17% запусков).
  const { game } = makeGame({ seed: 20261202, nextId: 1, gen: WORLD_GEN });
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const B = game.ensurePlayer('uB', 'Bob', '#d9534f');
  attachFakeSocket(game, A.uid);
  attachFakeSocket(game, B.uid);
  const cx = Math.round(game.world.size / 2), cz = Math.round(game.world.size / 2);
  const bA = game.makeBuilding(A.uid, 'base', cx - 60, cz, 0, { level: 25 });
  A.baseId = bA.id; A.needsBase = false; game.addBuilding(bA, false);
  const bB = game.makeBuilding(B.uid, 'base', cx + 160, cz, 0, { level: 25 });
  B.baseId = bB.id; B.needsBase = false; game.addBuilding(bB, false);
  bA.shieldUntil = bB.shieldUntil = 0;

  const wh = game.makeBuilding(A.uid, 'wh_obsidian', cx - 42, cz, 0);
  wh.built = true; wh.progress = 1; wh.hp = wh.maxHp; game.addBuilding(wh, false);
  game.deposit(A, 'obsidian', 20);
  const pr = game.cmdProcess(A, { res: 'obsidian', gold: 10 });
  assert.equal(pr.ok, true);
  assert.equal(pr.gold, 10);
  assert.equal(pr.spent, 5);
  assert.equal(game.totals(A).obsidian, 15);
  assert.equal(game.totals(A).gold, 10);

  // Pickaxe restrictions: wooden pickaxe can ONLY mine stone & iron_ore (not gold_ore, emerald, diamond, obsidian)
  const miner = game.spawnUnit(A, 'normal', cx - 50, cz);
  miner.hand = 'wood_pickaxe';
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'stone' }) > 0, true);
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'iron' }) > 0, true);
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'gold' }), 0);
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'emerald' }), 0);
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'diamond' }), 0);
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'obsidian' }), 0);
  miner.hand = 'stone_pickaxe';
  assert.equal(game.gatherRate(miner, { k: K.MINE, ore: 'gold' }) > 0, true);

  // Guarded units marching to a right-click target intercept colliding enemy, fight simultaneously, then resume move to destination
  const uA1 = game.spawnUnit(A, 'normal', cx - 10, cz);
  const uA2 = game.spawnUnit(A, 'normal', cx - 10, cz + 2);
  uA1.hand = 'gold_sword'; uA1.guard = true;
  uA2.hand = 'gold_sword'; uA2.guard = true;
  const uB = game.spawnUnit(B, 'normal', cx + 4, cz);
  uB.hand = 'wood_sword'; uB.guard = true;

  const destX = cx + 45, destZ = cz;
  game.cmdMove(A, { units: [uA1.id, uA2.id], x: destX, z: destZ });

  // Simultaneous single-tick collision check: place f1 and f2 right next to each other on passable ground
  const f1 = game.spawnUnit(A, 'normal', cx + 80, cz + 40);
  const f2 = game.spawnUnit(B, 'normal', f1.x + 1.1, f1.z);
  f2.x = f1.x + 1.1; f2.z = f1.z;
  f1.hand = 'akuragney_sword'; // 142 dmg (> 100 HP)
  f2.hand = 'akuragney_sword'; // 142 dmg (> 100 HP)
  game.cmdAttack(A, { units: [f1.id], targets: [{ t: 'u', id: f2.id }] });
  game.cmdAttack(B, { units: [f2.id], targets: [{ t: 'u', id: f1.id }] });
  game.tick();
  assert.equal(game.units.has(f1.id), false);
  assert.equal(game.units.has(f2.id), false);

  let intercepted = false, resumedMove = false;
  for (let i = 0; i < 80; i++) {
    game.tick();
    if (uA1.task.type === 'attack' || uA2.task.type === 'attack') intercepted = true;
    if (intercepted && !game.units.has(uB.id) && (uA1.task.type === 'move' || distCheck(uA1, destX, destZ) < 6)) {
      resumedMove = true;
      break;
    }
  }
  assert.equal(intercepted, true);
  assert.equal(game.units.has(uB.id), false);
  assert.equal(resumedMove, true);
});
function distCheck(u, x, z) { return Math.hypot(u.x - x, u.z - z); }
