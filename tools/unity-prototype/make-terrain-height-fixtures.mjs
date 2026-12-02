// Sample World.height (terrain only, without bridges/mines) for C# HeightAt tests.
import { writeFile } from 'node:fs/promises';
import { World } from '../../public/shared/terrain.js';

const seed = 12345, gen = 3;
const world = new World(seed, gen);
const points = [];
// Deterministic pseudo-random points plus grid/edge cases.
let s = 123456789;
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
for (let i = 0; i < 500; i++) points.push([rnd() * 2688, rnd() * 2688]);
points.push([0, 0], [6, 6], [2682, 2682], [2688, 2688], [1344, 1344], [1347, 1350], [3, 3], [2687.9, 0.1]);
const out = points.map(([x, z]) => ({ x, z, h: world.height(x, z) }));
if (!process.argv[2]) throw new Error('Specify output JSON');
await writeFile(process.argv[2], JSON.stringify(out), { flag: 'wx' });
console.log(`${out.length} terrain height samples from original World`);
