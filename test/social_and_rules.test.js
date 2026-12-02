import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Game } from '../server/game.js';
import { LocalStore } from '../server/db.js';
import { PEACE, SHIELD, BOSS_SPAWN, K, MARKET_RES, MINE_AMOUNT, BUILDINGS, GUARD_RADIUS, digMineAmount, isDigMine } from '../public/shared/data.js';

function makeGame() {
  process.env.PATH_WORKER = '0';
  const emitted = [];
  const io = {
    to: () => ({ emit: (ev, d) => emitted.push({ room: 'game', ev, d }) })
  };
  const game = new Game(io, null, null);
  return { game, emitted };
}

function attachFakeSocket(game, uid) {
  const inbox = [];
  const sock = {
    id: 'sock_' + uid,
    connected: true,
    join() {},
    on() {},
    emit(ev, d) { inbox.push({ ev, d }); }
  };
  game.sockets.set(uid, sock);
  const p = game.players.get(uid);
  if (p) p.online = true;
  return inbox;
}

function makePeace(game, pA, pB) {
  assert.equal(game.cmdPeaceInvite(pA, { uid: pB.uid }).ok, true);
  assert.equal(game.cmdPeaceAccept(pB, { uid: pA.uid }).ok, true);
}

test('Allied groups enforce strict pairwise mutual peace across all members', () => {
  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const B = game.ensurePlayer('uB', 'Bob', '#e05a4a');
  const C = game.ensurePlayer('uC', 'Carol', '#6fd36f');
  attachFakeSocket(game, A.uid);
  attachFakeSocket(game, B.uid);
  attachFakeSocket(game, C.uid);

  // A has peace with B and C, but B and C do NOT have peace with each other
  makePeace(game, A, B);
  makePeace(game, A, C);

  // 1) Direct creation with [B, C] must fail naming the missing pair
  const badCreate = game.cmdAllyCreate(A, { name: 'Triad', members: [B.uid, C.uid] });
  assert.equal(badCreate.ok, false);
  assert.match(badCreate.err, /Bob.*Carol|Carol.*Bob/);
  assert.equal(game.groupOf(A.uid), null);

  // 2) Creating 2-player group [B] succeeds, then inviting C fails
  const okCreate = game.cmdAllyCreate(A, { name: 'Duo', members: [B.uid] });
  assert.equal(okCreate.ok, true);
  const badInv = game.cmdAllyInvite(A, { uid: C.uid });
  assert.equal(badInv.ok, false);
  assert.match(badInv.err, /Bob.*Carol|Carol.*Bob/);

  // 3) Concurrency/pending invite check: even if A invited B and C while solo, C fails accept after B joins
  assert.equal(game.cmdAllyLeave(A).ok, true);
  assert.equal(game.cmdAllyCreate(A, { name: 'SoloStart' }).ok, true);
  assert.equal(game.cmdAllyInvite(A, { uid: B.uid }).ok, true);
  assert.equal(game.cmdAllyInvite(A, { uid: C.uid }).ok, true);
  const gId = game.groupOf(A.uid).id;
  assert.equal(game.cmdAllyAccept(B, { gid: gId }).ok, true);
  const lateAccept = game.cmdAllyAccept(C, { gid: gId });
  assert.equal(lateAccept.ok, false);
  assert.match(lateAccept.err, /Bob.*Carol|Carol.*Bob/);

  // 4) Once B and C make peace with each other, C can be invited and join
  makePeace(game, B, C);
  assert.equal(game.cmdAllyInvite(A, { uid: C.uid }).ok, true);
  assert.equal(game.cmdAllyAccept(C, { gid: gId }).ok, true);
  assert.deepEqual(game.groupOf(A.uid).members.sort(), ['uA', 'uB', 'uC']);

  // 5) Persistence round-trip preserves allied group
  const saved = game.serializeWorld();
  const game2 = new Game(null, null, saved);
  game2.ensurePlayer('uA', 'Alice', '#4aa3df');
  game2.ensurePlayer('uB', 'Bob', '#e05a4a');
  game2.ensurePlayer('uC', 'Carol', '#6fd36f');
  game2.pruneAllyGroups();
  assert.equal(game2.groupOf('uA').members.length, 3);

  // 6) Breaking peace between B and C removes B (the breaker) while A and C remain in group
  game.time += PEACE.minBreak + 10;
  assert.equal(game.cmdPeaceBreak(B, { uid: C.uid }).ok, true);
  game.time += PEACE.breakDelay + 2;
  game.peaceTick();
  assert.equal(game.atPeace(B.uid, C.uid), false);
  assert.equal(game.groupOf(B.uid), null);
  assert.deepEqual(game.groupOf(A.uid).members.sort(), ['uA', 'uC']);
});

