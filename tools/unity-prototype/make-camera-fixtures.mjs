// Run the actual web CameraRig against deterministic simulated input.
import { writeFile } from 'node:fs/promises';
import * as THREE from 'three';
globalThis.window = { devicePixelRatio: 1 }; globalThis.screen = { width: 1280, height: 760 };
const { CameraRig } = await import('../../public/js/scene.js');
const world = { groundY: (x, z) => Math.sin(x / 100) * 8 + Math.cos(z / 70) * 3, height: (x, z) => Math.sin(x / 100) * 8 + Math.cos(z / 70) * 3 };
const cam = { position: new THREE.Vector3(), lookAt() {} };
const rig = new CameraRig(cam, world), cases = [];
for (let i = 0; i < 240; i++) {
  const dt = [0.016, 0.033, 0.008][i % 3];
  const keys = { KeyW: i % 4 === 0, KeyS: i % 11 === 0, KeyA: i % 7 === 0, KeyD: i % 5 === 0, KeyQ: i % 9 === 0, KeyE: i % 13 === 0 };
  rig.keys = keys;
  // Inject wheel and drags via the same arithmetic in input.js.
  const wheel = i % 17 === 0 ? (i % 34 ? -120 : 120) : 0;
  if (wheel) rig.gDist = Math.max(3.5, Math.min(1200, rig.gDist * Math.pow(1.0015, wheel)));
  const dx = i % 19 === 0 ? 4 : 0, dy = i % 19 === 0 ? -3 : 0;
  rig.gYaw -= dx * 0.006; rig.gPitch = Math.max(0.06, Math.min(1.45, rig.gPitch + dy * 0.004));
  const px = i % 23 === 0 ? -5 : 0, py = i % 23 === 0 ? 7 : 0;
  const k = (rig.gDist * 0.9 + 20) / 760 * 1.6, sn = Math.sin(rig.gYaw), cs = Math.cos(rig.gYaw);
  rig.goal.x -= (px * cs + py * sn) * k; rig.goal.z -= (-px * sn + py * cs) * k;
  rig.update(dt);
  cases.push({ dt, keys, wheel, dx, dy, px, py, result: [rig.target.x,rig.target.y,rig.target.z,rig.goal.x,rig.goal.z,rig.yaw,rig.pitch,rig.dist,rig.gYaw,rig.gPitch,rig.gDist,cam.position.x,cam.position.y,cam.position.z] });
}
if (!process.argv[2]) throw new Error('Specify output JSON');
await writeFile(process.argv[2], JSON.stringify(cases), { flag: 'wx' });
console.log(`${cases.length} camera samples from original client`);
