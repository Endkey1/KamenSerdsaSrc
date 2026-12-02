// Bakes the exact three.js geometries used by the browser client (oak/pine/
// birch/ancient trees, rock, iron/gold/emerald/diamond/obsidian veins, bush,
// berries, sapling — models.js, high-poly variants) plus the resource instance
// transforms for one seed into binary packs rendered 1:1 by
// unity-client/Assets/Scripts/World/ReferenceWorld.cs.
// Usage: node tools/unity-prototype/export-models-pack.mjs <new-directory> [seed] [gen]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { World } from '../../public/shared/terrain.js';
import { K } from '../../public/shared/data.js';
import { treeGeometries, rockGeometries } from '../../public/js/models.js';

globalThis.window ??= { devicePixelRatio: 1 };
globalThis.screen ??= { width: 1280, height: 760 };

const NAMES = new Map([
  [0, 'tree-oak'], [1, 'tree-pine'], [2, 'tree-birch'], [3, 'tree-ancient'],
  [4, 'rock'], [5, 'iron'], [6, 'gold'], [7, 'bush'], [9, 'sapling'],
  [10, 'emerald'], [11, 'diamond'], [12, 'obsidian'], ['berries', 'berries'],
]);
const ORES = new Set([K.ROCK, K.IRON, K.GOLD, K.EMERALD, K.DIAMOND, K.OBSIDIAN]);
const BERRY_KIND = 13; // C# side: berries layer shares the bush transform

function meshBytes(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color;
  if (!p || !n || !c || p.itemSize !== 3 || n.itemSize !== 3 || c.itemSize !== 3) throw new Error('Unexpected model geometry');
  // GB geometries are non-indexed; write a trivial index so the Unity side has
  // a single code path (Mesh.SetTriangles with 0..count-1).
  const indices = geo.index ? geo.index.array : Array.from({ length: p.count }, (_, i) => i);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(p.count, 0);
  head.writeUInt32LE(indices.length, 4);
  const parts = [head];
  for (const attr of [p, n, c]) parts.push(Buffer.from(attr.array.buffer, attr.array.byteOffset, attr.array.length * 4));
  const idx = Buffer.alloc(indices.length * 4);
  for (let i = 0; i < indices.length; i++) { if (indices[i] >= p.count) throw new Error('Index out of range'); idx.writeUInt32LE(indices[i], i * 4); }
  parts.push(idx);
  return Buffer.concat(parts);
}

function entryBytes(name, geo) {
  const n = Buffer.from(name, 'ascii');
  if (n.length > 255) throw new Error('Model name too long');
  const head = Buffer.alloc(1);
  head.writeUInt8(n.length, 0);
  return Buffer.concat([head, n, meshBytes(geo)]);
}

function exportModels() {
  const geos = Object.assign({}, treeGeometries(), rockGeometries());
  const parts = [Buffer.from('KMP1', 'ascii'), Buffer.alloc(4)];
  const countAt = parts.length - 1;
  parts[countAt].writeUInt32LE(0, 0);
  let count = 0;
  for (const [key, name] of NAMES) {
    const geo = geos[key];
    if (!geo || !geo.high) throw new Error('Missing geometry for kind ' + key);
    parts.push(entryBytes(name, geo.high));
    count++;
  }
  parts[countAt].writeUInt32LE(count, 0);
  return Buffer.concat(parts);
}

// Port of scene.js ResourceField.matrixFor: instance placement must match the
// browser exactly (y at ground minus 0.05, ore scale follows remaining amount).
function instancesBytes(seed, gen) {
  const world = new World(seed, gen);
  const list = [];
  for (const r of world.resources) {
    if (r.k === K.MINE) continue;
    if (r.k !== K.SAPLING && r.amt <= 0) continue; // writeInstance hides these
    let s = r.s;
    if (ORES.has(r.k) && r.max > 0) s *= 0.55 + 0.45 * Math.max(0, r.amt) / r.max;
    const inst = { k: r.k, x: r.x, y: world.height(r.x, r.z) - 0.05, z: r.z, rot: r.rot, s };
    list.push(inst);
    if (r.k === K.BUSH) list.push({ k: BERRY_KIND, x: r.x, y: inst.y, z: r.z, rot: r.rot, s });
  }
  const head = Buffer.alloc(16);
  head.write('KRS1', 0, 'ascii');
  head.writeUInt32LE(1, 4);
  head.writeUInt32LE(world.seed, 8);
  head.writeUInt32LE(world.gen, 12);
  const count = Buffer.alloc(4);
  count.writeUInt32LE(list.length, 0);
  const body = Buffer.alloc(list.length * 21); // u8 kind + f32 x/y/z/rot/s
  let off = 0;
  for (const inst of list) {
    body.writeUInt8(inst.k, off); off += 1;
    for (const v of [inst.x, inst.y, inst.z, inst.rot, inst.s]) { if (!Number.isFinite(v)) throw new Error('Non-finite instance value'); body.writeFloatLE(v, off); off += 4; }
  }
  if (off !== body.length) throw new Error('Instance pack size mismatch');
  return Buffer.concat([head, count, body]);
}

export function encodePacks(seed, gen) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('seed must be a uint32');
  if (!Number.isInteger(gen) || gen < 1 || gen > 3) throw new Error('gen must be 1..3');
  return { models: exportModels(), instances: instancesBytes(seed, gen) };
}

async function main() {
  const [dir, seedArg = '12345', genArg = '3'] = process.argv.slice(2);
  if (!dir || process.argv.length > 5 || !/^\d+$/.test(seedArg) || !/^[123]$/.test(genArg) || Number(seedArg) > 0xffffffff) throw new Error('Usage: node tools/unity-prototype/export-models-pack.mjs <new-directory> [uint32-seed] [gen 1..3]');
  const output = resolve(dir);
  await mkdir(output, { recursive: true }); // runs after export-terrain into the same folder; files use 'wx' so nothing is overwritten
  const { models, instances } = encodePacks(Number(seedArg), Number(genArg));
  await writeFile(join(output, 'models.kst'), models, { flag: 'wx' });
  await writeFile(join(output, 'resources.kst'), instances, { flag: 'wx' });
  console.log(`Exported models.kst (${models.length} B) + resources.kst (${instances.length} B), seed ${seedArg} gen ${genArg}; ${output}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
