import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BUILDINGS, CARRIAGES, UNIT_CLASS, FACTION_COLORS, ITEMS, BOSS_ORDER } from '../public/shared/data.js';
import { catalogue, makeUnit, makeBuilding } from '../tools/unity-prototype/export-models.mjs';
import { RES_MODELS } from '../public/js/thumbs.js';
import { exportObject } from '../tools/unity-prototype/gltf.mjs';

async function load(bytes) {
  return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}
function findSkin(scene) {
  let skin;
  scene.traverse(o => { if (o.isSkinnedMesh) skin = o; });
  return skin;
}

test('catalogue covers game building types, base levels, units, equipment and transport', () => {
  const jobs = catalogue();
  const paths = new Set(jobs.map(j => j.path));
  assert.equal(paths.size, jobs.length);
  for (const id of Object.keys(BUILDINGS)) {
    if (['path', 'sapling_plant', 'bridge', 'mtn_ladder'].includes(id)) continue;
    assert.ok(paths.has(`buildings/${id}.glb`), id);
  }
  for (let i = 1; i <= 25; i++) assert.ok(paths.has(`base/level_${String(i).padStart(2, '0')}.glb`));
  for (const id of Object.keys(CARRIAGES)) assert.ok(paths.has(`carriages/${id}.glb`), id);
  for (const cls of Object.keys(UNIT_CLASS)) for (let i = 0; i < FACTION_COLORS.length; i++) for (let h = 0; h < 5; h++)
    assert.ok(paths.has(`units/${cls}/faction_${i}_hair_${h}.glb`));
  for (const [id, item] of Object.entries(ITEMS)) if (['hand', 'armor', 'pack', 'feet'].includes(item.slot))
    assert.ok(paths.has(`equipment/${id}.glb`), id);
  for (const id of BOSS_ORDER) {
    assert.ok(paths.has(`bosses/${id}.glb`));
    assert.ok(paths.has(`boss_lod/${id}.glb`));
  }
  for (const id of Object.keys(RES_MODELS)) assert.ok(paths.has(`ui_resources/${id}.glb`), id);
  for (const p of ['unit_lod/faction_1_hair_0.glb', 'creatures/wolf.glb', 'special/bridge.glb', 'special/mountain_ladder.glb', 'special/monument.glb', 'resources/berries_high.glb', 'resources/9_high.glb']) assert.ok(paths.has(p), p);
});

test('equipped unit skeleton survives glTF and deforms like the original', async () => {
  const model = makeUnit({ color: '#3b7dd8', cls: 'normal', hair: 2, hand: 'iron_axe', armor: 'iron_armor', pack: 'medium_pack', feet: 'wicker_slippers' });
  const bytes = await exportObject(model.root);
  const gltf = await load(bytes);
  const skin = findSkin(gltf.scene);
  assert.ok(skin);
  const expectedNames = ['inner', 'legL', 'legR', 'armL', 'armR', 'handR', 'handL'];
  assert.deepEqual(skin.skeleton.bones.map(b => b.name), expectedNames);
  assert.deepEqual(skin.geometry.attributes.position.array, model.skin.geometry.attributes.position.array);
  assert.deepEqual(skin.geometry.attributes.color.array, model.skin.geometry.attributes.color.array);
  for (const [name, angle] of [['legL', 0.3], ['legR', -0.2], ['armR', 0.8], ['armL', -0.4], ['handR', 0.2]]) {
    model[name].rotation.x += angle;
    skin.skeleton.bones.find(b => b.name === name).rotation.x += angle;
  }
  model.root.updateMatrixWorld(true);
  gltf.scene.updateMatrixWorld(true);
  const attr = model.skin.geometry.attributes.position;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < attr.count; i++) {
    a.fromBufferAttribute(attr, i); b.copy(a);
    model.skin.applyBoneTransform(i, a); skin.applyBoneTransform(i, b);
    assert.ok(a.distanceTo(b) < 1e-5, `vertex ${i} differs`);
  }
});

test('unit combinations reject invalid item ids and slots', () => {
  assert.throws(() => makeUnit({ pack: 'leather_pack' }), /Invalid pack/);
  assert.throws(() => makeUnit({ hand: 'medium_pack' }), /Invalid hand/);
  assert.throws(() => makeUnit({ hair: 5 }), /hair/);
});

test('custom buildings accept valid world parameters and reject unknown types', async () => {
  assert.throws(() => makeBuilding({ type: 'bridge' }), /No fixed/);
  assert.throws(() => makeBuilding({ type: 'not_a_building' }), /No fixed/);
  const g = await load(await exportObject(makeBuilding({ type: 'tower', color: '#d9534f', seed: 123, onTop: true })));
  assert.equal(g.scene.getObjectByName('tower')?.name, 'tower');
});

test('representative static, multi-part and procedural models open as glTF', async () => {
  const jobs = catalogue();
  for (const path of ['buildings/gate.glb', 'buildings/catapult.glb', 'base/level_25.glb', 'carriages/coach.glb', 'carriages/ram_iron.glb', 'bosses/dragon.glb'.replace('dragon', 'drake'), 'creatures/wolf.glb', 'resources/berries_high.glb', 'mines/obsidian_custom.glb', 'special/bridge.glb']) {
    const job = jobs.find(j => j.path === path);
    assert.ok(job, path);
    const obj = await load(await exportObject(job.build()));
    let meshes = 0;
    obj.scene.traverse(o => { if (o.isMesh) { meshes++; assert.ok(o.geometry.getAttribute('position')?.count > 0, path); } });
    assert.ok(meshes > 0, path);
  }
});
