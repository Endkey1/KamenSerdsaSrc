// Создание мира для скриншотов: регистрация Host13657 + сцена через DEV_HOOK.
// База и постройки противника ставятся ТОЛЬКО на сухую ровную землю (поиск
// площадкой через nav.terrain/высоты) — в воде могут быть только мосты и балки.
import { writeFileSync } from 'node:fs';

const PORT = 3100;
const { io } = await import('socket.io-client');

function authIO(name, pass, color) {
  const socket = io('http://localhost:' + PORT, { transports: ['websocket'] });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(name + ': аутентификация не ответила')), 20000);
    socket.once('auth:ok', (d) => { clearTimeout(t); res({ socket, token: d.token, uid: d.uid }); });
    socket.emit('auth:register', { name, pass, color }, () => {});
    socket.emit('auth:login', { name, pass }, (r) => { if (!r || !r.ok) console.error(name + ' login:', JSON.stringify(r)); });
  });
}

const host = await authIO('Host13657', 'secret1', '#c96a3a');
host.socket.close();
const foe = await authIO('Foe24680', 'secret2', '#3b7dd8');
foe.socket.close();
const T = { token: host.token };
console.log('auth ok:', JSON.stringify(T).slice(0, 40) + '...');

const setup = `
  const p = [...game.players.values()].find(p => p.name === 'Host13657');
  if (!p) throw new Error('игрок не найден');
  const foe = [...game.players.values()].find(p => p.name === 'Foe24680');
  if (!foe) throw new Error('противник не найден');
  // сухая ровная площадка: вся плита span×span — terrain==0, перепад высот мал, не монумент
  const nav = game.nav, W = game.world;
  const dry = (cx, cz, half, step) => {
    let hmin = 1e9, hmax = -1e9;
    for (let dj = -half; dj <= half; dj += step) for (let di = -half; di <= half; di += step) {
      const c = nav.cellOf(cx + di, cz + dj);
      if (c < 0 || nav.terrain[c] !== 0) return false;
      const h = W.height(cx + di, cz + dj);
      hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
    }
    return hmin >= 0.8 && hmax - hmin <= 3;
  };
  const findDry = (sx, sz, half) => {
    if (!game.monBlockErr(sx, sz, 8) && dry(sx, sz, half, 3)) return { x: sx, z: sz };
    for (let r = 6; r < 300; r += 6) for (let a = 0; a < 24; a++) {
      const cx = sx + Math.cos(a / 24 * 6.2832) * r, cz = sz + Math.sin(a / 24 * 6.2832) * r;
      if (game.monBlockErr(cx, cz, 8) === null && dry(cx, cz, half, 3)) return { x: cx, z: cz };
    }
    return null;
  };
  const put = (owner, type, x, z, lvl) => {
    const b = game.makeBuilding(owner.uid, type, x, z, 0);
    b.built = true; b.progress = 1; if (lvl) b.level = lvl;
    game.addBuilding(b);
    return b;
  };
  if (!game.base(p)) {
    // база: сухая плита 29×29 (пятно базы + запас); постройки снапятся на сухие точки сами
    const spot = findDry(1560, 1566, 14) || findDry(1344, 1344, 14);
    if (!spot) throw new Error('не найдена сухая площадка под сцену');
    console.log('[scene] сухая площадка: ' + Math.round(spot.x) + ',' + Math.round(spot.z));
    const { x, z } = spot;
    // ближайшая сухая точка (спираль до 16 м): для складов/мастерской/стен/башни
    const snapDry = (px, pz) => {
      if (nav.cellOf(px, pz) >= 0 && nav.terrain[nav.cellOf(px, pz)] === 0 && W.height(px, pz) >= 0.8) return { x: px, z: pz };
      for (let r = 2; r <= 16; r += 2) for (let a = 0; a < 16; a++) {
        const qx = px + Math.cos(a / 16 * 6.2832) * r, qz = pz + Math.sin(a / 16 * 6.2832) * r;
        const c = nav.cellOf(qx, qz);
        if (c >= 0 && nav.terrain[c] === 0 && W.height(qx, qz) >= 0.8) return { x: qx, z: qz };
      }
      return { x: px, z: pz };
    };
    const putDry = (owner, type, px, pz, lvl) => { const s = snapDry(px, pz); return put(owner, type, s.x, s.z, lvl); };
    const base = put(p, 'base', x, z, 2);
    p.baseId = base.id; p.needsBase = false;
    putDry(p, 'wh_wood', x - 22, z - 14);
    putDry(p, 'wh_stone', x + 20, z - 16);
    putDry(p, 'workbench', x - 14, z + 18);
    putDry(p, 'furnace_basic', x + 11, z + 16);
    for (let k = 0; k < 4; k++) putDry(p, 'wall_stone', x - 26 + k * 4, z + 8);
    putDry(p, 'tower', x + 28, z);
    for (let k = 0; k < 5; k++) game.spawnUnit(p, 'normal', x - 14 + k * 2.2, z - 6 + (k % 2) * 1.5);
    // противник: база ~180 м южнее (сухая точка), мастерская ~74 м от нашей базы (тоже суша)
    const fspot = findDry(x, z + 180, 12) || findDry(x, z + 160, 12);
    if (!fspot) throw new Error('не найдена сухая площадка под базу противника');
    put(foe, 'base', fspot.x, fspot.z, 1);
    foe.baseId = game.buildings.get(foe.baseId || '') ? foe.baseId : null;
    const fb = [...game.buildings.values()].filter(b => b.owner === foe.uid && b.type === 'base').pop();
    foe.baseId = fb.id; foe.needsBase = false;
    // мастерская противника: на луче база→(x, z+74), ищем сухую точку
    let wspot = null;
    for (let t = 74; t >= 42 && !wspot; t -= 4) wspot = (nav.cellOf(x, z + t) >= 0 && nav.terrain[nav.cellOf(x, z + t)] === 0 && game.monBlockErr(x, z + t, 4) === null && dry(x, z + t, 6, 3)) ? { x, z: z + t } : null;
    if (!wspot) for (let r = 4; r < 120 && !wspot; r += 4) for (let a = 0; a < 24 && !wspot; a++) {
      const wx = fspot.x + Math.cos(a / 24 * 6.2832) * r, wz = fspot.z + Math.sin(a / 24 * 6.2832) * r;
      if (Math.hypot(wx - x, wz - z) < 42 || Math.hypot(wx - x, wz - z) > 120) continue;
      if (nav.cellOf(wx, wz) >= 0 && nav.terrain[nav.cellOf(wx, wz)] === 0 && dry(wx, wz, 6, 3)) wspot = { x: wx, z: wz };
    }
    if (!wspot) throw new Error('не найдена сухая точка под мастерскую противника');
    put(foe, 'workbench', wspot.x, wspot.z);
  }
  for (const u of game.units.values()) if (u.owner === p.uid) { u.task = { type: 'idle' }; u.goal = null; u.path = null; u.st = 0; }
  game.saveAll(true);
  const fps = [...game.buildings.values()].filter(b => b.owner === foe.uid).map(b => b.type + '@' + Math.round(b.x) + ',' + Math.round(b.z));
  return { buildings: game.buildings.size, units: [...game.units.values()].filter(u => u.owner === p.uid).length, foe: fps };
`;

const r = await fetch('http://localhost:' + PORT + '/__dev', { method: 'POST', body: setup });
const jr = await r.json();
console.log('setup:', JSON.stringify(jr));
if (!jr.ok) process.exit(1);
writeFileSync('/tmp/shots/token.json', JSON.stringify(T));
console.log('saved token');