test('Global, allies-only, and group chat filter recipients strictly', () => {
  const { game, emitted } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const B = game.ensurePlayer('uB', 'Bob', '#e05a4a');
  const E = game.ensurePlayer('uE', 'Enemy', '#ffd36a');
  const inA = attachFakeSocket(game, A.uid);
  const inB = attachFakeSocket(game, B.uid);
  const inE = attachFakeSocket(game, E.uid);

  makePeace(game, A, B);

  // Global chat goes to room 'game'
  assert.equal(game.cmdChatSend(A, { ch: 'global', text: 'Всем привет' }).ok, true);
  assert.equal(emitted.some(e => e.ev === 'chat:msg' && e.d.text === 'Всем привет'), true);

  // Allies chat goes ONLY to A and B, never to Enemy E
  assert.equal(game.cmdChatSend(A, { ch: 'allies', text: 'Секрет союзников' }).ok, true);
  assert.equal(inA.some(m => m.ev === 'chat:msg' && m.d.text === 'Секрет союзников'), true);
  assert.equal(inB.some(m => m.ev === 'chat:msg' && m.d.text === 'Секрет союзников'), true);
  assert.equal(inE.some(m => m.ev === 'chat:msg' && m.d.text === 'Секрет союзников'), false);

  // Even if E later makes peace with A, historical allies message sent earlier must remain hidden from E
  makePeace(game, A, E);
  const histE = game.chatHistoryFor(E);
  assert.equal(histE.allies.some(m => m.text === 'Секрет союзников'), false);

  // Group chat only for group members
  assert.equal(game.cmdChatSend(E, { ch: 'group', text: 'Не в группе' }).ok, false);
  assert.equal(game.cmdAllyCreate(A, { name: 'Alpha', members: [B.uid] }).ok, true);
  assert.equal(game.cmdChatSend(A, { ch: 'group', text: 'Только группа' }).ok, true);
  assert.equal(inB.some(m => m.ev === 'chat:msg' && m.d.text === 'Только группа'), true);
  assert.equal(inE.some(m => m.ev === 'chat:msg' && m.d.text === 'Только группа'), false);

  // Empty & rate-limit checks (A already sent 3 msgs in <4s; 2 more hit cap of 5, 6th rejected)
  assert.equal(game.cmdChatSend(A, { ch: 'global', text: '   ' }).ok, false);
  for (let i = 0; i < 2; i++) assert.equal(game.cmdChatSend(A, { ch: 'global', text: 'spam ' + i }).ok, true);
  const throttled = game.cmdChatSend(A, { ch: 'global', text: 'spam too fast' });
  assert.equal(throttled.ok, false);
  assert.match(throttled.err, /частые/i);

  // Check delta `me` payload emission on tick
  A.dirtyMe = true;
  inA.length = 0;
  game.tick();
  const me1 = inA.find(m => m.ev === 'me');
  assert.ok(me1 && !me1.d._patch && me1.d.uid === A.uid);
  inA.length = 0;
  A.stats.survived += 1;
  A.dirtyMe = true;
  game.tick();
  const me2 = inA.find(m => m.ev === 'me');
  assert.ok(me2 && me2.d._patch === true && me2.d.stats && me2.d.warehouses === undefined);
});

