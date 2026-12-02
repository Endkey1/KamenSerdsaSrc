import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// GLTFExporter only needs this part of FileReader for texture-free binary output.
class BlobReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => {
      this.result = result;
      this.onloadend?.();
    }).catch(error => { this.error = error; this.onerror?.(error); });
  }
}

export async function exportObject(root, { onlyVisible = true } = {}) {
  // Work on a newly created model: never replace the game's shared materials.
  const materials = new Map();
  root.traverse(object => {
    if (!object.isMesh) return;
    if (Array.isArray(object.material)) throw new Error('Material arrays are not supported by this prototype');
    const source = object.material;
    if (!materials.has(source)) {
      const opts = { color: source.color || 0xffffff, vertexColors: source.vertexColors,
        side: source.side, transparent: source.transparent, opacity: source.opacity,
        depthWrite: source.depthWrite };
      // Preserve genuinely unlit parts; Lambert/custom shaders need a Unity port.
      const target = source.isMeshBasicMaterial ? new THREE.MeshBasicMaterial(opts) :
        new THREE.MeshStandardMaterial({ ...opts, roughness: source.roughness ?? 1,
          metalness: source.metalness ?? 0, emissive: source.emissive || 0x000000,
          emissiveIntensity: source.emissiveIntensity ?? 1 });
      materials.set(source, target);
    }
    object.material = materials.get(source);
  });
  if (typeof globalThis.FileReader === 'undefined') globalThis.FileReader = BlobReader;
  try {
    const result = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible });
    return Buffer.from(result);
  } finally {
    for (const mat of materials.values()) mat.dispose();
  }
}

// Save semantic names for movable parts, instead of merging the hierarchy.
export function nameParts(parts, prefix = '') {
  if (!parts || typeof parts !== 'object') return;
  for (const [key, value] of Object.entries(parts)) {
    const name = prefix ? `${prefix}_${key}` : key;
    if (value?.isObject3D) value.name ||= name;
    else if (Array.isArray(value)) value.forEach((v, i) => {
      if (v?.isObject3D) v.name ||= `${name}_${i}`;
      else if (v && typeof v === 'object' && !Array.isArray(v)) nameParts(v, `${name}_${i}`);
    });
  }
}
