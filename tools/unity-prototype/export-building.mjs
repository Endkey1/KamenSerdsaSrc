// Proof of concept: export one existing procedural building, without changing the game.
// Usage: node tools/unity-prototype/export-building.mjs <output.glb>
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createBuildingModel } from '../../public/js/models.js';

// three.js's exporter uses FileReader for Blob -> ArrayBuffer. Node has Blob but
// no FileReader. This minimal adapter is only sufficient for our texture-free GLB.
class BlobReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => {
      this.result = result;
      this.onloadend?.();
    }).catch(error => {
      this.error = error;
      this.onerror?.(error);
    });
  }
}

export function makeReferenceBuilding() {
  const { group } = createBuildingModel('wh_stone', { color: '#4aa3df', level: 1, seed: 7 });
  group.name = 'wh_stone_reference';
  return group;
}

export async function exportBuilding() {
  // The custom three.js Lambert shaders cannot be represented in standard glTF.
  // Substitute basic glTF-compatible materials; the Unity shader must be ported
  // separately. Geometry, transforms and vertex colors remain from the game.
  const group = makeReferenceBuilding();
  group.traverse(object => {
    if (!object.isMesh) return;
    if (Array.isArray(object.material)) throw new Error('Unexpected material array');
    const material = object.material;
    object.material = new THREE.MeshStandardMaterial({
      color: material.color,
      vertexColors: material.vertexColors,
      roughness: 1,
      metalness: 0,
      side: material.side,
      transparent: material.transparent,
      opacity: material.opacity,
    });
  });
  if (typeof globalThis.FileReader === 'undefined') globalThis.FileReader = BlobReader;
  const glb = await new GLTFExporter().parseAsync(group, { binary: true, onlyVisible: true });
  return Buffer.from(glb);
}

async function main() {
  const output = process.argv[2];
  if (!output || process.argv.length !== 3 || !output.toLowerCase().endsWith('.glb')) {
    throw new Error('Укажите путь к файлу .glb: node tools/unity-prototype/export-building.mjs <output.glb>');
  }
  const bytes = await exportBuilding();
  const path = resolve(output);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: 'wx' });
  console.log(`Экспортировано: ${path} (${bytes.length} байт)`);
  console.log('Только геометрия/цвета; шейдеры и визуальное совпадение ещё не перенесены.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