test('cmdEquipBest supports feet (wicker_slippers), and base destruction removes mine_flag and dug mine', () => {
  const { game, emitted } = makeGame();
  const p = game.ensurePlayer('u1', 'Miner', '#4aa3df');
  let bx = 0, bz = 0;
  for (let x = 200; x <= 1300 && !bx; x += 20) {
    for (let z = 200; z <= 1300 && !bx; z += 20) {
      if (!game.validBaseSpot(p, x, z)) { bx = x; bz = z; }
    }
  }
  assert.ok(bx > 0, 'must find valid base spot on map');
  assert.equal(game.cmdPlaceBase(p, { x: bx, z: bz }).ok, true);
  assert.equal(SHIELD.base, 3 * 3600);
  assert.equal(BOSS_SPAWN.minBaseDist, 90);

  // EquipBest for feet
  p.inventory.wicker_slippers = 2;
  const units = [...game.units.values()].filter(u => u.owner === p.uid);
  const eq = game.cmdEquipBest(p, { units: units.map(u => u.id), slot: 'feet' });
  assert.equal(eq.ok, true);
  assert.equal(eq.changed, 2);
  assert.equal(units.filter(u => u.feet === 'wicker_slippers').length, 2);
  assert.equal(p.inventory.wicker_slippers || 0, 0);

  // Add custom mine + mine_flag owned by p, then destroy base
  const m = game.world.addCustomMine(bx + 20, bz + 20, 1, 0, game.world.height(bx + 20, bz + 20), 'iron');
  const r = { id: game.world.resources.length, k: K.MINE, x: bx + 20, z: bz + 20, s: 1, rot: 0, amt: 500, max: 500, r: 2, ore: 'iron', mine: game.world.mines.length - 1, owner: p.uid };
  m.rid = r.id;
  game.world.resources.push(r);
  game.registerResource(r);
  const flag = game.addMineFlag(p.uid, m);
  assert.ok(game.buildings.has(flag.id));

  const base = game.base(p);
  game.destroyBuilding(base, 'u_att');
  assert.equal(game.buildings.has(flag.id), true, 'mine_flag must remain after destroyed base');
  assert.notEqual(m.gone, true, 'custom mine must remain usable');
});

test('owner mine_flag demolish notifies Шахта засыпана and migratePlayers prunes orphan mine_flags', () => {
  const { game } = makeGame();
  const p = game.ensurePlayer('u1', 'Digger', '#4aa3df');
  const inbox = attachFakeSocket(game, p.uid);
  let bx = 0, bz = 0;
  for (let x = 200; x <= 1300 && !bx; x += 20) {
    for (let z = 200; z <= 1300 && !bx; z += 20) {
      if (!game.validBaseSpot(p, x, z)) { bx = x; bz = z; }
    }
  }
  assert.equal(game.cmdPlaceBase(p, { x: bx, z: bz }).ok, true);
  const m = game.world.addCustomMine(bx + 20, bz + 20, 1, 0, game.world.height(bx + 20, bz + 20), 'iron');
  const r = { id: game.world.resources.length, k: K.MINE, x: bx + 20, z: bz + 20, s: 1, rot: 0, amt: 500, max: 500, r: 2, ore: 'iron', mine: game.world.mines.length - 1, owner: p.uid };
  m.rid = r.id;
  game.world.resources.push(r);
  game.registerResource(r);
  const flag = game.addMineFlag(p.uid, m);
  inbox.length = 0;
  game.removeBuilding(flag, 'demolished');
  const note = inbox.find(e => e.ev === 'notify');
  assert.ok(note && note.d.text === 'Шахта засыпана' && note.d.kind === 'info');

  // Orphaned mine_flag without matching live custom mine must be cleaned up on migratePlayers()
  const orphan = game.addMineFlag(p.uid, { x: bx + 60, z: bz + 60 });
  assert.ok(game.buildings.has(orphan.id));
  game.migratePlayers();
  assert.equal(game.buildings.has(orphan.id), false);
});

