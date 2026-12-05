// =====================================================================
//  Сущности на клиенте: юниты, постройки, повозки, лут, эффекты,
//  интерполяция, анимации, LOD, подписи/полоски HP (2D-оверлей), пикинг.
// =====================================================================
import * as THREE from 'three';
import { G, shEnd } from './state.js';
import { ST, UNIT_CLASS, BUILDINGS, CARRIAGES, ITEMS, K, NODE, unitDisplayName, BASE_RADIUS, MAT_COLOR, nodeRes, RES_COLOR, RAM_SEATS, PILE_TOP, POS_SCALE } from '../shared/data.js';
import { MINE_LEN } from '../shared/terrain.js';
import { moundHeight } from '../shared/mine.js';
import { createUnitModel, createWolfModel, createBossModel, setUnitEquipment, ensureHammer, createBuildingModel, createCarriageModel, createBridgeModel, lootGeometry, heartMat, vcMat, GB, ringPull, addFoundation, createMonumentModel, conformRing, RAM_HOLD, RAM_REST, disposeObject3D, markShared } from './models.js';
import { THUMB_URL } from './thumbs.js';
import { fitToGround, shapeOfBuilding, distToB } from './placement.js';
import { makePlayerBridge, ladderInward, WALL_TYPES } from '../shared/deck.js';
import { audio } from './audio.js';
import { ICONS, ICONS_SVG } from './icons.js';

const _v = new THREE.Vector3();
const _proj = [0, 0, 0];
// высота верхушки ресурса по типу (для полоски запаса)
const RES_TOP = [5.6, 6.8, 6.0, 10.0, 1.7, 1.7, 1.7, 1.35, 0, 1.0, 1.8, 1.9, 2.0];
const TAU = Math.PI * 2;
const lerpAngle = (a, b, f) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * f; };
const colorOf = (owner) => { const p = G.players.get(owner); return p ? p.color : '#9a9a9a'; };

