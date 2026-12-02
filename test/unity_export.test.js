import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { exportBuilding, makeReferenceBuilding } from '../tools/unity-prototype/export-building.mjs';

function meshes(root) {
  const result = [];
  root.traverse(o => { if (o.isMesh && o.visible) result.push(o); });
  return result;
}

test('prototype GLB contains the actual stone warehouse geometry and vertex colors', async () => {
  const original = makeReferenceBuilding();
  const bytes = await exportBuilding();
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const loaded = await new GLTFLoader().parseAsync(data, '');
  const a = meshes(original), b = meshes(loaded.scene);
  assert.equal(a.length, 1);
  assert.equal(b.length, a.length);
  for (const name of ['position', 'normal', 'color']) {
    const actual = b[0].geometry.getAttribute(name);
    const expected = a[0].geometry.getAttribute(name);
    assert.ok(actual && expected, `missing ${name}`);
    assert.equal(actual.itemSize, expected.itemSize);
    assert.deepEqual(actual.array, expected.array, `${name} differs`);
  }
  original.updateMatrixWorld(true);
  loaded.scene.updateMatrixWorld(true);
  const boxA = new THREE.Box3().setFromObject(original);
  const boxB = new THREE.Box3().setFromObject(loaded.scene);
  assert.ok(boxA.min.distanceTo(boxB.min) < 1e-5);
  assert.ok(boxA.max.distanceTo(boxB.max) < 1e-5);
});
