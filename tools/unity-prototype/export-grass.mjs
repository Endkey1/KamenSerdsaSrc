// Reference grass from the actual three.js buildGrass (the same seed 91731,
// per-chunk placement, obstruction grid and instance colours as the browser).
// Written as instances grouped into a small set of pre-coloured geometry
// variants: 27 tuft buckets (adaptive 3x3x3 grid over the actual tint range,
// colours premultiplied at export) + 5 exact flower colours - so Unity can
// render everything with the plain vertex-colour Lambert shader via
// Graphics.RenderMeshInstanced, exactly like the trees.
// Usage: node tools/unity-prototype/export-grass.mjs <output-directory> [seed] [gen]
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { World, HM_STEP } from '../../public/shared/terrain.js';
import { WORLD_SIZE } from '../../public/shared/data.js';

globalThis.window ??= { devicePixelRatio: 1 };
globalThis.screen ??= { width: 1280, height: 760 };
const { GameScene } = await import('../../public/js/scene.js');

export function referenceGrass(seed, gen) {
  const world = new World(seed, gen);
  const stub = { world, scene: { add() {} } };
  GameScene.prototype.buildGrass.call(stub);
  return { world, chunks: stub.grassChunks };
}

// Collect all instances: {x, y, z, rot, scale, color} in exact buildGrass order.
function collectInstances(chunks) {
  const list = [];
  for (const chunk of chunks) {
    for (const im of chunk.meshes) {
      const mats = im.instanceMatrix.array, cols = im.instanceColor.array;
      // buildGrass makes two meshes per chunk: the tuft (15 vertices) and the
      // flower (21 vertices); the flower flag itself is not stored on the mesh.
      const isFlower = im.geometry.getAttribute('position').count === 21;
      for (let k = 0; k < im.count; k++) {
        const m = k * 16;
        list.push({
          x: mats[m + 12], y: mats[m + 13], z: mats[m + 14],
          rot: Math.atan2(mats[m + 8], mats[m + 0]), // rotation around +Y
          scale: mats[m + 5], // uniform scale from the matrix Y basis
          color: [cols[k * 3], cols[k * 3 + 1], cols[k * 3 + 2]],
          geo: im.geometry, isFlower,
        });
      }
    }
  }
  return list;
}

function tuftBinIndex(c, ranges) {
  const idx = [];
  for (let i = 0; i < 3; i++) {
    const [lo, hi] = ranges[i];
    const t = hi > lo ? Math.floor((c[i] - lo) / (hi - lo) * 3) : 0;
    idx.push(Math.max(0, Math.min(2, t)));
  }
  return idx[0] * 9 + idx[1] * 3 + idx[2];
}

