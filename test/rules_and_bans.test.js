import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Game } from '../server/game.js';
import { BanManager, parseDuration } from '../server/bans.js';
import { createStore } from '../server/db.js';
import { createBackupCodec } from '../server/backup.js';
import { BUILDINGS, SHIELD } from '../public/shared/data.js';
const WILD = '@wild';

function makeGame() {
  const io = { to: () => ({ emit: () => {} }), emit: () => {} };
  const store = {
    loadWorld: async () => null,
    saveWorld: async () => {},
    loadPlayers: async () => [],
    savePlayer: async () => {},
    getMeta: async () => null,
    setMeta: async () => {}
  };
  const g = new Game(io, store, { seed: 424242, deltas: {}, bridges: [], mines: [] });
  return g;
}

function findFlatSpot(g, startX = 1200, startZ = 1200) {
  for (let r = 0; r < 600; r += 20) {
    for (let a = 0; a < 16; a++) {
      const x = startX + Math.cos(a / 16 * Math.PI * 2) * r;
      const z = startZ + Math.sin(a / 16 * Math.PI * 2) * r;
      const c = g.nav.cellOf(x, z);
      if (c >= 0 && g.nav.terrainOk(x, z) && g.world.height(x, z) >= 2 && g.world.slope(x, z) < 0.2) {
        return [x, z];
      }
    }
  }
  return [startX, startZ];
}