// --------------------------------------------------------------- шейдер Камня Сердца
export const heartUniforms = { uTime: { value: 0 } };
heartMat.onBeforeCompile = (sh) => {
  sh.uniforms.uTime = heartUniforms.uTime;
  sh.fragmentShader = 'uniform float uTime;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    float hsPulse = 0.5 + 0.5 * sin(uTime * 1.25);
    float hsFres = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.2);
    float hsBand = 0.5 + 0.5 * sin(vViewPosition.y * 2.2 - uTime * 1.6);
    totalEmissiveRadiance += vec3(0.22, 0.52, 1.0) * (0.28 + 0.22 * hsPulse + 0.12 * hsBand) + vec3(0.55, 0.8, 1.0) * hsFres * 0.85;`);
};
heartMat.needsUpdate = true;

// --------------------------------------------------------------- частицы
const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere(), _sp2 = [0, 0];
class Particles {
  constructor(scene, max = 700) {
    this.max = max;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ flatShading: true }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.ml = new Float32Array(max); this.sz = new Float32Array(max); this.grav = new Float32Array(max);
    this.next = 0; this.alive = 0;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, c); }
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._c = new THREE.Color(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  spawn(x, y, z, n, color, speed = 4, size = 0.18, life = 0.9, grav = 14, up = 1) {
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (this.next + 1) % this.max;
      this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
      const a = Math.random() * TAU, s = speed * (0.4 + Math.random() * 0.8);
      this.vel[i * 3] = Math.cos(a) * s; this.vel[i * 3 + 1] = (0.5 + Math.random()) * speed * up; this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.life[i] = this.ml[i] = life * (0.6 + Math.random() * 0.6);
      this.sz[i] = size * (0.6 + Math.random() * 0.8);
      this.grav[i] = grav;
      this._c.set(color); this._c.multiplyScalar(0.85 + Math.random() * 0.3);
      this.mesh.setColorAt(i, this._c);
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.alive = this.max;
  }
  update(dt) {
    if (!this.alive) return;
    let any = 0;
    const m = this._m;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, m); continue; }
      any++;
      const j = i * 3;
      this.vel[j + 1] -= this.grav[i] * dt;
      this.p[j] += this.vel[j] * dt; this.p[j + 1] += this.vel[j + 1] * dt; this.p[j + 2] += this.vel[j + 2] * dt;
      const s = this.sz[i] * Math.min(1, this.life[i] / this.ml[i] * 2);
      this._p.set(this.p[j], this.p[j + 1], this.p[j + 2]);
      this._e.set(this.life[i] * 5, this.life[i] * 3, 0); this._q.setFromEuler(this._e);
      this._s.set(s, s, s);
      m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!any) this.alive = 0;
  }
}

// --------------------------------------------------------------- 0.15: волны по земле (топот, огненное кольцо, корни, рывок)
class GroundRings {
  constructor(scene) {
    const geo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
    this.pool = [];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat); m.visible = false; m.renderOrder = 3; scene.add(m);
      this.pool.push({ m, on: false });
    }
  }
  add(x, y, z, r, color, life = 0.8, hold = false) {
    const p = this.pool.find(q => !q.on) || this.pool[0];
    Object.assign(p, { on: true, t: 0, life, r, hold });
    p.m.material.color.set(color); p.m.position.set(x, y + 0.15, z); p.m.visible = true;
  }
  update(dt) {
    for (const p of this.pool) {
      if (!p.on) continue;
      p.t += dt;
      const f = Math.min(1, p.t / p.life);
      const s = p.hold ? p.r * (0.9 + Math.sin(p.t * 12) * 0.05) : p.r * (0.2 + 0.8 * f);
      p.m.scale.set(s, 1, s);
      p.m.material.opacity = (p.hold ? 0.55 : 0.75) * (1 - f * f);
      if (f >= 1) { p.on = false; p.m.visible = false; }
    }
  }
}

// --------------------------------------------------------------- снаряды
class Projectiles {
  constructor(scene, particles) {
    this.parts = particles;
    const ag = new GB(41); ag.box(0.05, 0.05, 1.0, 0x8a6136, 0, 0, 0); ag.cone(0.07, 0.2, 4, 0xc9ced6, 0, 0, 0.58, Math.PI / 2, 0, 0); ag.box(0.14, 0.02, 0.2, 0xeeeeee, 0, 0, -0.45);
    const arrowGeo = ag.build();
    const ballGeo = new THREE.IcosahedronGeometry(0.28, 1);
    const ballMat = new THREE.MeshLambertMaterial({ color: 0x2b2f35 });
    this.pool = [];
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(arrowGeo, vcMat); m.visible = false; scene.add(m); this.pool.push({ m, kind: 'arrow', on: false }); }
    for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(ballGeo, ballMat); m.visible = false; m.castShadow = true; scene.add(m); this.pool.push({ m, kind: 'ball', on: false }); }
    // 0.15: болт баллисты и валун тролля
    const bg = new GB(45); bg.box(0.1, 0.1, 2.0, 0x4a3220, 0, 0, 0); bg.cone(0.13, 0.4, 4, 0x8a929b, 0, 0, 1.15, Math.PI / 2, 0, 0); bg.box(0.34, 0.03, 0.4, 0xd9534f, 0, 0, -0.85); bg.box(0.03, 0.34, 0.4, 0xd9534f, 0, 0, -0.85);
    const boltGeo = bg.build();
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(boltGeo, vcMat); m.visible = false; scene.add(m); this.pool.push({ m, kind: 'bolt', on: false }); }
    const rockGeo = new THREE.IcosahedronGeometry(1.3, 0), rockMat = new THREE.MeshLambertMaterial({ color: 0xbfd8e6, flatShading: true });
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(rockGeo, rockMat); m.visible = false; m.castShadow = true; scene.add(m); this.pool.push({ m, kind: 'boulder', on: false }); }
    // 0.16: снаряды катапульты — каменный валун и горючий камень (тёмный, с раскалёнными трещинами и языками пламени)
    const csGeo = new THREE.DodecahedronGeometry(0.62, 0), csMat = new THREE.MeshLambertMaterial({ color: 0x8a8780, flatShading: true });
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(csGeo, csMat); m.visible = false; m.castShadow = true; scene.add(m); this.pool.push({ m, kind: 'catstone', on: false }); }
    const cfMat = new THREE.MeshLambertMaterial({ color: 0x3a2c26, emissive: 0x7a2a08, flatShading: true });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Group();
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), cfMat); rock.castShadow = true; m.add(rock);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.8, 10, 8), flameMat); fl.scale.set(1, 1, 1.8); m.add(fl);
      const co = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), coreMat); m.add(co);
      m.userData = { rock, fl, co };
      m.visible = false; scene.add(m); this.pool.push({ m, kind: 'catfire', on: false });
    }
  }
  fire(kind, x, y, z, tx, ty, tz, durIn) {
    const p = this.pool.find(q => !q.on && q.kind === kind);
    if (!p) return;
    const d = Math.hypot(tx - x, tz - z);
    const cat = kind === 'catstone' || kind === 'catfire';
    const dur = durIn || (kind === 'ball' ? 0.35 + d / 55 : kind === 'bolt' ? 0.08 + d / 90 : kind === 'boulder' ? 0.5 + d / 30 : 0.15 + d / 45);
    const arc = cat ? 4 + d * 0.32 : kind === 'ball' ? d * 0.18 : kind === 'bolt' ? d * 0.02 : kind === 'boulder' ? d * 0.3 : d * 0.08;
    Object.assign(p, { on: true, x, y, z, tx, ty, tz, t: 0, dur, arc, trail: 0 });
    p.m.visible = true;
  }
  update(dt) {
    for (const p of this.pool) {
      if (!p.on) continue;
      p.t += dt;
      const f = Math.min(1, p.t / p.dur);
      const px = p.x + (p.tx - p.x) * f, pz = p.z + (p.tz - p.z) * f;
      const py = p.y + (p.ty - p.y) * f + Math.sin(f * Math.PI) * p.arc;
      if (p.kind === 'arrow' || p.kind === 'bolt') {
        const f2 = Math.min(1, f + 0.02);
        const nx = p.x + (p.tx - p.x) * f2, nz = p.z + (p.tz - p.z) * f2, ny = p.y + (p.ty - p.y) * f2 + Math.sin(f2 * Math.PI) * p.arc;
        p.m.position.set(px, py, pz);
        p.m.lookAt(nx, ny, nz);
      } else if (p.kind === 'catfire') {
        // горючий камень: летит, вращаясь; пламя вытянуто назад по ходу полёта, за ним — искры и дым
        p.m.position.set(px, py, pz);
        const f2 = Math.min(1, f + 0.02), nx = p.x + (p.tx - p.x) * f2, nz = p.z + (p.tz - p.z) * f2, ny = p.y + (p.ty - p.y) * f2 + Math.sin(f2 * Math.PI) * p.arc;
        p.m.lookAt(nx, ny, nz);
        const U = p.m.userData; U.rock.rotation.x += dt * 7; U.rock.rotation.y += dt * 5;
        const fl = 1 + Math.sin(p.t * 40) * 0.15; U.fl.scale.set(fl, fl, 1.8 + Math.sin(p.t * 31) * 0.3); U.fl.position.z = -0.45; U.co.scale.setScalar(0.9 + Math.sin(p.t * 47) * 0.1);
        p.trail -= dt; if (p.trail <= 0) { p.trail = 0.03; this.parts.spawn(px, py, pz, 2, 0xff8a2a, 0.8, 0.22, 0.35, -1); this.parts.spawn(px, py, pz, 1, 0x4a4440, 0.5, 0.4, 0.9, -2); }
      } else { p.m.position.set(px, py, pz); if (p.kind === 'boulder' || p.kind === 'catstone') { p.m.rotation.x += dt * 6; p.m.rotation.z += dt * 4; } }
      if (f >= 1) {
        p.on = false; p.m.visible = false;
        if (p.kind === 'boulder') { this.parts.spawn(p.tx, p.ty + 0.5, p.tz, 40, 0xbfd8e6, 7, 0.45, 1.0, 10); this.parts.spawn(p.tx, p.ty + 0.3, p.tz, 20, 0x9b9a93, 4, 0.5, 1.2, -1); audio.play('rock', p.tx, p.tz); }
        if (p.kind === 'bolt') { this.parts.spawn(p.tx, p.ty + 0.4, p.tz, 10, 0x8a929b, 3, 0.15, 0.5); audio.play('clang', p.tx, p.tz); }
        if (p.kind === 'ball') { this.parts.spawn(p.tx, p.ty + 0.3, p.tz, 26, 0xffa040, 6, 0.35, 0.7, 6); this.parts.spawn(p.tx, p.ty + 0.3, p.tz, 18, 0x6b6b6b, 3, 0.5, 1.4, -1.5); audio.play('boom', p.tx, p.tz); }
      }
    }
  }
}

// --------------------------------------------------------------- основной менеджер
const CAM_PASS = new Set(['mine_dig', 'mine_dig_2', 'mine_dig_3', 'path', 'spikes', 'ladder', 'sapling_plant', 'platform_stone', 'platform_iron', 'platform_slab', 'platform_slab_iron', 'bridge', 'mine_flag']);
const NO_SHADOW_B = new Set(['farm', 'farm_good', 'farm_best', 'spikes', 'trap', 'mine_flag', 'pile', 'platform_slab', 'platform_slab_iron']);
export class Entities {
  constructor(gs) {
    this.gs = gs;
    this.scene = gs.scene;
    this.world = gs.world;
    this.particles = new Particles(this.scene);
    // запас (HP) ресурсов: иконки для подписи, набор «начатых» объектов, буфер без аллокаций в кадре
    this.resImg = {};
    for (const k of ['wood', 'stone', 'iron', 'gold', 'food', 'iron_ore', 'gold_ore', 'coal', 'emerald_ore', 'emerald', 'diamond', 'obsidian']) { const im = new Image(); im.src = THUMB_URL[k] || 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(ICONS_SVG[k] || ICONS[k]); this.resImg[k] = im; }
    window.addEventListener('thumbs-ready', () => { for (const k in this.resImg) if (THUMB_URL[k]) this.resImg[k].src = THUMB_URL[k]; });
    this.damaged = new Set();
    this._dmgInit = false;
    this._hpTmp = [];
    this._hpFrame = 0; this._nearMines = [];
    this.basePads = [];
    this.proj = new Projectiles(this.scene, this.particles);
    this.rings = new GroundRings(this.scene);
    this.lootGeo = markShared(lootGeometry());
    this.pathMat = markShared(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    // кольца выбранных ресурсов и маркер приказа
    this.resRings = [];
    // у каждого кольца своя геометрия: вершины прижимаются к рельефу (кольцо не уходит под склон)
    for (let i = 0; i < 160; i++) {
      const rg = new THREE.RingGeometry(0.88, 1.06, 72, 1).rotateX(-Math.PI / 2);
      rg.userData.base = Float32Array.from(rg.attributes.position.array);
      const m = new THREE.Mesh(rg, ringPull(new THREE.MeshBasicMaterial({ color: 0xf2c24a, transparent: true, opacity: 0.92, depthWrite: false }), 0.6));
      m.visible = false; m.renderOrder = 3; m.frustumCulled = false; this.scene.add(m); this.resRings.push(m);
    }
    const mk = new THREE.RingGeometry(0.5, 0.75, 24).rotateX(-Math.PI / 2);
    this.marker = new THREE.Mesh(mk, ringPull(new THREE.MeshBasicMaterial({ color: 0x9fe39f, transparent: true, opacity: 0.9, depthWrite: false }), 0.5));
    this.marker.visible = false; this.marker.renderOrder = 3; this.scene.add(this.marker);
    this.markerT = 0;
    this.buildGrid();
  }

  // ------------------------------------------------ сетка ресурсов для пикинга
  buildGrid() {
    this.GC = 16; this.GN = Math.ceil(this.world.size / this.GC);
    this.grid = new Array(this.GN * this.GN);
    for (let i = 0; i < this.grid.length; i++) this.grid[i] = [];
    for (const r of this.world.resources) this.gridAdd(r);
  }
  gridAdd(r) {
    const i = Math.max(0, Math.min(this.GN - 1, Math.floor(r.x / this.GC))), j = Math.max(0, Math.min(this.GN - 1, Math.floor(r.z / this.GC)));
    this.grid[j * this.GN + i].push(r);
  }
  resNear(x, z, rad, out) {
    out.length = 0;
    const i0 = Math.max(0, Math.floor((x - rad) / this.GC)), i1 = Math.min(this.GN - 1, Math.floor((x + rad) / this.GC));
    const j0 = Math.max(0, Math.floor((z - rad) / this.GC)), j1 = Math.min(this.GN - 1, Math.floor((z + rad) / this.GC));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const r of this.grid[j * this.GN + i]) if (Math.abs(r.x - x) < rad && Math.abs(r.z - z) < rad) out.push(r);
    return out;
  }
  resAlive(r) { return r && !r._gone && (r.k === K.MINE ? r.amt > 0 : r.k !== K.SAPLING && r.amt > 0); }

  clearAll() {
    for (const u of G.units.values()) { this.scene.remove(u.model.root); disposeObject3D(u.model.root); }
    for (const b of G.buildings.values()) this.removeBuildingModel(b);
    for (const c of G.carriages.values()) { this.scene.remove(c.model.group); disposeObject3D(c.model.group); }
    for (const l of G.loot.values()) { this.scene.remove(l.mesh); disposeObject3D(l.mesh); }
    if (this.mon) { this.scene.remove(this.mon.group); disposeObject3D(this.mon.group); this.mon = null; this.monY = undefined; this.monSign = null; }
    G.units.clear(); G.buildings.clear(); G.carriages.clear(); G.loot.clear(); if (G.lootSel) G.lootSel.clear();
  }

  // ------------------------------------------------ юниты
  addUnit(d) {
    if (G.units.has(d.id)) { this.updateUnitMeta(d); return; }
    const u = Object.assign({}, d);
    u.rx = d.x; u.rz = d.z; u.rrot = d.rot || 0; u.ry = this.unitY(u, d.x, d.z);
    u.phase = Math.random() * 10; u.cyc = 0; u.speedEst = 0; u.y = d.y || 0;
    u.model = d.cls === 'wolf' ? createWolfModel() : d.bk ? createBossModel(d.bk) : createUnitModel(colorOf(d.owner), d.cls, d.id);
    if (d.cls !== 'wolf' && !d.bk) setUnitEquipment(u.model, d.hand, d.armor, d.pack, d.feet);
    u.model.root.position.set(u.rx, u.ry, u.rz);
    this.scene.add(u.model.root);
    u.burnEnd = d.brn ? performance.now() + d.brn * 1000 : 0;
    G.units.set(u.id, u);
  }
  updateUnitMeta(d) {
    const u = G.units.get(d.id);
    if (!u) return this.addUnit(d);
    const nameCh = u.name !== d.name;
    Object.assign(u, { xp: d.xp || 0, rank: d.rank || 0, name: d.name, hand: d.hand, armor: d.armor, pack: d.pack, feet: d.feet, bk: d.bk, enr: d.enr, guard: d.guard, pinned: !!d.pn, hp: d.hp, maxHp: d.maxHp, bagN: d.bagN, bagCap: d.bagCap, inC: d.inC, seat: d.seat, dropTo: d.dropTo, st: d.st, y: d.y || 0, held: d.held || 0 });
    if (d.inC || Math.hypot(d.x - u.rx, d.z - u.rz) > 6) { u.x = d.x; u.z = d.z; u.rx = d.x; u.rz = d.z; u.sb = null; }
    u.burnEnd = d.brn ? performance.now() + d.brn * 1000 : 0;
    if (d.cls !== 'wolf' && !d.bk) setUnitEquipment(u.model, d.hand, d.armor, d.pack, d.feet);
    return nameCh;
  }
  // игрок сменил цвет фракции — перекрашиваем его постройки, юнитов и повозки (модели пересоздаются)
  recolorOwner(uid) {
    for (const b of G.buildings.values()) {
      if (b.owner !== uid || !b.model || b.type === 'bridge' || b.type === 'path') continue;
      this.removeBuildingModel(b); this.buildModel(b);
    }
    for (const u of G.units.values()) {
      if (u.owner !== uid || u.cls === 'wolf' || u.bk || !u.model) continue;
      const old = u.model.root;
      this.scene.remove(old);
      u.model = createUnitModel(colorOf(uid), u.cls, u.id);
      setUnitEquipment(u.model, u.hand, u.armor, u.pack, u.feet);
      u.model.root.position.copy(old.position); u.model.root.rotation.copy(old.rotation);
      u.model.root.visible = old.visible;
      disposeObject3D(old);
      this.scene.add(u.model.root);
    }
    for (const c of G.carriages.values()) {
      if (c.owner !== uid || !c.model) continue;
      const old = c.model.group;
      this.scene.remove(old);
      c.model = createCarriageModel(c.type, colorOf(uid));
      c.model.group.position.copy(old.position); c.model.group.rotation.copy(old.rotation);
      disposeObject3D(old);
      this.scene.add(c.model.group);
    }
  }
  removeUnit(id, killed) {
    const u = G.units.get(id);
    if (!u) return;
    if (killed) { if (u.bk) { for (let i = 0; i < 5; i++) this.particles.spawn(u.rx + (Math.random() - 0.5) * 6, u.ry + 2 + i * 2, u.rz + (Math.random() - 0.5) * 6, 24, i % 2 ? 0x8f8b80 : 0xf2c24a, 6, 0.4, 1.6); } else this.particles.spawn(u.rx, u.ry + 1, u.rz, 14, u.cls === 'wolf' ? 0x7d7f84 : 0xb84a3a, 3, 0.18, 0.8); }
    this.scene.remove(u.model.root);
    disposeObject3D(u.model.root);
    G.units.delete(id);
    G.sel.delete(id);
    G.enemySel.delete('u:' + id);
  }
  // бинарный снимок: 17 байт на юнита (id u32, x/z u16 ×40, y i16 ×100, rot i16 ×10000, st u8, hp u16, bagN u16)
  // 0.16.1: плавное движение юнитов при любых задержках сети/туннеля. Каждое обновление сервера хранится с его
  // игровым временем; юнит рисуется чуть «в прошлом» (буфер ~0.12–0.45 с, подстраивается под джиттер) и
  // интерполируется между снимками. Раньше позиция догонялась экспоненциально — пачки пакетов давали рывки.
  pushSnap(u, t, x, z) {
    let sb = u.sb;
    if (!sb) { u.sb = [t, x, z]; return; }
    const n = sb.length, lt = sb[n - 3];
    if (t <= lt) { sb[n - 2] = x; sb[n - 1] = z; return; }
    // стоял и пошёл: старт движения — от последней позиции за один тик до нового снимка (без «ползания» из прошлого)
    if (t - lt > 0.45) sb.push(t - 0.1, sb[n - 2], sb[n - 1]);
    else u.sdt = u.sdt ? u.sdt * 0.8 + (t - lt) * 0.2 : t - lt;   // как часто сервер шлёт этого юнита (дальние — реже)
    sb.push(t, x, z);
    if (sb.length > 24) sb.splice(0, sb.length - 24);
  }
  netClock(st) {
    const now = performance.now() / 1000, smp = now - st;
    this._far = smp > (this._off ?? smp) + 2.5 ? (this._far || 0) + 1 : 0;   // сервер перезапущен / долгий обрыв
    if (this._off === undefined || smp < this._off - 1 || this._far > 15) {
      this._off = smp; this._jit = 0.03; this._D = 0.14; this._far = 0;
      for (const u of G.units.values()) u.sb = null;
      return;
    }
    this._off = Math.min(smp, this._off + 0.0006);           // минимальная задержка (медленно «всплывает», если сеть стала хуже)
    this._jit = this._jit * 0.96 + Math.max(0, smp - this._off) * 0.04;
  }
  snapPos(u, rt, out) {
    const sb = u.sb, n = sb.length;
    if (n < 6) { out[0] = sb[n - 2]; out[1] = sb[n - 1]; return; }
    if (rt >= sb[n - 3]) {
      // пакет запаздывает: коротко продолжаем движение по последнему отрезку (не дольше 0.12 с), чтобы не было «стоп-рывок»
      const t0 = sb[n - 6], t1 = sb[n - 3], e = Math.min(rt - t1, 0.12), dtS = t1 - t0;
      if (dtS > 1e-3 && dtS < 0.45 && e > 0) { const k = e / dtS; out[0] = sb[n - 2] + (sb[n - 2] - sb[n - 5]) * k; out[1] = sb[n - 1] + (sb[n - 1] - sb[n - 4]) * k; return; }
      out[0] = sb[n - 2]; out[1] = sb[n - 1]; return;
    }
    let j = n - 6;
    while (j > 0 && sb[j] > rt) j -= 3;
    if (rt <= sb[j]) { out[0] = sb[j + 1]; out[1] = sb[j + 2]; return; }
    const t0 = sb[j], t1 = sb[j + 3], k = (rt - t0) / Math.max(1e-4, t1 - t0);
    const x0 = sb[j + 1], z0 = sb[j + 2], x1 = sb[j + 4], z1 = sb[j + 5];
    if ((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0) > 64) { out[0] = x1; out[1] = z1; return; }   // телепорт — без «полёта»
    out[0] = x0 + (x1 - x0) * k; out[1] = z0 + (z1 - z0) * k;
  }
  applyState(s) {
    const st = s.t;
    if (st !== undefined) this.netClock(st);
    const b = s.b;
    if (b) {
      const ab = b instanceof ArrayBuffer ? b : b.buffer;
      const off = b instanceof ArrayBuffer ? 0 : (b.byteOffset || 0), len = b.byteLength;
      const dv = new DataView(ab, off, len);
      for (let o = 0; o + 17 <= len; o += 17) {
        const u = G.units.get(dv.getUint32(o, true));
        if (!u) continue;
        u.x = dv.getUint16(o + 4, true) / POS_SCALE; u.z = dv.getUint16(o + 6, true) / POS_SCALE;
        if (st !== undefined) this.pushSnap(u, st, u.x, u.z);
        u.y = dv.getInt16(o + 8, true) / 100; u.rot = dv.getInt16(o + 10, true) / 10000;
        u.st = dv.getUint8(o + 12);
        u.hp = dv.getUint16(o + 13, true) * (u.maxHp > 65000 ? Math.ceil(u.maxHp / 65000) : 1); u.bagN = dv.getUint16(o + 15, true);
        if (u.hp > u.maxHp) u.hp = u.maxHp;
      }
    }
    const a = s.u || [];
    for (let i = 0; i < a.length; i += 8) {
      const u = G.units.get(a[i]);
      if (!u) continue;
      u.x = a[i + 1] / 10; u.z = a[i + 2] / 10; u.y = a[i + 3] / 10; u.rot = a[i + 4] / 100;
      if (u.st !== a[i + 5]) { u.st = a[i + 5]; }
      u.hp = a[i + 6]; u.bagN = a[i + 7];
    }
    const c = s.c;
    for (let i = 0; i < c.length; i += 5) {
      const v = G.carriages.get(c[i]);
      if (!v) continue;
      v.x = c[i + 1] / 10; v.z = c[i + 2] / 10; v.rot = c[i + 3] / 100; v.moving = c[i + 4];
    }
  }
  unitY(u, x, z) {
    if (u.y > 0) return u.y;
    let y = Math.max(this.world.groundY(x, z), -0.6);
    // площадка базы может стоять на цоколе выше земли — юниты ходят по её верху, а не внутри
    for (let i = 0; i < this.basePads.length; i++) {
      const b = this.basePads[i], dx = x - b.x, dz = z - b.z, d2 = dx * dx + dz * dz;
      if (d2 > b.r2) continue;
      const top = b.y + b.nx * dx + b.nz * dz + (d2 < b.in2 ? 0.9 : 0.45);
      if (top > y) y = top;
    }
    // ступени монумента
    if (this.monY !== undefined) {
      const d = Math.hypot(x - G.monument.x, z - G.monument.z);
      if (d < 5.6) { const top = this.monY + (d < 2.9 ? 1.6 : d < 4.2 ? 1.1 : 0.6); if (top > y) y = top; }
    }
    return y;
  }
  // кэш площадок баз (центр, высота и наклон), обновляется при постройке/улучшении/сносе
  refreshBasePads() {
    this.basePads.length = 0;
    for (const b of G.buildings.values()) {
      if (b.type !== 'base' || !b.model) continue;
      const g = b.model.group, e = g.matrixWorld.elements;
      g.updateMatrixWorld(true);
      // наклон: локальная ось Y группы в мире -> производные высоты по x/z
      const ux = e[4], uy = e[5], uz = e[6];
      this.basePads.push({ x: b.x, z: b.z, y: g.position.y, nx: -ux / uy, nz: -uz / uy, r2: (BASE_RADIUS + 0.3) ** 2, in2: (BASE_RADIUS - 1.0) ** 2 });
    }
  }

  animateUnit(u, m, dt, time, moving, camD) {
    if (u.cls === 'wolf') {
      const sw = moving ? Math.sin(u.phase * 12) * 0.7 : 0;
      m.legs[0].rotation.x = sw; m.legs[3].rotation.x = sw; m.legs[1].rotation.x = -sw; m.legs[2].rotation.x = -sw;
      m.tail.rotation.y = Math.sin(time * 3 + u.id) * 0.3;
      return;
    }
    const st = u.inC ? ST.RIDE : u.st;
    let la = 0, ra = 0, lz = 0, rz = 0, ll = 0, rl = 0, bend = 0, twist = 0, bob = 0, lift = 0;
    let impact = null, period = 1;
    const hammerOn = st === ST.BUILD && !u.hand;
    if (hammerOn) ensureHammer(m).visible = true; else if (m.hammer) m.hammer.visible = false;
    if (moving && st !== ST.RIDE) {
      const s = Math.sin(u.phase * 10);
      ll = s * 0.75; rl = -s * 0.75; la = -s * 0.55; ra = s * 0.55; bob = Math.abs(Math.cos(u.phase * 10)) * 0.07;
    }
    switch (st) {
      case ST.CHOP: {
        period = 0.95; const c = (time / period + u.id * 0.37) % 1;
        const sw = c < 0.6 ? c / 0.6 : 1 - (c - 0.6) / 0.4;
        ra = -1.45; rz = 1.1 - sw * 1.9; la = -0.9; lz = -0.2; twist = (sw - 0.5) * 0.7; bend = 0.08;
        impact = 'chop'; break;
      }
      case ST.MINE: case ST.DIG: {
        period = 1.05; const c = (time / period + u.id * 0.37) % 1;
        const sw = c < 0.55 ? c / 0.55 : 1 - (c - 0.55) / 0.45;
        ra = -2.9 + sw * 2.5; la = ra + 0.15; lz = 0.25; rz = -0.25; bend = sw * 0.32;
        impact = st === ST.DIG ? 'dig' : 'pick'; break;
      }
      case ST.GATHER: {
        period = 0.8; const s = Math.sin(time / period * TAU + u.id);
        bend = 0.45; la = -1.1 + s * 0.35; ra = -1.1 - s * 0.35; ll = 0.25; rl = 0.25; lift = -0.08;
        impact = 'gather'; break;
      }
      case ST.BUILD: {
        period = 0.5; const c = (time / period + u.id * 0.37) % 1;
        const sw = c < 0.7 ? c / 0.7 : 1 - (c - 0.7) / 0.3;
        ra = -2.3 + sw * 1.5; la = -0.7; bend = 0.25 + sw * 0.1; ll = 0.3; rl = -0.2;
        impact = 'build'; break;
      }
      case ST.MELEE: {
        period = 1.0; const c = (time / period + u.id * 0.37) % 1;
        const sw = c < 0.35 ? c / 0.35 : 1 - (c - 0.35) / 0.65;
        ra = -2.4 + sw * 2.3; rz = 0.4 * sw; la = -0.5; twist = sw * 0.45; bend = sw * 0.15; ll = -0.3 * sw; rl = 0.35 * sw;
        break;
      }
      case ST.SHOOT: {
        period = 1.2; const c = (time / period + u.id * 0.37) % 1;
        la = -1.55; lz = 0.08; ra = -1.5; rz = -0.35 + (c < 0.75 ? c / 0.75 : 0) * 0.5; twist = -0.35;
        break;
      }
      case ST.CREW: ra = -0.9; la = -0.9; bend = 0.15; break;
      case ST.CLIMB: {
        // подъём по лестнице: руки перехватывают перекладины, ноги шагают по ступеням
        const s = Math.sin(time * 9 + u.id);
        la = -2.5 + s * 0.45; ra = -2.5 - s * 0.45; ll = -0.7 - s * 0.55; rl = -0.7 + s * 0.55; bend = -0.08; bob = 0; break;
      }
      case ST.FISH: {
        // рыбалка: удочка вперёд, лёгкое покачивание, иногда подсечка
        const c = (time / 15 + u.id * 0.13) % 1, jerk = c > 0.96 ? Math.sin((c - 0.96) / 0.04 * Math.PI) : 0;
        ra = -1.0 + Math.sin(time * 1.3 + u.id) * 0.06 - jerk * 0.7; la = -0.75; bend = 0.04; break;
      }
      case ST.RIDE: {
        const c = G.carriages.get(u.inC);
        if (c && c.model && c.model.parts.beam) {
          // руки вверх, держат бревно; ноги шагают, при разгоне — наклон вперёд
          const s = Math.sin(u.phase * 10);
          ll = c.moving ? s * 0.6 : 0; rl = -ll; la = -2.95 + (c.moving ? s * 0.06 : 0); ra = -2.95 - (c.moving ? s * 0.06 : 0);
          lz = -0.12; rz = 0.12; bend = c.rs === 'charge' ? 0.18 : 0.04; bob = c.moving ? Math.abs(Math.cos(u.phase * 10)) * 0.05 : 0;
        } else if (c && c.model && c.model.parts.seats && (c.model.parts.seats[Math.max(0, u.seat || 0)] || [])[3]) { const s = Math.sin(u.phase * 10); ll = c.moving ? s * 0.7 : 0; rl = -ll; la = -1.1; ra = -1.1; bend = 0.2; }
        else { ll = -1.45; rl = -1.45; lift = -0.42; la = -0.5; ra = -0.5; if (c && u.seat === 0) { la = -1.0; ra = -1.0; } }
        break;
      }
      default:
        if (u.held) { const s = Math.sin(time * 14 + u.id); la = -0.6 + s * 0.4; ra = -0.6 - s * 0.4; bend = 0.25; twist = s * 0.2; ll = 0.15; }
        else if (!moving) { const br = Math.sin(time * 1.8 + u.id) * 0.04; la = br; ra = -br; }
    }
    m.armL.rotation.x = la; m.armR.rotation.x = ra; m.armL.rotation.z = lz; m.armR.rotation.z = rz;
    m.legL.rotation.x = ll; m.legR.rotation.x = rl;
    m.inner.rotation.x = bend; m.inner.rotation.y = twist; m.inner.position.y = bob + lift;
    m.sack.visible = u.bagN > 0 && !u.pack;
    if (m.aura) { m.auraMat.color.set(u.enr ? 0xff3a2a : 0xffe08a); m.auraMat.opacity = 0.25 + Math.sin(time * (u.enr ? 9 : 3)) * 0.12; m.aura.rotation.y = time * 0.5; }
    // звук удара в момент контакта (только поблизости от камеры)
    if (impact && camD < 90) {
      const cyc = Math.floor(time / period + u.id * 0.37 + 0.45);
      if (cyc !== u.cyc) { u.cyc = cyc; audio.play(impact, u.rx, u.rz); if (impact === 'pick' || impact === 'dig') { const r = this.particles; if (Math.random() < 0.5) r.spawn(u.rx + Math.sin(u.rrot) * 0.9 * m.scale, u.ry + 0.3, u.rz + Math.cos(u.rrot) * 0.9 * m.scale, 3, 0x9b9a93, 2, 0.1, 0.5); } }
    }
  }

  // ------------------------------------------------ постройки
  addBuilding(d) {
    if (G.buildings.has(d.id)) return this.updateBuilding(d);
    const b = Object.assign({}, d);
    b.burnEnd = d.burn ? performance.now() + d.burn * 1000 : 0;
    G.buildings.set(b.id, b);
    this.buildModel(b);
  }
  buildModel(b) {
    const color = colorOf(b.owner);
    const gs = G.scene;
    if (b.type === 'path') { if (gs && gs.clearGrass) gs.clearGrass(b.x1, b.z1, b.x2, b.z2, 1.4); b.model = { group: this.pathMesh(b), parts: {} }; this.scene.add(b.model.group); return; }
    if (b.type === 'bridge') {
      // мост игрока: та же геометрия, что у мостов мира; юниты ходят по нему (groundY учитывает мосты)
      b.br = makePlayerBridge(this.world, b.x1, b.z1, b.x2, b.z2, undefined, !!b.lad);
      this.world.bridges.push(b.br);
      if (gs && gs.clearGrass) gs.clearGrass(b.x1, b.z1, b.x2, b.z2, b.lad ? 2 : 2.8);
      b.model = { group: createBridgeModel(b.br), parts: {} };
      this.scene.add(b.model.group);
      return;
    }
    if (gs && gs.clearGrass && !CARRIAGES[b.type] && b.ey === undefined) {
      const def = BUILDINGS[b.type];
      const r = b.type === 'base' ? BASE_RADIUS * 1.9 : def ? (def.w ? Math.hypot(def.w, def.d) / 2 + 0.4 : (def.r || 2) + 0.4) : 3;
      gs.clearGrass(b.x, b.z, b.x, b.z, r);
    }
    let model;
    if (CARRIAGES[b.type]) model = createCarriageModel(b.type, color);
    else model = createBuildingModel(b.type, { color, level: b.level || 1, seed: b.id, onTop: b.sup !== undefined, tro: b.tro });
    const g = model.group;
    const def0 = BUILDINGS[b.type];
    const deckish = def0 && (def0.deck || def0.ladder || def0.pile);
    if (!CARRIAGES[b.type] && b.ey === undefined && !deckish) addFoundation(g, b.type, shapeOfBuilding(b));
    b.model = model; b.modelLevel = b.level;
    this.placeModel(b);
    this.camVolume(b, model);
    b.vis = 0.2 + 0.8 * (b.built ? 1 : b.progress || 0);
    this.applyBuildScale(b);
    if (def0 && def0.gate) b.doorA = b.open ? 1 : 0;
    b._vr = (def0 ? Math.max(def0.w || def0.r || 3, def0.d || def0.r || 3) : 6) * 0.85 + 2;
    const p = model.parts || {};
    b._anim = !!(p.crystal || p.jawL || p.doorL || p.fire || p.barrel || p.arm || b.type === 'base' || b.type === 'outpost');
    const shM = [];
    const skipSh = NO_SHADOW_B.has(b.type);
    g.traverse(o => { if (o.isMesh && o.castShadow) { if (skipSh) o.castShadow = false; else shM.push(o); } });
    b._shMeshes = shM.length ? shM : null;
    g.matrixWorldAutoUpdate = !!(b._anim || !b.built || b.demolish > 0);
    g.updateMatrixWorld(true);
    this.scene.add(g);
    if (b.type === 'base') this.refreshBasePads();
    if (def0 && (def0.deck || def0.ladder || WALL_TYPES.has(b.type))) this.refreshDecks();
  }
  // высота модели: обычные — по рельефу; платформы — настил на b.y; лестницы — от земли до платформы;
  // постройки на платформах — на b.ey
  placeModel(b) {
    const g = b.model.group, def = BUILDINGS[b.type];
    const W = this.world;
    if (b.ey !== undefined) { g.position.set(b.x, b.ey, b.z); g.rotation.set(0, b.rot || 0, 0); return; }
    if (def && def.deck && b.y !== undefined) { g.position.set(b.x, b.y - def.height, b.z); g.rotation.set(0, b.rot || 0, 0); return; }
    if (def && def.pile) { g.position.set(b.x, PILE_TOP, b.z); g.rotation.set(0, b.rot || 0, 0); return; }   // 0.16: верх балки — у воды
    if (def && def.ladder) {
      const [ix, iz] = ladderInward(b.rot);
      const gy = b.by !== undefined ? b.by : W.height(b.x - ix * 1.3, b.z - iz * 1.3);
      const top = b.y !== undefined ? b.y : gy + 3.2;
      g.position.set(b.x, gy, b.z); g.rotation.set(0, b.rot || 0, 0);
      b.ladderK = Math.max(0.4, (top - gy + 0.2) / 3.6);
      return;
    }
    fitToGround(g, b.type, b.x, b.z, b.rot || 0);
  }
  // стены под платформами теряют зубцы; у платформ скрыт бортик там, где вплотную соседняя платформа
  refreshDecks() {
    const plats = [], walls = [];
    for (const b of G.buildings.values()) { const d = BUILDINGS[b.type]; if (!d || !b.model) continue; if (d.deck) plats.push(b); else if (WALL_TYPES.has(b.type)) walls.push(b); }
    for (const w of walls) {
      const p = w.model.parts; if (!p.merlons) continue;
      // любая платформа, лежащая на стене (хоть краем), — зубцы убираются, чтобы настил лёг ровно
      let cov = false;
      const wd = BUILDINGS[w.type], wc = Math.cos(w.rot || 0), ws = Math.sin(w.rot || 0);
      const wy = w.ey !== undefined ? w.ey : this.world.height(w.x, w.z);
      for (const pl of plats) {
        if (Math.abs(pl.x - w.x) > 7 || Math.abs(pl.z - w.z) > 7) continue;
        if (pl.y === undefined || pl.y <= wy + 1.0) continue;
        for (let a = -2; a <= 2 && !cov; a++) { const lx = wd.w / 2 * a / 2.2; if (distToB(pl, w.x + lx * wc, w.z - lx * ws) < 0.05) cov = true; }
        if (cov) break;
      }
      p.merlons.visible = !cov; if (p.band) p.band.visible = cov;
    }
    for (const pl of plats) {
      const rails = pl.model.parts.rails; if (!rails) continue;
      const c = Math.cos(pl.rot || 0), s = Math.sin(pl.rot || 0);
      [[0, 2.6], [0, -2.6], [2.6, 0], [-2.6, 0]].forEach(([lx, lz], i) => {
        const wx = pl.x + lx * c + lz * s, wz = pl.z - lx * s + lz * c;
        let open = false;
        for (const o of plats) if (o !== pl && Math.abs((o.y || 0) - (pl.y || 0)) < 0.4 && distToB(o, wx, wz) < 0.05) { open = true; break; }
        // лестница у этого края — бортик тоже открыт
        if (!open) for (const l of G.buildings.values()) if (l.type === 'ladder' && Math.hypot(l.x - wx, l.z - wz) < 2.2) { open = true; break; }
        rails[i].visible = !open;
      });
    }
  }
  // объём постройки для столкновения камеры (в локальных координатах модели)
  camVolume(b, model) {
    b.camVol = null;
    if (CAM_PASS.has(b.type) || CARRIAGES[b.type] || !model.parts.main) return;
    const bb = model.parts.main.geometry.boundingBox;
    if (!bb) return;
    const v = { x0: bb.min.x, x1: bb.max.x, z0: bb.min.z, z1: bb.max.z, top: bb.max.y, cr: 0, core: 0 };
    if (b.type === 'base') { v.core = 1.7; v.coreTop = 7.2; }     // кристалл над постаментом
    v.R = Math.hypot(Math.max(-v.x0, v.x1), Math.max(-v.z0, v.z1)) + 3;
    b.camVol = v;
    if (!this._camVols) this._camVols = [];
    if (!this._camVols.includes(b)) this._camVols.push(b);
  }
  // минимальная высота камеры над постройками в точке (x, z)
  camFloor(x, z) {
    const list = this._camVols;
    if (!list || !list.length) return -1e9;
    let best = -1e9;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const v = b.camVol; if (!v || !b.model || !b.model.group) continue;
      const dx = x - b.x, dz = z - b.z;
      if (dx * dx + dz * dz > v.R * v.R) continue;
      const g = b.model.group, sy = g.scale.y;
      const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const qx = Math.max(v.x0 - lx, lx - v.x1, 0), qz = Math.max(v.z0 - lz, lz - v.z1, 0);
      const d = Math.sqrt(qx * qx + qz * qz);
      let top = v.top;
      if (v.core && lx * lx + lz * lz < v.core * v.core) top = v.coreTop;
      const y = g.position.y + top * sy + 2.2 - d * 1.8;
      if (y > best) best = y;
    }
    return best;
  }
  applyBuildScale(b) {
    const g = b.model.group;
    if (b.type === 'bridge' || b.type === 'path') return;
    const d = BUILDINGS[b.type];
    // платформы и постройки на них не «растут» из земли (настил висит в воздухе) — только полупрозрачность каркаса не нужна
    const vis = b.built || (d && d.deck) || b.ey !== undefined ? 1 : 0.18 + 0.82 * (b.progress || 0);
    g.scale.set(1, vis * (b.ladderK || 1), 1);
    g.updateMatrixWorld(true);
  }
  removeBuildingModel(b) {
    if (b.shDome) {
      this.scene.remove(b.shDome);
      b.shDome.geometry.dispose();
      if (b.shDome.material) b.shDome.material.dispose();
      b.shDome = null;
    }
    if (this._camVols) { const ci = this._camVols.indexOf(b); if (ci >= 0) this._camVols.splice(ci, 1); }
    if (!b.model) return;
    this.scene.remove(b.model.group);
    disposeObject3D(b.model.group);
    if (b.type === 'bridge' && b.br) { const i = this.world.bridges.indexOf(b.br); if (i >= 0) this.world.bridges.splice(i, 1); }
  }
  updateBuilding(d) {
    const b = G.buildings.get(d.id);
    if (!b) return this.addBuilding(d);
    const wasBuilt = b.built;
    const oy = b.y, oey = b.ey;
    Object.assign(b, d);
    b.burnEnd = d.burn ? performance.now() + d.burn * 1000 : 0;
    if ((b.y !== oy || b.ey !== oey) && b.model) this.placeModel(b);
    if ((b.type === 'base' || b.type === 'outpost') && b.level !== b.modelLevel) {
      // улучшение базы: модель заменяется на месте, без дубликатов
      this.removeBuildingModel(b);
      this.buildModel(b);
      this.particles.spawn(b.x, this.world.height(b.x, b.z) + 4, b.z, 40, 0x8cc4f5, 5, 0.25, 1.2, 4);
      audio.play('achievement', b.x, b.z);
    }
    if (!wasBuilt && b.built) { this.particles.spawn(b.x, this.world.height(b.x, b.z) + 1, b.z, 24, 0xc9b48a, 3, 0.35, 1.0, 2); audio.play('place', b.x, b.z); }
    this.applyBuildScale(b);
    if (b.model && b.model.group) {
      b.model.group.matrixWorldAutoUpdate = !!(b._anim || !b.built || (b.demolish > 0));
      b.model.group.updateMatrixWorld(true);
    }
  }
  removeBuilding(id, reason) {
    { const ob = G.buildings.get(id); if (ob && ob.shDome) { this.scene.remove(ob.shDome); ob.shDome = null; } }
    const b = G.buildings.get(id);
    if (!b) return;
    if (reason !== 'complete' && b.type !== 'path') {
      const y = this.world.height(b.x, b.z);
      this.particles.spawn(b.x, y + 1.5, b.z, 40, 0x9b9a93, 4, 0.45, 1.3, 6);
      this.particles.spawn(b.x, y + 1.5, b.z, 20, 0x8a6136, 4, 0.3, 1.0, 10);
      audio.play('rock', b.x, b.z);
    }
    this.removeBuildingModel(b);
    G.buildings.delete(id);
    if (b.type === 'base') this.refreshBasePads();
    if (BUILDINGS[b.type] && (BUILDINGS[b.type].deck || WALL_TYPES.has(b.type) || b.type === 'ladder')) this.refreshDecks();
    G.enemySel.delete('b:' + id);
    if (G.selBuilding === id) G.selBuilding = null;
  }
  pathMesh(b) {
    const len = Math.hypot(b.x2 - b.x1, b.z2 - b.z1);
    const n = Math.max(1, Math.ceil(len / 1.0));
    const dx = (b.x2 - b.x1) / len, dz = (b.z2 - b.z1) / len;
    const px = -dz * 1.1, pz = dx * 1.1;
    const pos = [], col = [];
    const c1 = new THREE.Color(0xd2b882), c2 = new THREE.Color(0xbfa16c), cs = new THREE.Color(0xa9a79f);
    const Y = (x, z) => Math.max(this.world.groundY(x, z), 0) + 0.07;
    for (let i = 0; i < n; i++) {
      const t0 = i / n * len, t1 = (i + 1) / n * len;
      const ax = b.x1 + dx * t0, az = b.z1 + dz * t0, bx = b.x1 + dx * t1, bz = b.z1 + dz * t1;
      const q = [[ax - px, az - pz], [ax + px, az + pz], [bx - px, bz - pz], [bx + px, bz + pz]];
      const tri = [q[0], q[2], q[1], q[1], q[2], q[3]];
      const c = (i * 7919) % 5 === 0 ? cs : i % 2 ? c1 : c2;
      for (const [x, z] of tri) { pos.push(x, Y(x, z), z); col.push(c.r, c.g, c.b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.pathMat);
    m.receiveShadow = true;
    return m;
  }

  // ------------------------------------------------ повозки
  addCarriage(d) {
    if (G.carriages.has(d.id)) return this.updateCarriage(d);
    const c = Object.assign({}, d);
    c.rx = d.x; c.rz = d.z; c.rrot = d.rot; c.moving = 0; c.ry = this.world.groundY(d.x, d.z);
    c.model = createCarriageModel(d.type, colorOf(d.owner));
    c.model.group.position.set(c.rx, c.ry, c.rz);
    this.scene.add(c.model.group);
    G.carriages.set(c.id, c);
  }
  updateCarriage(d) {
    const c = G.carriages.get(d.id);
    if (!c) return this.addCarriage(d);
    Object.assign(c, { hp: d.hp, maxHp: d.maxHp, driver: d.driver, passengers: d.passengers, cargoN: d.cargoN, cargo: d.cargo, hits: d.hits, rs: d.rs, tid: d.tid, held: d.held });
  }
  removeCarriage(id) {
    const c = G.carriages.get(id);
    if (!c) return;
    this.particles.spawn(c.rx, c.ry + 1, c.rz, 26, 0x8a6136, 4, 0.3, 1.0);
    this.scene.remove(c.model.group);
    disposeObject3D(c.model.group);
    G.carriages.delete(id);
    G.enemySel.delete('c:' + id);
    if (G.selCarriage === id) G.selCarriage = null;
  }

  // ------------------------------------------------ монумент в центре карты
  setMonument(d) {
    G.monument = d || null;
    if (this.mon && d && (Math.abs(this.mon.group.position.x - d.x) > 0.05 || Math.abs(this.mon.group.position.z - d.z) > 0.05)) { this.scene.remove(this.mon.group); disposeObject3D(this.mon.group); this.mon = null; this.monY = undefined; this.monSign = null; }
    if (!d) { if (this.mon) { this.scene.remove(this.mon.group); disposeObject3D(this.mon.group); this.mon = null; this.monY = undefined; this.monSign = null; } return; }
    if (!this.mon) {
      // площадка ставится по САМОЙ ВЫСОКОЙ точке под ней (не проваливается в склон), цоколь уходит в землю
      let h = this.world.height(d.x, d.z);
      for (let rad = 2; rad <= 6.2; rad += 2.1) for (let a = 0; a < 12; a++) h = Math.max(h, this.world.height(d.x + Math.cos(a / 12 * Math.PI * 2) * rad, d.z + Math.sin(a / 12 * Math.PI * 2) * rad));
      this.monY = h;
      const W = this.world, mx = d.x, mz = d.z, my = h;
      this.mon = createMonumentModel(d.r, (lx, lz) => Math.max(W.height(mx + lx, mz + lz), -0.3) - my);
      this.mon.group.position.set(d.x, this.monY, d.z);
      this.scene.add(this.mon.group);
      if (this.gs && this.gs.clearGrass) this.gs.clearGrass(d.x, d.z, d.x, d.z, 6.5);
    }
    const p = this.mon.parts;
    const hc = d.holder ? colorOf(d.holder) : '#dddddd';
    p.flagMat.color.set(hc); p.fg.visible = !!d.holder;
    p.zoneMat.color.set(d.contested ? 0xff6b5e : d.holder ? hc : 0xf2c24a);
    const f = d.cap ? Math.max(0.001, Math.min(1, d.cap.p / d.need)) : 0;
    p.cap.visible = f > 0;
    if (f > 0) { p.cap.geometry.dispose(); p.cap.geometry = conformRing(new THREE.RingGeometry(p.r - 0.9, p.r - 0.3, 64, 1, 0, f * Math.PI * 2).rotateX(-Math.PI / 2), p.hf, 0.24); p.capMat.color.set(colorOf(d.cap.uid)); }
    this.monLabel(d, f);
  }
  // табличка над монументом: что он даёт и чей он
  monLabel(d, f) {
    if (!this.monSign) {
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 176;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
      sp.scale.set(14, 3.85, 1); sp.renderOrder = 5;
      this.monSign = { cv, tex, sp, key: '' };
    }
    const S = this.monSign;
    if (S.sp.parent !== this.mon.group) { this.mon.group.add(S.sp); S.sp.position.set(0, 12.5, 0); }
    const hp = d.holder ? G.players.get(d.holder) : null, cp = d.cap ? G.players.get(d.cap.uid) : null;
    const l1 = 'Монумент: +' + Math.round((d.bonus || 0) * 100) + '% к добыче';
    const l2 = d.contested ? 'Оспаривается!' : d.cap && d.cap.uid !== d.holder ? 'Захват: ' + (cp ? cp.name : '') + ' ' + Math.round(f * 100) + '%' : hp ? 'Владелец: ' + (d.holder === G.uid ? 'вы' : hp.name) : 'Ничей · стойте в круге ' + d.need + ' с';
    const key = l1 + '|' + l2 + '|' + (hp ? hp.color : '');
    if (key === S.key) return;
    S.key = key;
    const x = S.cv.getContext('2d'), W = 640, H = 176;
    x.clearRect(0, 0, W, H);
    const r = 26; x.beginPath(); x.moveTo(r, 8); x.arcTo(W - 8, 8, W - 8, H - 8, r); x.arcTo(W - 8, H - 8, 8, H - 8, r); x.arcTo(8, H - 8, 8, 8, r); x.arcTo(8, 8, W - 8, 8, r); x.closePath();
    x.fillStyle = 'rgba(20,24,34,0.78)'; x.fill(); x.lineWidth = 5; x.strokeStyle = hp ? hp.color : '#f2c24a'; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const fit = (t, px, bold) => { let f = px; do { x.font = (bold ? 'bold ' : '') + f + 'px Inter, Segoe UI, Arial, sans-serif'; f -= 2; } while (x.measureText(t).width > W - 56 && f > 14); };
    x.fillStyle = '#ffd36a'; fit(l1, 44, true); x.fillText(l1, W / 2, 62);
    x.fillStyle = d.contested ? '#ff8a7a' : '#ffffff'; fit(l2, 34, false); x.fillText(l2, W / 2, 122);
    S.tex.needsUpdate = true;
  }
  animMonument(dt, time) {
    if (!this.mon) return;
    const p = this.mon.parts, M = G.monument;
    p.crystal.rotation.y = time * 0.3; p.crystal.position.y = 6.6 + Math.sin(time * 0.9) * 0.18;
    p.orbit.rotation.y = -time * (M && M.holder ? 0.7 : 0.25); p.orbit.position.y = p.crystal.position.y;
    p.flag.rotation.y = Math.sin(time * 2.1) * 0.15;
    p.zoneMat.opacity = M && M.contested ? 0.35 + Math.sin(time * 8) * 0.2 : 0.35;
  }

  // ------------------------------------------------ лут
  addLoot(l) {
    if (G.loot.has(l.id)) return this.updateLoot(l);
    const o = Object.assign({}, l);
    o.mesh = new THREE.Mesh(this.lootGeo, vcMat);
    o.mesh.castShadow = true;
    o.mesh.position.set(l.x, this.world.groundY(l.x, l.z), l.z);
    o.mesh.rotation.y = l.id;
    this.scene.add(o.mesh);
    G.loot.set(o.id, o);
  }
  updateLoot(l) { const o = G.loot.get(l.id); if (!o) return this.addLoot(l); o.items = l.items; o.n = l.n; }
  removeLoot(id) { const o = G.loot.get(id); if (G.lootSel) G.lootSel.delete(id); if (!o) return; this.scene.remove(o.mesh); disposeObject3D(o.mesh); G.loot.delete(id); }

  // ------------------------------------------------ эффекты с сервера
  fx(d) {
    const W = this.world;
    switch (d.type) {
      case 'treeFall': {
        const r = W.resources[d.id];
        if (r) this.gs.treeFall(r);
        audio.play('treeFall', d.x, d.z);
        break;
      }
      case 'rockBreak': {
        const r = W.resources[d.id];
        const col = r && r.k === K.IRON ? 0xc06a3a : r && r.k === K.GOLD ? 0xf1c34a : r && r.k === K.EMERALD ? 0x2fcf7a : r && r.k === K.DIAMOND ? 0x8be9f5 : r && r.k === K.OBSIDIAN ? 0x7b3fe4 : 0x9b9a93;
        this.particles.spawn(d.x, W.height(d.x, d.z) + 0.8, d.z, 30, col, 4, 0.35, 1.0);
        audio.play('rock', d.x, d.z);
        break;
      }
      case 'chip': {
        const col = RES_COLOR[d.res] || 0x9b9a93;
        this.particles.spawn(d.x, W.height(d.x, d.z) + 0.8, d.z, 4, col, 2.5, 0.12, 0.5);
        break;
      }
      case 'arrow': {
        const y0 = (d.y || this.levelY(d.x, d.z)) + 1.3, y1 = (d.ty || this.levelY(d.tx, d.tz)) + 1.0;
        this.proj.fire('arrow', d.x, y0, d.z, d.tx, y1, d.tz);
        audio.play('arrow', d.x, d.z);
        break;
      }
      case 'hit': {
        this.particles.spawn(d.x, this.levelY(d.x, d.z) + 1.1, d.z, d.b ? 6 : 5, d.b ? 0x9b9a93 : 0xc0392b, 2.5, 0.12, 0.45);
        audio.play(d.b ? 'clang' : 'hit', d.x, d.z);
        break;
      }
      case 'ramhit': {
        const col = d.k === 'ram_iron' ? 0x8d939b : d.k === 'ram_stone' ? 0x9b9a93 : 0x8a6136;
        const y = W.groundY(d.x, d.z) + 2.2;
        this.particles.spawn(d.x, y, d.z, 24 + Math.round((d.f || 1) * 20), 0x9b9a93, 4.5, 0.3, 1.0);
        this.particles.spawn(d.x, y, d.z, 10, col, 3.5, 0.2, 0.7);
        audio.play(d.k === 'ram_iron' ? 'clang' : 'rock', d.x, d.z);
        for (const c of G.carriages.values()) if (Math.hypot(c.rx - d.x, c.rz - d.z) < 8) c.kick = 1;
        if (this.gs.rig && this.gs.rig.shake) this.gs.rig.shake(0.3 * (d.f || 1));
        break;
      }
      case 'ramBreak': {
        const col = d.k === 'ram_iron' ? 0x6b7078 : d.k === 'ram_stone' ? 0x9b9a93 : 0x7a5232;
        const y = W.groundY(d.x, d.z) + 2;
        for (let i = -3; i <= 3; i++) this.particles.spawn(d.x + Math.sin(d.rot || 0) * i, y, d.z + Math.cos(d.rot || 0) * i, 8, i % 2 ? 0x7a5232 : col, 3.5, 0.28, 1.1);
        audio.play('treeFall', d.x, d.z);
        break;
      }
      case 'trap': this.particles.spawn(d.x, W.groundY(d.x, d.z) + 0.3, d.z, 12, 0x8d939b, 2.5, 0.12, 0.5); audio.play('clang', d.x, d.z); break;
      case 'rankup': this.particles.spawn(d.x, this.levelY(d.x, d.z) + 1.4, d.z, 22, 0xffd36b, 4, 0.16, 1.0); audio.play('notify', d.x, d.z); break;
      case 'bite': this.particles.spawn(d.x, this.levelY(d.x, d.z) + 0.8, d.z, 5, 0xc0392b, 2, 0.12, 0.4); audio.play('bite', d.x, d.z); break;
      case 'cannon': {
        const b = G.buildings.get(d.id);
        const y = d.y !== undefined && d.y !== null ? d.y : W.height(d.x, d.z);
        if (b && b.model.parts.barrel) b.aim = Math.atan2(d.tx - d.x, d.tz - d.z) - (b.rot || 0);
        this.particles.spawn(d.x + Math.sin(Math.atan2(d.tx - d.x, d.tz - d.z)) * 1.6, y + 1.4, d.z + Math.cos(Math.atan2(d.tx - d.x, d.tz - d.z)) * 1.6, 16, 0xdddddd, 2, 0.4, 1.0, -1);
        this.proj.fire('ball', d.x, y + 1.3, d.z, d.tx, W.groundY(d.tx, d.tz), d.tz);
        audio.play('cannon', d.x, d.z);
        break;
      }
      // ---- 0.16: катапульта
      case 'catapult': {
        const b = G.buildings.get(d.id);
        const aimW = Math.atan2(d.tx - d.x, d.tz - d.z);
        if (b) { b.aim = aimW - (b.rot || 0); b.fireT = performance.now() / 1000; }
        const y = (d.y !== undefined && d.y !== null ? d.y : W.height(d.x, d.z)) + 5.2;
        // камень вылетает из ковша в верхней точке взмаха (через ~0.2 с), долетает к моменту удара на сервере
        const sx = d.x + Math.sin(aimW) * 0.8, sz = d.z + Math.cos(aimW) * 0.8;
        setTimeout(() => this.proj.fire(d.fire ? 'catfire' : 'catstone', sx, y, sz, d.tx, W.groundY(d.tx, d.tz) + 0.4, d.tz, Math.max(0.4, (d.fl || 1.6) - 0.2)), 200);
        audio.play('treeFall', d.x, d.z);
        break;
      }
      case 'catHit': {
        const y = W.groundY(d.x, d.z);
        this.particles.spawn(d.x, y + 0.5, d.z, 40, 0x9b9a93, 6, 0.42, 1.2, 12);
        this.particles.spawn(d.x, y + 0.4, d.z, 26, 0x6b5a42, 4, 0.5, 1.6, -0.8);
        if (d.fire) {
          this.particles.spawn(d.x, y + 0.8, d.z, 50, 0xff7a2a, 7, 0.35, 0.8, 4);
          this.particles.spawn(d.x, y + 0.8, d.z, 30, 0xffd34d, 5, 0.25, 0.6, 2);
          this.particles.spawn(d.x, y + 1.2, d.z, 30, 0x3a3634, 3, 0.7, 2.4, -1.2);
          this.groundFire(d.x, d.z, 3.0);
          audio.play('boom', d.x, d.z);
        } else audio.play('rock', d.x, d.z);
        audio.play('hit', d.x, d.z);
        this.rings.add(d.x, y + 0.1, d.z, 4.2, d.fire ? 0xff8a3a : 0xc9b48a, 0.6);
        if (this.gs.rig && this.gs.rig.shake) this.gs.rig.shake(0.25);
        break;
      }
      case 'ignite': this.particles.spawn(d.x, W.height(d.x, d.z) + 2, d.z, 30, 0xff7a2a, 4, 0.3, 0.8, 2); break;
      case 'boom': {
        const y = W.height(d.x, d.z);
        this.particles.spawn(d.x, y + 2, d.z, d.big ? 90 : 40, 0xffa040, d.big ? 9 : 6, 0.5, 1.0, 6);
        this.particles.spawn(d.x, y + 2, d.z, d.big ? 60 : 30, 0x6b6b6b, 4, 0.7, 1.8, -1);
        audio.play('boom', d.x, d.z);
        break;
      }
      case 'bushGone': {
        const y = W.height(d.x, d.z);
        this.particles.spawn(d.x, y + 0.6, d.z, 18, 0x4f8a35, 2.5, 0.25, 0.8, 1);
        this.particles.spawn(d.x, y + 0.7, d.z, 8, 0xd23a4a, 2, 0.15, 0.6, 1);
        break;
      }
      case 'heal': this.particles.spawn(d.x, this.levelY(d.x, d.z) + 1.4, d.z, 12, 0x7be07b, 1.6, 0.18, 0.9, 3); break;
      // ---- 0.15: баллиста и боссы
      case 'bolt': {
        const c = G.carriages.get(d.id);
        if (c && c.model.parts.turret) { c.aim = Math.atan2(d.tx - d.x, d.tz - d.z) - c.rrot; c.aimT = 6; }
        const y0 = (c ? c.ry : W.groundY(d.x, d.z)) + 1.6, y1 = (d.ty || this.levelY(d.tx, d.tz)) + 1.2;
        this.proj.fire('bolt', d.x, y0, d.z, d.tx, y1, d.tz);
        audio.play('arrow', d.x, d.z); audio.play('clang', d.x, d.z);
        break;
      }
      case 'bosshit': {
        const y = this.levelY(d.x, d.z);
        this.particles.spawn(d.x, y + 1.2, d.z, 18, 0xc0392b, 4, 0.2, 0.6);
        this.particles.spawn(d.x, y + 0.4, d.z, 12, 0x9b9a93, 3, 0.3, 0.8);
        audio.play('hit', d.x, d.z); audio.play('rock', d.x, d.z);
        break;
      }
      case 'stomp': {
        const y = W.groundY(d.x, d.z);
        this.rings.add(d.x, y, d.z, d.r || 8, 0xe0c890, 0.7);
        this.particles.spawn(d.x, y + 0.5, d.z, 60, 0xc9b48a, 9, 0.5, 1.1, 8);
        audio.play('boom', d.x, d.z);
        if (this.gs.rig && this.gs.rig.shake && Math.hypot(this.gs.rig.target.x - d.x, this.gs.rig.target.z - d.z) < 60) this.gs.rig.shake(0.5);
        break;
      }
      case 'roar': {
        const y = W.groundY(d.x, d.z);
        this.rings.add(d.x, y + 8, d.z, 14, 0xff5a3a, 1.0);
        this.particles.spawn(d.x, y + 10, d.z, 30, 0xff5a3a, 5, 0.3, 1.0, -2);
        audio.play('cannon', d.x, d.z);
        break;
      }
      case 'roots': {
        const y = W.groundY(d.x, d.z);
        this.rings.add(d.x, y, d.z, d.r || 12, 0x4f8a2e, 4, true);
        for (let i = 0; i < 14; i++) { const a = Math.random() * Math.PI * 2, r = Math.random() * (d.r || 12); this.particles.spawn(d.x + Math.cos(a) * r, y + 0.3, d.z + Math.sin(a) * r, 5, i % 2 ? 0x6b4a2a : 0x4f8a2e, 3, 0.25, 1.2, 4); }
        audio.play('dig', d.x, d.z);
        break;
      }
      case 'summon': {
        const y = W.groundY(d.x, d.z);
        this.rings.add(d.x, y, d.z, 7, d.bk === 'shadow' ? 0x9b5cff : 0x4f8a2e, 1.2);
        this.particles.spawn(d.x, y + 1, d.z, 40, d.bk === 'shadow' ? 0x4b3a6b : 0x5f8a3a, 5, 0.4, 1.4, -1);
        audio.play('spawn', d.x, d.z);
        break;
      }
      case 'breath': {
        const y = W.groundY(d.x, d.z) + 9, R = d.r || 14;
        for (let i = 0; i < 70; i++) { const a = d.a + (Math.random() - 0.5) * 1.0, r = Math.random() * R; this.particles.spawn(d.x + Math.sin(a) * r, y - r * 0.55, d.z + Math.cos(a) * r, 1, i % 3 ? 0xd8f0ff : 0x8fc6e0, 2.5, 0.45, 1.0, 2); }
        audio.play('arrow', d.x, d.z);
        break;
      }
      case 'boulder': {
        const y0 = W.groundY(d.x, d.z) + 10;
        this.proj.fire('boulder', d.x, y0, d.z, d.tx, this.levelY(d.tx, d.tz), d.tz);
        break;
      }
      case 'firering': {
        const y = W.groundY(d.x, d.z);
        this.rings.add(d.x, y, d.z, d.r || 10, 0xff7a2a, 4, true);
        for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; this.particles.spawn(d.x + Math.cos(a) * (d.r || 10), y + 0.5, d.z + Math.sin(a) * (d.r || 10), 2, i % 2 ? 0xffa040 : 0xff4a2a, 2, 0.35, 1.4, -3); }
        audio.play('boom', d.x, d.z);
        break;
      }
      case 'blink': {
        const y = W.groundY(d.x, d.z);
        this.particles.spawn(d.x, y + 5, d.z, 60, 0x4b3a6b, 7, 0.5, 1.0, 0);
        this.particles.spawn(d.x, y + 5, d.z, 30, 0xc77dff, 5, 0.3, 0.8, 0);
        this.rings.add(d.x, y, d.z, 6, 0xc77dff, 0.8);
        audio.play('spawn', d.x, d.z);
        break;
      }
      case 'dust': this.particles.spawn(d.x, W.height(d.x, d.z) + 0.8, d.z, 24, 0xc9b48a, 3, 0.4, 1.1, 2); audio.play('build', d.x, d.z); break;
    }
  }

  // высота «яруса» в точке: если там стоит юнит на платформе — её настил, иначе земля (эффекты, попадания, лечение)
  levelY(x, z) {
    let best = null, bd = 1.44;
    for (const u of G.units.values()) {
      if (!(u.y > 0)) continue;
      const dx = u.rx - x, dz = u.rz - z, d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = u; }
    }
    return best ? best.ry : this.world.groundY(x, z);
  }
  showMarker(x, z, enemy, y) {
    this.marker.position.set(x, (y !== undefined ? y : this.world.groundY(x, z)) + 0.1, z);
    this.marker.material.color.set(enemy ? 0xff6b5e : 0x9fe39f);
    this.marker.visible = true; this.markerT = 0.9;
  }

  // ------------------------------------------------ кадр
  update(dt, time) {
    heartUniforms.uTime.value = time;
    const cam = this.gs.camera.position;
    const camO = this.gs.camera; camO.updateMatrixWorld();
    _pm.multiplyMatrices(camO.projectionMatrix, camO.matrixWorldInverse);
    const fr = _frus.setFromProjectionMatrix(_pm);
    // время отрисовки юнитов (серверное время минус буфер джиттера)
    let rt = 0, rtOk = false;
    if (this._off !== undefined) {
      const want = 0.1 + Math.min(0.35, Math.max(0.04, this._jit * 2 + 0.02));
      this._D += (want - this._D) * Math.min(1, dt * 0.8);
      rt = performance.now() / 1000 - this._off - this._D; rtOk = true;
    }
    const f = 1 - Math.exp(-dt * 11);
    // повозки сначала (юниты-пассажиры зависят от их позиции)
    for (const c of G.carriages.values()) {
      const ox = c.rx, oz = c.rz;
      c.rx += (c.x - c.rx) * f; c.rz += (c.z - c.rz) * f; c.rrot = lerpAngle(c.rrot, c.rot, f);
      // наклон по рельефу: таран следует за носильщиками (нос/хвост и бока на своей высоте земли), повозка — за колёсами
      const g = c.model.group;
      {
        const cs = Math.cos(c.rrot), sn = Math.sin(c.rrot), isR = !!c.model.parts.beam;
        const L = isR ? 2.7 : 1.6, Wd = isR ? 1.0 : 0.9;
        const gy = (lx, lz) => Math.max(this.world.groundY(c.rx + lx * cs + lz * sn, c.rz - lx * sn + lz * cs), -0.3);
        const hf = gy(0, L), hb = gy(0, -L), hl = gy(-Wd, 0), hr = gy(Wd, 0);
        const tp = Math.max(-0.5, Math.min(0.5, -Math.atan2(hf - hb, 2 * L)));
        const tr = Math.max(-0.3, Math.min(0.3, Math.atan2(hr - hl, 2 * Wd)));
        const k = Math.min(1, dt * 8);
        c.tp = c.tp === undefined ? tp : c.tp + (tp - c.tp) * k;
        c.tr = c.tr === undefined ? tr : c.tr + (tr - c.tr) * k;
        const ty = Math.max((hf + hb) / 2, (hl + hr) / 2 - 0.15, gy(0, 0) - 0.4);
        c.ry = c.ry === undefined || Math.abs(ty - c.ry) > 3 ? ty : c.ry + (ty - c.ry) * Math.min(1, dt * 12);
        g.rotation.order = 'YXZ';
        g.position.set(c.rx, c.ry, c.rz); g.rotation.set(c.tp, c.rrot, c.tr);
      }
      const sp = Math.hypot(c.rx - ox, c.rz - oz) / Math.max(dt, 1e-4);
      for (const w of c.model.parts.wheels) w.rotation.x += sp * dt / 0.7;
      c.phase = (c.phase || 0) + sp * dt * 0.25;
      for (const a of c.model.parts.animals) { const s = sp > 0.3 ? Math.sin(c.phase * 4) * 0.5 : 0; a.legs[0].rotation.x = s; a.legs[3].rotation.x = s; a.legs[1].rotation.x = -s; a.legs[2].rotation.x = -s; }
      const rp = c.model.parts;
      if (rp.beam) {
        // таран: носильщики держат бревно над головой; без них оно лежит на козлах
        const crew = (c.driver ? 1 : 0) + (c.passengers ? c.passengers.length : 0);
        const up = crew > 0 ? RAM_HOLD : RAM_REST;
        const charge = c.rs === 'charge', back = c.rs === 'back' || c.rs === 'bounce';
        let ty = up + (crew > 0 && sp > 0.5 ? Math.abs(Math.sin(c.phase * 9)) * 0.06 : 0);
        if (c.held) ty += Math.sin(time * 30) * 0.03;
        rp.beam.position.y += (ty - rp.beam.position.y) * Math.min(1, dt * 5);
        // при разгоне нос чуть опускается, после удара — подбрасывает
        const tilt = charge ? -0.035 : back ? 0.05 : 0;
        rp.beam.rotation.x += (tilt - rp.beam.rotation.x) * Math.min(1, dt * 6);
        if (c.kick > 0) { c.kick = Math.max(0, c.kick - dt * 3); rp.beam.position.z = -Math.sin(c.kick * Math.PI) * 0.35; } else rp.beam.position.z = 0;
        rp.rest.visible = crew === 0;
        c.crewN = crew;
      }
      if (rp.turret) { if (c.aimT > 0) c.aimT -= dt; else c.aim = 0; rp.turret.rotation.y = lerpAngle(rp.turret.rotation.y, c.aim || 0, Math.min(1, dt * 6)); }
      c.model.parts.ring.visible = G.selCarriage === c.id || G.enemySel.has('c:' + c.id);
      c.model.parts.ringMat.color.set(c.owner === G.uid ? 0x7dff7d : 0xff6b6b);
      g.visible = (c.rx - cam.x) ** 2 + (c.rz - cam.z) ** 2 < 900 * 900;
    }
    const baseLod = this.gs.T.unitLod || 105;
    const lodD = G.units.size > 90 ? Math.min(baseLod, 70) : baseLod;
    for (const u of G.units.values()) {
      const m = u.model;
      const ox = u.rx, oz = u.rz;
      let moving = false;
      if (u.inC) {
        u.sb = null;
        const c = G.carriages.get(u.inC);
        if (c && c.model.parts.beam) {
          // носильщик тарана: стоит на земле у своей ручки, лицом по ходу
          const s = RAM_SEATS[(u.seat < 0 ? 0 : u.seat) % RAM_SEATS.length];
          const cs = Math.cos(c.rrot), sn = Math.sin(c.rrot);
          u.rx = c.rx + s[0] * cs + s[1] * sn; u.rz = c.rz - s[0] * sn + s[1] * cs;
          const ty = this.unitY(u, u.rx, u.rz);
          u.ry += (ty - u.ry) * Math.min(1, dt * 14); if (Math.abs(ty - u.ry) > 3) u.ry = ty;
          u.rrot = c.rrot; moving = c.moving;
          if (moving) u.phase += dt * 0.9;
        } else if (c) {
          const seats = c.model.parts.seats;
          const s = seats[Math.max(0, Math.min(seats.length - 1, u.seat < 0 ? 0 : u.seat))];
          const cs = Math.cos(c.rrot), sn = Math.sin(c.rrot);
          u.rx = c.rx + s[0] * cs + s[2] * sn; u.rz = c.rz - s[0] * sn + s[2] * cs;
          // сиденье на наклонённой повозке: поправка высоты по тангажу/крену
          const tilt = -s[2] * Math.sin(c.tp || 0) + s[0] * Math.sin(c.tr || 0);
          u.ry = c.ry + tilt + s[1] - (s[3] ? s[1] : 0.55);
          u.rrot = c.rrot; moving = c.moving;
        }
      } else {
        if (u.sb && rtOk) {
          // свой буфер у каждого юнита: дальних сервер шлёт раз в 2–4 тика — им чуть больше задержки, зато без остановок
          const want = Math.max(this._D, (u.sdt || 0.1) + 0.06);
          u.dly = u.dly === undefined ? want : u.dly + (want - u.dly) * Math.min(1, dt * 1.5);
          this.snapPos(u, rt + this._D - u.dly, _sp2);
          // мягкое догоняние (~60 мс): поправки после задержек сети не видны как телепорт
          const ex = _sp2[0] - u.rx, ez = _sp2[1] - u.rz;
          if (ex * ex + ez * ez > 36) { u.rx = _sp2[0]; u.rz = _sp2[1]; }
          else { const kf = Math.min(1, dt * 16); u.rx += ex * kf; u.rz += ez * kf; }
        }
        else { u.rx += (u.x - u.rx) * f; u.rz += (u.z - u.rz) * f; }
        u.rrot = lerpAngle(u.rrot, u.rot, f);
        let ty;
        if (u.y > 0) { ty = u.y; u._ly = undefined; }
        else if (u._ly !== undefined && Math.abs(u.rx - u._lyx) < 0.03 && Math.abs(u.rz - u._lyz) < 0.03) ty = u._ly;
        else { ty = this.unitY(u, u.rx, u.rz); u._ly = ty; u._lyx = u.rx; u._lyz = u.rz; }
        u.ry += (ty - u.ry) * Math.min(1, dt * 14);
        if (Math.abs(ty - u.ry) > 3) u.ry = ty;
        const sp = Math.hypot(u.rx - ox, u.rz - oz) / Math.max(dt, 1e-4);
        u.speedEst += (sp - u.speedEst) * Math.min(1, dt * 8);
        moving = u.speedEst > 0.6;
        u.phase += dt * Math.min(1.4, u.speedEst / 6) / (m.scale || 1);
      }
      const camD = Math.sqrt((u.rx - cam.x) ** 2 + (u.ry - cam.y) ** 2 + (u.rz - cam.z) ** 2);
      u.camD = camD;
      const r = m.root;
      r.position.set(u.rx, u.ry, u.rz);
      r.rotation.y = u.rrot;
      const far = camD > 650;
      // вне кадра — не рисуем и не анимируем (раньше анимировались и рисовались в тени все юниты в радиусе 650)
      _sph.center.set(u.rx, u.ry + 1.1 * (m.scale || 1), u.rz); _sph.radius = 2.4 * (m.scale || 1);
      const vis = !far && fr.intersectsSphere(_sph);
      r.visible = vis;
      r.matrixWorldAutoUpdate = vis;   // невидимым юнитам не пересчитываем матрицы всей иерархии (12 объектов на юнита)
      if (!vis) continue;
      const low = camD > (m.boss ? 420 : lodD) && m.low;
      if (m.low) { m.low.visible = low; m.inner.visible = !low; m.inner.matrixWorldAutoUpdate = !low; if (m.skin) { m.skin.visible = !low; m.skin.castShadow = !low && camD < 150; } }
      const selected = G.sel.has(u.id), esel = G.enemySel.has('u:' + u.id);
      m.ring.visible = selected || esel;
      if (esel) m.ringMat.color.set(0xff6b6b); else if (selected) m.ringMat.color.set(0x7dff7d);
      if (!low && (moving || u.st !== ST.IDLE || u.held || camD < 45)) this.animateUnit(u, m, dt, time, moving, camD);
    }
    const shR = ((this.gs.shadowS || 120) + 25), shR2 = shR * shR, tg = this.gs.rig.target;
    const overview = this.gs.rig.dist > 220;
    for (const b of G.buildings.values()) {
      const grp = b.model && b.model.group;
      let bd2 = 0;
      if (grp) {
        bd2 = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
        const inSh = (b.x - tg.x) ** 2 + (b.z - tg.z) ** 2 < shR2;
        if (b._inSh !== inSh && b._shMeshes) {
          b._inSh = inSh;
          for (let i = 0; i < b._shMeshes.length; i++) b._shMeshes[i].castShadow = inSh;
        }
        if (b.type !== 'base' && b.type !== 'outpost' && b.type !== 'bridge') {
          const small = b.type === 'spikes' || b.type === 'trap' || b.type === 'ladder' || b.type === 'mine_flag' || b.type.startsWith('trophy_');
          let visB = !(overview && small && bd2 > 340 * 340) && bd2 < 850 * 850;
          if (visB && !inSh) {
            _sph.center.set(b.x, (b.ey !== undefined ? b.ey : (b.y !== undefined ? b.y : this.world.height(b.x, b.z))) + 2, b.z);
            _sph.radius = b._vr || 7;
            visB = fr.intersectsSphere(_sph);
          }
          grp.visible = visB;
          if (!visB && !b.shDome) continue;
        }
        if (!grp.matrixWorldAutoUpdate && (b.flames || b.burnEnd || (b.demolish > 0))) grp.matrixWorldAutoUpdate = true;
      }
      if (!b._anim && !b.burnEnd && !b.flames && !(b.demolish > 0) && !b.sh && !b.shDome) continue;
      if (bd2 > 280 * 280 && !b.sh && !b.shDome && !b.flames && !b.burnEnd) continue;
      const p = b.model.parts;
      if (p.crystal) {
        p.crystal.rotation.y = time * 0.35;
        p.crystal.position.y = (b.type === 'outpost' ? 6.8 : 4.1 + Math.min(b.level || 1, 15) * 0.04) + Math.sin(time * 1.2) * 0.12;
        if (p.shards) { p.shards.rotation.y = -time * 0.6; p.shards.position.y = p.crystal.position.y; }
      }
      if (p.jawL) {
        // капкан: взведён — челюсти раскрыты и лежат; держит — сомкнуты; взводится — полуоткрыты
        const tgt = b.trap === 1 ? 0 : b.trap === 2 ? 1.45 : 0.9;
        b.jawA = (b.jawA || 0) + (tgt - (b.jawA || 0)) * Math.min(1, dt * (tgt > (b.jawA || 0) ? 22 : 2.5));
        p.jawL.rotation.x = -b.jawA; p.jawR.rotation.x = b.jawA;
      }
      if (BUILDINGS[b.type] && BUILDINGS[b.type].gate && p.doorL) {
        const tgt = b.open ? 1 : 0;
        b.doorA += (tgt - b.doorA) * Math.min(1, dt * 4);
        p.doorL.rotation.y = -b.doorA * 1.45; p.doorR.rotation.y = b.doorA * 1.45;
      }
      if (p.fire) {
        // огонь печи: ярко пляшет во время плавки, тлеет в простое
        // огонь только во время настоящей плавки; без плавки (или в ожидании сырья/топлива/места) — печь холодная
        const on = !!(b.built && b.smelt && b.smelt.busy && !b.smelt.wait);
        p.fire.visible = on;
        if (on) p.fire.scale.set(1, 1 + Math.sin(time * 13 + b.id) * 0.12 + Math.sin(time * 7.3 + b.id * 3) * 0.08, 1);
        if (on && b.smeltFx === undefined) b.smeltFx = 0;
        if (on) { b.smeltFx -= dt; if (b.smeltFx <= 0) { b.smeltFx = 0.35; const top = (BUILDINGS[b.type].height || 3) + 0.4; this.particles.spawn(b.x, this.world.height(b.x, b.z) + top, b.z, 2, 0x8f8f8f, 0.7, 0.32, 1.8, -1.2); } }
      }
      if (p.barrel && b.aim !== undefined) p.barrel.rotation.y = lerpAngle(p.barrel.rotation.y, b.aim, Math.min(1, dt * 6));
      if (p.arm) {
        // рычаг катапульты: взведён (ковш внизу сзади) -> резкий взмах вперёд -> медленно взводится обратно, камень снова в ковше
        const tf = b.fireT ? performance.now() / 1000 - b.fireT : 99, C = -0.6, R = 1.75;
        const a = tf < 0.22 ? C + (R - C) * (tf / 0.22) ** 2 : tf < 0.9 ? R : tf < 5.5 ? R + (C - R) * ((tf - 0.9) / 4.6) : C;
        p.arm.rotation.x = a;
        p.load.visible = tf < 0.2 || tf > 5.5;
      }
      if (b.burnEnd || b.flames) this.animBurn(b, b.model.group, b.burnEnd, dt, time, BUILDINGS[b.type] ? (BUILDINGS[b.type].w ? Math.min(BUILDINGS[b.type].w, BUILDINGS[b.type].d) / 2 : BUILDINGS[b.type].r || 2) : 2, BUILDINGS[b.type] ? Math.max(1.5, BUILDINGS[b.type].height || 2) : 2, b.x, b.z);
      if (b.demolish !== undefined && b.demolish > 0) b.model.group.position.x = b.x + Math.sin(time * 40) * 0.04;
      // купол защиты: новая база (3 часа) и новый аванпост (1 час) — атаковать нельзя
      const shOn = b.sh && shEnd(b) > Date.now() + (G.clockSkew || 0);
      if (shOn && !b.shDome) {
        const R = b.type === 'base' ? BASE_RADIUS + 2.5 : 5.5;
        const m = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
        m.position.set(b.x, this.world.height(b.x, b.z) - 0.3, b.z); m.renderOrder = 3;
        this.scene.add(m); b.shDome = m;
      } else if (!shOn && b.shDome) { this.scene.remove(b.shDome); b.shDome.geometry.dispose(); if (b.shDome.material) b.shDome.material.dispose(); b.shDome = null; }
      if (b.shDome) b.shDome.material.opacity = 0.12 + Math.sin(time * 1.6) * 0.04;
    }
    for (const l of G.loot.values()) l.mesh.position.y = this.world.groundY(l.x, l.z) + Math.sin(time * 2 + l.id) * 0.05;
    this.animMonument(dt, time);
    // кольца выделенных ресурсов (жёлтые) и построек под снос (красные)
    let ri = 0;
    for (const id of G.resSel) {
      const r = this.world.resources[id];
      if (!r || ri >= this.resRings.length) continue;
      if (r.k === K.MINE) {
        const m = r.mineData || (r.mine !== undefined ? this.world.mines[r.mine] : null);
        if (!m) continue;
        // кольцо — на ровной площадке перед порталом, а не внутри холма/туннеля
        this.fitRing(this.resRings[ri++], m.x - m.dx * 1.6, m.z - m.dz * 1.6, 2.3, 0xf2c24a, m);
        continue;
      }
      const rr = (r.r || NODE[r.k].r * (r.s || 1)) + 0.4;
      this.fitRing(this.resRings[ri++], r.x, r.z, rr, 0xf2c24a);
    }
    if (G.lootSel) for (const lid of G.lootSel) {
      const l = G.loot.get(lid);
      if (!l || ri >= this.resRings.length) continue;
      this.fitRing(this.resRings[ri++], l.x, l.z, 1.35, 0x62ff9e);
    }
    const bRing = (b, color) => {
      if (!b || ri >= this.resRings.length) return;
      const def = BUILDINGS[b.type];
      const rr = b.type === 'base' ? BASE_RADIUS + 0.6 : b.type === 'bridge' ? 3 : def ? (def.w ? Math.hypot(def.w, def.d) / 2 : def.r || 2) + 0.3 : CARRIAGES[b.type] ? CARRIAGES[b.type].r + 0.3 : 2.5;
      const fy = b.ey !== undefined ? b.ey : (def && def.deck && b.y !== undefined) ? b.y : undefined;
      this.fitRing(this.resRings[ri++], b.x, b.z, rr, color, null, fy);
    };
    for (const id of G.demSel) bRing(G.buildings.get(id), 0xff5a4a);
    // своя выбранная постройка — синее кольцо; вражеские цели-постройки — красные
    if (G.selBuilding && !G.demSel.has(G.selBuilding)) { const b = G.buildings.get(G.selBuilding); if (b && b.owner === G.uid) bRing(b, 0x4aa3ff); }
    for (const [key, ref] of G.enemySel) if (ref.t === 'b') bRing(G.buildings.get(ref.id), 0xff4a3a);
    for (; ri < this.resRings.length; ri++) this.resRings[ri].visible = false;
    if (this.markerT > 0) { this.markerT -= dt; this.marker.scale.setScalar(1 + (0.9 - this.markerT) * 0.8); this.marker.material.opacity = Math.max(0, this.markerT); if (this.markerT <= 0) this.marker.visible = false; }
    for (const u of G.units.values()) if (u.burnEnd || u.flames) this.animBurn(u, u.model.root, u.burnEnd, dt, time, 0.35, 1.5, u.rx, u.rz, true);
    this.updateGroundFires(dt, time);
    this.particles.update(dt);
    this.proj.update(dt);
    this.rings.update(dt);
  }
  // ---- 0.16: огонь (горючие камни катапульты): языки пламени на горящих юнитах и постройках + искры и дым
  flameSet(n, R, H, seed) {
    if (!this._flameMats) {
      this._flameMats = markShared([0xff5a1a, 0xff8a2a, 0xffc04a].map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })));
      this._flameGeo = markShared(new THREE.ConeGeometry(0.5, 1.6, 7, 1, true)); this._flameGeo.translate(0, 0.8, 0);
    }
    const g = new THREE.Group(); g.userData.fl = [];
    let s = seed * 9301 + 49297;
    const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * R, sc = 0.5 + rnd() * 0.7;
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(this._flameGeo, this._flameMats[k]);
        m.position.set(Math.cos(a) * r, (n > 6 ? rnd() * H * 0.7 : 0.2 + rnd() * H * 0.5), Math.sin(a) * r);
        const ks = sc * (1 - k * 0.28);
        m.userData = { s: ks, ph: rnd() * 10, sp: 9 + rnd() * 6 };
        m.scale.setScalar(ks); m.renderOrder = 4;
        g.add(m); g.userData.fl.push(m);
      }
    }
    return g;
  }
  animBurn(o, parent, end, dt, time, R, H, x, z, isUnit) {
    const now = performance.now();
    const on = end && end > now;
    if (on && !o.flames) { o.flames = this.flameSet(isUnit ? 3 : Math.min(14, 5 + Math.round(R * 2)), R, H, o.id || 1); parent.add(o.flames); o.flameK = 0; }
    if (!o.flames) return;
    o.flameK = Math.max(0, Math.min(1, (o.flameK || 0) + (on ? dt * 3 : -dt * 1.5)));
    const left = on ? (end - now) / 1000 : 0, fade = o.flameK * Math.min(1, 0.35 + left / 3);
    for (const m of o.flames.userData.fl) {
      const u = m.userData, f = 1 + Math.sin(time * u.sp + u.ph) * 0.22 + Math.sin(time * u.sp * 1.7 + u.ph * 2) * 0.12;
      m.scale.set(u.s * fade * (1.05 - (f - 1) * 0.5), u.s * fade * f, u.s * fade * (1.05 - (f - 1) * 0.5));
      m.rotation.y = time * 2 + u.ph;
    }
    // постройки — масштаб модели не мешает: огонь в своей системе координат группы (повёрнута, но не масштабируется)
    if (on) {
      o.burnFx = (o.burnFx || 0) - dt;
      if (o.burnFx <= 0) {
        o.burnFx = isUnit ? 0.18 : 0.1;
        const y = (isUnit ? (o.ry || this.world.groundY(x, z)) : (o.ey !== undefined ? o.ey : this.world.height(x, z))) + H * (isUnit ? 0.8 : 0.9);
        const ox = (Math.random() - 0.5) * R * 1.6, oz = (Math.random() - 0.5) * R * 1.6;
        this.particles.spawn(x + ox, y, z + oz, isUnit ? 1 : 2, 0xffa040, 1.2, 0.12, 0.6, -2.5);
        this.particles.spawn(x + ox, y + 0.4, z + oz, 1, 0x77706a, 0.5, isUnit ? 0.16 : 0.26, isUnit ? 1.2 : 1.8, -1.4);
        if (Math.random() < 0.5) this.particles.spawn(x + ox * 0.5, y - H * 0.3, z + oz * 0.5, 1, 0xffd060, 1.6, 0.07, 0.5, -3);
      }
    }
    if (!on && o.flameK <= 0) { parent.remove(o.flames); o.flames = null; }
  }
  groundFire(x, z, ttl) {
    if (!this.gFires) this.gFires = [];
    const g = this.flameSet(7, 1.6, 0.4, Math.round(x * 13 + z * 7));
    g.position.set(x, this.world.groundY(x, z) - 0.1, z);
    this.scene.add(g);
    this.gFires.push({ g, x, z, t: ttl, ttl, id: this.gFires.length + 1 });
  }
  updateGroundFires(dt, time) {
    if (!this.gFires || !this.gFires.length) return;
    for (let i = this.gFires.length - 1; i >= 0; i--) {
      const f = this.gFires[i];
      f.t -= dt;
      const k = Math.max(0, Math.min(1, f.t / f.ttl * 1.5));
      for (const m of f.g.userData.fl) { const u = m.userData, s = 1 + Math.sin(time * u.sp + u.ph) * 0.25; m.scale.set(u.s * k, u.s * k * s, u.s * k); }
      if (Math.random() < dt * 8) this.particles.spawn(f.x + (Math.random() - 0.5) * 2, this.world.groundY(f.x, f.z) + 0.6, f.z + (Math.random() - 0.5) * 2, 1, 0x77706a, 0.45, 0.24, 1.4, -1.4);
      if (f.t <= 0) { this.scene.remove(f.g); this.gFires.splice(i, 1); }
    }
  }

  fitRing(ring, px, pz, rr, color, mine = null, fy) {
    ring.visible = true;
    const ud = ring.userData;
    if (ud.kx === px && ud.kz === pz && ud.kr === rr && ud.kc === color && ud.ky === fy) return;
    ud.kx = px; ud.kz = pz; ud.kr = rr; ud.kc = color; ud.ky = fy;
    ring.material.color.setHex(color);
    if (fy !== undefined) {
      // кольцо на настиле платформы — плоское
      const base = ring.geometry.userData.base, pa = ring.geometry.attributes.position.array;
      for (let i = 0; i < pa.length; i += 3) { pa[i] = base[i] * rr; pa[i + 1] = 0.06; pa[i + 2] = base[i + 2] * rr; }
      ring.geometry.attributes.position.needsUpdate = true; ring.geometry.computeBoundingSphere();
      ring.position.set(px, fy, pz); ring.scale.set(1, 1, 1);
      return;
    }
    const W = this.world, base = ring.geometry.userData.base, pa = ring.geometry.attributes.position.array;
    const gy = (x, z) => { if (mine) { const f = W.mineFloorY(mine, x, z); if (f !== null) return f; } return W.groundY(x, z); };
    const y0 = gy(px, pz);
    for (let i = 0; i < pa.length; i += 3) {
      const lx = base[i] * rr, lz = base[i + 2] * rr;
      // максимум высоты по двум точкам вокруг вершины — кольцо не «проваливается» между узлами рельефа
      const h = Math.max(gy(px + lx, pz + lz), gy(px + lx * 0.97, pz + lz * 0.97), gy(px + lx * 1.03, pz + lz * 1.03));
      pa[i] = lx; pa[i + 1] = h - y0 + 0.08; pa[i + 2] = lz;
    }
    ring.geometry.attributes.position.needsUpdate = true;
    ring.geometry.computeBoundingSphere();
    ring.position.set(px, y0, pz);
    ring.scale.set(1, 1, 1);
  }

  // луч камера -> точка проходит сквозь рельеф или холм шахты?
  occluded(cam, x, y, z) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const nm = this._nearMines, W = this.world;
    for (let k = 1; k < 12; k++) {
      const f = k / 12, sx = cam.x + dx * f, sy = cam.y + dy * f, sz = cam.z + dz * f;
      if (W.height(sx, sz) > sy + 0.3) return true;
      for (let i = 0; i < nm.length; i++) {
        const m = nm[i], h = moundHeight(m, sx, sz);
        if (h > 0 && m.h0 + h > sy + 0.25) return true;
      }
    }
    return false;
  }
  // отметить изменение запаса (для полосок HP у начатых объектов)
  noteResAmount(r) {
    if (r.k !== K.SAPLING && r.max > 0 && r.amt < r.max && this.resAlive(r)) this.damaged.add(r.id); else this.damaged.delete(r.id);
  }
  // полоска «сколько ещё ломать» + сколько ресурса осталось
  drawResHP(ctx, r, W, H, cam, labels) {
    if (r._hpF === this._hpFrame || r.k === K.SAPLING || r._gone || !(r.max > 0)) return false;
    if (r.amt <= 0) return false;
    r._hpF = this._hpFrame;
    let x = r.x, z = r.z, y;
    if (r.k === K.MINE) {
      const m = r.mineData || (r.mine !== undefined ? this.world.mines[r.mine] : null);
      if (!m) return false;
      x = m.x - m.dx * 0.9; z = m.z - m.dz * 0.9; y = m.h0 + 5.0;   // над вывеской портала, перед скальной стеной
      // одна шахта — одна надпись (в мире бывают дубли записи шахты: старая + пересозданная)
      if (this._mineF !== this._hpFrame) { this._mineF = this._hpFrame; this._mineSeen = []; }
      const ms = this._mineSeen;
      for (let i = 0; i < ms.length; i += 2) if (Math.abs(ms[i] - x) < 5 && Math.abs(ms[i + 1] - z) < 5) return false;
      ms.push(x, z);
    } else y = this.world.height(x, z) + RES_TOP[r.k] * (r.s || 1) + 0.45;
    const p = this.project(x, y, z);
    // только внутри экрана (без полосок «из ниоткуда» у краёв) и не вплотную к камере
    if (!p[2] || p[0] < 20 || p[0] > W - 20 || p[1] < 24 || p[1] > H - 12 || (p[1] > this._hpClipY && p[0] > this._hpClipL && p[0] < this._hpClipR)) return false;
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 4.5) return false;
    // объект за горой/холмом — полоску не показываем (проверка луча камера -> верх объекта по рельефу)
    if (r.k !== K.MINE) { if (r._occF === undefined || this._hpFrame - r._occF > 6 || (this._hpFrame + r.id) % 6 === 0) { r._occF = this._hpFrame; r._occ = this.occluded(cam, x, y, z); } if (r._occ) return false; }
    const f = Math.max(0, Math.min(1, r.amt / r.max));
    const w = Math.max(30, Math.min(52, 1400 / dist));
    const bx = p[0] - w / 2, by = p[1] - 5;
    ctx.fillStyle = 'rgba(10,14,20,0.66)';
    ctx.beginPath(); ctx.roundRect(bx - 2, by - 2, w + 4, 8, 4); ctx.fill();
    ctx.fillStyle = f > 0.6 ? '#7be07b' : f > 0.3 ? '#f6cd5a' : '#ff7a5e';
    if (f > 0) { ctx.beginPath(); ctx.roundRect(bx, by, Math.max(3, w * f), 4, 2); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx + 1, by, Math.max(1, w * f - 2), 1); }
    if (labels) {
      const res = nodeRes(r);
      const txt = Math.max(0, Math.floor(r.amt)) + ' / ' + r.max;
      ctx.font = '700 11px Manrope, Segoe UI, sans-serif';
      const tw = ctx.measureText(txt).width;
      const ix = p[0] - (tw + 15) / 2;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(txt, ix + 15 + tw / 2, by - 3);
      ctx.fillStyle = '#fff'; ctx.fillText(txt, ix + 15 + tw / 2, by - 3);
      const im = this.resImg[res];
      if (im && im.complete) ctx.drawImage(im, ix, by - 15, 13, 13);
    }
    return true;
  }

  // ------------------------------------------------ проекция и пикинг
  project(x, y, z, out = _proj) {
    _v.set(x, y, z).project(this.gs.camera);
    out[0] = (_v.x + 1) * 0.5 * window.innerWidth;
    out[1] = (1 - _v.y) * 0.5 * window.innerHeight;
    out[2] = _v.z < 1 && _v.z > -1 ? 1 : 0;
    return out;
  }
  resPos(r) {
    if (r.k === K.MINE) {
      const m = r.mineData || (r.mine !== undefined ? this.world.mines[r.mine] : null);
      if (m) return [m.x + m.dx * 1.0, m.h0 + 1.6, m.z + m.dz * 1.0, 3.2];
    }
    const h = ([6, 8, 6.5, 12, 1.5, 1.5, 1.5, 1.0, 0, 0.8, 1.6, 1.7, 2.0][r.k] || 1.5) * (r.s || 1);
    return [r.x, this.world.height(r.x, r.z) + h * 0.5, r.z, Math.max(h * 0.5, (r.r || 1))];
  }
  pickAt(sx, sy) {
    const gs = this.gs;
    const cam = gs.camera.position;
    let best = null, bestS = 1e9;
    const consider = (kind, obj, x, y, z, rad) => {
      const p = this.project(x, y, z);
      if (!p[2]) return;
      const d = Math.hypot(p[0] - sx, p[1] - sy);
      const dist = Math.max(1, Math.hypot(x - cam.x, y - cam.y, z - cam.z));
      const pr = Math.max(14, rad / dist * window.innerHeight * 1.05);
      if (d > pr) return;
      const score = d / pr + dist * 0.0006 + (kind === 'res' ? 0.25 : 0);
      if (score < bestS) { bestS = score; best = { kind, obj }; }
    };
    for (const u of G.units.values()) { if (u.inC || !u.model.root.visible) continue; const s = u.model.scale || 1; consider('unit', u, u.rx, u.ry + 1.0 * s, u.rz, 0.9 * s); }
    for (const c of G.carriages.values()) consider('carriage', c, c.rx, c.ry + 1.2, c.rz, CARRIAGES[c.type].r + 0.4);
    for (const l of G.loot.values()) consider('loot', l, l.x, this.world.groundY(l.x, l.z) + 0.5, l.z, 1.0);
    for (const b of G.buildings.values()) {
      if (b.type === 'path') continue;
      const def = BUILDINGS[b.type] || CARRIAGES[b.type];
      const rr = b.type === 'base' ? BASE_RADIUS : def ? (def.shape === 'rect' ? Math.max(def.w, def.d) / 2 : def.r) : 2;
      const h = b.type === 'base' ? 4 : def && def.height ? def.height : 2;
      const by = b.ey !== undefined ? b.ey : (def && def.deck && b.y !== undefined) ? b.y - h * 0.5 : b.type === 'bridge' ? this.world.groundY(b.x, b.z) - h * 0.5 : this.world.height(b.x, b.z);
      consider('building', b, b.x, by + h * 0.5 * (b.built ? 1 : 0.4), b.z, Math.max(b.type === 'bridge' ? 2.5 : rr, h * 0.5) * 0.9);
    }
    // ресурсы: проход вдоль луча над землёй
    const ray = gs.rayInfo(sx / window.innerWidth * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    const gp = gs.groundPick(sx / window.innerWidth * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    const seen = new Set();
    const tmp = [];
    if (gp) {
      const o = ray.origin, d = ray.direction;
      const tHit = gp.distanceTo(o);
      for (let t = tHit; t > 0; t -= 3) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (y - this.world.height(x, z) > 16) break;
        this.resNear(x, z, 9, tmp);
        for (const r of tmp) {
          if (seen.has(r.id)) continue; seen.add(r.id);
          if (r._gone || (r.k !== K.SAPLING && r.k !== K.MINE && r.amt <= 0)) continue;
          const [px, py, pz, rad] = this.resPos(r);
          consider('res', r, px, py, pz, rad);
        }
      }
    }
    return best;
  }

  // ------------------------------------------------ 2D-оверлей: имена и полоски HP
  // подпись юнита: текст с обводкой рисуется один раз в маленький холст и дальше копируется (strokeText/fillText
  // для сотен юнитов каждый кадр — одна из самых дорогих операций 2D-канваса)
  drawLabel(ctx, text, color, x, y) {
    const dpr = ctx.getTransform().a || 1;
    const key = text + '|' + color + '|' + dpr;
    let L = this._labels && this._labels.get(key);
    if (!L) {
      if (!this._labels) this._labels = new Map();
      if (this._labels.size > 3000) this._labels.clear();
      const font = '600 11px Manrope, Segoe UI, sans-serif';
      const mc = this._lblCtx || (this._lblCtx = document.createElement('canvas').getContext('2d'));
      mc.font = font;
      const w = Math.ceil(mc.measureText(text).width) + 8, h = 17;
      const c = document.createElement('canvas'); c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
      const g = c.getContext('2d'); g.scale(dpr, dpr); g.font = font; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.lineJoin = 'round';
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(text, w / 2, h - 2);
      g.fillStyle = color; g.fillText(text, w / 2, h - 2);
      L = { c, w, h }; this._labels.set(key, L);
    }
    ctx.drawImage(L.c, Math.round(x - L.w / 2), Math.round(y - L.h + 2), L.w, L.h);
  }
  drawOverlay(ctx, W, H) {
    ctx.clearRect(0, 0, W, H);
    const cam = this.gs.camera.position;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    const bar = (x, y, w, h, frac, color, back = 'rgba(0,0,0,0.55)') => {
      const fr = Math.max(0, Math.min(1, frac));
      if (h <= 5) {
        // маленькие полоски (юниты): прямоугольники вместо скруглённых контуров — в разы дешевле при сотнях юнитов
        x = Math.round(x); y = Math.round(y);
        ctx.fillStyle = back; ctx.fillRect(x - w / 2 - 2, y - 2, w + 4, h + 4);
        if (fr > 0) { ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, Math.max(1, w * fr), h); }
        return;
      }
      ctx.fillStyle = back; ctx.beginPath(); ctx.roundRect(x - w / 2 - 2, y - 2, w + 4, h + 4, (h + 4) / 2); ctx.fill();
      if (fr > 0) { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x - w / 2, y, Math.max(h, w * fr), h, h / 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.fillRect(x - w / 2 + 1, y, Math.max(1, w * fr - 2), Math.max(1, h * 0.35)); }
    };
    const hpColor = (f) => f > 0.6 ? '#5fd35f' : f > 0.3 ? '#f2c24a' : '#ff5e4e';
    // постройки
    ctx.font = '600 12px Manrope, Segoe UI, sans-serif';
    for (const b of G.buildings.values()) {
      if (b.type === 'path') continue;
      const d2 = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
      const isBase = b.type === 'base';
      if (d2 > (isBase ? 700 * 700 : 220 * 220)) continue;
      const def = BUILDINGS[b.type] || CARRIAGES[b.type];
      const h = isBase ? 7.5 + (b.level || 1) * 0.06 : (def && def.height ? def.height : 2) + 1.2;
      const baseY = b.ey !== undefined ? b.ey : (def && def.deck && b.y !== undefined) ? b.y - def.height : (def && def.pile) ? PILE_TOP : this.world.height(b.x, b.z);
      const p = this.project(b.x, baseY + h, b.z);
      if (!p[2] || p[0] < -80 || p[0] > W + 80 || p[1] < -40 || p[1] > H + 40) continue;
      let y = p[1];
      const mine = b.owner === G.uid;
      const near = d2 < 160 * 160;
      if (isBase) {
        const pl = G.players.get(b.owner);
        const nm = (pl ? pl.name : '?') + '  ·  ур. ' + (b.level || 1);
        ctx.font = '700 14px Manrope, Segoe UI, sans-serif';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.strokeText(nm, p[0], y - 8);
        ctx.fillStyle = pl ? pl.color : '#fff'; ctx.fillText(nm, p[0], y - 8);
        ctx.font = '600 12px Manrope, Segoe UI, sans-serif';
        if (near || b.hp < b.maxHp) bar(p[0], y - 4, 90, 7, b.hp / b.maxHp, hpColor(b.hp / b.maxHp));
        continue;
      }
      if (!near) continue;
      if (!b.built) { bar(p[0], y - 6, 54, 6, b.progress || 0, '#5aa7e8'); y -= 9; }
      else if (b.hp < b.maxHp || G.selBuilding === b.id || G.enemySel.has('b:' + b.id)) { bar(p[0], y - 6, 54, 5, b.hp / b.maxHp, hpColor(b.hp / b.maxHp)); y -= 8; }
      if (def && def.warehouse && b.built) { bar(p[0], y - 6, 54, 6, b.fill || 0, (b.fill || 0) > 0.95 ? '#ff5e4e' : '#f2c24a'); y -= 8; }
      if (b.demolish !== undefined && b.demolish > 0) { bar(p[0], y - 6, 54, 5, b.demolish, '#ff8a3d'); y -= 8; }
      if (G.enemySel.has('b:' + b.id)) { ctx.strokeStyle = '#ff6b5e'; ctx.lineWidth = 2; ctx.strokeRect(p[0] - 30, y - 6, 60, 4); }
    }
    // повозки
    for (const c of G.carriages.values()) {
      const d2 = (c.rx - cam.x) ** 2 + (c.rz - cam.z) ** 2;
      if (d2 > 160 * 160) continue;
      const p = this.project(c.rx, c.ry + 3.2, c.rz);
      if (!p[2]) continue;
      bar(p[0], p[1] - 6, 50, 5, c.hp / c.maxHp, hpColor(c.hp / c.maxHp));
      const def = CARRIAGES[c.type];
      if (c.cargoN > 0) bar(p[0], p[1] + 1, 50, 4, c.cargoN / def.cargo, '#f2c24a');
    }
    // ресурсы: запас (HP). Вблизи — у всех объектов рядом с центром камеры; всегда — у начатых, выделенных и под курсором
    if (!this._dmgInit) { this._dmgInit = true; for (const r of this.world.resources) if (r) this.noteResAmount(r); }
    this._hpFrame++;
    // полоски не рисуются под нижней панелью (объект за ней всё равно не виден)
    if ((this._hpFrame & 15) === 1 || this._hpClipY === undefined) {
      const pe = document.getElementById('panel');
      const rc = pe && pe.offsetParent !== null ? pe.getBoundingClientRect() : null;
      this._hpClipY = rc && rc.height > 0 ? rc.top - 6 : 1e9;
      this._hpClipL = rc ? rc.left - 30 : 0; this._hpClipR = rc ? rc.right + 30 : 0;
      // шахты рядом с камерой — для проверки, не закрывает ли холм подписи
      const nm = this._nearMines || (this._nearMines = []); nm.length = 0;
      const tg = this.gs.rig.target;
      for (const m of this.world.mines) { if (m.gone) continue; const a = m.x - tg.x, b = m.z - tg.z, c = m.x - cam.x, d = m.z - cam.z; if (a * a + b * b < 200 * 200 || c * c + d * d < 60 * 60) nm.push(m); }
    }
    {
      const rig = this.gs.rig, t = rig.target;
      let n = 0;
      if (G.hoverRes >= 0) { const r = this.world.resources[G.hoverRes]; if (r && this.drawResHP(ctx, r, W, H, cam, true)) n++; }
      for (const id of G.resSel) { if (n > 120) break; const r = this.world.resources[id]; if (r && this.drawResHP(ctx, r, W, H, cam, true)) n++; }
      if (rig.dist < 80) {
        const near = this.resNear(t.x, t.z, 16 + rig.dist * 0.45, this._hpTmp);
        const lr = 8 + rig.dist * 0.3;
        for (let i = 0; i < near.length && n < 70; i++) {
          const r = near[i], ex = r.x - t.x, ez = r.z - t.z;
          if (this.drawResHP(ctx, r, W, H, cam, rig.dist < 55 && ex * ex + ez * ez < lr * lr)) n++;
        }
      }
      for (const id of this.damaged) {
        if (n > 140) break;
        const r = this.world.resources[id];
        if (!r) continue;
        const ddx = r.x - cam.x, ddz = r.z - cam.z;
        if (ddx * ddx + ddz * ddz > 170 * 170) continue;
        if (this.drawResHP(ctx, r, W, H, cam, rig.dist < 110)) n++;
      }
    }
    ctx.textBaseline = 'bottom'; ctx.textAlign = 'center';
    // юниты
    ctx.font = '600 11px Manrope, Segoe UI, sans-serif';
    for (const u of G.units.values()) {
      if (u.camD > (u.bk ? 260 : 95) || u.inC && u.seat > 0) continue;
      const s = u.model.scale || 1;
      const p = this.project(u.rx, u.ry + 2.15 * s + 0.15, u.rz);
      if (!p[2] || p[0] < -40 || p[0] > W + 40 || p[1] < -20 || p[1] > H + 20) continue;
      // за горой/холмом шахты (или в туннеле) подпись не просвечивает; свои выбранные — полупрозрачно
      // проверка «за горой» дорогая (луч по рельефу) — раз в 6 кадров на юнита, вразнобой
      if (u._occF === undefined || ((this._hpFrame + u.id) % 6 === 0)) { u._occF = this._hpFrame; u._occ = this.occluded(cam, u.rx, u.ry + 2.15 * s + 0.15, u.rz); }
      const hid = u._occ;
      if (hid && !G.sel.has(u.id)) continue;
      ctx.globalAlpha = hid ? 0.45 : 1;
      const frac = u.hp / u.maxHp;
      if (u.bk) {
        // босс: широкая полоса здоровья и имя видны издалека
        const w = 120;
        bar(p[0], p[1] - 6, w, 7, frac, u.enr ? '#ff4a3a' : '#d9534f');
        ctx.font = '800 13px Manrope, Segoe UI, sans-serif';
        const t = 'Босс: ' + u.name + (u.enr ? ' — в ярости!' : '') + '  ' + Math.round(frac * 100) + '%';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(t, p[0], p[1] - 11);
        ctx.fillStyle = '#ffd36a'; ctx.fillText(t, p[0], p[1] - 11);
        ctx.font = '600 11px Manrope, Segoe UI, sans-serif';
        continue;
      }
      const w = 30 + Math.min(16, (s - 1) * 8);
      bar(p[0], p[1] - 5, w, 4, frac, hpColor(frac));
      if (u.camD < 60) {
        const name = u.cls === 'wolf' ? 'Волк' : unitDisplayName(u);
        this.drawLabel(ctx, name, u.owner === G.uid ? '#ffffff' : u.cls === 'wolf' ? '#ffb3a8' : colorOf(u.owner), p[0], p[1] - 8);
        if (u.guard && u.owner === G.uid) { ctx.fillStyle = '#f2c24a'; ctx.fillRect(p[0] - w / 2 - 6, p[1] - 6, 4, 6); }
        if (u.pinned && u.owner === G.uid) { ctx.fillStyle = '#7fd6ff'; ctx.fillRect(p[0] - w / 2 - 11, p[1] - 6, 4, 6); }   // закреплён на посту
        if (u.bagN > 0 && u.owner === G.uid) bar(p[0], p[1], w, 2, u.bagN / (u.bagCap || 8), '#f2c24a', 'rgba(0,0,0,0.4)');
      }
    }
    ctx.globalAlpha = 1;
  }
}
