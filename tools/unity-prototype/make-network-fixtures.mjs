// Build cross-language test vectors using the actual server encoder and web client.
import { writeFile } from 'node:fs/promises';
import { Game } from '../../server/game.js';
import { POS_SCALE } from '../../public/shared/data.js';

globalThis.window = { devicePixelRatio: 1 };
globalThis.screen = { width: 1280, height: 760 };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { Entities } = await import('../../public/js/entities.js');
let seed = 0x87654321;
function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
const records = [];
const inputs = [
  { id: 0, x: 0, z: 0, y: -320, elevated: true, rot: -Math.PI, st: 255, hp: 1, maxHp: 100, bagN: 65535 },
  { id: 4294967295, x: 3276.75, z: 3276.75, y: 320, elevated: true, rot: Math.PI, st: 0, hp: 129999, maxHp: 130000, bagN: 65535 },
  { id: 20, x: 700, z: 300, y: 9, elevated: false, rot: 7.2, st: 4, hp: 65234, maxHp: 65001, bagN: 2 },
];
for (let i = 0; i < 300; i++) {
  const maxHp = [100, 65000, 65001, 130000, 999999][i % 5];
  inputs.push({ id: Math.floor(rnd() * 4294967296), x: rnd() * 3500, z: rnd() * 3500,
    y: (rnd() - 0.5) * 800, elevated: i % 2 === 0, rot: (rnd() - 0.5) * 40,
    st: Math.floor(rnd() * 256), hp: rnd() * maxHp, maxHp, bagN: Math.floor(rnd() * 70000) });
}
for (const u of inputs) {
  Game.prototype.encodeUnit(u);
  const bytes = Buffer.from(u._enc);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const scale = u.maxHp > 65000 ? Math.ceil(u.maxHp / 65000) : 1;
  records.push({ hex: bytes.toString('hex'), id: v.getUint32(0, true), x: v.getUint16(4, true) / POS_SCALE,
    z: v.getUint16(6, true) / POS_SCALE, y: v.getInt16(8, true) / 100, rotation: v.getInt16(10, true) / 10000,
    state: v.getUint8(12), hp: v.getUint16(13, true), bag: v.getUint16(15, true), maxHp: u.maxHp,
    health: Math.min(v.getUint16(13, true) * scale, u.maxHp) });
}
const scenarios = [
  { pushes: [[1, 10, 10]], queries: [0, 1, 5] },
  { pushes: [[1, 0, 0], [1.1, 1, 2], [1.2, 2, 3]], queries: [0, 1.05, 1.15, 1.2, 1.25, 1.8] },
  { pushes: [[1, 0, 0], [2, 1, 2]], queries: [1.1, 1.89, 1.95, 2.2] },
  { pushes: [[1, 0, 0], [1.1, 1, 1], [1.1, 2, 3], [1.09, 4, 5]], queries: [1, 1.05, 1.2] },
  { pushes: [[1, 0, 0], [1.1, 9, 0]], queries: [1.01, 1.09, 1.2] },
  { pushes: Array.from({ length: 15 }, (_, i) => [i * 0.1, i * 0.5, i * 0.1]), queries: [0.2, 0.75, 1.25, 1.5, 4] }
];
for (let i = 0; i < 200; i++) {
  let t = 10, x = 0, z = 0;
  const pushes = [];
  for (let j = 0; j < 12; j++) {
    t += j % 7 === 0 ? 0.7 : j % 5 === 0 ? 0 : 0.05 + rnd() * 0.25;
    x += (rnd() - 0.5) * (j % 9 === 0 ? 25 : 3);
    z += (rnd() - 0.5) * (j % 9 === 0 ? 25 : 3);
    pushes.push([t, x, z]);
  }
  scenarios.push({ pushes, queries: [9, 10.4, 11.2, t - 0.03, t + 0.1, t + 1] });
}
for (const sc of scenarios) {
  const unit = {};
  for (const [t, x, z] of sc.pushes) Entities.prototype.pushSnap(unit, t, x, z);
  sc.results = sc.queries.map(t => { const out = [0, 0]; Entities.prototype.snapPos(unit, t, out); return out; });
  sc.interval = unit.sdt || 0;
  sc.count = unit.sb.length / 3;
}
if (process.argv.length !== 3) throw new Error('Provide a fixture output file');
await writeFile(process.argv[2], JSON.stringify({ positionScale: POS_SCALE, records, scenarios }));
console.log(`Generated ${records.length} server records, ${scenarios.length} web interpolation scenarios`);
