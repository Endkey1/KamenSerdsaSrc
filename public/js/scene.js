// =====================================================================
//  Сцена: рендерер, ландшафт, вода, небо, свет, тени, глубина резкости,
//  инстансированные леса/руды с чанками и LOD, свободная камера, пикинг.
// =====================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { PALETTE, WORLD_SIZE, K, NODE, dayInfo, TERR } from '../shared/data.js';

// ---- «Версия 2» оформления: тёплая насыщенная палитра мира. Переключатель — Настройки
// → «Оформление» (localStorage uiSkin=v2). Классические значения выше не тронуты: assign
// выполняется при загрузке модуля, до построения террейна/неба/воды (они читают PALETTE).
export const SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();
if (SKIN2) Object.assign(PALETTE, {
  skyTop: 0x3d78c8, skyHorizon: 0xeccfa8, fog: 0xd9cdb8,
  hemiSky: 0xd4e4ff, hemiGround: 0x6f8f4a,
  grass: [0x84cf52, 0x74c447, 0x92d95f, 0x7cc74c],
  grassDark: [0x4f9438, 0x5ca442, 0x4a8c34],
  water: 0x45c8c0, waterDeep: 0x0f6494,
});
// ---- «Версия 3»: палитра с нуля — рассветное небо, тёплая зелень, бирюзовая вода ----
export const SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();
if (SKIN3) Object.assign(PALETTE, {
  skyTop: 0x2e5fb8, skyHorizon: 0xf2d9b0, fog: 0xe3d5c0,
  hemiSky: 0xcfe0ff, hemiGround: 0x6a8f45,
  grass: [0x7cc84e, 0x6abd40, 0x8ed45c, 0x72c245],
  grassDark: [0x478c31, 0x529c3b, 0x3f842d],
  sand: 0xecd9a4, rock: [0x8f9188, 0x7f817b, 0x9c9e96],
  water: 0x3fd4c4, waterDeep: 0x0a5c8c,
});
// ---- «Версия 4»: естественно-реалистичная палитра — спокойная зелень, тёплая земля ----
export const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();
// ---- «Версия 5 — шедевр»: жирная насыщенная палитра — жизненные зелени, горный снег ----
export const SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();
if (SKIN5) Object.assign(PALETTE, {
  skyTop: 0x2c5fae, skyHorizon: 0xf0c8a0, fog: 0xd8cfc8,
  hemiSky: 0xd2e6f8, hemiGround: 0x4d6b38,
  grass: [0x6caa3c, 0x5e9f33, 0x7ac048, 0x5fa32c],
  grassDark: [0x3e6e28, 0x4a7c2e, 0x35631f],
  sand: 0xdfc898, dirt: 0x8a6a42, rock: [0x8e9086, 0x7b7b72, 0x9a988c],
  water: 0x2a8fa8, waterDeep: 0x08486e,
});
if (SKIN4) Object.assign(PALETTE, {
  skyTop: 0x4682c4, skyHorizon: 0xdcd0be, fog: 0xd6cfc2,
  hemiSky: 0xc9dcf5, hemiGround: 0x5e7a44,
  grass: [0x74b848, 0x67ad3e, 0x81c152, 0x6db344],
  grassDark: [0x478531, 0x52923a, 0x3f7d2c],
  sand: 0xd9c491, dirt: 0x8f7448, rock: [0x8a8a82, 0x7c7c76, 0x979588],
  water: 0x2f9e9e, waterDeep: 0x0c4f7e,
});
import { HM_STEP, HM_N, HM_V, smooth } from '../shared/terrain.js';
import { DEVICE, TIERS, TIER_ORDER, autoTier } from './device.js';
import { treeGeometries, rockGeometries, createMineModel, createBridgeModel, cloudGeometry, vcMat, rockMat, GB, treeMat, treeDepthMat, bushMat, bushDepthMat, windUniforms, heartMat, conformRing, disposeObject3D } from './models.js';
import { terrainMaterial, AO_GLSL, lookUniforms } from './look.js';
import { initSeasons, seasonAt, seasonUniforms, SEASON_GLSL } from './seasons.js';

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mulberry = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// цвета ландшафта (линейное пространство)
const TC = {
  lush: new THREE.Color(0x74b04a), dry: new THREE.Color(0xb3b968), forest: new THREE.Color(0x4a8a3a), alpine: new THREE.Color(0x8fa866),
  dirt: new THREE.Color(0x9a7a50), rock: [new THREE.Color(0x9c978c), new THREE.Color(0x8b867d), new THREE.Color(0xa9a396)], rockDark: new THREE.Color(0x6c6760),
  snow: new THREE.Color(0xf6f9fc), sand: new THREE.Color(0xe9d7a0), wetSand: new THREE.Color(0xbaa473), seabed: new THREE.Color(0x3f7a6e)
};

