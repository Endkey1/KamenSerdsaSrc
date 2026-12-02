// The grass pack (grass.kst) must be a deterministic binary export of the
// real buildGrass: same instances on every run, parseable header, sane counts.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exporter = resolve(repo, 'tools/unity-prototype/export-grass.mjs');

function exportOnce(dir) {
  const r = spawnSync(process.execPath, [exporter, dir, '12345', '3'], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, 'exporter failed: ' + r.stderr);
  return readFileSync(join(dir, 'grass.kst'));
}

test('grass pack exports deterministically and parses', () => {
  const a = mkdtempSync(join(tmpdir(), 'ks-grass-a-'));
  const b = mkdtempSync(join(tmpdir(), 'ks-grass-b-'));
  try {
    const bufA = exportOnce(a);
    const bufB = exportOnce(b);
    assert.equal(createHash('sha256').update(bufA).digest('hex'), createHash('sha256').update(bufB).digest('hex'), 'two runs differ');

    assert.equal(bufA.toString('ascii', 0, 4), 'KSG1', 'bad magic');
    assert.equal(bufA.readUInt32LE(4), 1, 'bad version');
    assert.equal(bufA.readUInt32LE(8), 12345, 'bad seed');
    assert.equal(bufA.readUInt32LE(12), 3, 'bad gen');
    assert.equal(bufA.readUInt32LE(16), 2688, 'bad world size');

    let at = 20;
    const modelCount = bufA.readUInt8(at); at += 1;
    assert.equal(modelCount, 32, 'expected 27 tuft buckets + 5 flower colours');
    let totalVerts = 0;
    for (let m = 0; m < modelCount; m++) {
      const verts = bufA.readUInt32LE(at); at += 4;
      assert.ok(verts === 15 || verts === 21, 'tuft has 15 verts, flower 21: model ' + m + ' has ' + verts);
      totalVerts += verts;
      for (let v = 0; v < verts * 9; v++) assert.ok(Number.isFinite(bufA.readFloatLE(at + v * 4)), 'non-finite vertex');
      at += verts * 36;
    }
    const instanceCount = bufA.readUInt32LE(at); at += 4;
    assert.ok(instanceCount > 200000, 'unexpectedly few grass instances: ' + instanceCount);
    assert.equal(at + instanceCount * 21, bufA.length, 'size mismatch');
    let tufts = 0, flowers = 0;
    for (let i = 0; i < instanceCount; i++) {
      const rec = at + i * 21;
      const model = bufA.readUInt8(rec + 20);
      assert.ok(model < modelCount, 'instance model id out of range');
      for (let f = 0; f < 5; f++) assert.ok(Number.isFinite(bufA.readFloatLE(rec + f * 4)), 'non-finite instance');
      if (model >= 27) flowers++; else tufts++;
    }
    assert.ok(tufts > 200000, 'unexpectedly few tufts: ' + tufts);
    assert.ok(flowers > 1000, 'unexpectedly few flowers: ' + flowers);
    // Grass follows the buildGrass rules: nothing below h=1.6 (the y is h-0.04).
    let minY = Infinity;
    for (let i = 0; i < instanceCount; i++) {
      const rec = at + i * 21;
      const y = bufA.readFloatLE(rec + 4);
      if (y < minY) minY = y;
    }
    assert.ok(minY > 1.0, 'grass below the shore line: minY=' + minY.toFixed(2));
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});