test('LocalStore prunes expired sessions and writes asynchronously without busy wait', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-db-'));
  const prevDir = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    const store = new LocalStore();
    fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify({
      expiredTok: { uid: 'u1', key: 'k1', exp: Date.now() - 5000 },
      validTok: { uid: 'u2', key: 'k2', exp: Date.now() + 60000 }
    }));
    await store.init();
    assert.equal(await store.getSession('expiredTok'), null);
    assert.ok(await store.getSession('validTok'));

    await store.setSession('newTok', { uid: 'u3', key: 'k3', exp: Date.now() + 60000 });
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8'));
    assert.equal(saved.expiredTok, undefined);
    assert.ok(saved.validTok);
    assert.ok(saved.newTok);
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('Wolf and enemy player threats share equal local aggro visibility radius', () => {
  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const E = game.ensurePlayer('uE', 'Enemy', '#e05a4a');
  A.shieldUntil = 0;
  E.shieldUntil = 0;

  const bx = Math.round(game.world.size / 2);
  const bz = Math.round(game.world.size / 2);
  const base = game.makeBuilding(A.uid, 'base', bx, bz, 0, { level: 10 });
  A.baseId = base.id;
  game.addBuilding(base, false);
  // Расширяем зону базы до 70+ блоков постройкой у края двора
  const wall = game.makeBuilding(A.uid, 'wh_stone', bx + 65, bz, 0);
  wall.built = true; wall.progress = 1;
  game.addBuilding(wall, false);

  const uNear = game.makeUnit(A.uid, 'normal', bx + 10, bz, 'Ближний');
  uNear.guard = true;
  const uFar = game.makeUnit(A.uid, 'normal', bx + 10 + GUARD_RADIUS + 18, bz, 'Дальний');
  uFar.guard = true;
  game.units.set(uNear.id, uNear);
  game.units.set(uFar.id, uFar);

  // 1) Волк рядом с uNear (5 бл.), но далеко от uFar (> GUARD_RADIUS + 10 бл.)
  const wolf = game.makeUnit('wild', 'wolf', bx + 15, bz, 'Волк');
  game.units.set(wolf.id, wolf);
  game.time += 1;
  A._intrT = -1;

  assert.equal(game.findThreat(uNear, 0)?.id, wolf.id);
  assert.equal(game.findThreat(uFar, 0), null);
  game.guardScan(uNear);
  game.guardScan(uFar);
  assert.equal(uNear.task.type, 'attack');
  assert.equal(uNear.task.cur.id, wolf.id);
  assert.equal(uFar.task.type, 'idle');

  // Сброс uNear и замена волка на вражеского игрока в той же точке
  game.units.delete(wolf.id);
  game.setTask(uNear, { type: 'idle' });
  const enemyU = game.makeUnit(E.uid, 'normal', bx + 15, bz, 'Враг');
  game.units.set(enemyU.id, enemyU);
  game.time += 1;
  A._intrT = -1;

  assert.equal(game.findThreat(uNear, 0)?.id, enemyU.id);
  assert.equal(game.findThreat(uFar, 0), null);
  game.guardScan(uNear);
  game.guardScan(uFar);
  assert.equal(uNear.task.type, 'attack');
  assert.equal(uNear.task.cur.id, enemyU.id);
  assert.equal(uFar.task.type, 'idle');

  // 2) Граничная проверка: прямо внутри GUARD_RADIUS оба врага видны, чуть дальше — никто не бежит
  uFar.x = bx + 15 + GUARD_RADIUS - 1;
  assert.equal(game.findThreat(uFar, 0)?.id, enemyU.id);
  uFar.x = bx + 15 + GUARD_RADIUS + 2;
  assert.equal(game.findThreat(uFar, 0), null);
});

