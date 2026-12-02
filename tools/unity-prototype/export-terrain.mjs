// Reference terrain from the actual three.js world/terrain builders.
// Usage: node tools/unity-prototype/export-terrain.mjs <new-output-directory> [seed] [gen]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { World, HM_STEP } from '../../public/shared/terrain.js';
import { WORLD_SIZE } from '../../public/shared/data.js';
import { exportBuilding } from './export-building.mjs';

globalThis.window ??= { devicePixelRatio: 1 };
globalThis.screen ??= { width: 1280, height: 760 };
const { GameScene } = await import('../../public/js/scene.js');

export function referenceTerrain(seed, gen) {
  const world = new World(seed, gen);
  const stub = { world, scene: { add() {} } };
  GameScene.prototype.buildTerrain.call(stub);
  return { world, chunks: stub.terrainChunks };
}
function chunkBytes(mesh) {
  const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color'), ix = g.index;
  if (!p || !n || !c || !ix || p.itemSize !== 3 || n.count !== p.count || c.count !== p.count || p.count > 65535) throw new Error('Unexpected terrain geometry');
  const out = Buffer.allocUnsafe(8 + p.count * 9 * 4 + ix.count * 2);
  out.writeUInt32LE(p.count, 0); out.writeUInt32LE(ix.count, 4);
  let off = 8;
  for (const attr of [p, n, c]) for (const v of attr.array) { if (!Number.isFinite(v)) throw new Error('Non-finite terrain attribute'); out.writeFloatLE(v, off); off += 4; }
  for (const v of ix.array) { if (v >= p.count) throw new Error('Invalid terrain index'); out.writeUInt16LE(v, off); off += 2; }
  if (off !== out.length) throw new Error('Unexpected chunk size');
  return out;
}
export function encodeTerrain(seed, gen) {
  const { world, chunks } = referenceTerrain(seed, gen);
  const head = Buffer.alloc(28);
  head.write('KST1', 0, 'ascii'); head.writeUInt32LE(1, 4); head.writeUInt32LE(world.seed, 8);
  head.writeUInt32LE(world.gen, 12); head.writeUInt32LE(WORLD_SIZE, 16); head.writeUInt32LE(HM_STEP, 20); head.writeUInt32LE(chunks.length, 24);
  const parts = chunks.map(chunkBytes);
  const manifest = { version: 1, seed: world.seed, gen: world.gen, worldSize: WORLD_SIZE, step: HM_STEP,
    chunks: parts.map((b, i) => ({ vertices: chunks[i].geometry.getAttribute('position').count, indices: chunks[i].geometry.index.count, sha256: createHash('sha256').update(b).digest('hex') })),
    note: 'Reference terrain only. No server changes, live generation, water, grass, original shaders, dynamic world or Unity verification.' };
  return { bytes: Buffer.concat([head, ...parts]), manifest };
}
async function main() {
  const [dir, seedArg = '12345', genArg = '3'] = process.argv.slice(2);
  if (!dir || process.argv.length > 5 || !/^\d+$/.test(seedArg) || !/^[123]$/.test(genArg) || Number(seedArg) > 0xffffffff) throw new Error('Usage: node tools/unity-prototype/export-terrain.mjs <new-directory> [uint32-seed] [gen 1..3]');
  const output = resolve(dir);
  await mkdir(output, { recursive: false });
  const { bytes, manifest } = encodeTerrain(Number(seedArg), Number(genArg));
  await writeFile(join(output, 'terrain.kst'), bytes, { flag: 'wx' });
  await writeFile(join(output, 'terrain-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  await writeFile(join(output, 'warehouse.glb'), await exportBuilding(), { flag: 'wx' });
  console.log(`Exported ${manifest.chunks.length} original terrain chunks, seed ${manifest.seed}; ${output}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
