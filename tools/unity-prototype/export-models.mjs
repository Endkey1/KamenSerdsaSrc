// Export reference variants from the actual game's procedural model constructors.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { BUILDINGS, CARRIAGES, UNIT_CLASS, FACTION_COLORS, ITEMS, BOSS_ORDER } from '../../public/shared/data.js';
import { createBuildingModel, createCarriageModel, createUnitModel, setUnitEquipment,
  createBossModel, createWolfModel, createMineModel, createBridgeModel, createMonumentModel,
  treeGeometries, rockGeometries, toolMesh, heartStoneGeometry, lootGeometry, cloudGeometry,
  vcMat, rockMat, heartMat } from '../../public/js/models.js';
import { RES_MODELS } from '../../public/js/thumbs.js';
import { exportObject, nameParts } from './gltf.mjs';

const COLOR = '#3b7dd8';
const NO_FIXED_MODEL = new Set(['path', 'sapling_plant', 'bridge', 'mtn_ladder']);
const EQUIPMENT_SLOTS = ['hand', 'armor', 'pack', 'feet'];

export function makeUnit({ color = COLOR, cls = 'normal', hair = 0, hand = null,
  armor = null, pack = null, feet = null } = {}) {
  if (!Object.hasOwn(UNIT_CLASS, cls)) throw new Error(`Unknown unit class: ${cls}`);
  if (!Number.isInteger(hair) || hair < 0 || hair > 4) throw new Error('hair must be an integer from 0 to 4');
  if (!/^#[\da-f]{6}$/i.test(color)) throw new Error('color must be #RRGGBB');
  for (const [slot, id] of Object.entries({ hand, armor, pack, feet })) {
    if (id !== null && (!Object.hasOwn(ITEMS, id) || ITEMS[id].slot !== slot))
      throw new Error(`Invalid ${slot} item: ${id}`);
  }
  const model = createUnitModel(color, cls, hair);
  setUnitEquipment(model, hand, armor, pack, feet);
  nameParts(model);
  model.root.name = 'unit';
  return model;
}

function named(root, name, parts) {
  root.name = name;
  nameParts(parts);
  return root;
}

export function makeBuilding({ type, color = COLOR, level = 1, seed = 3, onTop = false, tro = null } = {}) {
  if (type !== 'base' && (!Object.hasOwn(BUILDINGS, type) || NO_FIXED_MODEL.has(type)))
    throw new Error(`No fixed building model for type: ${type}`);
  if (!/^#[\da-f]{6}$/i.test(color)) throw new Error('color must be #RRGGBB');
  if (!Number.isInteger(level) || level < 1 || level > 25) throw new Error('level must be an integer from 1 to 25');
  if (!Number.isSafeInteger(seed)) throw new Error('seed must be an integer');
  if (typeof onTop !== 'boolean') throw new Error('onTop must be boolean');
  if (tro !== null && (typeof tro !== 'object' || Array.isArray(tro) || !/^#[\da-f]{6}$/i.test(tro.c)))
    throw new Error('tro must be null or an object with c: #RRGGBB');
  const model = createBuildingModel(type, { color, level, seed, onTop, tro });
  return named(model.group, type, model.parts);
}

// Each job has a stable relative filename and a fresh model factory. Trees/rocks
// are created once per catalogue; their geometries are shared and never mutated.
export function catalogue() {
  const jobs = [];
  const add = (path, category, build, parameters = {}) => jobs.push({ path, category, build, parameters });
  for (const type of Object.keys(BUILDINGS)) {
    if (NO_FIXED_MODEL.has(type)) continue;
    add(`buildings/${type}.glb`, 'building', () => {
      const model = createBuildingModel(type, { color: COLOR, level: 1, seed: 3 });
      return named(model.group, type, model.parts);
    }, { type, color: COLOR, seed: 3 });
  }
  for (let level = 1; level <= 25; level++) {
    add(`base/level_${String(level).padStart(2, '0')}.glb`, 'base', () => {
      const model = createBuildingModel('base', { color: COLOR, level, seed: 3 });
      return named(model.group, `base_level_${level}`, model.parts);
    }, { level, color: COLOR, seed: 3 });
  }
  for (const type of Object.keys(CARRIAGES)) add(`carriages/${type}.glb`, 'carriage', () => {
    const model = createCarriageModel(type, COLOR);
    return named(model.group, type, model.parts);
  }, { type, color: COLOR });
  for (const cls of Object.keys(UNIT_CLASS)) for (const [colorIndex, color] of FACTION_COLORS.entries()) for (let hair = 0; hair < 5; hair++) {
    const params = { cls, color, hair };
    add(`units/${cls}/faction_${colorIndex}_hair_${hair}.glb`, 'unit', () => makeUnit(params).root, params);
  }
  // Hidden low-detail models are exported separately. Other unit classes use
  // the same low geometry and their own root scale.
  for (const [colorIndex, color] of FACTION_COLORS.entries()) for (let hair = 0; hair < 5; hair++) {
    add(`unit_lod/faction_${colorIndex}_hair_${hair}.glb`, 'unit_lod', () => {
      const m = makeUnit({ color, hair });
      return named(new THREE.Mesh(m.low.geometry, m.low.material), 'unit_lod');
    }, { color, hair });
  }
  // Equipment reference: each item individually on one normal unit; arbitrary
  // combinations are generated on demand, not assumed to be interchangeable GLBs.
  for (const [id, item] of Object.entries(ITEMS)) if (EQUIPMENT_SLOTS.includes(item.slot)) {
    const params = { [item.slot]: id };
    add(`equipment/${id}.glb`, 'equipment', () => makeUnit(params).root, { ...params, cls: 'normal', color: COLOR, hair: 0 });
  }
  for (const [id, item] of Object.entries(ITEMS)) if (item.slot === 'hand') {
    add(`tools/${id}.glb`, 'tool', () => named(toolMesh(id), id), { id });
  }
  for (const id of BOSS_ORDER) add(`bosses/${id}.glb`, 'boss', () => {
    const model = createBossModel(id); nameParts(model); return named(model.root, id);
  }, { id, scale: 6 });
  for (const id of BOSS_ORDER) add(`boss_lod/${id}.glb`, 'boss_lod', () => {
    const model = createBossModel(id);
    const root = new THREE.Group(); root.scale.copy(model.root.scale);
    root.add(new THREE.Mesh(model.low.geometry, model.low.material));
    return named(root, `${id}_lod`);
  }, { id, scale: 6 });
  add('creatures/wolf.glb', 'creature', () => { const model = createWolfModel(); nameParts(model); return named(model.root, 'wolf'); });
  for (const [id, factory] of Object.entries(RES_MODELS))
    add(`ui_resources/${id}.glb`, 'ui_resource', () => named(factory(), `ui_${id}`), { id });
  const geos = { ...treeGeometries(), ...rockGeometries() };
  for (const [id, lods] of Object.entries(geos)) for (const lod of ['high', 'low']) if (lods[lod]) {
    add(`resources/${id}_${lod}.glb`, 'resource', () => named(new THREE.Mesh(lods[lod], id <= 3 ? vcMat : rockMat), `resource_${id}_${lod}`), { id, lod });
  }
  for (const ore of ['stone', 'iron', 'gold', 'emerald', 'diamond', 'obsidian']) for (const custom of [false, true]) {
    const params = { x: 0, z: 0, h0: 0, dx: 0, dz: 1, custom };
    add(`mines/${ore}_${custom ? 'custom' : 'natural'}.glb`, 'mine', () => named(createMineModel(params, ore), `mine_${ore}`), { ore, custom });
  }
  for (const lad of [false, true]) {
    const params = { ax: 0, az: 0, bz: 10, dx: 0, dz: 1, len: 10, samples: lad ? [0, 1, 2] : [0, 0, 0], lad };
    add(`special/${lad ? 'mountain_ladder' : 'bridge'}.glb`, 'procedural_sample', () => named(createBridgeModel(params), lad ? 'mountain_ladder' : 'bridge'), params);
  }
  add('special/monument.glb', 'procedural_sample', () => { const model = createMonumentModel(); return named(model.group, 'monument', model.parts); }, { terrain: 'flat' });
  add('special/heart.glb', 'special', () => named(new THREE.Mesh(heartStoneGeometry(), heartMat), 'heart'));
  add('special/loot.glb', 'special', () => named(new THREE.Mesh(lootGeometry(), vcMat), 'loot'));
  add('special/cloud.glb', 'procedural_sample', () => named(new THREE.Mesh(cloudGeometry(3), vcMat), 'cloud'), { seed: 3 });
  return jobs;
}

async function writeNew(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: 'wx' });
}

async function main(args) {
  if (args[0] === '--unit' || args[0] === '--building') {
    const unit = args[0] === '--unit';
    if (args.length !== 3) throw new Error('Usage: --unit|--building <output.glb> <JSON parameters>');
    const [path, json] = args.slice(1);
    if (!path.toLowerCase().endsWith('.glb')) throw new Error('Output must end with .glb');
    const params = JSON.parse(json);
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Parameters must be a JSON object');
    const allowed = unit ? ['cls', 'color', 'hair', ...EQUIPMENT_SLOTS] : ['type', 'color', 'level', 'seed', 'onTop', 'tro'];
    for (const key of Object.keys(params)) if (!allowed.includes(key)) throw new Error(`Unknown parameter: ${key}`);
    const object = unit ? makeUnit(params).root : makeBuilding(params);
    await writeNew(resolve(path), await exportObject(object));
    console.log(`Экспортировано: ${path}`);
    return;
  }
  if (args.length !== 1) throw new Error('Usage: node tools/unity-prototype/export-models.mjs <new-output-directory>');
  const output = resolve(args[0]);
  // Require a new directory, so a repeat or interrupted run never overwrites assets.
  await mkdir(output, { recursive: false });
  const jobs = catalogue();
  const entries = [], errors = [];
  for (const job of jobs) {
    try {
      const data = await exportObject(job.build());
      await writeNew(resolve(output, job.path), data);
      entries.push({ path: job.path, category: job.category, parameters: job.parameters, bytes: data.length });
    } catch (error) {
      errors.push({ path: job.path, error: String(error?.stack || error) });
      console.error(`Ошибка ${job.path}: ${error.message}`);
    }
  }
  const manifest = { version: 1, description: 'Reference geometry only; not a complete Unity port.',
    limitations: ['Materials and shaders are approximated; animation is not exported.',
      'Buildings, mines and bridges have procedural variations; samples are not exhaustive.',
      'Equipment files contain a complete unit with one item; generate combinations with --unit.',
      'Other hidden meshes and dynamic effects are omitted; unit and boss LODs are exported separately.',
      'GLTFExporter normalizes non-unit normals as required by glTF; Unity visual parity remains unverified.'],
    skipped: { path: 'removed path, no fixed building model', sapling_plant: 'resource sapling, see resources/9_*.glb',
      bridge: 'sample in special/bridge.glb', mtn_ladder: 'sample in special/mountain_ladder.glb' }, entries, errors };
  await writeNew(resolve(output, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  console.log(`Готово: ${entries.length}/${jobs.length}, ошибок: ${errors.length}; ${output}`);
  if (errors.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.stack || error); process.exitCode = 1; });
}