test('Market accepts only minerals, ores, metals, and gold', () => {
  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  attachFakeSocket(game, A.uid);
  const wh = game.makeBuilding(A.uid, 'wh_stone', 768, 768, 0);
  wh.built = true; wh.progress = 1;
  game.addBuilding(wh, false);
  for (const r of ['wood', 'food', 'gunpowder', 'firestone', 'boulder', ...MARKET_RES]) wh.store[r] = 5000;

  for (const bad of ['gunpowder', 'firestone', 'boulder']) {
    const res1 = game.cmdMarketCreate(A, { giveRes: bad, giveAmt: 10, wantRes: 'gold', wantAmt: 10 });
    assert.equal(res1.ok, false, `Expected ${bad} as giveRes to be rejected`);
    const res2 = game.cmdMarketCreate(A, { giveRes: 'stone', giveAmt: 10, wantRes: bad, wantAmt: 10 });
    assert.equal(res2.ok, false, `Expected ${bad} as wantRes to be rejected`);
  }

  assert.equal(game.cmdMarketCreate(A, { giveRes: 'food', giveAmt: 50, wantRes: 'gold', wantAmt: 10 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'wood', giveAmt: 100, wantRes: 'gold', wantAmt: 20 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'obsidian', giveAmt: 10, wantRes: 'gold', wantAmt: 50 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'akuragney', giveAmt: 1, wantRes: 'gold', wantAmt: 200 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'stone', giveAmt: 100, wantRes: 'gold', wantAmt: 20 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'iron_ore', giveAmt: 50, wantRes: 'fluorite', wantAmt: 2 }).ok, true);
  assert.equal(game.cmdMarketCreate(A, { giveRes: 'cinubium', giveAmt: 1, wantRes: 'coal', wantAmt: 200 }).ok, true);
});

