// Создание мира для скриншотов: регистрация Host13657 + сцена через DEV_HOOK.
import { readFileSync, writeFileSync } from 'node:fs';

const PORT = 3100;
const { io } = await import('socket.io-client');

const socket = io('http://localhost:' + PORT, { transports: ['websocket'] });
const token = await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('аутентификация не ответила')), 20000);
  socket.once('auth:ok', (d) => { clearTimeout(t); res({ token: d.token, uid: d.uid }); });
  socket.emit('auth:login', { name: 'Host13657', pass: 'secret1' }, (r) => { if (!r || !r.ok) console.error('login ack:', JSON.stringify(r)); });
});
socket.close();
const T = typeof token === 'object' ? token : { token: null };
console.log('auth ok:', JSON.stringify(T).slice(0, 40) + '...');

const setup = `
  const p = [...game.players.values()].find(p => p.name === 'Host13657');
  if (!p) throw new Error('игрок не найден');
  if (!game.base(p)) {
    const b = game.makeBuilding(p.uid, 'base', 1344, 1450, 0);
    b.built = true; b.progress = 1; b.level = 2;
    game.addBuilding(b);
    p.baseId = b.id; p.needsBase = false;
    // склады, мастерская, стены, башня — типичная застройка
    const wh1 = game.makeBuilding(p.uid, 'wh_wood', 1322, 1436, 0); wh1.built = true; wh1.progress = 1; wh1.starter = true; game.addBuilding(wh1);
    const wh2 = game.makeBuilding(p.uid, 'wh_stone', 1364, 1434, 0); wh2.built = true; wh2.progress = 1; game.addBuilding(wh2);
    const wbn = game.makeBuilding(p.uid, 'workbench', 1330, 1468, 0); wbn.built = true; wbn.progress = 1; game.addBuilding(wbn);
    const frn = game.makeBuilding(p.uid, 'furnace_basic', 1355, 1466, 0); frn.built = true; frn.progress = 1; game.addBuilding(frn);
    for (let k = 0; k < 4; k++) {
      const w = game.makeBuilding(p.uid, 'wall_stone', 1318 + k * 4, 1458, 0); w.built = true; w.progress = 1; game.addBuilding(w);
    }
    const tw = game.makeBuilding(p.uid, 'tower', 1372, 1450, 0); tw.built = true; tw.progress = 1; game.addBuilding(tw);
    for (let k = 0; k < 5; k++) game.spawnUnit(p, 'normal', 1330 + k * 2.2, 1444 + (k % 2) * 1.5);
  }
  for (const u of game.units.values()) if (u.owner === p.uid) { u.task = { type: 'idle' }; u.goal = null; u.path = null; u.st = 0; }
  game.saveAll(true);
  return { buildings: game.buildings.size, units: [...game.units.values()].filter(u => u.owner === p.uid).length };
`;

const r = await fetch('http://localhost:' + PORT + '/__dev', { method: 'POST', body: setup });
const jr = await r.json();
console.log('setup:', JSON.stringify(jr));
if (!jr.ok) process.exit(1);
writeFileSync('/tmp/shots/token.json', JSON.stringify(T));
console.log('saved token');
