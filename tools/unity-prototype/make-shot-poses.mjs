// Deterministic camera poses for the Unity/browser graphics comparison.
// Usage: node tools/unity-prototype/make-shot-poses.mjs <out-dir> [seed] [gen]
// Writes poses.json for ScreenshotProbe (StreamingAssets/KamenShots) and a
// browser-shots.generated.js snippet to paste into the web client's DevTools.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { World } from '../../public/shared/terrain.js';

// Same pose formula as CameraRig in public/js/scene.js and CameraRigState.
export function buildPoses(world, seed, gen) {
  const size = world.size ?? 2688;
  const ground = (x, z) => Math.max(0, world.height(x, z));
  let s = seed * 2654435761 >>> 0;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const poses = [];
  const named = [
    ['center', size / 2, size / 2, 0.85, 70],
    ['center-far', size / 2, size / 2, 0.55, 600],
    ['center-high', size / 2, size / 2, 1.45, 900],
    ['low', size / 2, size / 2 + 40, 0.2, 45],
  ];
  for (const [name, x, z, pitch, dist] of named)
    poses.push({ name, x: +x.toFixed(2), z: +z.toFixed(2), y: +ground(x, z).toFixed(3), yaw: +(Math.PI * 0.25).toFixed(4), pitch, dist });
  const quadrants = [['nw', .25, .25], ['ne', .75, .25], ['sw', .25, .75], ['se', .75, .75]];
  for (const [name, fx, fz] of quadrants) {
    const x = size * fx, z = size * fz;
    poses.push({ name: 'q-' + name, x: +x.toFixed(2), z: +z.toFixed(2), y: +ground(x, z).toFixed(3),
      yaw: +(rand() * Math.PI * 2).toFixed(4), pitch: +(0.3 + rand() * 0.9).toFixed(3), dist: Math.round(80 + rand() * 320) });
  }
  for (let i = 0; i < 4; i++) {
    const x = 120 + rand() * (size - 240), z = 120 + rand() * (size - 240);
    poses.push({ name: 'rand-' + (i + 1), x: +x.toFixed(2), z: +z.toFixed(2), y: +ground(x, z).toFixed(3),
      yaw: +(rand() * Math.PI * 2).toFixed(4), pitch: +(0.25 + rand() * 1.0).toFixed(3), dist: Math.round(60 + rand() * 400) });
  }
  return { poses, seed, gen };
}

async function main() {
  const outDir = resolve(process.argv[2] ?? 'unity-prototype-output/shots');
  const seed = Number(process.argv[3] ?? 12345);
  const gen = Number(process.argv[4] ?? 3);
  const world = new World(seed, gen);
  const built = buildPoses(world, seed, gen);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'poses.json'), JSON.stringify({ poses: built.poses, seed, gen,
    note: 'Deterministic poses for ScreenshotProbe. y = World.height of the pose centre; no buildings, resources, bridges or mine floors.' }, null, 2));
  const snippet = `// Reference screenshot snippet (seed ${seed}, gen ${gen}).
// Paste into DevTools console AFTER the world is loaded. For each pose it
// freezes the camera, renders one frame synchronously and saves shot-<name>.png.
(function () {
  const poses = ${JSON.stringify(built.poses)};
  const rig = G.scene.rig;
  if (!rig || !G.scene.renderer) { console.error('World not loaded'); return; }
  poses.forEach((pose, index) => {
    setTimeout(() => {
      const y = Math.max(0, G.world.height(pose.x, pose.z));
      rig.target.set(pose.x, y, pose.z); rig.goal.set(pose.x, y, pose.z);
      rig.yaw = rig.gYaw = pose.yaw; rig.pitch = rig.gPitch = pose.pitch; rig.dist = rig.gDist = pose.dist;
      rig.update(0.001);
      const canvas = G.scene.renderer.domElement;
      requestAnimationFrame(() => {
        try {
          const url = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = url; a.download = 'shot-' + pose.name + '.png';
          document.body.appendChild(a); a.click(); a.remove();
          console.log('shot-' + pose.name + ' saved');
        } catch (e) { console.error('Capture failed (canvas may be blank):', e); }
      });
    }, 400 * index);
  });
})();`;
  await writeFile(join(outDir, 'browser-shots.generated.js'), snippet);
  console.log('poses.json: ' + built.poses.length + ' поз, seed ' + seed + ', gen ' + gen);
  console.log('Скопируйте poses.json в unity-client/Assets/StreamingAssets/KamenShots/ и откройте browser-shots.generated.js для вставки в браузер.');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) main();