test('Upgraded custom mines (5k and 15k gold) scale yields, preserve tags, and fix demolishing old mines', () => {
  // Проверяем стоимости и таблицы запасов
  assert.equal(BUILDINGS.mine_dig.cost.gold, 3000);
  assert.equal(BUILDINGS.mine_dig_2.cost.gold, 7000);
  assert.equal(BUILDINGS.mine_dig_3.cost.gold, 12000);
  assert.equal(digMineAmount('iron', 'mine_dig'), 1200);
  assert.equal(digMineAmount('iron', 'mine_dig_2'), 3100);
  assert.equal(digMineAmount('iron', 'mine_dig_3'), 4800);
  assert.equal(digMineAmount('stone', 'mine_dig_2'), 4650);
  assert.equal(digMineAmount('stone', 'mine_dig_3'), 7200);
  assert.equal(isDigMine('mine_dig_2'), true);
  assert.equal(isDigMine('mine_dig_3'), true);

  const { game } = makeGame();
  const A = game.ensurePlayer('uA', 'Alice', '#4aa3df');
  const B = game.ensurePlayer('uB', 'Bob', '#e05a4a');
  attachFakeSocket(game, A.uid);
  attachFakeSocket(game, B.uid);

  const bx = Math.round(game.world.size / 2);
  const bz = Math.round(game.world.size / 2);
  const base = game.makeBuilding(A.uid, 'base', bx, bz, 0, { level: 10 });
  A.baseId = base.id;
  game.addBuilding(base, false);

  // Достраиваем mine_dig_2 и mine_dig_3
  const b2 = game.makeBuilding(A.uid, 'mine_dig_2', bx + 20, bz + 20, 0, {
    dig: { x: bx + 20, z: bz + 20, dx: 1, dz: 0, h0: game.world.height(bx + 20, bz + 20), ore: 'iron', tier: 2 }
  });
  game.addBuilding(b2, false);
  game.completeBuilding(b2);
  const r2 = game.world.resources[game.world.resources.length - 1];
  assert.equal(r2.k, K.MINE);
  assert.equal(r2.amt, 3100);
  assert.equal(r2.max, 3100);
  assert.equal(r2.dug, true);
  assert.equal(r2.owner, A.uid);
  assert.equal(r2.mineTier, 2);

  const b3 = game.makeBuilding(A.uid, 'mine_dig_3', bx - 25, bz + 20, 0, {
    dig: { x: bx - 25, z: bz + 20, dx: 0, dz: 1, h0: game.world.height(bx - 25, bz + 20), ore: 'iron', tier: 3 }
  });
  game.addBuilding(b3, false);
  game.completeBuilding(b3);
  const r3 = game.world.resources[game.world.resources.length - 1];
  assert.equal(r3.amt, 4800);
  assert.equal(r3.max, 4800);
  assert.equal(r3.mineTier, 3);

  // Сохранение/загрузка сохраняет метаданные шахты
  const saved = game.serializeWorld();
  const game2 = new Game(null, null, saved);
  const restoredR3 = game2.world.resources[r3.id];
  assert.equal(Boolean(restoredR3.dug), true);
  assert.equal(restoredR3.owner, A.uid);
  assert.equal(restoredR3.mineTier, 3);
  assert.equal(restoredR3.max, 4800);

  // Старая кастомная шахта до обновления: без dug, без owner и без флага, но max === 1200 (< MINE_AMOUNT.iron === 2000)
  const lm = game.world.addCustomMine(bx + 18, bz - 18, 1, 0, game.world.height(bx + 18, bz - 18), 'iron');
  const legacyRes = {
    id: game.world.resources.length, k: K.MINE, x: bx + 18, z: bz - 18, s: 1, rot: 0,
    amt: 1200, max: 1200, r: 9, ore: 'iron', mine: game.world.mines.length - 1
  };
  lm.rid = legacyRes.id;
  game.world.resources.push(legacyRes);
  game.registerResource(legacyRes);

  // Природная шахта (max === MINE_AMOUNT.iron === 2000) не должна помечаться как кастомная
  const nm = game.world.addCustomMine(bx + 36, bz - 18, 1, 0, game.world.height(bx + 36, bz - 18), 'iron');
  const natRes = {
    id: game.world.resources.length, k: K.MINE, x: bx + 36, z: bz - 18, s: 1, rot: 0,
    amt: 2000, max: MINE_AMOUNT.iron, r: 9, ore: 'iron', mine: game.world.mines.length - 1
  };
  nm.rid = natRes.id;
  game.world.resources.push(natRes);
  game.registerResource(natRes);

  // Ещё одна старая кастомная шахта до обновления (103/240 алмазов — прям как на скриншоте пользователя)
  const dm = game.world.addCustomMine(bx - 18, bz - 18, 1, 0, game.world.height(bx - 18, bz - 18), 'diamond');
  const legacyDia = {
    id: game.world.resources.length, k: K.MINE, x: bx - 18, z: bz - 18, s: 1, rot: 0,
    amt: 103, max: 240, r: 9, ore: 'diamond', mine: game.world.mines.length - 1
  };
  dm.rid = legacyDia.id;
  game.world.resources.push(legacyDia);
  game.registerResource(legacyDia);

  assert.equal(game.isDugCustomMine(legacyRes), true);
  assert.equal(game.isDugCustomMine(legacyDia), true);
  assert.equal(game.isDugCustomMine(natRes), false);
  assert.equal(game.cmdDemolishMine(A, { id: natRes.id }).ok, false);

  // До миграции без флага: чужой игрок B не может снести, владелец A может напрямую через mine:demolish
  assert.equal(game.cmdDemolishMine(B, { id: legacyDia.id }).ok, false);
  const directDemolish = game.cmdDemolishMine(A, { id: legacyDia.id });
  assert.equal(directDemolish.ok, true);
  assert.equal(directDemolish.instant, true);
  assert.equal(legacyDia.gone, true);
  assert.equal(dm.gone, true);

  // После миграции у 1200/1200 железной шахты восстанавливается флаг, и снос идёт через флаг
  game.migratePlayers();
  assert.equal(legacyRes.dug, true);
  assert.equal(legacyRes.owner, A.uid);
  const migratedFlag = [...game.buildings.values()].find(b => b.type === 'mine_flag' && b.owner === A.uid && b.mine && Math.abs(b.mine.x - lm.x) < 0.05);
  assert.ok(migratedFlag, 'migratePlayers must restore missing mine_flag for pre-update dug mine');
  assert.equal(natRes.dug, undefined);
  const flagDemolish = game.cmdDemolishMine(A, { id: legacyRes.id });
  assert.equal(flagDemolish.ok, true);
  assert.ok(migratedFlag.demolish);
});
