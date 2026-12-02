import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeTerrain, referenceTerrain } from '../tools/unity-prototype/export-terrain.mjs';

test('terrain binary matches every original chunk attribute and triangle for multiple seeds and generations', () => {
  for (const [seed, gen] of [[12345, 3], [987, 1], [0, 2]]) {
    const { bytes, manifest } = encodeTerrain(seed, gen);
    const { chunks } = referenceTerrain(seed, gen);
    assert.equal(bytes.toString('ascii', 0, 4), 'KST1');
    assert.equal(bytes.readUInt32LE(8), seed);
    assert.equal(bytes.readUInt32LE(12), gen);
    assert.equal(bytes.readUInt32LE(24), chunks.length);
    let offset = 28;
    for (let j = 0; j < chunks.length; j++) {
      const start = offset, g = chunks[j].geometry;
      const n = bytes.readUInt32LE(offset), indices = bytes.readUInt32LE(offset + 4); offset += 8;
      assert.equal(n, g.getAttribute('position').count); assert.equal(indices, g.index.count);
      for (const key of ['position', 'normal', 'color']) for (const value of g.getAttribute(key).array) {
        assert.equal(bytes.readFloatLE(offset), value); offset += 4;
      }
      for (const index of g.index.array) { assert.equal(bytes.readUInt16LE(offset), index); offset += 2; }
      assert.equal(createHash('sha256').update(bytes.subarray(start, offset)).digest('hex'), manifest.chunks[j].sha256);
    }
    assert.equal(offset, bytes.length);
  }
});