export function encodeGrass(seed, gen) {
  const { world, chunks } = referenceGrass(seed, gen);
  const all = collectInstances(chunks);
  if (all.length === 0) throw new Error('buildGrass produced no instances');
  const tufts = all.filter(i => !i.isFlower), flowers = all.filter(i => i.isFlower);

  // Adaptive 3x3x3 colour grid over the actual tuft tint range.
  const ranges = [0, 1, 2].map(i => {
    let lo = Infinity, hi = -Infinity;
    for (const t of tufts) { const v = t.color[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo, hi];
  });
  const binCenter = (b, i) => {
    const [lo, hi] = ranges[i];
    return lo + ((b + 0.5) / 3) * (hi - lo);
  };

  // Mark flower variant ids (exact instance colours, up to 5 palettes).
  const flowerIds = new Map(); // color key -> id
  for (const f of flowers) {
    const key = f.color.map(v => Math.round(v * 10000)).join(',');
    if (!flowerIds.has(key)) flowerIds.set(key, flowerIds.size);
  }
  if (flowerIds.size > 5) throw new Error('More flower colours than expected: ' + flowerIds.size);

  // Geometry per variant: shared geometry with colours premultiplied.
  const TUFT_BASE = 27, FLOWER_BASE = 0;
  const variants = [];
  for (let b = 0; b < 27; b++) {
    const cx = b % 3, cy = Math.floor(b / 3) % 3, cz = Math.floor(b / 9);
    variants.push({ id: TUFT_BASE + b, geo: tufts[0].geo, scale: [binCenter(cx, 0), binCenter(cy, 1), binCenter(cz, 2)] });
  }
  for (const [key, n] of flowerIds) {
    const f = flowers.find(ff => ff.color.map(v => Math.round(v * 10000)).join(',') === key);
    variants.push({ id: FLOWER_BASE + n, geo: f.geo, scale: f.color, isFlower: true });
  }

  // Assign instance -> variant id, then remap ids to a dense 0..N-1 order.
  for (const inst of all) {
    if (inst.isFlower) {
      const key = inst.color.map(v => Math.round(v * 10000)).join(',');
      inst.variant = FLOWER_BASE + flowerIds.get(key);
    } else {
      inst.variant = TUFT_BASE + tuftBinIndex(inst.color, ranges);
    }
  }

  // Model data: geometry transformed by nothing (instance matrices at render);
  // vertex colours premultiplied by the variant colour.
  const models = variants.map(v => {
    const g = v.geo, p = g.getAttribute('position'), c = g.getAttribute('color');
    const verts = [];
    for (let i = 0; i < p.count; i++) {
      verts.push(p.array[i * 3], p.array[i * 3 + 1], p.array[i * 3 + 2], 0, 1, 0,
        c.array[i * 3] * v.scale[0], c.array[i * 3 + 1] * v.scale[1], c.array[i * 3 + 2] * v.scale[2]);
    }
    return { id: v.id, verts, isFlower: !!v.isFlower };
  });
  // Dense ids 0..N-1
  const idMap = new Map();
  models.forEach((m, i) => idMap.set(m.id, i));

  // Header: 'KSG1', v1, seed, gen, worldSize | models: u8 count, per model
  // u32 vertCount + verts (9 f32) | instances: u32 count, per instance
  // 5 f32 (x,y,z,rot,scale) + u8 dense model id. Instances in buildGrass order.
  const head = Buffer.alloc(20);
  head.write('KSG1', 0, 'ascii'); head.writeUInt32LE(1, 4); head.writeUInt32LE(world.seed, 8);
  head.writeUInt32LE(world.gen, 12); head.writeUInt32LE(WORLD_SIZE, 16);
  const modelBufs = models.map(m => {
    const b = Buffer.alloc(4 + m.verts.length * 4);
    b.writeUInt32LE(m.verts.length / 9, 0);
    m.verts.forEach((v, i) => b.writeFloatLE(v, 4 + i * 4));
    return b;
  });
  const instBuf = Buffer.allocUnsafe(4 + all.length * 21);
  instBuf.writeUInt32LE(all.length, 0);
  let off = 4;
  for (const inst of all) {
    instBuf.writeFloatLE(inst.x, off); instBuf.writeFloatLE(inst.y, off + 4);
    instBuf.writeFloatLE(inst.z, off + 8); instBuf.writeFloatLE(inst.rot, off + 12);
    instBuf.writeFloatLE(inst.scale, off + 16);
    instBuf.writeUInt8(idMap.get(inst.variant), off + 20);
    off += 21;
  }
  const bytes = Buffer.concat([head, Buffer.from([models.length]), ...modelBufs, instBuf]);
  const manifest = { version: 1, kind: 'grass', seed: world.seed, gen: world.gen, worldSize: WORLD_SIZE,
    models: models.map(m => ({ id: idMap.get(m.id), vertices: m.verts.length / 9, isFlower: m.isFlower })),
    instances: all.length, tuftBuckets: 27, flowerVariants: flowerIds.size,
    tintRanges: ranges, note: 'Instances from the real buildGrass (seed 91731). 27 tuft colour buckets (adaptive 3x3x3) + exact flower colours. No wind sway, season tinting or camera-distance fade yet.' };
  return { bytes, manifest };
}

async function main() {
  const [dir, seedArg = '12345', genArg = '3'] = process.argv.slice(2);
  if (!dir || process.argv.length > 5 || !/^\d+$/.test(seedArg) || !/^[123]$/.test(genArg) || Number(seedArg) > 0xffffffff) throw new Error('Usage: node tools/unity-prototype/export-grass.mjs <directory> [uint32-seed] [gen 1..3]');
  const output = resolve(dir);
  const { bytes, manifest } = encodeGrass(Number(seedArg), Number(genArg));
  await writeFile(join(output, 'grass.kst'), bytes, { flag: 'wx' });
  await writeFile(join(output, 'grass-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  console.log(`Exported ${manifest.instances} grass instances in ${manifest.models.length} variants, seed ${manifest.seed}; ${output}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