test('BanManager: ban, ban-ip, timed bans, unbanall, and LocalStore persistence', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-bans-'));
  try {
    const { store } = await createStore(dir);
    assert.equal(await store.getAccount('constructor'), null);
    assert.equal(await store.getAccount('__proto__'), null);
    await store.setMeta('hall', { test: 1 });
    assert.deepEqual(await store.getMeta('hall'), { test: 1 });

    const bm = new BanManager(store);
    await bm.load();
    assert.equal(parseDuration('5h').ms, 5 * 3600000);
    assert.equal(parseDuration('invalid'), null);

    let kicked = [];
    const ctx = {
      resolveIp: (name) => name.toLowerCase() === 'ivan' ? '10.20.30.40' : null,
      kickByName: (name, err) => kicked.push(['name', name, err]),
      kickByIp: (ip, err) => kicked.push(['ip', ip, err])
    };

    const msg1 = await bm.runCommand('ban Ivan 5h', ctx);
    assert.ok(msg1.includes('5h'));
    assert.equal(kicked.length, 1);
    const accChk = bm.checkAccess('ivan', '1.1.1.1');
    assert.equal(accChk.banned, true);
    assert.ok(accChk.err.includes('аккаунт забанен на время'));

    const msg2 = await bm.runCommand('ban-ip Ivan', ctx);
    assert.ok(msg2.includes('10.20.30.40'));
    const ipChk = bm.checkAccess('new_account', '::ffff:10.20.30.40');
    assert.equal(ipChk.banned, true);
    assert.ok(ipChk.err.includes('по IP навсегда'));

    // Persistence check
    const bm2 = new BanManager(store);
    await bm2.load();
    assert.equal(bm2.checkAccess('new_account', '10.20.30.40').banned, true);

    await bm2.runCommand('unbanall Ivan', ctx);
    assert.equal(bm2.checkAccess('ivan', '10.20.30.40').banned, false);

    await bm2.runCommand('ban-ip 9.8.7.6 1h', ctx);
    assert.equal(bm2.checkAccess('anyone', '9.8.7.6').banned, true);
    await bm2.runCommand('unbanall', ctx);
    assert.equal(bm2.checkAccess('anyone', '9.8.7.6').banned, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Backup codec handles multibyte signature mismatch safely', () => {
  const { makeBackup, readBackup } = createBackupCodec('secret-key-at-least-32-chars-long', 2);
  const token = makeBackup({ key: 'a', name: 'A', uid: 'u1', color: '#fff', provider: 'password' }, { x: 1 });
  const i = token.lastIndexOf('.');
  const bad = token.slice(0, i + 1) + 'ж'.repeat(token.length - i - 1);
  assert.equal(readBackup(bad), null);
});

test('Market disallows fractional amounts, supports berries, and mine prices are 3k/7k/12k', () => {
  assert.equal(BUILDINGS.mine_dig.cost.gold, 3000);
  assert.equal(BUILDINGS.mine_dig_2.cost.gold, 7000);
  assert.equal(BUILDINGS.mine_dig_3.cost.gold, 12000);
  assert.equal(SHIELD.unitRange, 450);

  const g = makeGame();
  const p = g.ensurePlayer('u1', 'Seller', '#ff0000');
  const [bx, bz] = findFlatSpot(g, 1100, 1100);
  const b = g.makeBuilding(p.uid, 'base', bx, bz, 0, { level: 1 });
  g.addBuilding(b, false);
  p.baseId = b.id; p.needsBase = false;
  const w = g.makeBuilding(p.uid, 'wh_wood', bx + 12, bz, 0);
  w.built = true; w.hp = w.maxHp; w.store.food = 100; w.store.iron = 20;
  g.addBuilding(w, false);

  const frac = g.cmdMarketCreate(p, { giveRes: 'food', giveAmt: 1.5, wantRes: 'gold', wantAmt: 10 });
  assert.equal(frac.ok, false);

  const ok = g.cmdMarketCreate(p, { giveRes: 'food', giveAmt: 50, wantRes: 'gold', wantAmt: 10 });
  assert.equal(ok.ok, true);
  assert.equal(w.store.food, 50);

  const proc = g.cmdProcess(p, { res: 'iron', gold: 1 });
  assert.equal(proc.ok, true);
  assert.equal(Number.isInteger(w.store.iron), true);
  assert.equal(w.store.iron, 12);
});

test('Base destruction transfers warehouse loot with overflow bags, and keeps dug mines destructible', () => {
  const g = makeGame();
  const att = g.ensurePlayer('att', 'Attacker', '#00ff00');
  const vic = g.ensurePlayer('vic', 'Victim', '#ff0000');

  const [ax, az] = findFlatSpot(g, 600, 600);
  const ab = g.makeBuilding(att.uid, 'base', ax, az, 0, { level: 1 });
  g.addBuilding(ab, false); att.baseId = ab.id; att.needsBase = false;
  const aw = g.makeBuilding(att.uid, 'wh_wood', ax + 12, az, 0);
  aw.built = true; aw.hp = aw.maxHp;
  g.addBuilding(aw, false);

  const [vx, vz] = findFlatSpot(g, 1800, 1800);
  const vb = g.makeBuilding(vic.uid, 'base', vx, vz, 0, { level: 1 });
  g.addBuilding(vb, false); vic.baseId = vb.id; vic.needsBase = false;
  const vw = g.makeBuilding(vic.uid, 'wh_wood', vx + 12, vz, 0);
  vw.built = true; vw.hp = vw.maxHp;
  vw.store.gold = 900; // cap is 500 -> 500 to attacker wh, 400 to loot bag
  g.addBuilding(vw, false);

  // Add a dug custom mine + mine_flag for victim
  const mi = g.world.mines.length;
  const mine = { x: vx + 30, z: vz, dx: 1, dz: 0, h0: 5, ore: 'iron', custom: true, dug: true, tier: 1 };
  g.world.mines.push(mine);
  const mr = { id: g.world.resources.length, k: 8, x: mine.x, z: mine.z, mine: mi, ore: 'iron', amt: 500, max: 500, owner: vic.uid, dug: true, mineTier: 1 };
  g.world.resources.push(mr);
  const flag = g.makeBuilding(vic.uid, 'mine_flag', mine.x, mine.z - 4, 0);
  flag.built = true; flag.hp = flag.maxHp; flag.mine = { x: mine.x, z: mine.z };
  g.addBuilding(flag, false);

  g.destroyBuilding(vb, att.uid);

  assert.equal(aw.store.gold, 600);
  assert.equal([...g.loot.values()].reduce((s, l) => s + ((l.items && l.items.gold) || 0), 0), 300);
  assert.equal(g.buildings.has(flag.id), true);
  assert.equal(flag.owner, WILD);
  assert.equal(mr.gone, undefined);

  // Attacker can choose to destroy the mine_flag
  g.damage(flag, { t: 'b', id: flag.id }, flag.hp + 10, att.uid, null);
  assert.equal(g.buildings.has(flag.id), false);
  assert.equal(mr.gone, true);
});

test('Shielded units are safe within 450 blocks, vulnerable outside, and cannot break bases', () => {
  const g = makeGame();
  const p1 = g.ensurePlayer('p1', 'Shielded', '#00aaff');
  const p2 = g.ensurePlayer('p2', 'Enemy', '#ff4400');

  const [x1, z1] = findFlatSpot(g, 700, 700);
  const b1 = g.makeBuilding(p1.uid, 'base', x1, z1, 0, { level: 1 });
  b1.shieldUntil = Date.now() + 3600000;
  g.addBuilding(b1, false); p1.baseId = b1.id; p1.needsBase = false;

  const [x2, z2] = findFlatSpot(g, 1900, 1900);
  const b2 = g.makeBuilding(p2.uid, 'base', x2, z2, 0, { level: 1 });
  g.addBuilding(b2, false); p2.baseId = b2.id; p2.needsBase = false;

  const uNear = g.spawnUnit(p1, 'normal', x1 + 400, z1);
  const uFar = g.spawnUnit(p1, 'normal', x1 + 500, z1);
  assert.equal(g.safeFrom(uNear, p2.uid), true);
  assert.equal(g.safeFrom(uFar, p2.uid), false);

  // Shielded unit cannot damage enemy base
  const hpBefore = b2.hp;
  g.damage(b2, { t: 'b', id: b2.id }, 100, p1.uid, uNear);
  assert.equal(b2.hp, hpBefore);
});

test('pushUnitsOut relocates units cleanly out of buildings', () => {
  const g = makeGame();
  const p = g.ensurePlayer('u1', 'Builder', '#00ff00');
  const [bx, bz] = findFlatSpot(g, 1200, 1200);
  const base = g.makeBuilding(p.uid, 'base', bx, bz, 0, { level: 1 });
  g.addBuilding(base, false); p.baseId = base.id; p.needsBase = false;
  const farm = g.makeBuilding(p.uid, 'farm', bx + 20, bz, 0);
  farm.built = true; farm.hp = farm.maxHp;
  const u = g.spawnUnit(p, 'normal', farm.x, farm.z);
  g.addBuilding(farm, false);
  assert.equal(g.collides(u.x, u.z, g.unitCollR(u), u), false);
  assert.ok(g.distToB(farm, u.x, u.z) >= g.unitCollR(u));
});

test('breakbase console command wipes player base and buildings', async () => {
  const g = makeGame();
  const p = g.ensurePlayer('u_wipe', 'TargetPlayer', '#ff0000');
  const [bx, bz] = findFlatSpot(g, 1200, 1200);
  const base = g.makeBuilding(p.uid, 'base', bx, bz, 0, { level: 1 });
  g.addBuilding(base, false); p.baseId = base.id; p.needsBase = false;
  const wall = g.makeBuilding(p.uid, 'wall_stone', bx + 12, bz, 0);
  wall.built = true; g.addBuilding(wall, false);
  const bm = new BanManager(null);
  const msg = await bm.runCommand('breakbase targetplayer', { breakBase: (n) => g.wipePlayerBase(n) });
  assert.ok(msg.includes('TargetPlayer'));
  assert.equal(g.buildings.has(base.id), false);
  assert.equal(g.buildings.has(wall.id), false);
  assert.equal(p.needsBase, true);
});
