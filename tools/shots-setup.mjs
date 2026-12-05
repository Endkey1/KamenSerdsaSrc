// Создание мира для скриншотов: регистрация Host13657 + сцена через DEV_HOOK.
import { readFileSync, writeFileSync } from 'node:fs';

const PORT = 3100;
const { io } = await import('socket.io-client');

const socket = io('http://localhost:' + PORT, { transports: ['websocket'] });
const token = await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('аутентификация не ответила')), 20000);
  socket.once('auth:ok', (d) => { clearTimeout(t); res({ token: d.token, uid: d.uid }); });
  // свежая база: сначала регистрация; занятый ник/нет аккаунта → логин
  socket.emit('auth:register', { name: 'Host13657', pass: 'secret1', color: '#c96a3a' }, (r) => {
    if (!r || (!r.ok && !r.taken)) console.error('register ack:', JSON.stringify(r));
    socket.emit('auth:login', { name: 'Host13657', pass: 'secret1' }, (r2) => { if (!r2 || !r2.ok) console.error('login ack:', JSON.stringify(r2)); });
  });
});
socket.close();
// противник для демонстрации чужих зон (п.8)
{
  const s2 = io('http://localhost:' + PORT, { transports: ['websocket'] });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Foe: аутентификация не ответила')), 20000);
    s2.once('auth:ok', () => { clearTimeout(t); res(); });
    s2.emit('auth:register', { name: 'Foe24680', pass: 'secret2', color: '#3b7dd8' }, () => {});
    s2.emit('auth:login', { name: 'Foe24680', pass: 'secret2' }, (r) => { if (!r || !r.ok) console.error('Foe login:', JSON.stringify(r)); });
  });
  s2.close();
}
const T = typeof token === 'object' ? token : { token: null };
console.log('auth ok:', JSON.stringify(T).slice(0, 40) + '...');

const setup = `
  const p = [...game.players.values()].find(p => p.name === 'Host13657');
  if (!p) throw new Error('игрок не найден');
  if (!game.base(p)) {
    const b = game.makeBuilding(p.uid, 'base', 1560, 1566, 0);
    b.built = true; b.progress = 1; b.level = 2;
    game.addBuilding(b);
    p.baseId = b.id; p.needsBase = false;
    // склады, мастерская, стены, башня — типичная застройка
    const wh1 = game.makeBuilding(p.uid, 'wh_wood', 1538, 1552, 0); wh1.built = true; wh1.progress = 1; wh1.starter = true; game.addBuilding(wh1);
    const wh2 = game.makeBuilding(p.uid, 'wh_stone', 1580, 1550, 0); wh2.built = true; wh2.progress = 1; game.addBuilding(wh2);
    const wbn = game.makeBuilding(p.uid, 'workbench', 1546, 1584, 0); wbn.built = true; wbn.progress = 1; game.addBuilding(wbn);
    const frn = game.makeBuilding(p.uid, 'furnace_basic', 1571, 1582, 0); frn.built = true; frn.progress = 1; game.addBuilding(frn);
    for (let k = 0; k < 4; k++) {
      const w = game.makeBuilding(p.uid, 'wall_stone', 1534 + k * 4, 1574, 0); w.built = true; w.progress = 1; game.addBuilding(w);
    }
    const tw = game.makeBuilding(p.uid, 'tower', 1588, 1566, 0); tw.built = true; tw.progress = 1; game.addBuilding(tw);
    for (let k = 0; k < 5; k++) game.spawnUnit(p, 'normal', 1546 + k * 2.2, 1560 + (k % 2) * 1.5);
  }
  for (const u of game.units.values()) if (u.owner === p.uid) { u.task = { type: 'idle' }; u.goal = null; u.path = null; u.st = 0; }
  const foe = [...game.players.values()].find(p => p.name === 'Foe24680');
  if (!foe) throw new Error('противник не найден');
  if (!game.base(foe)) {
    const fb = game.makeBuilding(foe.uid, 'base', 1560, 1746, 0);
    fb.built = true; fb.progress = 1; fb.level = 1;
    game.addBuilding(fb);
    foe.baseId = fb.id; foe.needsBase = false;
    const fwb = game.makeBuilding(foe.uid, 'workbench', 1550, 1640, 0);
    fwb.built = true; fwb.progress = 1;
    game.addBuilding(fwb);
  }
  game.saveAll(true);
  return { buildings: game.buildings.size, units: [...game.units.values()].filter(u => u.owner === p.uid).length };
`;

const r = await fetch('http://localhost:' + PORT + '/__dev', { method: 'POST', body: setup });
const jr = await r.json();
console.log('setup:', JSON.stringify(jr));
if (!jr.ok) process.exit(1);
writeFileSync('/tmp/shots/token.json', JSON.stringify(T));
console.log('saved token');