// ---------------------------------------------------------------- глубина резкости
// Подкласс BokehPass: использует буфер глубины основного прохода (без
// повторного рендера сцены) и размывает дальний план и края экрана.
class StylizedBokehPass extends BokehPass {
  constructor(scene, camera, params) {
    super(scene, camera, params);
    this.materialBokeh.dispose();
    this.uniforms = {
      tColor: { value: null }, tDepth: { value: null },
      focus: { value: 60 }, range: { value: 40 }, maxblur: { value: params.maxblur || 0.006 },
      taps: { value: 16 }, aspect: { value: camera.aspect }, nearClip: { value: camera.near }, farClip: { value: camera.far }, edge: { value: 1 },
      uProjInv: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, aoK: { value: 1.6 }, aoR: { value: 2.2 }, projScale: { value: 1 }
    };
    this.materialBokeh = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        #include <common>
        #include <packing>
        varying vec2 vUv;
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform float focus, range, maxblur, aspect, nearClip, farClip, edge, taps, projScale;
        ${AO_GLSL}
        void main(){
          float d = texture2D(tDepth, vUv).x;
          float viewZ = perspectiveDepthToViewZ(d, nearClip, farClip);
          float dist = -viewZ;
          float farF = clamp((dist - focus - range) / (focus * 3.0 + 250.0), 0.0, 1.0);
          vec2 c = vUv - 0.5; c.x *= aspect;
          float edgeF = smoothstep(0.42, 0.95, length(c)) * edge;
          float blur = clamp(max(farF, edgeF * 0.85), 0.0, 1.0) * maxblur;
          vec2 dofblur = vec2(blur, blur * aspect);
          vec4 col = texture2D(tColor, vUv);
          if (blur > 0.0004) {
            vec4 acc = col; float w = 1.0;
            float rk = 1.0 / sqrt(taps);
            for (int i = 0; i < 16; i++) {
              if (float(i) >= taps) break;
              float a = float(i) * 2.39996;
              float r = sqrt(float(i) + 0.5) * rk;
              vec2 o = vec2(cos(a), sin(a)) * r;
              acc += texture2D(tColor, vUv + o * dofblur);
              w += 1.0;
            }
            col = acc / w;
          }
          col.rgb *= lkAO(vUv, projScale);
          // цветокоррекция (линейное пространство, до ACES): насыщенность, сплит-тонирование, виньетка
          float lum = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
          col.rgb = mix(vec3(lum), col.rgb, 1.1);
          col.rgb *= mix(vec3(0.9, 0.97, 1.1), vec3(1.07, 1.01, 0.92), smoothstep(0.03, 0.6, lum));
          col.rgb = pow(max(col.rgb, 0.0), vec3(1.04));
          float vig = smoothstep(0.42, 1.15, length(c));
          col.rgb *= 1.0 - vig * 0.3;
          gl_FragColor = vec4(max(col.rgb, 0.0), col.a);
        }`
    });
    this.fsQuad.material = this.materialBokeh;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tColor.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    this.uniforms.nearClip.value = this.camera.near;
    this.uniforms.farClip.value = this.camera.far;
    this.uniforms.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.projScale.value = this.camera.projectionMatrix.elements[5] * 0.5;
    const im = readBuffer.texture.image; if (im && im.width) this.uniforms.uTexel.value.set(1 / im.width, 1 / im.height);
    if (this.renderToScreen) { renderer.setRenderTarget(null); this.fsQuad.render(renderer); }
    else { renderer.setRenderTarget(writeBuffer); if (this.clear) renderer.clear(); this.fsQuad.render(renderer); }
  }
  setSize(w, h) { this.uniforms.aspect.value = w / h; }
}

// ---------------------------------------------------------------- камера
export class CameraRig {
  constructor(camera, world) {
    this.camera = camera; this.world = world;
    this.target = new THREE.Vector3(WORLD_SIZE / 2, 0, WORLD_SIZE / 2);
    this.goal = this.target.clone();
    this.yaw = Math.PI * 0.25; this.pitch = 0.85; this.dist = 70;
    this.gYaw = this.yaw; this.gPitch = this.pitch; this.gDist = this.dist;
    this.keys = {};
  }
  jump(x, z) { this.goal.set(x, 0, z); }
  update(dt) {
    const k = this.keys;
    const pan = (this.gDist * 0.9 + 25) * dt;
    let mx = 0, mz = 0;
    if (k.KeyW || k.ArrowUp) mz -= 1; if (k.KeyS || k.ArrowDown) mz += 1;
    if (k.KeyA || k.ArrowLeft) mx -= 1; if (k.KeyD || k.ArrowRight) mx += 1;
    if (mx || mz) {
      const s = Math.sin(this.gYaw), c = Math.cos(this.gYaw);
      this.goal.x += (mx * c + mz * s) * pan;
      this.goal.z += (-mx * s + mz * c) * pan;
    }
    if (k.KeyQ) this.gYaw += dt * 1.6;
    if (k.KeyE) this.gYaw -= dt * 1.6;
    this.goal.x = Math.max(0, Math.min(WORLD_SIZE, this.goal.x));
    this.goal.z = Math.max(0, Math.min(WORLD_SIZE, this.goal.z));
    const f = 1 - Math.exp(-dt * 10);
    this.target.x += (this.goal.x - this.target.x) * f;
    this.target.z += (this.goal.z - this.target.z) * f;
    // над платформой камера смотрит на её настил, а не на землю под ней
    const gy = this.levelAt ? this.levelAt(this.target.x, this.target.z) : this.world.groundY(this.target.x, this.target.z);
    this.target.y += (Math.max(gy, 0) - this.target.y) * f;
    this.yaw += (this.gYaw - this.yaw) * f;
    this.pitch += (this.gPitch - this.pitch) * f;
    this.dist += (this.gDist - this.dist) * f;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cam = this.camera;
    cam.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp * this.dist + 0.8,
      this.target.z + Math.cos(this.yaw) * cp * this.dist);
    const floor = Math.max(this.world.height(cam.position.x, cam.position.z), 0) + 0.6;
    if (cam.position.y < floor) cam.position.y = floor;
    // камера не проходит сквозь глухие постройки (склады, база, печи...) — плавно перелетает над ними
    if (this.collide) { const my = this.collide(cam.position.x, cam.position.z, cam.position.y); if (cam.position.y < my) cam.position.y = my; }
    cam.lookAt(this.target.x, this.target.y + 0.8, this.target.z);
  }
}

// ---------------------------------------------------------------- инстансированное поле ресурсов
const CHUNK = 128;   // 0.16.1: было 256 — LOD и отсечение по камере шли слишком крупными кусками (миллионы лишних треугольников)
const NCH = Math.ceil(WORLD_SIZE / CHUNK);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _col = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0);

class ResourceField {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    const tg = treeGeometries(), rg = rockGeometries();
    this.geos = Object.assign({}, tg, rg);
    this.chunks = [];
    for (let i = 0; i < NCH * NCH; i++) this.chunks.push({ cx: (i % NCH + 0.5) * CHUNK, cz: (Math.floor(i / NCH) + 0.5) * CHUNK, kinds: {} });
    this.loc = new Map();  // id -> {chunk, kind, idx}
    this.hiddenBerries = new Set();
  }
  kindKey(k) { return String(k); }
  chunkOf(x, z) { const i = Math.max(0, Math.min(NCH - 1, Math.floor(x / CHUNK))), j = Math.max(0, Math.min(NCH - 1, Math.floor(z / CHUNK))); return this.chunks[j * NCH + i]; }
  matrixFor(r, out) {
    const y = this.world.height(r.x, r.z);
    _p.set(r.x, y - 0.05, r.z);
    _q.setFromAxisAngle(_up, r.rot);
    let s = r.k === K.MINE ? 0 : r.s;
    if ((r.k === K.ROCK || r.k === K.IRON || r.k === K.GOLD || r.k === K.EMERALD || r.k === K.DIAMOND || r.k === K.OBSIDIAN) && r.max > 0) s *= 0.55 + 0.45 * Math.max(0, r.amt) / r.max;
    _s.set(s, s, s);
    return out.compose(_p, _q, _s);
  }
  build(resources) {
    const lists = new Map();
    for (const r of resources) {
      if (r.k === K.MINE) continue;
      const ch = this.chunkOf(r.x, r.z);
      const key = this.chunks.indexOf(ch) + ':' + r.k;
      let l = lists.get(key); if (!l) { l = []; lists.set(key, l); } l.push(r);
      if (r.k === K.BUSH) { const kb = this.chunks.indexOf(ch) + ':berries'; let lb = lists.get(kb); if (!lb) { lb = []; lists.set(kb, lb); } lb.push(r); }
    }
    for (const [key, list] of lists) {
      const [ci, kind] = key.split(':');
      this.makeMesh(this.chunks[+ci], kind, list);
    }
  }
  makeMesh(ch, kind, list) {
    const old = ch.kinds[kind];
    if (old) { for (const m of [old.high, old.low]) if (m) { this.scene.remove(m); m.dispose(); } }
    const geo = this.geos[kind === 'berries' ? 'berries' : +kind];
    const cap = list.length + 48;
    const k = kind === 'berries' ? 7 : +kind;
    const mat = k <= K.ANCIENT ? treeMat : k === K.BUSH ? bushMat : rockMat;
    const dmat = k <= K.ANCIENT ? treeDepthMat : k === K.BUSH ? bushDepthMat : null;
    const mk = (g) => {
      const m = new THREE.InstancedMesh(g, mat, cap);
      if (dmat) m.customDepthMaterial = dmat;
      m.count = list.length;
      m.castShadow = true; m.receiveShadow = true;
      m.frustumCulled = true;
      m.matrixWorldAutoUpdate = false;
      m.updateMatrixWorld(true);
      this.scene.add(m);
      return m;
    };
    const entry = { list: list.slice(), high: mk(geo.high), low: geo.low ? mk(geo.low) : null, cap };
    for (let i = 0; i < list.length; i++) this.writeInstance(entry, i, list[i], kind);
    this.finish(entry, ch);
    ch.kinds[kind] = entry;
    for (let i = 0; i < list.length; i++) if (kind !== 'berries') this.loc.set(list[i].id, { ch, kind, idx: i });
  }
  writeInstance(entry, i, r, kind) {
    this.matrixFor(r, _m);
    const hidden = r._gone || (r.k !== K.SAPLING && r.amt <= 0);
    if (hidden) _m.makeScale(0, 0, 0);
    if (kind === 'berries') { r._bidx = i; }
    const v = 0.88 + ((r.id * 9301 + 49297) % 233280) / 233280 * 0.24;
    _col.setRGB(v, v * (0.97 + ((r.id * 31) % 7) / 100), v);
    for (const m of [entry.high, entry.low]) { if (!m) continue; m.setMatrixAt(i, _m); m.setColorAt(i, _col); }
  }
  finish(entry) {
    for (const m of [entry.high, entry.low]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  setAmount(r) {
    const l = this.loc.get(r.id);
    if (!l) return;
    const e = l.ch.kinds[l.kind];
    if (r.k === K.BUSH) {
      const b = l.ch.kinds.berries;
      if (b && r._bidx !== undefined) { this.writeInstance(b, r._bidx, r, 'berries'); this.finish(b); }
      if (!(r.amt <= 0 || r._gone)) return;     // собранный куст исчезает целиком
    }
    this.writeInstance(e, l.idx, r, l.kind);
    for (const m of [e.high, e.low]) if (m) m.instanceMatrix.needsUpdate = true;
  }
  add(r) {
    if (r.k === K.MINE) return;
    const ch = this.chunkOf(r.x, r.z);
    const kind = String(r.k);
    const e = ch.kinds[kind];
    if (e && e.list.length < e.cap) {
      const i = e.list.length;
      e.list.push(r);
      e.high.count = e.list.length; if (e.low) e.low.count = e.list.length;
      this.writeInstance(e, i, r, kind);
      this.finish(e);
      this.loc.set(r.id, { ch, kind, idx: i });
    } else {
      const list = e ? e.list.concat([r]) : [r];
      this.makeMesh(ch, kind, list);
    }
    if (r.k === K.BUSH) {
      const b = ch.kinds.berries;
      this.makeMesh(ch, 'berries', b ? b.list.concat([r]) : [r]);
    }
  }
  // удаление из инстанс-меша: последний элемент переезжает на место удалённого (иначе старый объект
  // оставался в списке и при пересборке меша «воскресал» не той породой — саженцы глючили и пропадали)
  remove(r) {
    const l = this.loc.get(r.id);
    if (!l) return;
    const e = l.ch.kinds[l.kind];
    this.loc.delete(r.id);
    if (!e) return;
    let idx = l.idx;
    if (e.list[idx] !== r) idx = e.list.indexOf(r);
    if (idx < 0) return;
    const lastI = e.list.length - 1, last = e.list[lastI];
    if (idx !== lastI) {
      e.list[idx] = last;
      this.writeInstance(e, idx, last, l.kind);
      const ll = this.loc.get(last.id); if (ll && ll.ch === l.ch && ll.kind === l.kind) ll.idx = idx;
    }
    e.list.pop();
    e.high.count = e.list.length; if (e.low) e.low.count = e.list.length;
    this.finish(e);
    if (r.k === K.BUSH || r._bidx !== undefined) {
      const b = l.ch.kinds.berries;
      if (b && b.list.includes(r)) this.makeMesh(l.ch, 'berries', b.list.filter(o => o !== r));
      r._bidx = undefined;
    }
  }
  updateLOD(camPos, target, shadowsOn, shadowR = 140, nearD = 230) {
    const ov = camPos.distanceTo(target) > 220;
    for (const ch of this.chunks) {
      const dx = Math.max(0, Math.abs(camPos.x - ch.cx) - CHUNK / 2), dz = Math.max(0, Math.abs(camPos.z - ch.cz) - CHUNK / 2);
      const d = Math.sqrt(dx * dx + dz * dz);
      const tx = Math.max(0, Math.abs(target.x - ch.cx) - CHUNK / 2), tz = Math.max(0, Math.abs(target.z - ch.cz) - CHUNK / 2);
      const near = d < nearD;
      const shadow = shadowsOn && Math.sqrt(tx * tx + tz * tz) < (ov ? shadowR * 0.72 : shadowR);
      for (const kind in ch.kinds) {
        const e = ch.kinds[kind];
        const k = kind === 'berries' ? 7 : +kind;
        if (e.low) {
          // Мелкие камни, жилы и кусты с высоты всей карты не видны — отключаем дальше 420 бл.
          const farShow = k >= 4 ? d < 420 : true;
          e.high.visible = near && farShow;
          e.low.visible = !near && farShow;
        }
        else e.high.visible = kind === 'berries' ? d < 320 : (k >= 4 ? d < 420 : true);
        e.high.castShadow = shadow && (!ov || k <= 3);
        if (e.low) e.low.castShadow = false;
      }
    }
  }
}

// ---------------------------------------------------------------- сцена целиком
export class GameScene {
  // ---- п.8: зоны территорий в режиме строительства — один слой; вне стройки скрыт (Правило №1).
  // terr — G.me.terr с сервера ({ mine: [{x,z,r}], foes: [{x,z,r,coreR}] }). Ключ = состав зон:
  // слой перестраивается только когда сервер прислал другой набор. Рельеф учитывается conformRing'ом.
  setTerrZonesVisible(v, terr) {
    this.tzVisible = !!v;
    if (!v) {
      if (this.tz) { disposeObject3D(this.tz); this.scene.remove(this.tz); this.tz = null; this.tzKey = ''; }
      return;
    }
    if (!terr) return;
    const key = terr.mine.length + '|' + terr.foes.length + '|' + JSON.stringify(terr.mine) + '|' + JSON.stringify(terr.foes);
    if (this.tz && this.tzKey === key) return;
    if (this.tz) { disposeObject3D(this.tz); this.scene.remove(this.tz); }
    this.tz = this.buildTerrZones(terr);
    this.tzKey = key;
    this.scene.add(this.tz);
  }
  buildTerrZones(terr) {
    const W = this.world, grp = new THREE.Group();
    // объединение кругов: круг, целиком покрытый другим кругом того же класса, не рисуем —
    // иначе десятки полупрозрачных слоёв стекаются и мерцают (z-fighting по триангуляции)
    const maximal = (arr) => arr.filter((a, i) => !arr.some((b, j) => j !== i && (b.r > a.r || (b.r === a.r && j < i)) && Math.hypot(a.x - b.x, a.z - b.z) + a.r <= b.r + 0.5));
    terr = { mine: maximal(terr.mine), foes: maximal(terr.foes) };
    // альфа по проходимости: над водой и скалами фрагменты прозрачные — плоское кольцо
    // не может лечь на вертикальный утёс (слой срезался рельефом — серые дыры),
    // а зелёный показывает ровно те места зоны, где строить можно
    const mk = (r, x, z, color, opacity, inner) => {
      if (!(r > 0.4)) return;
      // плотность с капами: рельеф передан (шаг ~4 м), но у превью большого радиуса
      // сетка не разрастается в сотни тысяч вершин (лимиты слабых GPU/программного рендера)
      const seg = Math.min(320, Math.max(96, Math.ceil(6.2832 * r / 4)));
      const phi = inner ? 1 : Math.min(64, Math.max(2, Math.ceil(r / 4)));
      const geo = new THREE.RingGeometry(inner || 0.02, r, seg, phi).rotateX(-Math.PI / 2);
      geo.translate(x, 0, z);
      conformRing(geo, (px, pz) => W.height(px, pz), 0);
      const pos = geo.attributes.position;
      const col = new Float32Array(pos.count * 4);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i), vz = pos.getZ(i);
        const h = W.height(vx, vz);
        const dmaxAt = (s) => Math.max(Math.abs(W.height(vx - s, vz) - h), Math.abs(W.height(vx + s, vz) - h), Math.abs(W.height(vx, vz - s) - h), Math.abs(W.height(vx, vz + s) - h));
        const near = dmaxAt(1.2), wide = dmaxAt(5);
        let a = 1;
        if (h < 0.5 || Math.min(W.height(vx - 1.2, vz), W.height(vx + 1.2, vz), W.height(vx, vz - 1.2), W.height(vx, vz + 1.2)) < 0.2) a = 0;  // вода и кромка
        else if (wide > 2.5) a = 0;                                        // вблизи обрыва: треугольники,
                                                                           // натянутые через утёс, должны гаснуть
                                                                           // ОБЕИМИ вершинами (иначе — «простыни»-градиенты на скалах)
        else if (near > 2.2) a = 0;                                        // скалы/крутизна
        else if (near > 1.0) a = Math.max(0, 1 - (near - 1.0) / 1.2);      // затухание на склонах
        // на склонах слой приподнимается над рельефом (до ~1.2 м), на равнине прижат
        pos.setY(i, h + 0.25 + Math.min(1.1, Math.max(0, near - 0.7)) * 0.85);
        col[i * 4] = 1; col[i * 4 + 1] = 1; col[i * 4 + 2] = 1; col[i * 4 + 3] = a;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));   // RGBA-вершинные цвета: альфа 0 — фрагмент невидим
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, vertexColors: true, depthWrite: false, side: THREE.DoubleSide }));
      mesh.renderOrder = 8;
      grp.add(mesh);
    };
    // Гигантские зоны (r>200 — превью новой базы и красный максимальный круг чужих ядер):
    // только яркая граница-кольцо, без заливки. У круга радиусом 720 шаг сетки 12–15 м —
    // треугольники неизбежно натягиваются через обрывы («простыни» на скалах), а заливка
    // на 1.6 км² — шум: граница и есть разделитель дистанции. Кольцо разрывается у скал.
    // Обычные зоны (r<=200): мягкая заливка + яркая граница 1.2 м.
    const ringOnly = (r) => r > 200;
    for (const z0 of terr.mine) {
      if (!ringOnly(z0.r)) mk(z0.r, z0.x, z0.z, 0x6dff8a, 0.5);
      mk(z0.r, z0.x, z0.z, 0xeafff0, 0.95, z0.r - (ringOnly(z0.r) ? 3 : 1.2));
    }
    for (const f of terr.foes) {
      const rb = f.r + TERR.R_BAN;   // красный буфер: ближе R_BAN от края чужой постройки ставить нельзя
      if (f.coreR > 0) {
        if (f.coreR < rb && !ringOnly(rb)) mk(rb, f.x, f.z, 0xff5a5a, 0.42);
        mk(rb, f.x, f.z, 0xffd0d0, 0.8, rb - (ringOnly(rb) ? 3 : 1.2));
        if (!ringOnly(f.coreR)) mk(f.coreR, f.x, f.z, 0xff2e2e, 0.5);
        mk(f.coreR, f.x, f.z, 0xffb8b8, 0.9, f.coreR - (ringOnly(f.coreR) ? 3 : 1.2));
      } else {
        if (!ringOnly(rb)) mk(rb, f.x, f.z, 0xff5a5a, 0.45);
        mk(rb, f.x, f.z, 0xffd0d0, 0.8, rb - (ringOnly(rb) ? 3 : 1.2));
      }
      if (!ringOnly(f.r)) mk(f.r, f.x, f.z, 0x9aa0a8, 0.35);   // серое пятно — сама чужая постройка
    }
    return grp;
  }
  constructor(canvas, world) {
    this.world = world;
    initSeasons(world.seed);   // сезонные биомы: зоны — функция сида, только внешний вид
    // качество: 'auto' (по устройству + регулятор FPS) или ручная ступень
    this.quality = localStorage.getItem('quality') || 'auto';
    if (this.quality !== 'auto' && !TIERS[this.quality]) this.quality = 'auto';
    this.tier = this.quality === 'auto' ? autoTier() : this.quality;
    this.renderScale = 1;
    this._frame = 0;
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    renderer.setPixelRatio(this.pixelRatio());
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = this.T.shadow > 0 && this.tier !== 'ultra';
    renderer.shadowMap.type = this.T.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;   // обновляем вручную (на слабых — через кадр)
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = SKIN5 ? 1.08 : SKIN4 ? 1.03 : SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v5 — богатство; v4 — контраст; v3 — ярче
    renderer.localClippingEnabled = true;
    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(PALETTE.fog, 480, 4800);
    const camera = this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.5, 7600);
    this.rig = new CameraRig(camera, world);
    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildWater();
    this.resources = new ResourceField(scene, world);
    this.resources.build(world.resources);
    this.mineModels = new Map();
    for (const m of world.mines) this.addMine(m);
    for (const b of world.bridges) scene.add(createBridgeModel(b));
    this.buildClouds();
    this.buildGrass();
    this.buildPollen();
    this.buildSnow();
    this.buildAurora();
    this.buildBirds();
    this.buildComposer();
    this.applyTier(true);
    this.falling = [];
    this.raycaster = new THREE.Raycaster();
    window.addEventListener('resize', () => this.resize());
  }
  get T() { return TIERS[this.tier] || TIERS.medium; }
  // размытие дальнего плана: 'off' | 'soft' | 'full' (0.16.1: по умолчанию слабое, без размытия краёв экрана)
  get dof() { const v = localStorage.getItem('dof'); return v === 'off' || v === 'full' ? v : 'soft'; }
  setDof(v) { localStorage.setItem('dof', v); this.applyDof(); }
  applyDof() {
    if (!this.bokeh) return;
    const v = this.dof, U = this.bokeh.uniforms;
    U.maxblur.value = v === 'off' ? 0 : v === 'full' ? 0.0055 : 0.0028;
    U.edge.value = v === 'full' ? 1 : 0;
    U.aoK.value = (v === 'off' || this.tier === 'low' || this.tier === 'ultra') ? 0 : 1.6;
    this.bokeh.farK = v === 'full' ? 1 : 1.8;   // слабое — размытие начинается дальше
  }
  pixelRatio() { return Math.max(0.5, Math.min(window.devicePixelRatio || 1, this.T.prMax) * this.renderScale); }
  // ручной выбор в настройках: 'auto' | 'high' | 'medium' | 'low' | 'ultra'
  setQuality(q) {
    this.quality = q; localStorage.setItem('quality', q);
    this.tier = q === 'auto' ? autoTier() : q;
    this.renderScale = 1;
    if (this.onManualQuality) this.onManualQuality();
    if (this.onQuality) this.onQuality();
    this.applyTier();
  }
  // динамическое разрешение (регулятор FPS)
  setRenderScale(s) {
    s = Math.round(s * 100) / 100;
    if (Math.abs(s - this.renderScale) < 0.005) return;
    this.renderScale = s; this.resize();
  }
  // шаг ступени в режиме «Авто»: +1 — проще, −1 — богаче
  stepTier(dir) {
    const i = TIER_ORDER.indexOf(this.tier), j = Math.max(this.tierCeil(), Math.min(TIER_ORDER.length - 1, i + dir));
    if (j === i) return false;
    this.tier = TIER_ORDER[j];
    if (this.onQuality) this.onQuality();
    this.applyTier();
    return true;
  }
  tierCeil() { return DEVICE.phone ? 2 : DEVICE.tablet ? 1 : 0; }
  canStepUp() { return TIER_ORDER.indexOf(this.tier) > this.tierCeil(); }
  applyTier(first) {
    const T = this.T, r = this.renderer;
    const shadows = this.tier !== 'ultra';
    const type = T.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const recompile = first || r.shadowMap.enabled !== shadows || r.shadowMap.type !== type;
    r.shadowMap.enabled = shadows; r.shadowMap.type = type;
    r.shadowMap.needsUpdate = true;
    if (this.sun.shadow.mapSize.x !== T.shadow) {
      this.sun.shadow.mapSize.set(T.shadow, T.shadow);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    if (this.bloom) this.bloom.enabled = T.bloom;
    if (this.bokeh) this.bokeh.uniforms.taps.value = T.dofTaps;
    if (this.composer) {
      const ms = T.msaa || 0, rt2 = this.composer.renderTarget2;
      if (rt2.samples !== ms) { rt2.samples = ms; rt2.dispose(); }
      if (this.fxaa) this.fxaa.enabled = !(ms > 0);
    }
    this.applyDof();
    // плотность травы: инстансы перемешаны случайно — первые N дают равномерное прореживание
    for (const ch of this.grassChunks || []) for (const im of ch.meshes) im.count = Math.floor(im.userData.full * T.grassK);
    if (this.pollen) this.pollen.material.visible = T.pollen;
    if (recompile && !first) this.scene.traverse(o => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.needsUpdate = true); } });
    this.resize();
  }
  buildSky() {
    const geo = new THREE.SphereGeometry(5000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(PALETTE.skyTop) }, hor: { value: new THREE.Color(PALETTE.skyHorizon) },
        fogC: { value: new THREE.Color(PALETTE.fog) }, sunC: { value: new THREE.Color(SKIN5 ? 0xffd9b0 : SKIN4 ? 0xffdfae : SKIN3 ? 0xffe2b4 : 0xffd9a0) },
        sunDir: { value: new THREE.Vector3(-0.45, 0.62, 0.38).normalize() }, uTime: lookUniforms.uTime, uNight: { value: 0 }
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 fogC; uniform vec3 sunC; uniform vec3 sunDir; uniform float uTime; uniform float uNight; varying vec3 vP;
        float sh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }
        float sf(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * sn(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vP);
          float h = d.y;
          float t = pow(clamp(h, 0.0, 1.0), 0.42);
          vec3 c = mix(hor, top, t);
          c = mix(fogC, c, smoothstep(-0.02, 0.10, h));
          float s = max(dot(d, sunDir), 0.0);
          c = mix(c, sunC, pow(s, 5.0) * 0.28 * (1.0 - t * 0.5));
          c += sunC * pow(s, 90.0) * 0.9;
          c += sunC * smoothstep(0.9982, 0.9992, s) * 7.0;
          // звёзды (ночью)
          if (uNight > 0.01 && h > 0.0) {
            vec3 sd = floor(d * 420.0);
            float rn = fract(sin(dot(sd, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            float tw = 0.65 + 0.35 * sin(uTime * 2.0 + rn * 60.0);
            c += vec3(0.86, 0.92, 1.0) * step(0.9972, rn) * tw * uNight * smoothstep(0.03, 0.3, h) * 1.6;
            // Млечный Путь
            float mw = exp(-pow(dot(d, normalize(vec3(0.3, 0.5, -0.8))) * 5.0, 2.0)) * sf(d.xz * 9.0 + d.y * 4.0);
            c += vec3(0.32, 0.36, 0.55) * mw * uNight * 0.35 * smoothstep(0.0, 0.3, h);
          }
          // перистые и кучевые облака на куполе
          if (h > 0.0) {
            vec2 cp = d.xz / (h + 0.12) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
            float cl = sf(cp) ;
            float cov = smoothstep(0.5, 0.78, cl) * smoothstep(0.0, 0.18, h);
            vec3 cc = mix(vec3(0.82, 0.86, 0.92), vec3(1.05, 1.02, 0.98), smoothstep(0.5, 0.9, cl));
            cc += sunC * pow(s, 8.0) * 0.35;
            c = mix(c, cc * mix(1.0, 0.16, uNight), cov * 0.85);
          }
          gl_FragColor = vec4(c, 1.0);
        }`
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }
  buildLights() {
    // небесная заливка (холодная сверху, тёплый отражённый свет снизу) + тёплое солнце
    const hemi = this.hemi = new THREE.HemisphereLight(SKIN5 ? 0xd6e8fa : SKIN4 ? 0xc9dcf5 : SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN5 ? 0x47602c : SKIN4 ? 0x5e7a44 : SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN5 ? 1.12 : SKIN4 ? 1.05 : SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);
    this.scene.add(hemi);
    const amb = new THREE.AmbientLight(SKIN5 ? 0xd0daf0 : SKIN4 ? 0xc9d4ea : SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN5 ? 0.16 : SKIN4 ? 0.14 : SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);
    this.scene.add(amb);
    const sun = this.sun = new THREE.DirectionalLight(SKIN5 ? 0xfff0d0 : SKIN4 ? 0xfff1dd : SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN5 ? 3.15 : SKIN4 ? 3.0 : SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);
    this.sunDir = new THREE.Vector3(-0.45, 0.62, 0.38).normalize();
    sun.castShadow = true;
    const sz = this.T.shadow;
    sun.shadow.mapSize.set(sz, sz);
    const S = 90;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 620 });
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.07;   // малое смещение — тени есть и у низких объектов (камни, кусты)
    this.scene.add(sun); this.scene.add(sun.target);
  }
  buildTerrain() {
    const W = this.world, H = W.heights;
    const CH = 32, nC = HM_N / CH;
    const noise = W.noise;
    const col = new THREE.Color(), tc2 = new THREE.Color();
    // нормали по всей карте сразу (без швов между чанками)
    const NV = HM_V, nrmAll = new Float32Array(NV * NV * 3);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const hl = H[j * NV + Math.max(0, i - 1)], hr = H[j * NV + Math.min(NV - 1, i + 1)];
      const hd = H[Math.max(0, j - 1) * NV + i], hu = H[Math.min(NV - 1, j + 1) * NV + i];
      let nx = (hl - hr), ny = 2 * HM_STEP, nz = (hd - hu);
      const l = Math.hypot(nx, ny, nz); nrmAll[(j * NV + i) * 3] = nx / l; nrmAll[(j * NV + i) * 3 + 1] = ny / l; nrmAll[(j * NV + i) * 3 + 2] = nz / l;
    }
    const colorAt = (i, j) => {
      const k = j * NV + i, cx = i * HM_STEP, cz = j * HM_STEP, cy = H[k];
      const ny = nrmAll[k * 3 + 1];
      const riv = W.river[k] || 0, rock = W.rock[k] || 0;
      const jit = noise.n(cx * 0.31, cz * 0.31);
      const forest = noise.fbm(cx / 220 + 40.3, cz / 220 - 60.1, 2);
      const macro = noise.fbm(cx / 150 - 17.1, cz / 150 + 9.7, 3);
      const vi = Math.min(NV - 2, Math.max(1, i)), vj = Math.min(NV - 2, Math.max(1, j));
      const lap = (H[vj * NV + vi - 1] + H[vj * NV + vi + 1] + H[(vj - 1) * NV + vi] + H[(vj + 1) * NV + vi]) * 0.25 - H[vj * NV + vi];
      col.copy(TC.lush).lerp(TC.dry, sstep(-0.25, 0.55, macro + (cy - 14) / 70));
      col.lerp(TC.forest, sstep(-0.05, 0.4, forest) * 0.85);
      if (cy > 26) col.lerp(TC.alpine, sstep(26, 48, cy) * 0.6);
      if (ny < 0.92) {
        const rk = TC.rock[Math.floor(Math.abs(jit) * 997) % 3];
        tc2.copy(TC.dirt).lerp(rk, sstep(0.86, 0.72, ny));
        col.lerp(tc2, sstep(0.92, 0.78, ny));
        if (ny < 0.58) col.lerp(TC.rockDark, sstep(0.58, 0.42, ny));
      }
      if (rock > 0.45 && ny < 0.95) col.lerp(TC.rock[1], 0.75);
      else if (rock > 0.3 && rock < 0.52 && ny > 0.96) col.lerp(TC.dirt, 0.5);
      if (cy > 52 && ny > 0.55) col.lerp(TC.snow, sstep(52, 60, cy) * sstep(0.55, 0.75, ny));
      const shore = riv > 0.25 ? 2.6 : 0.9;
      if (cy < shore + 1.3) {
        tc2.copy(TC.sand);
        if (cy < 0.3) tc2.lerp(TC.wetSand, sstep(0.3, -0.3, cy));
        col.lerp(tc2, sstep(shore + 1.3, shore, cy));
      }
      if (cy < -0.3) col.copy(TC.wetSand).lerp(TC.seabed, sstep(-0.3, -5, cy));
      // запечённая «кривизна»: впадины темнее, гребни светлее
      col.multiplyScalar((1 + jit * 0.03) * (1 - Math.max(-0.12, Math.min(0.14, lap * 0.06))));
      return col;
    };
    const mat = this.terrainMat = terrainMaterial();
    this.terrainChunks = [];
    const VV = CH + 1;
    const idx = [];
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
      const a = j * VV + i, b = a + 1, c = a + VV, d = c + 1;
      // диагональ как в карте высот (v00, v01, v10) / (v10, v01, v11)
      idx.push(a, c, b, b, c, d);
    }
    for (let cj = 0; cj < nC; cj++) for (let ci = 0; ci < nC; ci++) {
      const pos = new Float32Array(VV * VV * 3), cols = new Float32Array(VV * VV * 3), nrm = new Float32Array(VV * VV * 3);
      let o = 0;
      for (let jj = 0; jj < VV; jj++) for (let ii = 0; ii < VV; ii++) {
        const i = ci * CH + ii, j = cj * CH + jj, k = j * NV + i;
        pos[o] = i * HM_STEP; pos[o + 1] = H[k]; pos[o + 2] = j * HM_STEP;
        nrm[o] = nrmAll[k * 3]; nrm[o + 1] = nrmAll[k * 3 + 1]; nrm[o + 2] = nrmAll[k * 3 + 2];
        const c = colorAt(i, j); cols[o] = c.r; cols[o + 1] = c.g; cols[o + 2] = c.b;
        o += 3;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.castShadow = false;
      this.scene.add(m);
      this.terrainChunks.push(m);
    }
    // юбка по краям карты, чтобы не было видно обрыва под водой
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 6, WORLD_SIZE * 6).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2f5f63 }));
    skirt.position.set(WORLD_SIZE / 2, -7, WORLD_SIZE / 2);
    this.scene.add(skirt);
  }
  buildWater() {
    // карта высот дна в текстуре: глубина -> цвет, прозрачность и пена у берега
    const N = HM_V, Hs = this.world.heights, data = new Uint8Array(N * N * 4);
    for (let k = 0; k < N * N; k++) { const v = Math.max(0, Math.min(1, (Hs[k] + 8) / 16)); data[k * 4] = Math.round(v * 255); data[k * 4 + 3] = 255; }
    const tH = this.waterHeightTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tH.magFilter = tH.minFilter = THREE.LinearFilter; tH.needsUpdate = true;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE * 5, WORLD_SIZE * 5, 160, 160).rotateX(-Math.PI / 2);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, tH: { value: null },
      cShallow: { value: new THREE.Color(SKIN5 ? 0x2aa6b8 : SKIN4 ? 0x39b8b0 : SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN5 ? 0x06405f : SKIN4 ? 0x0c4f7e : SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },
      cSky: { value: new THREE.Color(SKIN5 ? 0xcfeeea : SKIN4 ? 0xd8e6e0 : SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN5 ? 0xfff0d4 : SKIN4 ? 0xfff2d8 : SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN5 ? 0xf2f8fa : SKIN4 ? 0xf6fbfa : SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },
      sunDir: { value: new THREE.Vector3(-0.45, 0.62, 0.38).normalize() }, uN: { value: N }, uStep: { value: HM_STEP }
    }]);
    uniforms.tH.value = tH;
    uniforms.uSeasonTex = seasonUniforms.uSeasonTex; uniforms.uSeasonWS = seasonUniforms.uSeasonWS;
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, fog: true,
      vertexShader: `uniform float uTime; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          wp.y += sin(wp.x * 0.05 + uTime * 0.9) * ((SKIN5 || SKIN3 || SKIN4) ? 0.21 : 0.16) + cos(wp.z * 0.06 + uTime * 0.7) * ((SKIN5 || SKIN3 || SKIN4) ? 0.18 : 0.14);
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uTime; uniform sampler2D tH; uniform vec3 cShallow, cDeep, cSky, cSun, cFoam, sunDir; uniform float uN, uStep;
        varying vec3 vW;
        #include <common>
        #include <fog_pars_fragment>
        ${SEASON_GLSL.replace(/vec3 snUpN[\s\S]*$/, '')}
        float terrainH(vec2 xz){ vec2 uv = (xz / uStep + 0.5) / uN; if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -8.0; return texture2D(tH, uv).r * 16.0 - 8.0; }
        void main(){
          vec2 p = vW.xz; float t = uTime;
          float depth = max(vW.y - terrainH(p), 0.0);
          vec2 g = vec2(cos(p.x * 0.21 + t * 1.3) * 0.5 + cos((p.x + p.y) * 0.13 - t * 1.1) * 0.4 + cos(p.x * 0.57 - p.y * 0.31 + t * 2.1) * 0.2,
                        cos(p.y * 0.19 - t * 1.2) * 0.5 + cos((p.x + p.y) * 0.13 - t * 1.1) * 0.4 + sin(p.y * 0.53 + p.x * 0.27 - t * 1.9) * 0.2);
          vec3 n = normalize(vec3(-g.x * ((SKIN5 || SKIN3 || SKIN4) ? 0.115 : 0.07), 1.0, -g.y * ((SKIN5 || SKIN3 || SKIN4) ? 0.115 : 0.07)));
          vec3 v = normalize(cameraPosition - vW);
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
          float dF = 1.0 - exp(-depth * 0.32);
          vec3 col = mix(cShallow, cDeep, dF);
          col = mix(col, cSky, fres * 0.65);
          vec3 hv = normalize(sunDir + v);
          float nh = max(dot(n, hv), 0.0);
          col += cSun * (pow(nh, 600.0) * 1.4 + pow(nh, 60.0) * 0.08);
          // искры на ряби
          float spk = sin(p.x * 3.1 + t * 2.3) * sin(p.y * 2.7 - t * 1.9) * sin((p.x - p.y) * 1.7 + t * 3.1);
          col += cSun * smoothstep(0.82, 0.98, spk) * pow(nh, 20.0) * 0.9;
          // подсветка мелководья (свет проходит сквозь воду)
          col += vec3(0.05, 0.16, 0.12) * (1.0 - dF) * max(dot(sunDir, vec3(0.0, 1.0, 0.0)), 0.0);
          // пена: пульсирующая полоса у берега + рябь
          float edge = 0.75 + 0.3 * sin(t * 1.3 + p.x * 0.07 + p.y * 0.05);
          float band = 1.0 - smoothstep(0.0, edge, depth);
          float fn = sin(p.x * 0.85 + t * 1.4 + sin(p.y * 0.4)) * sin(p.y * 0.8 - t * 1.1 + sin(p.x * 0.3)) * 0.5 + 0.5;
          float foam = band * smoothstep(0.35, 0.7, fn + band * 0.45);
          col = mix(col, cFoam, foam * 0.85);
          float alpha = clamp(0.38 + dF * 0.7 + fres * 0.25 + foam, 0.0, 0.96);
          // сезоны (только вид): зимой у берегов лёд с трещинами, осенью — опавшие листья на воде
          vec4 sw = seasonW(p);
          if (sw.z > 0.004) {
            float iceN = sin(p.x * 0.37 + sin(p.y * 0.21) * 2.0) * sin(p.y * 0.41 + sin(p.x * 0.17) * 2.0);
            float ice = (1.0 - smoothstep(1.2, 2.6 + iceN * 0.6, depth)) * sw.z;
            float crack = smoothstep(0.93, 0.985, abs(sin(p.x * 0.9 + p.y * 0.35 + sin(p.y * 0.6) * 1.5))) * 0.25 + smoothstep(0.95, 0.99, abs(sin(p.y * 1.1 - p.x * 0.4))) * 0.2;
            vec3 iceC = mix(vec3(0.78, 0.88, 0.95), vec3(0.93, 0.96, 1.0), smoothstep(0.6, 1.6, depth + iceN * 0.4)) * (1.0 - crack);
            iceC += cSun * pow(nh, 30.0) * 0.25;
            col = mix(col, iceC, ice); alpha = mix(alpha, 0.97, ice);
          }
          if (sw.y > 0.004) {
            vec2 lc = floor(p * 0.9); float lh = snHash(lc);
            vec2 lf = fract(p * 0.9) - 0.5 - vec2(sin(t * 0.3 + lh * 6.0), cos(t * 0.25 + lh * 5.0)) * 0.2;
            float leaf = step(0.82, lh) * (1.0 - smoothstep(0.08, 0.16, length(lf * vec2(1.0, 1.7)))) * (1.0 - smoothstep(0.5, 4.0, depth));
            col = mix(col, lh > 0.92 ? vec3(0.85, 0.3, 0.05) : vec3(0.9, 0.62, 0.1), leaf * sw.y); alpha = max(alpha, leaf * sw.y);
          }
          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }`
    });
    this.waterUniforms = uniforms;
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.set(WORLD_SIZE / 2, -0.1, WORLD_SIZE / 2);
    this.water.renderOrder = 1;
    this.scene.add(this.water);
  }
  buildClouds() {
    this.clouds = [];
    // мягкие облака: светлая макушка, голубовато-серое брюшко
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x9aa6b4, emissiveIntensity: 0.55 });
    const top = new THREE.Color(0xffffff), bot = new THREE.Color(0xc3cfdc), c = new THREE.Color();
    // равномерно по всей карте: сетка 6×6 с небольшим случайным сдвигом (по X — с запасом на дрейф за край)
    const GX = 6, GZ = 6, SX = (WORLD_SIZE + 800) / GX, SZ = (WORLD_SIZE + 160) / GZ, rnd = mulberry(4242);
    for (let i = 0; i < GX * GZ; i++) {
      const g = cloudGeometry(100 + i);
      g.computeBoundingBox();
      const bb = g.boundingBox, pa = g.attributes.position, ca = g.attributes.color;
      for (let k = 0; k < pa.count; k++) { c.copy(bot).lerp(top, Math.min(1, Math.max(0, (pa.getY(k) - bb.min.y) / (bb.max.y - bb.min.y + 0.001) * 1.4))); ca.setXYZ(k, c.r, c.g, c.b); }
      ca.needsUpdate = true;
      const m = new THREE.Mesh(g, mat);
      const gx = i % GX, gz = (i / GX | 0), sx = (gx + (gz % 2) * 0.5) % GX;
      m.position.set(-400 + (sx + 0.2 + rnd() * 0.6) * SX, 150 + (i % 5) * 18, -80 + (gz + 0.2 + rnd() * 0.6) * SZ);
      m.rotation.y = i;
      m.scale.setScalar(1 + (i % 3) * 0.4);
      this.scene.add(m);
      this.clouds.push(m);
    }
  }
  // Трава и цветы: инстансы по чанкам 192x192, показываются только рядом с камерой
  buildGrass() {
    const W = this.world, noise = W.noise;
    const blade = (pos, col, nrm, ang, h, w, lean, cBase, cTip) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const v = [[-w * ca, 0, -w * sa], [w * ca, 0, w * sa], [lean * -sa, h, lean * ca]];
      for (let k = 0; k < 3; k++) { pos.push(v[k][0], v[k][1], v[k][2]); nrm.push(0, 1, 0); const cc = k === 2 ? cTip : cBase; col.push(cc.r, cc.g, cc.b); }
    };
    const mk = (pos, col, nrm) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeBoundingSphere(); return g; };
    const gb = new THREE.Color(0.62, 0.7, 0.55), gt = new THREE.Color(1.25, 1.3, 1.0);
    let pos = [], col = [], nrm = [];
    for (let k = 0; k < 5; k++) { const a = k * 1.2566 + 0.3; blade(pos, col, nrm, a, 0.42 + (k % 3) * 0.12, 0.075, 0.12 * ((k % 2) * 2 - 1), gb, gt); }
    const tuftGeo = mk(pos, col, nrm);
    pos = []; col = []; nrm = [];
    const sb = new THREE.Color(0x4f8a2e), st = new THREE.Color(0x6aa044), white = new THREE.Color(0xffffff), core = new THREE.Color(0xffd23c);
    blade(pos, col, nrm, 0, 0.55, 0.035, 0.04, sb, st);
    blade(pos, col, nrm, 1.57, 0.55, 0.035, -0.04, sb, st);
    for (let k = 0; k < 5; k++) {   // 5 лепестков + сердцевина
      const a = k * 1.2566, r = 0.13;
      pos.push(0, 0.58, 0, Math.cos(a) * r, 0.55, Math.sin(a) * r, Math.cos(a + 1.2566) * r, 0.55, Math.sin(a + 1.2566) * r);
      for (let q = 0; q < 3; q++) { nrm.push(0, 1, 0); const cc = q === 0 ? core : white; col.push(cc.r, cc.g, cc.b); }
    }
    const flowerGeo = mk(pos, col, nrm);
    const grassUniforms = this.grassUniforms = { uTime: { value: 0 } };
    const gm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = grassUniforms.uTime;
      sh.uniforms.uSeasonTex = seasonUniforms.uSeasonTex; sh.uniforms.uSeasonWS = seasonUniforms.uSeasonWS;
      sh.vertexShader = 'uniform float uTime; varying vec4 vGS; varying float vGH;\n' + SEASON_GLSL.replace(/float snHash[\s\S]*$/, '') + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vGS = vec4(1.0, 0.0, 0.0, 0.0); vGH = position.y;
        #ifdef USE_INSTANCING
        vec3 iw = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        vGS = seasonW(iw.xz);
        transformed *= 1.0 - smoothstep(70.0, 115.0, distance(iw, cameraPosition));
        transformed *= 1.0 - 0.82 * vGS.z;   // зимой трава под снегом — торчат только кончики
        float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
        float sway = sin(uTime * 1.8 + ph) * 0.6 + sin(uTime * 3.1 + ph * 1.7) * 0.25;
        transformed.x += sway * position.y * 0.16;
        transformed.z += sway * position.y * 0.07;
        #endif`);
      // обе стороны травинки освещаются как земля (без переворота нормали у обратной грани)
      sh.fragmentShader = 'varying vec4 vGS; varying float vGH;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          { vec3 c = diffuseColor.rgb; float leaf = smoothstep(0.0, 0.03, c.g - max(c.r, c.b));
            vec3 au = mix(c, c * vec3(1.45, 0.95, 0.35), leaf);
            vec3 wi = mix(c, mix(c * vec3(0.8, 0.85, 0.9), vec3(0.85, 0.9, 0.96), smoothstep(0.0, 0.25, vGH)), leaf);
            vec3 sp = mix(c, c * vec3(0.85, 1.2, 0.65), leaf);
            diffuseColor.rgb = c * vGS.x + au * vGS.y + wi * vGS.z + sp * vGS.w; }`);
    };
    gm.customProgramCacheKey = () => 'grass-wind-sn';
    const CS = 96, nC = Math.ceil(WORLD_SIZE / CS), PER = 1300;
    const rnd = mulberry(91731);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), cc = new THREE.Color();
    const flowerCols = [0xffffff, 0xffe066, 0xff8fb1, 0xb59cff, 0xff6b5a].map(h => new THREE.Color(h));
    // сетка препятствий: трава не растёт сквозь камни, жилы, кусты, стволы и у входов в шахты
    const GC = 8, GN = Math.ceil(WORLD_SIZE / GC), block = new Map();
    const addBlock = (x, z, r) => { const i0 = Math.floor((x - r) / GC), i1 = Math.floor((x + r) / GC), j0 = Math.floor((z - r) / GC), j1 = Math.floor((z + r) / GC); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const key = j * GN + i; let l = block.get(key); if (!l) { l = []; block.set(key, l); } l.push(x, z, r * r); } };
    for (const r of W.resources) {
      if (!r || r.k === K.MINE) continue;
      const s0 = r.s || 1;
      const rad = r.k <= K.ANCIENT ? 0.55 * s0 + (r.k === K.ANCIENT ? 0.6 : 0) : r.k === K.SAPLING ? 0.5 : (NODE[r.k].r * s0) * 1.05 + 0.15;
      addBlock(r.x, r.z, rad);
    }
    for (const m of W.mines) addBlock(m.x, m.z, 11);
    for (const b of W.bridges) { const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2; if (Number.isFinite(mx)) addBlock(mx, mz, Math.hypot(b.bx - b.ax, b.bz - b.az) / 2 + 3); }
    const blocked = (x, z) => { const l = block.get(Math.floor(z / GC) * GN + Math.floor(x / GC)); if (!l) return false; for (let q = 0; q < l.length; q += 3) { const dx = x - l[q], dz = z - l[q + 1]; if (dx * dx + dz * dz < l[q + 2]) return true; } return false; };
    this.grassChunks = [];
    for (let cj = 0; cj < nC; cj++) for (let ci = 0; ci < nC; ci++) {
      const tufts = [], flowers = [];
      for (let k = 0; k < PER; k++) {
        const x = ci * CS + rnd() * CS, z = cj * CS + rnd() * CS;
        const h = W.height(x, z);
        if (h < 1.6 || h > 46) continue;
        if (W.slope(x, z) > 0.5 || W.rockAt(x, z) > 0.32 || blocked(x, z)) continue;
        const ii = Math.round(x / HM_STEP), jj = Math.round(z / HM_STEP);
        if ((W.river[jj * HM_V + ii] || 0) > 0.2) continue;
        if (noise.fbm(x / 38 + 7.7, z / 38 - 3.3, 2) + rnd() * 0.5 < 0.05) continue;   // пятнами
        (rnd() < 0.07 ? flowers : tufts).push(x, h - 0.04, z, rnd() * 6.283, 0.6 + rnd() * 0.55);
      }
      const ch = { cx: ci * CS + CS / 2, cz: cj * CS + CS / 2, meshes: [] };
      for (const [arr, geo, isF] of [[tufts, tuftGeo, false], [flowers, flowerGeo, true]]) {
        const n = arr.length / 5;
        if (!n) continue;
        const im = new THREE.InstancedMesh(geo, gm, n);
        for (let k = 0; k < n; k++) {
          const o = k * 5;
          e.set(0, arr[o + 3], 0); q.setFromEuler(e); sc.setScalar(arr[o + 4]); pv.set(arr[o], arr[o + 1], arr[o + 2]);
          im.setMatrixAt(k, m4.compose(pv, q, sc));
          if (isF) cc.copy(flowerCols[k % flowerCols.length]);
          else {
            const x = arr[o], z = arr[o + 2];
            cc.copy(TC.lush).lerp(TC.dry, sstep(-0.25, 0.55, noise.fbm(x / 150 - 17.1, z / 150 + 9.7, 3) + (arr[o + 1] - 14) / 70));
            cc.lerp(TC.forest, sstep(-0.05, 0.4, noise.fbm(x / 220 + 40.3, z / 220 - 60.1, 2)) * 0.85);
            cc.multiplyScalar(0.9 + rnd() * 0.2);
          }
          im.setColorAt(k, cc);
        }
        im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        im.receiveShadow = true; im.castShadow = false;
        im.visible = false;
        im.userData.pts = arr; im.userData.full = n;
        this.scene.add(im);
        ch.meshes.push(im);
      }
      this.grassChunks.push(ch);
    }
    this._gm4 = m4; this._gq = q; this._ge = e; this._gs = sc; this._gp = pv;
  }
  // Снегопад вокруг камеры: снежинки падают и кружатся, видны только там, где на карте зима
  buildSnow() {
    const N = 4200, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    const rnd = mulberry(7717);
    for (let i = 0; i < N; i++) { pos[i * 3] = rnd(); pos[i * 3 + 1] = rnd(); pos[i * 3 + 2] = rnd(); seed[i] = rnd(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.snowU = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uVis: { value: 0 }, uScale: { value: 400 }, uLight: { value: 1 },
      uSeasonTex: seasonUniforms.uSeasonTex, uSeasonWS: seasonUniforms.uSeasonWS };
    const m = new THREE.ShaderMaterial({
      uniforms: this.snowU, transparent: true, depthWrite: false,
      vertexShader: `uniform float uTime, uVis, uScale; uniform vec3 uCenter; attribute float seed; varying float vA;
        ${SEASON_GLSL.replace(/float snHash[\s\S]*$/, '')}
        void main(){
          float R = 150.0, H = 60.0;
          float fall = 2.2 + seed * 1.6;
          vec3 wp = vec3(position.x * R, 0.0, position.z * R);
          wp.x += sin(uTime * 0.7 + seed * 40.0) * 1.6 + uTime * 0.9;
          wp.z += cos(uTime * 0.55 + seed * 27.0) * 1.6 + uTime * 0.4;
          wp.xz -= R * floor((wp.xz - uCenter.xz) / R + 0.5);
          float y = mod(position.y * H - uTime * fall, H);
          wp.y = uCenter.y - 6.0 + y;
          float e = length(wp.xz - uCenter.xz) / (R * 0.5);
          float w = smoothstep(0.35, 0.8, seasonW(wp.xz).z);
          vA = (1.0 - smoothstep(0.55, 0.95, e)) * uVis * w * smoothstep(0.0, 6.0, y) * (1.0 - smoothstep(H - 8.0, H, y));
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          gl_PointSize = clamp(uScale * (0.1 + seed * 0.09) / -mv.z, 1.0, 7.0);
          gl_Position = projectionMatrix * mv;
          if (vA < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `uniform float uLight; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; float a = (1.0 - d * 4.0) * vA; gl_FragColor = vec4(vec3(0.97, 0.98, 1.0) * uLight, a * 0.9); }`
    });
    this.snow = new THREE.Points(g, m);
    this.snow.frustumCulled = false;
    this.snow.renderOrder = 2;
    this.snow.visible = false;
    this.scene.add(this.snow);
    this._nwP = [0, 0, 0, 0];
  }
  // Северное сияние в зимнем биоме (3 волнистые ленты в одном меше, целиком на GPU — 1 draw call)
  buildAurora() {
    let wx = 0, wz = 0, wsum = 0;
    const tmp = [0, 0, 0, 0];
    for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) {
      const x = (i + 0.5) / 12 * WORLD_SIZE, z = (j + 0.5) / 12 * WORLD_SIZE;
      const w = seasonAt(x, z, tmp)[2];
      if (w > 0.2) { wx += x * w; wz += z * w; wsum += w; }
    }
    const cx = wsum > 0 ? wx / wsum : WORLD_SIZE * 0.25;
    const cz = wsum > 0 ? wz / wsum : WORLD_SIZE * 0.25;
    const pos = [], uv = [], band = [], idx = [];
    const BANDS = 3, SEGS = 34;
    let vOff = 0;
    for (let b = 0; b < BANDS; b++) {
      const span = 540 + b * 90;
      const zOff = (b - 1) * 105;
      const ang = (b - 1) * 0.34 + 0.25;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let i = 0; i <= SEGS; i++) {
        const u = i / SEGS;
        const lx = (u - 0.5) * span;
        const lz = zOff + Math.sin(u * Math.PI * 2.4 + b * 1.9) * 55 + Math.cos(u * Math.PI * 1.3 - b) * 28;
        const x = cx + lx * ca - lz * sa;
        const z = cz + lx * sa + lz * ca;
        const y0 = 138 + b * 14, y1 = y0 + 68 + b * 10;
        pos.push(x, y0, z, x, y1, z);
        uv.push(u, 0, u, 1);
        band.push(b, b);
        if (i < SEGS) {
          const a0 = vOff + i * 2;
          idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
        }
      }
      vOff += (SEGS + 1) * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aBand', new THREE.Float32BufferAttribute(band, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.auroraU = {
      uTime: { value: 0 },
      uVis: { value: 0 },
      uSeasonTex: seasonUniforms.uSeasonTex,
      uSeasonWS: seasonUniforms.uSeasonWS
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.auroraU,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `
        uniform float uTime;
        attribute float aBand;
        varying vec2 vUv;
        varying vec2 vXZ;
        varying float vBand;
        void main() {
          vUv = uv; vBand = aBand;
          vec3 p = position;
          float wave = sin(uv.x * 11.0 + uTime * 0.45 + aBand * 2.1) * 14.0
                     + cos(uv.x * 5.0 - uTime * 0.3 + aBand) * 9.0;
          p.z += wave * (0.35 + uv.y * 0.65);
          p.x += sin(uv.x * 7.0 - uTime * 0.25 + aBand) * 8.0 * uv.y;
          vXZ = p.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime, uVis;
        varying vec2 vUv, vXZ;
        varying float vBand;
        ${SEASON_GLSL.replace(/float snHash[\s\S]*$/, '')}
        void main() {
          float winter = smoothstep(0.18, 0.72, seasonW(vXZ).z);
          float hEdge = sin(vUv.x * 3.14159265);
          float vFade = smoothstep(0.0, 0.26, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
          float ray1 = 0.55 + 0.45 * sin(vUv.x * 46.0 + uTime * 0.9 + vBand * 3.0);
          float ray2 = 0.55 + 0.45 * sin(vUv.x * 83.0 - uTime * 1.25 + vBand * 5.0);
          float shimmer = 0.45 + 0.55 * ray1 * ray2;
          vec3 cLow = vec3(0.14, 0.96, 0.62);
          vec3 cMid = vec3(0.24, 0.80, 1.00);
          vec3 cTop = vec3(0.62, 0.30, 0.96);
          vec3 col = mix(cLow, cMid, smoothstep(0.1, 0.55, vUv.y));
          col = mix(col, cTop, smoothstep(0.5, 0.95, vUv.y));
          float alpha = winter * hEdge * vFade * shimmer * uVis;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col * alpha, alpha);
        }`
    });
    this.aurora = new THREE.Mesh(g, m);
    this.aurora.renderOrder = 1;
    this.aurora.castShadow = false;
    this.aurora.receiveShadow = false;
    this.scene.add(this.aurora);
    this._aurCenter = [cx, cz];
  }
  // зимняя зона рядом с камерой (снегопад виден и с края)
  _nearWinter(t) {
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (seasonAt(t.x + Math.cos(a) * 70, t.z + Math.sin(a) * 70, this._nwP)[2] > 0.01) return true; }
    return false;
  }
  // Пыльца/пушинки в солнечном свете вокруг камеры (анимация целиком в шейдере)
  buildPollen() {
    const N = 420, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    const rnd = mulberry(5531);
    for (let i = 0; i < N; i++) { pos[i * 3] = rnd(); pos[i * 3 + 1] = rnd(); pos[i * 3 + 2] = rnd(); seed[i] = rnd(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.pollenU = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uVis: { value: 1 }, uScale: { value: 400 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.pollenU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uTime, uVis, uScale; uniform vec3 uCenter; attribute float seed; varying float vA;
        void main(){
          float R = 70.0;
          vec3 wp = vec3(position.x * R, 0.0, position.z * R);
          wp.x += sin(uTime * 0.21 + seed * 30.0) * 3.0 + uTime * 0.7;
          wp.z += cos(uTime * 0.17 + seed * 21.0) * 3.0 + uTime * 0.35;
          wp.xz -= R * floor((wp.xz - uCenter.xz) / R + 0.5);
          wp.y = uCenter.y + 0.6 + position.y * 7.0 + sin(uTime * 0.8 + seed * 12.0) * 0.5;
          vec2 e = abs(wp.xz - uCenter.xz) / (R * 0.5);
          vA = (1.0 - smoothstep(0.6, 1.0, max(e.x, e.y))) * uVis * (0.55 + 0.45 * sin(uTime * 2.0 + seed * 40.0));
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          gl_PointSize = clamp(uScale * (0.06 + seed * 0.05) / -mv.z, 1.0, 9.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; float a = (1.0 - d * 4.0) * vA; gl_FragColor = vec4(vec3(1.0, 0.94, 0.72) * a * 0.9, a); }`
    });
    this.pollen = new THREE.Points(g, m);
    this.pollen.frustumCulled = false;
    this.pollen.renderOrder = 2;
    this.scene.add(this.pollen);
  }
  // Стайки птиц, кружащие над местностью рядом с камерой (взмахи крыльев — в шейдере)
  buildBirds() {
    const pos = [], col = [];
    const tri = (a, b, c, color) => { const cc = new THREE.Color(color); for (const v of [a, b, c]) { pos.push(v[0], v[1], v[2]); col.push(cc.r, cc.g, cc.b); } };
    tri([0, 0.05, 0.55], [-0.13, 0, -0.2], [0.13, 0, -0.2], 0x2f3338);      // тело
    tri([0, 0.05, 0.55], [0.13, 0, -0.2], [0, -0.1, 0], 0x464b52);
    tri([0, 0.05, 0.55], [0, -0.1, 0], [-0.13, 0, -0.2], 0x464b52);
    tri([-0.1, 0.02, 0.25], [-1.15, 0.05, -0.05], [-0.1, 0.02, -0.15], 0xe9ecef);  // крылья
    tri([0.1, 0.02, 0.25], [0.1, 0.02, -0.15], [1.15, 0.05, -0.05], 0xe9ecef);
    tri([-0.75, 0.04, 0.0], [-1.15, 0.05, -0.05], [-0.9, 0.04, -0.12], 0x2f3338);  // кончики
    tri([0.75, 0.04, 0.0], [0.9, 0.04, -0.12], [1.15, 0.05, -0.05], 0x2f3338);
    tri([0, 0.02, -0.15], [-0.22, 0.02, -0.5], [0.22, 0.02, -0.5], 0x2f3338);      // хвост
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    const bu = this.birdU = { uTime: { value: 0 } };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = bu.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.3;
        float fl = sin(uTime * 7.0 + ph);
        float ax = abs(position.x);
        transformed.y += fl * ax * ax * 0.55 + fl * ax * 0.15;
        #endif`);
    };
    m.customProgramCacheKey = () => 'birds';
    const FL = 3, PER = 6;
    this.birds = new THREE.InstancedMesh(g, m, FL * PER);
    this.birds.frustumCulled = false;
    this.flocks = [];
    for (let f = 0; f < FL; f++) this.flocks.push({ x: WORLD_SIZE / 2, z: WORLD_SIZE / 2, y: 50, r: 26 + f * 9, sp: 0.16 + f * 0.04, ph: f * 2.1, dir: f % 2 ? 1 : -1, offs: Array.from({ length: PER }, (_, i) => [(i % 3 - 1) * 2.2 + Math.sin(i) * 0.8, (i % 2) * 1.2 - (i > 2 ? 1.5 : 0), Math.floor(i / 2) * 1.6]) });
    this._bm = new THREE.Matrix4(); this._bq = new THREE.Quaternion(); this._bp = new THREE.Vector3(); this._bs = new THREE.Vector3(1.1, 1.1, 1.1); this._bup = new THREE.Vector3(0, 1, 0);
    this.scene.add(this.birds);
  }
  updateAmbient(time) {
    const t = this.rig.target, dist = this.rig.dist;
    // пыльца видна вблизи
    const pu = this.pollenU;
    pu.uTime.value = time; pu.uCenter.value.copy(t);
    const sw = seasonAt(t.x, t.z, this._sw || (this._sw = [1, 0, 0, 0]));
    pu.uVis.value = (this.T.pollen ? Math.max(0, Math.min(1, (120 - dist) / 60)) : 0) * (1 - sw[2]);
    // снегопад в зимней зоне (и у её края — по весу сезона в каждой снежинке)
    const su = this.snowU;
    su.uTime.value = time; su.uCenter.value.copy(t);
    const cam = this.camera.position;
    // снег идёт, только когда камера смотрит на зимнюю зону (без «висящих» снежинок над осенью/летом вдали)
    su.uVis.value = Math.min(1, sw[2] * 2.5) * Math.max(0, Math.min(1, (260 - (cam.y - t.y)) / 100));
    su.uScale.value = window.innerHeight * 0.9;
    su.uLight.value = this.dayState ? 0.45 + 0.55 * this.dayState.light : 1;
    this.snow.visible = su.uVis.value > 0.01;
    if (this.aurora && this.auroraU) {
      const nF = this.dayState ? (1 - this.dayState.light) : 0.4;
      const au = this.auroraU;
      au.uTime.value = time;
      const vis = (0.18 + 0.68 * nF) * Math.min(1, sw[2] * 2.2 + (this._nearWinter(t) ? 0.45 : 0.0));
      au.uVis.value = vis;
      this.aurora.visible = vis > 0.01;
    }
    pu.uScale.value = window.innerHeight * 0.9;
    this.pollen.visible = pu.uVis.value > 0.01;
    // птицы (с большой высоты не видны и не тратят CPU)
    this.birds.visible = dist < 320;
    if (this.birds.visible) {
      this.birdU.uTime.value = time;
      let k = 0;
      for (let f = 0; f < this.flocks.length; f++) {
        const F = this.flocks[f];
        const fx = F.x - t.x, fz = F.z - t.z;
        if (fx * fx + fz * fz > 260 * 260) {   // стайка улетела далеко — переносим поближе к камере
          const a = time * 0.37 + f * 2.4;
          F.x = t.x + Math.cos(a) * (60 + f * 40); F.z = t.z + Math.sin(a) * (60 + f * 40);
          F.y = Math.max(this.world.height(F.x, F.z), 0) + 38 + f * 9;
        }
        F.x += Math.cos(time * 0.05 + F.ph) * 0.02; F.z += Math.sin(time * 0.04 + F.ph) * 0.02;
        const ang = time * F.sp * F.dir + F.ph;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const yaw = Math.atan2(-sa * F.dir, ca * F.dir);
        for (let i = 0; i < F.offs.length; i++) {
          const o = F.offs[i];
          const lx = o[0], lz = -o[2];
          const cy = Math.cos(yaw), sy = Math.sin(yaw);
          this._bp.set(F.x + ca * F.r + lx * cy + lz * sy, F.y + o[1] + Math.sin(time * 0.9 + i) * 0.4, F.z + sa * F.r - lx * sy + lz * cy);
          this._bq.setFromAxisAngle(this._bup, yaw);
          this.birds.setMatrixAt(k++, this._bm.compose(this._bp, this._bq, this._bs));
        }
      }
      this.birds.instanceMatrix.needsUpdate = true;
    }
  }
  // убрать траву под постройкой (круг) или дорогой (отрезок)
  clearGrass(x1, z1, x2, z2, r) {
    const m4 = this._gm4, q = this._gq, e = this._ge, sc = this._gs, pv = this._gp;
    const minX = Math.min(x1, x2) - r, maxX = Math.max(x1, x2) + r, minZ = Math.min(z1, z2) - r, maxZ = Math.max(z1, z2) + r;
    const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1e-6;
    for (const ch of this.grassChunks) {
      if (ch.cx + 50 < minX || ch.cx - 50 > maxX || ch.cz + 50 < minZ || ch.cz - 50 > maxZ) continue;
      for (const im of ch.meshes) {
        const a = im.userData.pts; let dirty = false;
        for (let k = 0, n = a.length / 5; k < n; k++) {
          const o = k * 5, px = a[o], pz = a[o + 2];
          if (px < minX || px > maxX || pz < minZ || pz > maxZ || a[o + 4] === 0) continue;
          const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / L2));
          const ex = px - (x1 + dx * t), ez = pz - (z1 + dz * t);
          if (ex * ex + ez * ez > r * r) continue;
          a[o + 4] = 0; e.set(0, 0, 0); q.setFromEuler(e); sc.setScalar(0); pv.set(px, a[o + 1], pz);
          im.setMatrixAt(k, m4.compose(pv, q, sc)); dirty = true;
        }
        if (dirty) im.instanceMatrix.needsUpdate = true;
      }
    }
  }
  updateGrass(time) {
    this.grassUniforms.uTime.value = time;
    const t = this.rig.target, cam = this.camera.position;
    const dy = cam.y - t.y;
    const R = this.T.grassR;
    const show = dy < 140 && R > 0;
    for (let i = 0; i < this.grassChunks.length; i++) {
      const ch = this.grassChunks[i];
      const vis = show && Math.abs(ch.cx - t.x) < R && Math.abs(ch.cz - t.z) < R;
      for (let k = 0; k < ch.meshes.length; k++) ch.meshes[k].visible = vis;
    }
  }
  addMine(m) {
    const model = createMineModel(m, m.ore, this.world);
    model.matrixWorldAutoUpdate = false;
    model.updateMatrixWorld(true);
    this.scene.add(model);
    this.mineModels.set(m, model);
  }
  buildComposer() {
    const w = window.innerWidth, h = window.innerHeight, pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, stencilBuffer: false, samples: this.T.msaa || 0 });
    rt.depthTexture = new THREE.DepthTexture(w * pr, h * pr);
    rt.depthTexture.type = THREE.UnsignedIntType;
    const composer = this.composer = new EffectComposer(this.renderer, rt);
    // второй буфер без общей текстуры глубины (иначе петля обратной связи при чтении глубины в DOF)
    // RenderPass рисует в readBuffer (= renderTarget2): только у него текстура глубины
    composer.renderTarget2.depthTexture = rt.depthTexture;
    composer.renderTarget1.depthTexture = null;
    composer.renderTarget1.samples = 0;   // MSAA нужен только буферу, куда рисуется сцена
    composer.addPass(new RenderPass(this.scene, this.camera));
    // мягкое свечение ярких бликов (солнце на воде, кристалл, снег). Проход рисует поверх readBuffer — чётность буферов не меняется
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.28, 0.55, 1.35);
    this.bloom.enabled = this.T.bloom;
    // защита от NaN/Inf-пикселей: без неё одна «битая» точка размывается bloom'ом в чёрный прямоугольник
    {
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv );\n\t\t\tif (!(texel.r == texel.r && texel.g == texel.g && texel.b == texel.b && texel.a == texel.a)) texel = vec4(0.0);\n\t\t\ttexel = clamp(texel, vec4(0.0), vec4(16.0));');
      hp.needsUpdate = true;
    }
    composer.addPass(this.bloom);
    this.bokeh = new StylizedBokehPass(this.scene, this.camera, { focus: 60, aperture: 0.0, maxblur: 0.0055 });
    composer.addPass(this.bokeh);
    composer.addPass(new OutputPass());
    this.fxaa = new ShaderPass(FXAAShader);
    this.fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    this.fxaa.enabled = !(this.T.msaa > 0);   // при MSAA размывающий FXAA не нужен
    this.fxaa.needsSwap = false; // чётное число переключений буферов за кадр — RenderPass всегда пишет в renderTarget2
    composer.addPass(this.fxaa);
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const dt = this.composer.renderTarget2.depthTexture;
    if (dt) { dt.image.width = Math.floor(w * pr); dt.image.height = Math.floor(h * pr); }
    this.fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
  }
  treeFall(r) {
    const geo = this.resources.geos[r.k] && this.resources.geos[r.k].high;
    if (!geo) return;
    const m = new THREE.Mesh(geo, vcMat);
    m.castShadow = true;
    const y = this.world.height(r.x, r.z);
    m.position.set(r.x, y, r.z);
    m.rotation.y = r.rot;
    m.scale.setScalar(r.s);
    const axis = new THREE.Vector3(Math.cos(r.id), 0, Math.sin(r.id)).normalize();
    this.scene.add(m);
    this.falling.push({ m, t: 0, axis, y });
  }
  updateFalling(dt) {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t += dt;
      const a = Math.min(1, f.t / 1.4);
      const ang = a * a * (Math.PI / 2 - 0.12);
      f.m.quaternion.setFromAxisAngle(f.axis, ang);
      if (f.t > 2.2) { f.m.position.y = f.y - (f.t - 2.2) * 1.5; f.m.scale.multiplyScalar(0.985); }
      if (f.t > 3.6) { this.scene.remove(f.m); this.falling.splice(i, 1); }
    }
  }
  // луч к земле (марширование по карте высот)
  groundPick(ndcX, ndcY) {
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
    let t = 0, prevT = 0;
    const maxT = 5000;
    let step = 0.5;
    const above = (tt) => { const x = o.x + d.x * tt, z = o.z + d.z * tt, y = o.y + d.y * tt; return y - Math.max(this.world.groundY(x, z), -0.1); };
    let pa = above(0);
    while (t < maxT) {
      step = Math.max(0.35, t * 0.006);
      t += step;
      const a = above(t);
      if (a < 0) {
        let lo = prevT, hi = t;
        for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (above(mid) < 0) hi = mid; else lo = mid; }
        const tt = (lo + hi) / 2;
        return new THREE.Vector3(o.x + d.x * tt, o.y + d.y * tt, o.z + d.z * tt);
      }
      prevT = t; pa = a;
    }
    return null;
  }
  // «Новая игра»: смена дня и ночи (общие часы с сервером). Плавно смешивает свет, небо, туман и воду.
  updateDayNight(dt) {
    const su = this.sky.material.uniforms, wu = this.waterUniforms;
    if (!this._dn) {
      const C = (h) => new THREE.Color(h);
      this._dn = {
        nv: 0, wv: 0, init: false,
        A: { sunC: this.sun.color.clone(), sunI: this.sun.intensity, hS: this.hemi.color.clone(), hG: this.hemi.groundColor.clone(), hI: this.hemi.intensity,
          top: su.top.value.clone(), hor: su.hor.value.clone(), fogC: su.fogC.value.clone(), skySun: su.sunC.value.clone(), fog: this.scene.fog.color.clone(),
          wSky: wu.cSky.value.clone(), wSun: wu.cSun.value.clone(), exp: this.renderer.toneMappingExposure, heart: heartMat.emissiveIntensity, bloom: this.bloom ? this.bloom.strength : 0 },
        N: { sunC: C(0xa6c0ff), sunI: 1.25, hS: C(0x6a82c4), hG: C(0x2a3044), hI: 0.95,
          top: C(0x08112a), hor: C(0x2a3a6a), fogC: C(0x24335c), skySun: C(0xd8e4ff), fog: C(0x22315a),
          wSky: C(0x3a4c80), wSun: C(0xd8e4ff), exp: 1.08, heart: 1.6, bloom: 0.5 },
        W: { sunC: C(0xff8a4a), hor: C(0xffa36e), fogC: C(0xf2b08a), skySun: C(0xff9a5a), top: C(0x4d5fa8) }
      };
    }
    const D = this._dn, A = D.A, N = D.N, W = D.W;
    const di = dayInfo();
    const tN = 1 - di.light, tW = di.night ? 0 : 4 * di.light * (1 - di.light);
    const f = D.init ? 1 - Math.exp(-Math.min(dt, 0.25) * 0.8) : 1; D.init = true;
    D.nv += (tN - D.nv) * f; D.wv += (tW - D.wv) * f;
    const n = D.nv, w = D.wv;
    const L = (out, a, b, t) => out.copy(a).lerp(b, t);
    L(this.sun.color, A.sunC, N.sunC, n).lerp(W.sunC, w * 0.7);
    this.sun.intensity = A.sunI + (N.sunI - A.sunI) * n;
    L(this.hemi.color, A.hS, N.hS, n); L(this.hemi.groundColor, A.hG, N.hG, n);
    this.hemi.intensity = A.hI + (N.hI - A.hI) * n;
    L(su.top.value, A.top, N.top, n).lerp(W.top, w * 0.5);
    L(su.hor.value, A.hor, N.hor, n).lerp(W.hor, w * 0.8);
    L(su.fogC.value, A.fogC, N.fogC, n).lerp(W.fogC, w * 0.6);
    L(su.sunC.value, A.skySun, N.skySun, n).lerp(W.skySun, w * 0.7);
    su.uNight.value = n;
    L(this.scene.fog.color, A.fog, N.fog, n).lerp(W.fogC, w * 0.5);
    L(wu.cSky.value, A.wSky, N.wSky, n).lerp(W.hor, w * 0.4);
    L(wu.cSun.value, A.wSun, N.wSun, n);
    this.renderer.toneMappingExposure = A.exp + (N.exp - A.exp) * n;
    heartMat.emissiveIntensity = A.heart + (N.heart - A.heart) * n;
    if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN5) this.bloom.strength *= 1.35; else if (SKIN4) this.bloom.strength *= 1.15; else if (SKIN3) this.bloom.strength *= 1.28; }
    this.dayState = di;
  }
  rayInfo(ndcX, ndcY) { this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera); return this.raycaster.ray; }
  render(dt, time, updateCam = true) {
    const rig = this.rig;
    if (updateCam) rig.update(dt);
    const t = rig.target;
    // тени следуют за камерой (с привязкой к текселю против мерцания)
    // на обзорном масштабе (вся карта) и при отдалении перерисовываем тени реже — меньше нагрузка на CPU/GPU
    const wantS = Math.min(145, Math.max(70, Math.round(rig.dist * 0.78 / 10) * 10));
    if (wantS !== this.shadowS) {
      this.shadowS = wantS;
      const sc = this.sun.shadow.camera;
      sc.left = -wantS; sc.right = wantS; sc.top = wantS; sc.bottom = -wantS; sc.far = 380 + wantS * 1.3;
      sc.updateProjectionMatrix();
      this.sun.shadow.normalBias = 0.035 + wantS * 0.00055;
      this._shadowMoved = true;
    }
    const S = this.sun.shadow.camera.right;
    const texel = (S * 2) / this.sun.shadow.mapSize.x;
    const sx = Math.round(t.x / texel) * texel, sz = Math.round(t.z / texel) * texel;
    this.sun.target.position.set(sx, t.y, sz);
    this.sun.position.set(sx + this.sunDir.x * 300, t.y + this.sunDir.y * 300, sz + this.sunDir.z * 300);
    this.sun.target.updateMatrixWorld();
    const T = this.T;
    this._frame++;
    const shEvery = rig.dist > 260 ? Math.max(T.shadowEvery, 4) : rig.dist > 170 ? Math.max(T.shadowEvery, 2) : T.shadowEvery;
    if (this.renderer.shadowMap.enabled && (this._frame % shEvery === 0 || this._shadowMoved)) this.renderer.shadowMap.needsUpdate = true;
    this._shadowMoved = false;
    this.resources.updateLOD(this.camera.position, t, this.renderer.shadowMap.enabled, ((this.shadowS || 90) + 30) * T.shadowR, T.lodNear);
    windUniforms.uTime.value = time;
    lookUniforms.uTime.value = time;
    this.updateAmbient(time);
    this.updateDayNight(dt);
    this.waterUniforms.uTime.value = time;
    this.updateGrass(time);
    for (const c of this.clouds) { c.position.x += dt * 2.2; if (c.position.x > WORLD_SIZE + 400) c.position.x -= WORLD_SIZE + 800; }
    this.sky.position.copy(this.camera.position);
    this.updateFalling(dt);
    const camDist = this.camera.position.distanceTo(t);
    this.bokeh.uniforms.focus.value = camDist;
    this.bokeh.uniforms.range.value = Math.max(30, camDist * 0.7) * (this.bokeh.farK || 1);
    const wantAO = (this.dof === 'off' || this.tier === 'low' || this.tier === 'ultra' || camDist > 260) ? 0 : 1.6;
    if (this.bokeh.uniforms.aoK.value !== wantAO) this.bokeh.uniforms.aoK.value = wantAO;
    this.composer.render(dt);
  }
}
