// =====================================================================
//  Ввод: камера, выбор (клик/рамка), приказы ПКМ, режимы, призраки построек
// =====================================================================
import * as THREE from 'three';
import { G, emit, selArray } from './state.js';
import { BUILDINGS, CARRIAGES, K, NODE, ITEMS, unitDisplayName, BASE_RADIUS, whRadius, WORLD_SIZE, buildRadius, isDigMine, TERR } from '../shared/data.js';
import { createBuildingModel, createCarriageModel, ghostify, addFoundation, disposeObject3D } from './models.js';
import { checkBase, myBase, fitToGround, shapeOfBuilding, snapWall, snapDeck, snapPile, snapLadder, snapAny, NO_SNAP, distToB, WALLISH, TIGHT } from './placement.js';
import { ladderInward, NOT_ON_DECK } from '../shared/deck.js';
import { MINE_LEN } from '../shared/terrain.js';
const NO_BINV = new Set(['path', 'bridge', 'mtn_ladder', 'sapling_plant']);
import { audio } from './audio.js';
import { DEVICE } from './device.js';
import { ICONS } from './icons.js';

const tmpArr = [];
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    if (G.scene && G.scene.rig) G.scene.rig.levelAt = (x, z) => { const t = this.deckTopAt(x, z); const g = G.world.groundY(x, z); return t !== null && t > g ? t : g; };
    this.mouse = { x: 0, y: 0, down: -1, sx: 0, sy: 0, moved: false };
    this.ghost = null;
    this.ghostKey = '';
    this.ghostMat = null;
    this.ghostValid = null;
    this.rot = 0;
    this.selbox = document.getElementById('selbox');
    this.lastGhostCheck = 0;
    // сенсорный ввод: активные касания, текущий жест, переключатели панели жестов
    this.touches = new Map();
    this.tg = null;
    this.tb = { box: false, add: false, order: false, dem: false };
    this.bind();
    this.buildTouchBar();
  }
  get hud() { return G.hud; }
  bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => this.onDown(e));
    window.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', e => this.onUp(e));
    window.addEventListener('pointercancel', e => { if (e.pointerType === 'touch') this.touchUp(e, true); else { this.drag = null; this.dragPan = null; this.dragCam = null; this.dragBox && (this.dragBox.style.display = 'none'); } });
    c.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', e => this.onKey(e, true));
    window.addEventListener('keyup', e => this.onKey(e, false));
    window.addEventListener('blur', () => { G.scene.rig.keys = {}; });
  }
  // верх настила (построенной платформы) в точке или null
  deckTopAt(x, z) {
    const now = performance.now();
    if (!this._decks || now - this._decksT > 500) { this._decksT = now; this._decks = []; for (const b of G.buildings.values()) { const bd = BUILDINGS[b.type]; if (bd && bd.deck && b.built && b.y !== undefined) this._decks.push(b); } }
    let top = null;
    for (const b of this._decks) { if (Math.abs(x - b.x) > 6 || Math.abs(z - b.z) > 6) continue; if (distToB(b, x, z) <= 0.001 && (top === null || b.y > top)) top = b.y; }
    return top;
  }
  ndc(x, y) { return [x / window.innerWidth * 2 - 1, -(y / window.innerHeight) * 2 + 1]; }
  // точка под курсором: верх платформы (если луч сначала попадает в её настил), иначе земля.
  // У результата с платформы есть .deck (id платформы) — постройки, приказы и маркер идут на ярус, а не на землю под ним
  ground(x, y) {
    const [nx, ny] = this.ndc(x, y);
    const gp = G.scene.groundPick(nx, ny);
    const ray = G.scene.raycaster.ray, o = ray.origin, d = ray.direction;
    if (Math.abs(d.y) < 1e-5) return gp;
    let bt = gp ? o.distanceTo(gp) : Infinity, best = null, bx = 0, bz = 0;
    for (const b of G.buildings.values()) {
      if (b.y === undefined || !b.built) continue;
      const bd = BUILDINGS[b.type]; if (!bd || !bd.deck) continue;
      const t = (b.y - o.y) / d.y;
      if (t <= 0 || t >= bt) continue;
      const px = o.x + d.x * t, pz = o.z + d.z * t;
      if (Math.abs(px - b.x) > 6 || Math.abs(pz - b.z) > 6 || distToB(b, px, pz) > 0.001) continue;
      bt = t; best = b; bx = px; bz = pz;
    }
    if (!best) return gp;
    const v = new THREE.Vector3(bx, best.y, bz); v.deck = best.id; v.deckY = best.y;
    return v;
  }

  // ------------------------------------------------ режимы
  setMode(m) {
    this.clearGhost();
    const was = G.mode;
    G.mode = m;
    if (DEVICE.touch && m && ['build', 'path', 'bridge', 'base'].includes(m.type) && !(was && was.type === m.type && was.btype === m.btype)) {
      this.mouse.x = window.innerWidth / 2; this.mouse.y = window.innerHeight * 0.42;
    }
    const hints = {
      attack: 'Атака: кликните по вражескому юниту, постройке или повозке. Esc — отмена',
      gather: 'Добыча: кликните по дереву, камню, жиле, кусту или шахте. Esc — отмена',
      drop: 'Кликните по своему складу или повозке, куда сдавать ресурсы. Esc — отмена',
      fish: 'Рыбалка: кликните по воде у берега — юниты с удочками сядут рыбачить. Esc — отмена',
      formHere: 'Строй: кликните по земле — отряд встанет там в сохранённом строю (с тем же направлением). Esc — отмена',
      ballista: 'Баллиста: кликните по вражескому юниту, тарану, баллисте или боссу — она будет стрелять в эту цель. Esc — отмена',
      base: null
    };
    let h = m ? hints[m.type] : null;
    if (m && m.type === 'equip') h = `Надеть «${ITEMS[m.item].name}»: кликайте по своим юнитам (осталось ${m.left}). Esc — готово`;
    if (m && m.type === 'build') h = m.starter ? `Стартовый склад (бесплатно): поставьте его в круге вокруг базы — до ${G.me ? G.me.whRadius : 15} блоков. R — поворот, ЛКМ — поставить` : `${(BUILDINGS[m.btype] || CARRIAGES[m.btype]).name}: ЛКМ — поставить, R — поворот, ПКМ/Esc — отмена`;
    if (m && m.type === 'path') h = m.p1 ? 'Тропинка: кликните конечную точку (стоимость — по длине)' : 'Тропинка: кликните начальную точку';
    if (m && m.type === 'bridge') h = m.lad ? (m.p1 ? 'Горная лестница: кликните верх склона (до 80 блоков; за блок ' + BUILDINGS.mtn_ladder.cost.wood + ' дерева и ' + BUILDINGS.mtn_ladder.cost.stone + ' камня). ПКМ/Esc — отмена' : 'Горная лестница: кликните подножие горы') : m.p1 ? 'Мост: кликните второй берег (до 140 блоков, ' + BUILDINGS.bridge.cost.wood + ' дерева за блок). ПКМ/Esc — отмена' : 'Мост: кликните первый берег';
    if (m && m.type === 'build' && m.btype === 'sapling_plant') h = 'Саженцы: ЛКМ — посадить один, рамка ЛКМ — засадить область (шаг 4 блока). ПКМ/Esc — отмена';
    if (m && m.type === 'build' && !m.starter && !NO_BINV.has(m.btype) && G.me) h += ` · в инвентаре: ${(G.me.binv && G.me.binv[m.btype]) || 0}`;
    this.hud && this.hud.setModeHint(h);
    document.getElementById('basePick').classList.toggle('hidden', !(m && m.type === 'base'));
    // п.8: зоны территорий видны только в режимах размещения (Правило №1: обычный вид не меняется)
    if (G.scene && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(!!(m && ['build', 'base', 'path', 'bridge'].includes(m.type)), G.me && G.me.terr);
    this.tzPrev = null;
    if (this.hud) this.hud.markDirty();
  }
  startPlacement(type, opts) {
    if (type === 'path') return this.setMode({ type: 'path', btype: 'path', p1: null });
    if (type === 'bridge') return this.setMode({ type: 'bridge', btype: 'bridge', p1: null });
    if (type === 'mtn_ladder') return this.setMode({ type: 'bridge', btype: 'mtn_ladder', lad: true, p1: null });
    this.setMode(Object.assign({ type: 'build', btype: type }, opts || {}));
  }
  clearGhost() {
    if (this.ghost) { G.scene.scene.remove(this.ghost); disposeObject3D(this.ghost); this.ghost = null; this.ghostKey = ''; this.ghostValid = null; }
    if (this._scCache) this._scCache.clear();
    this.hideRing();
  }
  // круг допустимого радиуса складов вокруг базы (повторяет рельеф)
  showRing(base, R) {
    const key = base.id + ':' + R + ':' + base.x + ':' + base.z;
    if (this.ring && this.ringKey === key) { this.ring.visible = true; return; }
    this.hideRing();
    const N = 160, pos = new Float32Array(N * 3), W = G.world;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, x = base.x + Math.cos(a) * R, z = base.z + Math.sin(a) * R;
      pos[i * 3] = x; pos[i * 3 + 1] = Math.max(W.groundY(x, z), 0) + 0.25; pos[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.ring = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.85, depthTest: false }));
    this.ring.renderOrder = 999; this.ringKey = key;
    G.scene.scene.add(this.ring);
  }
  hideRing() { if (this.ring) { G.scene.scene.remove(this.ring); this.ring.geometry.dispose(); this.ring.material.dispose(); this.ring = null; this.ringKey = ''; } }
  ensureGhost(key, factory) {
    if (this.ghostKey === key && this.ghost) return this.ghost;
    this.clearGhost();
    this.ghost = factory();
    this.ghostMat = ghostify(this.ghost, true);
    this.ghostValid = true;
    this.ghostKey = key;
    G.scene.scene.add(this.ghost);
    return this.ghost;
  }
  setGhostValid(v) {
    if (this.ghostValid === v) return;
    this.ghostValid = v;
    this.ghostMat.color.set(v ? 0x6dff8a : 0xff5a5a);
  }
  // вызывается каждый кадр
  updateGhost() {
    this.refreshTouchBar(false);
    const m = G.mode;
    if (!m || !['build', 'path', 'bridge', 'base'].includes(m.type)) { if (this.ghost) this.clearGhost(); return; }
    const gp = this.ground(this.mouse.x, this.mouse.y);
    if (!gp) { if (this.ghost) this.ghost.visible = false; return; }
    const W = G.world;
    const now = performance.now();
    const check = now - this.lastGhostCheck > 60;
    if (m.type === 'base') {
      const g = this.ensureGhost('base', () => { const grp = createBuildingModel('base', { color: G.me ? G.me.color : '#fff', level: 1, seed: 1 }).group; addFoundation(grp, 'base', shapeOfBuilding({ type: 'base' })); return grp; });
      g.visible = true;
      fitToGround(g, 'base', gp.x, gp.z, 0);
      if (check) { this.lastGhostCheck = now; const err = checkBase(gp.x, gp.z); this.setGhostValid(!err); this.ghostErr = err; }
      // превью зоны новой базы на максимальном уровне: круг = то, по чему считается дистанция.
      // Пересечение/касание с красными зонами чужих баз — ставить нельзя (сервер откажет).
      // Квантование 4 м: слой перестраивается не чаще, чем призрак сдвинулся на клетку.
      if (G.scene.setTerrZonesVisible) {
        const qx = Math.round(gp.x / 4) * 4, qz = Math.round(gp.z / 4) * 4;
        if (!this.tzPrev || this.tzPrev.x !== qx || this.tzPrev.z !== qz) {
          this.tzPrev = { x: qx, z: qz };
          const maxR = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));
          const foes0 = (G.me.terr && G.me.terr.foes) || [];
          // чужие ядра показываются красными кругами максимального уровня: пересечение/касание
          // зелёного превью с красным = поставить нельзя (правило дистанции ядер)
          const foesMax = foes0.filter(f => f.coreR > 0).map(f => ({ x: f.x, z: f.z, r: maxR }));
          G.scene.setTerrZonesVisible(true, { mine: [{ x: qx, z: qz, r: maxR }], foes: foes0.concat(foesMax) });
        }
      }
      return;
    }
    if (m.type === 'path') {
      const g = this.ensureGhost('path', () => { const grp = new THREE.Group(); grp.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 1), new THREE.MeshBasicMaterial())); return grp; });
      g.visible = true;
      if (!m.p1) { g.position.set(gp.x, W.height(gp.x, gp.z) + 0.1, gp.z); g.scale.set(1, 1, 1.5); g.rotation.y = 0; this.setGhostValid(!!myBase()); m.cost = 0; }
      else {
        const len = Math.hypot(gp.x - m.p1.x, gp.z - m.p1.z);
        g.position.set((gp.x + m.p1.x) / 2, (W.height(gp.x, gp.z) + W.height(m.p1.x, m.p1.z)) / 2 + 0.15, (gp.z + m.p1.z) / 2);
        g.rotation.y = Math.atan2(gp.x - m.p1.x, gp.z - m.p1.z);
        g.scale.set(1, 1, Math.max(0.5, len));
        m.cost = Math.ceil(len / BUILDINGS.path.perBlocks);
        const ok = len >= 2 && len <= 80 && G.me.res.gold >= m.cost;
        this.setGhostValid(ok);
        this.hud.setModeHint(`Тропинка: длина ${len.toFixed(0)} бл., стоимость ${m.cost} золота${len > 80 ? ' (максимум 80)' : ''}`);
      }
      return;
    }
    if (m.type === 'bridge') {
      const g = this.ensureGhost('bridge', () => { const grp = new THREE.Group(); grp.add(new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.3, 1), new THREE.MeshBasicMaterial())); return grp; });
      g.visible = true;
      if (!m.p1) { g.position.set(gp.x, Math.max(W.height(gp.x, gp.z), 0) + 0.2, gp.z); g.scale.set(1, 1, 1.5); g.rotation.y = this.rot; this.setGhostValid(W.height(gp.x, gp.z) >= 0.9); }
      else {
        const len = Math.hypot(gp.x - m.p1.x, gp.z - m.p1.z);
        g.position.set((gp.x + m.p1.x) / 2, Math.max(W.height(gp.x, gp.z), W.height(m.p1.x, m.p1.z), 0.9) + 0.3, (gp.z + m.p1.z) / 2);
        g.rotation.y = Math.atan2(gp.x - m.p1.x, gp.z - m.p1.z);
        g.scale.set(1, 1, Math.max(0.5, len));
        if (m.lad) {
          const D = BUILDINGS.mtn_ladder, n = Math.ceil(len), dh = Math.abs(W.height(gp.x, gp.z) - W.height(m.p1.x, m.p1.z));
          g.position.y = (W.height(gp.x, gp.z) + W.height(m.p1.x, m.p1.z)) / 2 + 0.3;
          g.rotation.x = -Math.atan2(W.height(gp.x, gp.z) - W.height(m.p1.x, m.p1.z), Math.max(0.1, len));
          g.rotation.order = 'YXZ'; g.scale.x = 0.9;
          const ok = len >= 4 && len <= 80 && dh >= 1.5 && (G.me.res.wood || 0) >= n * D.cost.wood && (G.me.res.stone || 0) >= n * D.cost.stone;
          this.setGhostValid(ok);
          this.hud.setModeHint(`Горная лестница: длина ${len.toFixed(0)} бл., подъём ${dh.toFixed(1)}, стоимость ${n * D.cost.wood} дерева + ${n * D.cost.stone} камня${len > 80 ? ' (максимум 80)' : ''}${dh < 1.5 ? ' — второй конец должен быть выше/ниже по склону' : ''}`);
          return;
        }
        g.rotation.x = 0; g.scale.x = 1;
        const cost = Math.ceil(len) * BUILDINGS.bridge.cost.wood;
        const ok = len >= 4 && len <= 140 && (G.me.res.wood || 0) >= cost && W.height(gp.x, gp.z) >= 0.9;
        this.setGhostValid(ok);
        this.hud.setModeHint(`Мост: длина ${len.toFixed(0)} бл., стоимость ${cost} дерева${len > 140 ? ' (максимум 140)' : ''}${W.height(gp.x, gp.z) < 0.9 ? ' — конец должен стоять на берегу' : ''}`);
      }
      return;
    }
    const type = m.btype;
    if (isDigMine(type)) {
      const a = Math.round(this.rot / (Math.PI / 4)) * (Math.PI / 4);
      const mx = gp.x + Math.sin(a) * MINE_LEN / 2, mz = gp.z + Math.cos(a) * MINE_LEN / 2;
      const g = this.ensureGhost(type, () => createBuildingModel(type, { color: G.me.color, seed: 1 }).group);
      g.visible = true;
      g.position.set(mx, W.height(mx, mz), mz);
      g.rotation.y = a;
      this.serverCheck(type, gp.x, gp.z, this.rot);
      m.x = gp.x; m.z = gp.z;
      return;
    }
    const g = this.ensureGhost(type, () => {
      if (type === 'sapling_plant') { const grp = new THREE.Group(); const t = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 6), new THREE.MeshBasicMaterial()); t.position.y = 0.7; grp.add(t); return grp; }
      if (CARRIAGES[type]) return createCarriageModel(type, G.me.color).group;
      const grp = createBuildingModel(type, { color: G.me.color, level: 1, seed: 1 }).group;
      if (!(BUILDINGS[type] && BUILDINGS[type].pile)) addFoundation(grp, type, shapeOfBuilding({ type }));
      return grp;
    });
    g.visible = true;
    const bdef = BUILDINGS[type], base = myBase();
    if (bdef && bdef.warehouse && base) this.showRing(base, whRadius(base.level));
    // стены, платформы и лестницы «примагничиваются»
    const sp = this.snapPos(type, gp);
    // призрак сразу показывает, как постройка ляжет на склон
    fitToGround(g, type, sp.x, sp.z, sp.rot);
    // курсор на платформе — призрак сразу на её настиле (до ответа сервера)
    if (gp.deck && bdef && !bdef.deck && !bdef.ladder && !NOT_ON_DECK.has(type)) { g.position.y = gp.deckY; g.rotation.set(0, sp.rot, 0); }
    if (bdef && bdef.pile) { g.position.y = 0; g.rotation.set(0, sp.rot, 0); }   // 0.16: балка — верх у воды
    g.scale.set(1, 1, 1);
    // проверка — на сервере (та же, что при постройке): учитывает платформы, ярусы, лестницы
    const sc = this.serverCheck(type, sp.x, sp.z, sp.rot);
    if (sc) {
      if (sc.ey !== undefined) { g.position.y = sc.ey; g.rotation.set(0, sp.rot, 0); }
      else if (bdef && bdef.deck && sc.y !== undefined) { g.position.y = sc.y - bdef.height; g.rotation.set(0, sp.rot, 0); }
      else if (bdef && bdef.ladder) {
        const [ix, iz] = ladderInward(sp.rot);
        const gy = sc.by !== undefined ? sc.by : W.height(sp.x - ix * 1.3, sp.z - iz * 1.3);
        const top = sc.y !== undefined ? sc.y : gy + 3.2;
        g.position.y = gy; g.scale.set(1, Math.max(0.4, (top - gy + 0.2) / 3.6), 1);
      }
    } else if (bdef && bdef.deck) g.position.y += bdef.height * 0.0;
  }
  // асинхронная серверная проверка места (локальный префильтр + кэш, реже ходит по сети)
  serverCheck(type, x, z, rot) {
    const def = BUILDINGS[type] || CARRIAGES[type];
    const qx = Math.round(x * 4) / 4, qz = Math.round(z * 4) / 4;
    const key = type + ':' + qx.toFixed(2) + ':' + qz.toFixed(2) + ':' + (rot || 0).toFixed(3) + (G.deckHigh ? ':h' : '');
    const now = performance.now();
    if (this.sc && this.sc.key === key) return this.sc;
    if (!this._scCache) this._scCache = new Map();
    const cached = this._scCache.get(key);
    if (cached && now - cached.t < 2500) {
      this.sc = cached;
      this.setGhostValid(!cached.err); this.ghostErr = cached.err;
      return cached;
    }
    let localErr = null;
    if (def && !def.removed) {
      const me = G.me, base = myBase();
      if (qx < 30 || qz < 30 || qx > WORLD_SIZE - 30 || qz > WORLD_SIZE - 30) localErr = 'Слишком близко к краю мира';
      else if (!base && type !== 'sapling_plant') localErr = 'Сначала установите базу';
      else if (def.lvl && base && (base.level || 1) < def.lvl) localErr = 'Требуется уровень базы ' + def.lvl;
      else if (!def.outpost && type !== 'sapling_plant' && me && Array.isArray(me.zones) && me.zones.length) {
        if (!me.zones.some(zn => Math.hypot(qx - zn.x, qz - zn.z) <= (def.warehouse ? zn.rw : zn.r))) {
          const lim = def.warehouse ? whRadius(base ? base.level : 1) : buildRadius(base ? base.level : 1);
          localErr = def.warehouse ? 'Склады ставятся не дальше ' + lim + ' блоков от базы' : 'Слишком далеко от базы (радиус строительства ' + lim + ' бл.)';
        }
      }
    }
    if (localErr) {
      const res = { key, err: localErr, t: now };
      this.sc = res; this.setGhostValid(false); this.ghostErr = localErr;
      return res;
    }
    if (!this.scPending && now - (this.scT || 0) > 180) {
      this.scPending = true; this.scT = now;
      emit('build:check', { type, x, z, rot, high: !!G.deckHigh }).then(r => {
        this.scPending = false;
        if (!G.mode || G.mode.type !== 'build') return;
        const entry = { key, err: r.ok === false ? (r.err || 'Нет связи') : r.err, y: r.y, by: r.by, ey: r.ey, t: performance.now() };
        this.sc = entry;
        this._scCache.set(key, entry);
        if (this._scCache.size > 32) this._scCache.delete(this._scCache.keys().next().value);
        this.setGhostValid(!entry.err); this.ghostErr = entry.err;
      });
    }
    return this.sc && this.sc.key.startsWith(type + ':') ? this.sc : null;
  }

  // ------------------------------------------------ мышь
  onDown(e) {
    if (e.pointerType === 'touch') return this.touchDown(e);
    audio.init();
    this.hud && this.hud.hideTip();
    const m = this.mouse;
    m.down = e.button; m.sx = e.clientX; m.sy = e.clientY; m.moved = false; m.x = e.clientX; m.y = e.clientY;
    m.lx = e.clientX; m.ly = e.clientY;
    this.canvas.setPointerCapture && this.canvas.setPointerCapture(e.pointerId);
  }
  onMove(e) {
    if (e.pointerType === 'touch') return this.touchMove(e);
    const m = this.mouse;
    const dx = e.clientX - m.lx, dy = e.clientY - m.ly;
    m.x = e.clientX; m.y = e.clientY; m.lx = e.clientX; m.ly = e.clientY;
    if (m.down < 0) {
      // наведение: показать запас объекта под курсором (не чаще ~12 раз в секунду)
      const now = performance.now();
      if (e.target === this.canvas && now - (this._hoverT || 0) > 80 && G.ents) {
        this._hoverT = now;
        const pk = G.ents.pickAt(e.clientX, e.clientY);
        G.hoverRes = pk && pk.kind === 'res' ? pk.obj.id : -1;
      }
      return;
    }
    if (Math.abs(e.clientX - m.sx) + Math.abs(e.clientY - m.sy) > 6) m.moved = true;
    const rig = G.scene.rig;
    if (m.down === 2 && m.moved) {
      rig.gYaw -= dx * 0.006;
      rig.gPitch = Math.max(0.06, Math.min(1.45, rig.gPitch + dy * 0.004));
    } else if (m.down === 1 || (m.down === 0 && G.scene.rig.keys.Space)) {
      const s = (rig.gDist * 0.9 + 20) / window.innerHeight * 1.6;
      const sn = Math.sin(rig.gYaw), cs = Math.cos(rig.gYaw);
      rig.goal.x -= (dx * cs + dy * sn) * s;
      rig.goal.z -= (-dx * sn + dy * cs) * s;
    } else if (m.down === 0 && m.moved && (!this.isPlacing() || this.saplingMode())) {
      const b = this.selbox;
      const x0 = Math.min(m.sx, m.x), y0 = Math.min(m.sy, m.y);
      b.style.display = 'block';
      b.style.left = x0 + 'px'; b.style.top = y0 + 'px';
      b.style.width = Math.abs(m.x - m.sx) + 'px'; b.style.height = Math.abs(m.y - m.sy) + 'px';
    }
  }
  toggleHigh() {
    G.deckHigh = !G.deckHigh;
    this.sc = null;
    this.hud && this.hud.toast(G.deckHigh ? 'Платформа над стеной ставится ярусом выше (сверху на стену)' : 'Платформа над стеной ставится вровень с её верхом', 'info');
    if (G.mode) this.setMode(G.mode);
  }
  toggleSnap() {
    G.snapOff = !G.snapOff;
    try { localStorage.setItem('snapOff', G.snapOff ? '1' : '0'); } catch (e) { /* приватный режим */ }
    this.sc = null;
    this.hud && this.hud.toast('Примагничивание ' + (G.snapOff ? 'выключено' : 'включено'), 'info');
    if (G.mode) this.setMode(G.mode);
  }
  snapPos(type, gp) {
    if (G.snapOff) return { x: gp.x, z: gp.z, rot: this.rot };
    const d = BUILDINGS[type];
    const sn = TIGHT.has(type) ? snapWall(type, gp.x, gp.z, this.rot, gp.deck) : d && d.deck ? snapDeck(type, gp.x, gp.z, this.rot) : d && d.pile ? snapPile(type, gp.x, gp.z, this.rot) : d && d.ladder ? snapLadder(gp.x, gp.z, gp.deck) : d && !NO_SNAP.has(type) ? snapAny(type, gp.x, gp.z, this.rot, gp.deck) : null;
    return sn || { x: gp.x, z: gp.z, rot: this.rot };
  }
  isPlacing() { return G.mode && ['build', 'path', 'bridge', 'base'].includes(G.mode.type); }
  saplingMode() { return G.mode && G.mode.type === 'build' && G.mode.btype === 'sapling_plant'; }
  // посадка саженцев рамкой: сетка с шагом 4 блока внутри выделенной области
  async plantArea(x0, y0, x1, y1) {
    const ents = G.ents, W = G.world;
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    const cs = [[minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY], [(minX + maxX) / 2, (minY + maxY) / 2]].map(([x, y]) => this.ground(x, y)).filter(Boolean);
    if (cs.length < 2) return;
    let ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9;
    for (const c of cs) { ax = Math.min(ax, c.x); az = Math.min(az, c.z); bx = Math.max(bx, c.x); bz = Math.max(bz, c.z); }
    const have = (G.me.inventory.sapling || 0);
    const pts = [];
    const STEP = 4;
    for (let x = Math.ceil(ax / STEP) * STEP; x <= bx; x += STEP) for (let z = Math.ceil(az / STEP) * STEP; z <= bz; z += STEP) {
      if (pts.length >= Math.min(have, 200)) break;
      const p = ents.project(x, W.height(x, z), z);
      if (!p[2] || p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) continue;
      if (W.height(x, z) < 1.2) continue;
      pts.push([x + (Math.random() - 0.5) * 1.2, z + (Math.random() - 0.5) * 1.2]);
    }
    if (!have) { G.hud.toast('Нет саженцев — создайте их на верстаке', 'warn'); return; }
    if (!pts.length) { G.hud.toast('В рамке нет подходящих мест', 'warn'); return; }
    const r = await emit('build:saplings', { pts });
    if (r.ok) { audio.play('place'); G.hud.toast('Посажено саженцев: ' + r.n + (r.err ? ' (часть мест не подошла)' : ''), 'good'); if (!(G.me.inventory.sapling > r.n)) this.setMode(null); }
    else { G.hud.toast(r.err || 'Не удалось', 'warn'); audio.play('error'); }
  }
  // вражеские постройки-цели: не больше лимита целей атаки текущего уровня базы
  addEnemyB(id) {
    const key = 'b:' + id;
    if (G.enemySel.has(key)) return true;
    let n = 0; for (const r of G.enemySel.values()) if (r.t === 'b') n++;
    const max = (G.me && G.me.targetsMax) || 3;
    if (n >= max) { if (!this._limT || performance.now() - this._limT > 1500) { this._limT = performance.now(); G.hud.toast('Не больше ' + max + ' построек-целей на ' + ((myBase() || {}).level || 1) + ' уровне базы', 'warn'); } return false; }
    G.enemySel.set(key, { t: 'b', id });
    return true;
  }
  onUp(e) {
    if (e.pointerType === 'touch') return this.touchUp(e);
    const m = this.mouse;
    if (m.down < 0) return;
    const btn = m.down;
    m.down = -1;
    this.selbox.style.display = 'none';
    if (e.target !== this.canvas && !m.moved) return;
    if (btn === 0) {
      if (m.moved && this.saplingMode() && !G.scene.rig.keys.Space) this.plantArea(m.sx, m.sy, m.x, m.y);
      else if (m.moved && !this.isPlacing() && !G.scene.rig.keys.Space) this.boxSelect(m.sx, m.sy, m.x, m.y, e.shiftKey, e.altKey);
      else if (!m.moved) this.leftClick(e);
    } else if (btn === 2 && !m.moved) this.rightClick(e);
  }
  onWheel(e) {
    e.preventDefault();
    if (e.shiftKey && G.mode && G.mode.type === 'build') { this.rot += Math.sign(e.deltaY || e.deltaX) * Math.PI / 8; return; }
    const rig = G.scene.rig;
    const f = Math.pow(1.0015, e.deltaY);
    rig.gDist = Math.max(3.5, Math.min(1200, rig.gDist * f));
  }
  onKey(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
    G.scene.rig.keys[e.code] = down;
    if (!down) return;
    audio.init();
    if (e.code === 'Escape') {
      if (G.hud.modalKind) return G.hud.closeModal();
      if (G.mode && G.mode.type !== 'base') { this.setMode(null); return; }
      G.sel.clear(); G.enemySel.clear(); G.resSel.clear(); G.demSel.clear(); G.inspect = null; G.selBuilding = null; G.selCarriage = null; G.hud.markDirty();
    }
    if (e.code === 'KeyR' && G.mode && (G.mode.type === 'build' || G.mode.type === 'bridge')) this.rot += e.shiftKey ? Math.PI / 4 : Math.PI / 8;
    if (e.code === 'KeyH') { const b = myBase(); if (b) G.scene.rig.jump(b.x, b.z); }
    if (e.code === 'KeyG' && G.mode && G.mode.type === 'build') this.toggleSnap();
    if (e.code === 'KeyV' && G.mode && G.mode.type === 'build' && BUILDINGS[G.mode.btype] && BUILDINGS[G.mode.btype].deck && !BUILDINGS[G.mode.btype].legless) this.toggleHigh();
    if (e.code === 'Tab') { e.preventDefault(); G.hud.togglePanel(); }
    if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); G.sel.clear(); for (const u of G.units.values()) if (u.owner === G.uid) G.sel.add(u.id); G.selBuilding = null; G.selCarriage = null; G.hud.setTab('squad'); }
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'AltLeft' || e.code === 'AltRight') e.preventDefault(); // Alt+рамка/клик — снос, без меню браузера
  }

  // ------------------------------------------------ сенсорное управление
  // 1 палец: тап — выбор/действие, перетаскивание — сдвиг камеры (или рамка в режиме «Рамка»),
  //          долгое нажатие — приказ (как ПКМ). 2 пальца: щипок — масштаб, поворот — вращение,
  //          движение вверх/вниз — наклон камеры. При размещении постройки палец двигает призрак.
  fakeEv(x, y) {
    const tb = this.tb;
    return { clientX: x, clientY: y, shiftKey: tb.add, altKey: tb.dem, ctrlKey: false, metaKey: false, target: this.canvas, button: 0, preventDefault() {}, stopPropagation() {} };
  }
  twoState() {
    const p = [...this.touches.values()], a = p[0], b = p[1];
    return { d: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  touchDown(e) {
    audio.init();
    this.hud && this.hud.hideTip();
    if (e.cancelable) e.preventDefault();
    const T = this.touches;
    T.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.canvas.setPointerCapture && this.canvas.setPointerCapture(e.pointerId);
    clearTimeout(this.lpTimer);
    if (T.size === 1) {
      this.tg = { sx: e.clientX, sy: e.clientY, moved: false, multi: false, lp: false, two: null };
      this.lpTimer = setTimeout(() => this.longPress(), 480);
    } else if (this.tg) {
      this.tg.multi = true;
      this.tg.two = T.size === 2 ? this.twoState() : null;
      this.selbox.style.display = 'none';
    }
  }
  touchMove(e) {
    const T = this.touches, p = T.get(e.pointerId);
    if (!p || !this.tg) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    const g = this.tg, rig = G.scene.rig;
    if (T.size >= 2) {
      if (T.size !== 2) return;
      const s = this.twoState(), o = g.two || s;
      rig.gDist = Math.max(3.5, Math.min(700, rig.gDist * o.d / s.d));
      let da = s.a - o.a;
      if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
      rig.gYaw += da;
      rig.gPitch = Math.max(0.06, Math.min(1.45, rig.gPitch + (s.my - o.my) * 0.005));
      // сдвиг двумя пальцами по горизонтали — тоже панорама
      const k = (rig.gDist * 0.9 + 20) / window.innerHeight * 1.6, sn = Math.sin(rig.gYaw), cs = Math.cos(rig.gYaw), mdx = s.mx - o.mx;
      rig.goal.x -= mdx * cs * k; rig.goal.z -= -mdx * sn * k;
      g.two = s;
      return;
    }
    if (g.multi || g.lp) return;
    if (!g.moved && Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 12) { g.moved = true; clearTimeout(this.lpTimer); }
    if (!g.moved) return;
    if (this.isPlacing()) { this.mouse.x = e.clientX; this.mouse.y = e.clientY; return; }
    if (this.tb.box) {
      const b = this.selbox;
      b.style.display = 'block';
      b.style.left = Math.min(g.sx, e.clientX) + 'px'; b.style.top = Math.min(g.sy, e.clientY) + 'px';
      b.style.width = Math.abs(e.clientX - g.sx) + 'px'; b.style.height = Math.abs(e.clientY - g.sy) + 'px';
      return;
    }
    const k = (rig.gDist * 0.9 + 20) / window.innerHeight * 1.6;
    const sn = Math.sin(rig.gYaw), cs = Math.cos(rig.gYaw);
    rig.goal.x -= (dx * cs + dy * sn) * k;
    rig.goal.z -= (-dx * sn + dy * cs) * k;
  }
  touchUp(e, cancel) {
    const T = this.touches, p = T.get(e.pointerId);
    if (!p) return;
    T.delete(e.pointerId);
    clearTimeout(this.lpTimer);
    const g = this.tg;
    if (!g) return;
    if (T.size === 2) { g.two = this.twoState(); return; }
    if (T.size > 0) { g.two = null; return; }
    this.tg = null;
    this.selbox.style.display = 'none';
    if (cancel || g.multi || g.lp) return;
    if (!g.moved) {
      if (this.isPlacing()) { this.mouse.x = p.x; this.mouse.y = p.y; this.lastGhostCheck = 0; return; }   // тап двигает призрак, ставит — кнопка «Поставить»
      const ev = this.fakeEv(p.x, p.y);
      G.hoverRes = -1;
      if (this.tb.order) this.rightClick(ev); else this.leftClick(ev);
      if (this.tb.add || this.tb.dem) this.refreshTouchBar(true);
    } else if (this.tb.box && !this.isPlacing()) this.boxSelect(g.sx, g.sy, p.x, p.y, this.tb.add, this.tb.dem);
  }
  longPress() {
    const g = this.tg;
    if (!g || g.moved || g.multi || this.touches.size !== 1) return;
    g.lp = true;
    if (this.isPlacing()) return;
    if (navigator.vibrate) try { navigator.vibrate(18); } catch (err) { /* нет вибро */ }
    this.rightClick(this.fakeEv(g.sx, g.sy));
  }
  // панель жестов (видна только на сенсорных экранах)
  buildTouchBar() {
    const bar = document.createElement('div');
    bar.id = 'touchBar';
    const btn = (id, icon, label, cls = '') => `<button data-tb="${id}" class="${cls}" aria-label="${label}">${ICONS[icon] || ''}<span>${label}</span></button>`;
    bar.innerHTML = `<div class="tbN">${btn('box', 'multi', 'Рамка', 'tog')}${btn('add', 'plus', 'Добавить', 'tog')}${btn('order', 'target', 'Приказ', 'tog')}${btn('dem', 'demolish', 'Снос', 'tog')}${btn('home', 'home', 'База')}${btn('clear', 'close', 'Сброс')}</div>`
      + `<div class="tbP">${btn('place', 'check', 'Ставить', 'ok')}${btn('rot', 'process', 'Поворот')}${btn('cancel', 'close', 'Отмена', 'bad')}</div>`
      + `<div class="tbM">${btn('cancel', 'close', 'Готово', 'bad')}</div>`;
    document.body.appendChild(bar);
    this.touchBar = bar;
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tb]');
      if (!b) return;
      e.stopPropagation();
      audio.init(); audio.play('click');
      const k = b.dataset.tb, tb = this.tb;
      if (k in tb) {
        tb[k] = !tb[k];
        if (k === 'dem' && tb.dem) tb.order = false;
        if (k === 'order' && tb.order) tb.dem = false;
        const tips = { box: 'Рамка: проведите пальцем, чтобы выделить область', add: 'Добавление: тапы добавляют к выделению', order: 'Приказ: тап отдаёт приказ выбранным (как правая кнопка мыши)', dem: 'Снос: тап или рамка по своим постройкам' };
        if (tb[k]) this.hud && this.hud.toast(tips[k], 'info');
      } else if (k === 'home') { const bs = myBase(); if (bs) G.scene.rig.jump(bs.x, bs.z); }
      else if (k === 'clear') { tb.box = tb.add = tb.order = tb.dem = false; G.sel.clear(); G.enemySel.clear(); G.resSel.clear(); G.demSel.clear(); G.inspect = null; G.selBuilding = null; G.selCarriage = null; G.hud.markDirty(); }
      else if (k === 'place') { if (this.isPlacing()) this.leftClick(this.fakeEv(this.mouse.x, this.mouse.y)); }
      else if (k === 'rot') { this.rot += Math.PI / 8; this.lastGhostCheck = 0; }
      else if (k === 'cancel') { if (G.mode && G.mode.type === 'base') return; this.setMode(null); }
      this.refreshTouchBar(true);
    });
  }
  refreshTouchBar(force) {
    const bar = this.touchBar;
    if (!bar || !DEVICE.touch) return;
    const now = performance.now();
    if (!force && now - (this._tbT || 0) < 150) return;
    this._tbT = now;
    const m = G.mode, placing = this.isPlacing(), tb = this.tb;
    const modal = !!(G.hud && G.hud.modalKind);
    const state = (modal ? 'X' : '') + (placing ? 'P' : m ? 'M' : 'N') + (m && m.type === 'base' ? 'b' : '') + (tb.box ? 1 : 0) + (tb.add ? 1 : 0) + (tb.order ? 1 : 0) + (tb.dem ? 1 : 0) + (this.ghostValid ? 'v' : 'x');
    if (state === this._tbState) return;
    this._tbState = state;
    bar.dataset.st = placing ? 'place' : m ? 'mode' : 'normal';
    bar.classList.toggle('hidden', modal);
    bar.classList.toggle('isBase', !!(m && m.type === 'base'));
    for (const b of bar.querySelectorAll('.tog')) b.classList.toggle('on', !!tb[b.dataset.tb]);
    const pl = bar.querySelector('[data-tb="place"]');
    if (pl) pl.classList.toggle('dis', placing && this.ghostValid === false);
  }

  // ------------------------------------------------ выбор
  boxSelect(x0, y0, x1, y1, add, alt) {
    const ents = G.ents;
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    const inside = (x, y, z) => { const p = ents.project(x, y, z); return p[2] && p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY; };
    // Alt+рамка — свои постройки под снос (кроме базы и складов)
    if (alt) {
      if (!add) G.demSel.clear();
      for (const b of G.buildings.values()) {
        if (b.owner !== G.uid || b.type === 'base' || (BUILDINGS[b.type] && BUILDINGS[b.type].warehouse)) continue;
        const bx = b.type === 'path' ? (b.x1 + b.x2) / 2 : b.x, bz = b.type === 'path' ? (b.z1 + b.z2) / 2 : b.z;
        if (inside(bx, G.world.height(bx, bz) + 1, bz)) G.demSel.add(b.id);
      }
      if (G.demSel.size) { G.resSel.clear(); G.inspect = { kind: 'dem' }; audio.play('click'); }
      else G.hud.toast('В рамке нет ваших построек, которые можно снести', 'info');
      G.hud.markDirty();
      return;
    }
    const mine = [];
    for (const u of G.units.values()) if (u.owner === G.uid && !u.inC && inside(u.rx, u.ry + 1, u.rz)) mine.push(u.id);
    if (mine.length) {
      if (!add) G.sel.clear();
      for (const id of mine) G.sel.add(id);
      G.selBuilding = null; G.selCarriage = null;
      if (G.mode && G.mode.type === 'equip') { this.equipUnits(mine); return; }
      audio.play('click');
      G.hud.setTab('squad');
      return;
    }
    // во вражеских — неограниченный выбор целей
    if (!add) G.enemySel.clear();
    let n = 0;
    for (const u of G.units.values()) if (u.owner !== G.uid && !u.inC && inside(u.rx, u.ry + 1, u.rz)) { G.enemySel.set('u:' + u.id, { t: 'u', id: u.id }); n++; }
    for (const b of G.buildings.values()) if (b.owner !== G.uid && b.type !== 'path' && inside(b.x, (b.ey !== undefined ? b.ey : G.world.height(b.x, b.z)) + 1.5, b.z)) { if (this.addEnemyB(b.id)) n++; }
    for (const c of G.carriages.values()) if (c.owner !== G.uid && inside(c.rx, c.ry + 1, c.rz)) { G.enemySel.set('c:' + c.id, { t: 'c', id: c.id }); n++; }
    if (n) { audio.play('click'); G.hud.toast('Выбрано вражеских целей: ' + G.enemySel.size + '. ПКМ или «Атаковать» — в атаку', 'info'); }
    else {
      // ни юнитов, ни врагов — выделяем объекты для добычи/ломания (деревья, камни, жилы, кусты, шахты)
      const found = [];
      const W = G.world, cam = G.scene.camera.position;
      const maxD2 = 460 * 460;
      const cs = [[minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY]].map(([px, py]) => this.ground(px, py)).filter(Boolean);
      if (cs.length === 4) {
        let ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9;
        for (const c of cs) { if (c.x < ax) ax = c.x; if (c.z < az) az = c.z; if (c.x > bx) bx = c.x; if (c.z > bz) bz = c.z; }
        ax -= 24; az -= 24; bx += 24; bz += 24;
        const gc = ents.GC, gn = ents.GN;
        const i0 = Math.max(0, Math.floor(ax / gc)), i1 = Math.min(gn - 1, Math.floor(bx / gc));
        const j0 = Math.max(0, Math.floor(az / gc)), j1 = Math.min(gn - 1, Math.floor(bz / gc));
        for (let j = j0; j <= j1 && found.length < 400; j++) for (let i = i0; i <= i1 && found.length < 400; i++) {
          const cell = ents.grid[j * gn + i];
          for (let q = 0; q < cell.length && found.length < 400; q++) {
            const r = cell[q];
            if (!r || !ents.resAlive(r)) continue;
            if ((r.x - cam.x) ** 2 + (r.z - cam.z) ** 2 > maxD2) continue;
            const p = ents.resPos(r);
            if (inside(p[0], p[1], p[2])) found.push(r.id);
          }
        }
      } else {
        for (let i = 0; i < W.resources.length && found.length < 400; i++) {
          const r = W.resources[i];
          if (!r || !ents.resAlive(r)) continue;
          if ((r.x - cam.x) ** 2 + (r.z - cam.z) ** 2 > maxD2) continue;
          const p = ents.resPos(r);
          if (inside(p[0], p[1], p[2])) found.push(r.id);
        }
      }
      if (found.length) {
        if (!add) { G.resSel.clear(); G.lootSel.clear(); }
        for (const id of found) G.resSel.add(id);
        G.demSel.clear();
        G.inspect = G.resSel.size > 1 ? { kind: 'multi' } : { kind: 'res', id: found[0] };
        audio.play('click');
      } else {
        const loots = [];
        for (const l of G.loot.values()) if (inside(l.x, G.world.groundY(l.x, l.z) + 0.5, l.z)) loots.push(l.id);
        if (loots.length) {
          if (!add) { G.lootSel.clear(); G.resSel.clear(); }
          for (const id of loots) G.lootSel.add(id);
          G.demSel.clear();
          G.inspect = G.lootSel.size > 1 ? { kind: 'multiLoot' } : { kind: 'loot', id: loots[0] };
          audio.play('click');
        } else if (!add) { G.sel.clear(); G.resSel.clear(); G.lootSel.clear(); G.inspect = null; }
      }
    }
    G.hud.markDirty();
  }
  enemyRef(pick) {
    if (!pick) return null;
    if (pick.kind === 'unit' && pick.obj.owner !== G.uid) return { t: 'u', id: pick.obj.id };
    if (pick.kind === 'building' && pick.obj.owner !== G.uid && pick.obj.type !== 'path') return { t: 'b', id: pick.obj.id };
    if (pick.kind === 'carriage' && pick.obj.owner !== G.uid) return { t: 'c', id: pick.obj.id };
    return null;
  }
  async equipUnits(ids) {
    const m = G.mode;
    const take = ids.filter(id => { const u = G.units.get(id); return u && u.owner === G.uid; }).slice(0, m.left);
    if (!take.length) return;
    const r = await emit('cmd:equip', { units: take, item: m.item });
    if (r.ok) {
      m.left -= r.count || take.length;
      audio.play('place');
      G.hud.toast('Надето: ' + (r.count || take.length), 'good');
      if (m.left <= 0) this.setMode(null); else this.setMode(m);
    } else { G.hud.toast(r.err || 'Не удалось', 'warn'); audio.play('error'); }
  }
  async leftClick(e) {
    const m = G.mode;
    const sx = e.clientX, sy = e.clientY;
    // размещение
    if (m && m.type === 'base') {
      const gp = this.ground(sx, sy); if (!gp) return;
      const err = checkBase(gp.x, gp.z);
      if (err) { G.hud.toast(err, 'warn'); audio.play('error'); return; }
      const r = await emit('base:place', { x: gp.x, z: gp.z });
      if (r.ok) { audio.play('place'); this.setMode(null); G.scene.rig.jump(gp.x, gp.z); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      return;
    }
    if (m && m.type === 'bridge') {
      const gp = this.ground(sx, sy); if (!gp) return;
      if (!m.p1) { if (G.world.height(gp.x, gp.z) < 0.9) { G.hud.toast(m.lad ? 'Конец лестницы должен стоять на земле' : 'Начало моста должно стоять на берегу', 'warn'); audio.play('error'); return; } m.p1 = { x: gp.x, z: gp.z }; this.setMode(m); audio.play('click'); return; }
      const r = await emit('build:place', { type: m.lad ? 'mtn_ladder' : 'bridge', x: gp.x, z: gp.z, x1: m.p1.x, z1: m.p1.z, x2: gp.x, z2: gp.z });
      if (r.ok) { audio.play('place'); G.hud.toast(m.lad ? 'Горная лестница построена' : 'Мост построен', 'good'); this.setMode(null); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      return;
    }
    if (m && m.type === 'fish') {
      const gp = this.ground(sx, sy); if (!gp) return;
      const r = await emit('cmd:fish', { units: selArray(), x: gp.x, z: gp.z });
      if (r.ok) { audio.play('click'); G.ents.showMarker(gp.x, gp.z, false); G.hud.toast('Рыбачат: ' + r.n + '. Улов (валюта материала удочки): обычные удочки — раз в 15 с, золотая — 1 мин, изумрудная — 2 мин, алмазная — 3 мин', 'good'); this.setMode(null); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      return;
    }
    if (m && m.type === 'formHere') {
      const gp = this.ground(sx, sy); if (!gp) return;
      const r = await emit('squad:formGo', { name: m.name, here: true, x: gp.x, z: gp.z });
      if (r.ok) { audio.play('click'); G.ents.showMarker(gp.x, gp.z, false); G.hud.toast('Отряд «' + m.name + '» строится здесь (' + r.n + ')', 'good'); this.setMode(null); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      return;
    }
    if (m && m.type === 'path') {
      const gp = this.ground(sx, sy); if (!gp) return;
      if (!m.p1) { m.p1 = { x: gp.x, z: gp.z }; this.setMode(m); audio.play('click'); return; }
      const r = await emit('build:place', { type: 'path', x: gp.x, z: gp.z, x1: m.p1.x, z1: m.p1.z, x2: gp.x, z2: gp.z });
      if (r.ok) { audio.play('place'); m.p1 = { x: gp.x, z: gp.z }; this.setMode(m); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      return;
    }
    if (m && m.type === 'build') {
      const gp0 = this.ground(sx, sy); if (!gp0) return;
      const gp = isDigMine(m.btype) ? { x: gp0.x, z: gp0.z, rot: this.rot } : this.snapPos(m.btype, gp0);
      let payload = { type: m.btype, x: gp.x, z: gp.z, rot: gp.rot, high: !!G.deckHigh };
      if (!m.starter && !NO_BINV.has(m.btype) && !((G.me.binv && G.me.binv[m.btype]) > 0)) { G.hud.toast('Сначала купите «' + (BUILDINGS[m.btype] || CARRIAGES[m.btype]).name + '» во вкладке «Строительство» — постройки ставятся из инвентаря', 'warn'); audio.play('error'); return; }
      if (m.starter) {
        const r = await emit('wh:start', { x: gp.x, z: gp.z, rot: gp.rot });
        if (!r.ok) { G.hud.toast(r.err, 'warn'); audio.play('error'); return; }
        audio.play('place'); this.setMode(null);
        return;
      }
      const r = await emit('build:place', payload);
      if (!r.ok) { G.hud.toast(r.err, 'warn'); audio.play('error'); return; }
      audio.play('place');
      if (r.ore) G.hud.toast('Шахта: найдена жила — ' + ({ stone: 'камень', iron: 'железо', gold: 'золото', emerald: 'изумруды', diamond: 'алмазы', obsidian: 'обсидиан' }[r.ore] || r.ore), r.ore === 'diamond' || r.ore === 'emerald' || r.ore === 'obsidian' ? 'good' : 'info');
      const leftB = NO_BINV.has(m.btype) ? 1 : ((G.me.binv && G.me.binv[m.btype]) || 0) - 1;
      if (TIGHT.has(m.btype)) this.rot = gp.rot;   // следующая секция продолжает в том же направлении
      if (m.btype === 'sapling_plant') { if (!(G.me.inventory.sapling > 1)) this.setMode(null); return; }
      // выбранные юниты сразу идут строить
      const ids = selArray().filter(id => { const u = G.units.get(id); return isDigMine(m.btype) ? true : !u.hand; });
      if (ids.length && r.id) { const rr = await emit('cmd:build', { id: r.id, units: ids, queue: true }); if (!rr.ok && rr.err) G.hud.toast(rr.err, 'warn'); }
      else if (!selArray().length) G.hud.toast('Выберите юнитов со свободными руками и нажмите ПКМ по стройке', 'info');
      if (!e.shiftKey || leftB <= 0) this.setMode(null); else this.setMode(m);
      return;
    }
    const pick = G.ents.pickAt(sx, sy);
    if (m && m.type === 'equip') {
      if (pick && pick.kind === 'unit' && pick.obj.owner === G.uid) this.equipUnits([pick.obj.id]);
      return;
    }
    if (m && m.type === 'drop') {
      let target = null;
      if (pick && pick.kind === 'building' && pick.obj.owner === G.uid && BUILDINGS[pick.obj.type] && BUILDINGS[pick.obj.type].warehouse) target = { t: 'w', id: pick.obj.id };
      if (pick && pick.kind === 'carriage' && pick.obj.owner === G.uid) target = { t: 'c', id: pick.obj.id };
      if (!target) { G.hud.toast('Кликните по своему складу или повозке', 'warn'); return; }
      const r = await emit('cmd:drop', m.all ? { all: true, target } : { units: selArray(), target });
      if (r.ok) { G.hud.toast(target.t === 'w' ? 'Юниты сдают ресурсы на выбранный склад' : 'Юниты сдают ресурсы в повозку', 'good'); audio.play('place'); }
      this.setMode(null);
      return;
    }
    if (m && m.type === 'ballista') {
      const ref = this.enemyRef(pick);
      if (!ref || (ref.t !== 'u' && ref.t !== 'c')) { G.hud.toast('Баллиста стреляет по юнитам, таранам и баллистам — кликните по врагу', 'warn'); audio.play('error'); return; }
      const r = await emit('cmd:ballista', { id: m.id, t: ref.t, tid: ref.id });
      if (r.ok) { audio.play('click'); G.hud.toast(r.far ? 'Цель задана — она пока дальше ' + r.range + ' блоков: подвезите баллисту ближе' : 'Баллиста целится!', r.far ? 'warn' : 'good'); }
      else { G.hud.toast(r.err, 'warn'); audio.play('error'); }
      this.setMode(null);
      return;
    }
    if (m && m.type === 'attack') {
      const ref = this.enemyRef(pick);
      if (!ref) { G.hud.toast('Атаковать можно только врагов', 'warn'); audio.play('error'); return; }
      G.enemySel.set(ref.t + ':' + ref.id, ref);
      await this.orderAttack();
      this.setMode(null);
      return;
    }
    if (m && m.type === 'gather') {
      if (!pick || pick.kind !== 'res') { G.hud.toast('Кликните по ресурсу', 'warn'); return; }
      await this.orderGather(pick.obj, e.shiftKey);
      this.setMode(null);
      return;
    }
    // обычный выбор
    if (!pick) {
      if (!e.shiftKey) { G.sel.clear(); G.selBuilding = null; G.selCarriage = null; G.resSel.clear(); G.demSel.clear(); G.inspect = null; }
      G.hud.markDirty();
      return;
    }
    const o = pick.obj;
    if (pick.kind !== 'res') G.resSel.clear();
    // Alt+клик по своей постройке — добавить/убрать из выделения под снос
    if (e.altKey && pick.kind === 'building' && o.owner === G.uid && o.type !== 'base' && !(BUILDINGS[o.type] && BUILDINGS[o.type].warehouse)) {
      if (G.demSel.has(o.id)) G.demSel.delete(o.id); else G.demSel.add(o.id);
      G.inspect = G.demSel.size ? { kind: 'dem' } : null;
      audio.play('click'); G.hud.markDirty();
      return;
    }
    G.demSel.clear();
    G.inspect = null;
    if (pick.kind === 'unit') {
      if (o.owner === G.uid) {
        if (e.shiftKey) { if (G.sel.has(o.id)) G.sel.delete(o.id); else G.sel.add(o.id); }
        else { G.sel.clear(); G.sel.add(o.id); }
        G.selBuilding = null; G.selCarriage = null;
        G.hud.setTab('squad');
      } else {
        const key = 'u:' + o.id;
        if (!e.shiftKey && !e.ctrlKey) G.enemySel.clear();
        if (G.enemySel.has(key) && (e.shiftKey || e.ctrlKey)) G.enemySel.delete(key); else G.enemySel.set(key, { t: 'u', id: o.id });
        G.inspect = { kind: 'unit', id: o.id };
      }
      audio.play('click');
    } else if (pick.kind === 'building') {
      if (o.owner === G.uid) {
        G.selBuilding = o.id; G.selCarriage = null;
        G.hud.setTab(o.type === 'base' ? 'base' : 'squad');
      } else {
        G.selBuilding = o.id; G.selCarriage = null;
        if (o.type !== 'path') {
          const key = 'b:' + o.id;
          if (!e.shiftKey && !e.ctrlKey) G.enemySel.clear();
          if (G.enemySel.has(key) && (e.shiftKey || e.ctrlKey)) G.enemySel.delete(key); else this.addEnemyB(o.id);
        }
        G.hud.setTab('squad');
      }
      audio.play('click');
    } else if (pick.kind === 'carriage') {
      G.selCarriage = o.id; G.selBuilding = null;
      if (o.owner !== G.uid) { const key = 'c:' + o.id; if (!e.shiftKey && !e.ctrlKey) G.enemySel.clear(); G.enemySel.set(key, { t: 'c', id: o.id }); }
      G.hud.setTab('squad');
      audio.play('click');
    } else if (pick.kind === 'res') {
      const r = o;
      const max = G.me ? G.me.targetsMax : 3;
      if (e.shiftKey) {
        if (G.resSel.has(r.id)) G.resSel.delete(r.id);
        else if (G.resSel.size < 400) G.resSel.add(r.id);
      } else { G.resSel.clear(); G.resSel.add(r.id); }
      G.inspect = G.resSel.size > 1 ? { kind: 'multi' } : G.resSel.size ? { kind: 'res', id: [...G.resSel][0] } : null;
      G.hud.markDirty();
      audio.play('click');
    } else if (pick.kind === 'loot') {
      if (e.shiftKey) { if (G.lootSel.has(o.id)) G.lootSel.delete(o.id); else G.lootSel.add(o.id); }
      else { G.lootSel.clear(); G.lootSel.add(o.id); G.resSel.clear(); }
      G.inspect = G.lootSel.size > 1 ? { kind: 'multiLoot' } : G.lootSel.size ? { kind: 'loot', id: [...G.lootSel][0] } : null;
      audio.play('click');
    }
    G.hud.markDirty();
  }
  async orderAttack() {
    const ids = selArray();
    if (!ids.length) { G.hud.toast('Сначала выберите своих юнитов', 'warn'); return; }
    const r = await emit('cmd:attack', { units: ids, targets: [...G.enemySel.values()] });
    if (!r.ok) { G.hud.toast(r.err || 'Не удалось', 'warn'); audio.play('error'); }
    else audio.play('clang');
  }
  async orderGather(r, keepSel) {
    const ids = selArray();
    if (!ids.length) { G.hud.toast('Сначала выберите своих юнитов', 'warn'); return; }
    const max = G.me.targetsMax;
    let targets, queue = [];
    const multi = G.resSel.has(r.id) && G.resSel.size > 1;
    if (multi) {
      // всё выделенное: ближайшие к отряду — сразу (до лимита целей), остальные — в очередь
      let cx = 0, cz = 0;
      for (const id of ids) { const u = G.units.get(id); cx += u.rx; cz += u.rz; }
      cx /= ids.length; cz /= ids.length;
      const all = [...G.resSel].map(id => G.world.resources[id]).filter(o => G.ents.resAlive(o));
      all.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
      targets = all.slice(0, max).map(o => o.id);
      queue = all.slice(max).map(o => o.id);
      if (!targets.length) { G.hud.toast('Выделенные объекты уже истощены', 'warn'); return; }
    } else {
      // цель + ближайшие однотипные ресурсы, чтобы бригада распределилась (до лимита целей)
      const res = r.k === K.MINE ? null : NODE[r.k].res;
      targets = [r.id];
      if (res && ids.length > 1) {
        const near = G.ents.resNear(r.x, r.z, 14, tmpArr).filter(o => o.id !== r.id && G.ents.resAlive(o) && o.k !== K.MINE && NODE[o.k].res === res).sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z));
        const want = Math.min(max, Math.ceil(ids.length / 2));
        for (const o of near) { if (targets.length >= want) break; targets.push(o.id); }
      }
    }
    targets = targets.slice(0, max);
    const rr = await emit('cmd:gather', { units: ids, targets, queue });
    if (!rr.ok) { G.hud.toast(rr.err || 'Не удалось', 'warn'); audio.play('error'); return; }
    if (multi) { G.hud.toast('Юниты ломают выделенное: ' + (targets.length + queue.length) + ' объектов' + (queue.length ? ' (одновременно до ' + max + ', остальные по очереди)' : ''), 'good'); G.inspect = null; }
    if (!keepSel) G.resSel.clear();
    for (const id of targets) G.resSel.add(id);
    setTimeout(() => { for (const id of targets) G.resSel.delete(id); G.hud.markDirty(); }, 1500);
    G.ents.showMarker(r.x, r.z, false);
    audio.play(r.k <= K.ANCIENT ? 'chop' : r.k === K.BUSH ? 'gather' : 'pick');
  }
  // «Ломать выделенное» из карточки
  async orderBreakSel() {
    let first = null;
    for (const id of G.resSel) { const o = G.world.resources[id]; if (G.ents.resAlive(o)) { first = o; break; } }
    if (!first) { G.hud.toast('Нет выделенных объектов', 'warn'); return; }
    await this.orderGather(first, false);
  }
  async demolishSel() {
    let ok = 0, err = '';
    for (const id of [...G.demSel]) { const r = await emit('build:demolish', { id }); if (r.ok) ok++; else err = r.err || err; }
    if (ok) { G.hud.toast('Снос начат: ' + ok, 'good'); audio.play('build'); }
    if (err && !ok) G.hud.toast(err, 'warn');
    G.demSel.clear(); G.inspect = null; G.hud.markDirty();
  }
  async rightClick(e) {
    const m = G.mode;
    if (m && m.type !== 'base') { this.setMode(null); return; }
    if (m && m.type === 'base') return;
    const sx = e.clientX, sy = e.clientY;
    const pick = G.ents.pickAt(sx, sy);
    const ids = selArray();
    // своя выбранная повозка с возницей — ехать
    if (G.selCarriage && !ids.length) {
      const c = G.carriages.get(G.selCarriage);
      if (c && c.owner === G.uid) {
        // таран: ПКМ по вражеской постройке — разбег и удар
        if (CARRIAGES[c.type] && CARRIAGES[c.type].ram && pick && pick.kind === 'building' && pick.obj.owner !== G.uid) {
          const r = await emit('cmd:ramAttack', { id: c.id, target: pick.obj.id });
          if (r.ok) { G.enemySel.clear(); G.enemySel.set('b:' + pick.obj.id, { t: 'b', id: pick.obj.id }); audio.play('click'); G.hud.markDirty(); } else { G.hud.toast(r.err || 'Не удалось', 'warn'); audio.play('error'); }
          return;
        }
        const gp = this.ground(sx, sy); if (!gp) return;
        const r = await emit('cmd:carriageMove', { id: c.id, x: gp.x, z: gp.z });
        if (r.ok) { G.ents.showMarker(gp.x, gp.z, false); audio.play('click'); } else { G.hud.toast(r.err || 'Не удалось', 'warn'); audio.play('error'); }
        return;
      }
    }
    if (!ids.length) return;
    const ref = this.enemyRef(pick);
    if (ref) {
      if (!G.enemySel.has(ref.t + ':' + ref.id)) { if (!e.shiftKey) G.enemySel.clear(); G.enemySel.set(ref.t + ':' + ref.id, ref); }
      const o = pick.obj;
      G.ents.showMarker(o.rx !== undefined ? o.rx : o.x, o.rz !== undefined ? o.rz : o.z, true);
      await this.orderAttack();
      G.hud.markDirty();
      return;
    }
    if (pick) {
      const o = pick.obj;
      if (pick.kind === 'res') { if (o.k === K.SAPLING) { G.hud.toast('Саженец ещё растёт', 'info'); return; } await this.orderGather(o, false); return; }
      if (pick.kind === 'loot') {
        const useSel = G.lootSel.has(o.id) && G.lootSel.size > 1;
        const pay = useSel ? { ids: [...G.lootSel], units: ids } : { id: o.id, units: ids };
        const r = await emit('cmd:pickup', pay);
        if (r.ok) { G.ents.showMarker(o.x, o.z, false); audio.play('click'); if (useSel) G.hud.toast('Юниты собирают мешочки: ' + G.lootSel.size, 'good'); }
        else G.hud.toast(r.err, 'warn');
        return;
      }
      if (pick.kind === 'carriage' && o.owner === G.uid) { const r = await emit('cmd:board', { id: o.id, units: ids }); if (r.ok) { audio.play('click'); G.ents.showMarker(o.rx, o.rz, false); } else G.hud.toast(r.err, 'warn'); return; }
      if (pick.kind === 'building' && o.owner === G.uid) {
        const def = BUILDINGS[o.type];
        if (!o.built || (o.type === 'base' && o.upg)) { const r = await emit('cmd:build', { id: o.id, units: ids, queue: !!e.shiftKey }); if (r.ok) { audio.play('build'); G.ents.showMarker(o.x, o.z, false); } else G.hud.toast(r.err, 'warn'); return; }
        if (def && def.warehouse) { const r = await emit('cmd:drop', { units: ids, target: { t: 'w', id: o.id } }); if (r.ok) G.hud.toast('Юниты будут сдавать ресурсы на этот склад', 'good'); audio.play('click'); return; }
        if (o.type === 'cannon' || o.type === 'catapult') { const r = await emit('cmd:crew', { id: o.id, units: ids }); if (!r.ok) G.hud.toast(r.err, 'warn'); else audio.play('click'); return; }
        if (def && (def.climb || def.climbLadder)) { const cp = def.deck ? this.ground(sx, sy) : null; const pt = cp && cp.deck ? { x: cp.x, z: cp.z } : {}; if (cp && cp.deck) G.ents.showMarker(cp.x, cp.z, false, cp.deckY); const r = await emit('cmd:climb', { id: o.id, units: ids, ...pt }); if (!r.ok) G.hud.toast(r.err, 'warn'); else audio.play('click'); return; }
        if (def && def.ladder) {
          // ПКМ по лестнице — подняться на платформу, к которой она ведёт
          const [ix, iz] = ladderInward(o.rot), tx = o.x + ix * 1.5, tz = o.z + iz * 1.5;
          const pl = [...G.buildings.values()].find(b => BUILDINGS[b.type] && BUILDINGS[b.type].deck && distToB(b, tx, tz) < 0.05);
          if (pl) { const r = await emit('cmd:climb', { id: pl.id, units: ids }); if (!r.ok) G.hud.toast(r.err, 'warn'); else audio.play('click'); return; }
        }
      }
    }
    const gp = this.ground(sx, sy);
    if (!gp) return;
    G.ents.showMarker(gp.x, gp.z, false, gp.deck ? gp.deckY : undefined);
    audio.play('click');
    // мгновенный отклик: юниты сразу разворачиваются к точке
    for (const id of ids) { const u = G.units.get(id); if (u && !u.inC) u.rot = Math.atan2(gp.x - u.rx, gp.z - u.rz); }
    const r = await emit('cmd:move', { units: ids, x: gp.x, z: gp.z, deck: !!gp.deck });
    if (!r.ok && r.err) G.hud.toast(r.err, 'warn');
  }
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
