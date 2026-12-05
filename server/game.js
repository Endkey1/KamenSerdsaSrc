// =====================================================================
//  Авторитативная серверная симуляция игры
// =====================================================================
import {
  RES, MARKET_RES, GATHER_TIME, HAND_WOOD_RATE, HAND_FOOD_RATE, COOP_BONUS, COOP_MAX, BASE_BAG, PROCESS_RATE,
  WORLD_SIZE, BASE_MIN_DIST, BUILD_RADIUS, WAREHOUSE_RADIUS, ORE_RESPAWN_MIN, ORE_RESPAWN_MAX,
  K, NODE, BUSH_REGROW, SAPLING_GROW, MINE_REGEN, MINE_MIN_FILL, MINE_AMOUNT, isDigMine, digMineAmount,
  BASE_MAX_LEVEL, baseHP, basePop, baseTargets, baseUpgradeCost, BASE_RADIUS,
  UNIT_CLASS, UNIT_RADIUS, HAND_DAMAGE, ATTACK_INTERVAL, MELEE_REACH, GUARD_RADIUS,
  ITEMS, BUILDINGS, CARRIAGES, UNIT_SPEED, CANNON, WOLF, ACHIEVEMENTS, FACTION_COLORS, ST, WIPE_END,
  rotLocalToWorld, rotWorldToLocal, sanitizeName, SMELT, FUEL, HEAL_PER_FOOD, BANDAGE_CD, whRadius, nodeRes,
  PICK_NEED, PICK_NEED_NAME, CRAFT_RES, baseUpgradeTime, MINE_REGEN_ORE, MINE_ORE_NAME, DIAMOND_NODES, OBSIDIAN_NODES, OBSIDIAN_MINES, POS_SCALE,
  buildRadius, rollDigOre, FISH_EVERY, fishEvery,
  DAY, dayInfo, rankOf, RANK_DMG, RANK_HP, RANK_NAMES, REST, OUTPOST, SLAB_CHAIN, PEACE,
  TROPHY_OF, TROPHY_MAX, RAM, RAM_SEATS, isRam, ramSpeed, SHARD, shardBonus, MONUMENT, monumentBonus, SHIELD, boxSamples, boxOf,
  BOSSES, BOSS_SPAWN, BOSS_ORDER, BOSS_SCALE, isBoss, FINAL, WIN_TROPHY, RESPAWN, SLIPPERS_MAX, isBallista, FINAL_PLACES, CATAPULT, PILE_TOP,
  TERR, territoryErr
} from '../public/shared/data.js';
import { PathService } from './pathservice.js';
import { Deck, NOT_ON_DECK, ladderInward, makePlayerBridge, LINEAR, WALL_TYPES } from '../public/shared/deck.js';
import { World, MINE_LEN, MINE_HALF_W, MINE_MOUND_R, mulberry32, WORLD_GEN } from '../public/shared/terrain.js';
import { mineBlocks, inMound, MOUND_EXTENT } from '../public/shared/mine.js';
import { NavGrid, CELL } from './pathfinding.js';
const WALLISH = new Set(['wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian']);
// встают вплотную друг к другу (стены, ворота, шипы)
const TIGHT = new Set(['wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian', 'spikes']);
const MARKET_SET = new Set(MARKET_RES);
const DAY_MS = 86400000;
const SQUAD_MAX = 20;
const WORK_TASKS = new Set(['gather', 'fish', 'build', 'deliver', 'pickup']);

const TICK = 0.1;
const UREC = 17;   // байт на юнита в бинарном пакете состояния 's'
const WILD = '@wild';
const HEX = (s) => parseInt(String(s).replace('#', ''), 16);

let HQ = 0;   // общий счётчик запросов к хэшам: дедупликация результатов за O(1)
class Hash {
  // volatile: хэш перестраивается каждый тик (юниты) — массивы ячеек переиспользуются, ключи не запоминаются
  constructor(cell, volatile = false) { this.cell = cell; this.map = new Map(); this.volatile = volatile; }
  key(i, j) { return i * 65536 + j; }
  insert(o) {
    const c = this.cell, r = o._hr || 0;
    const i0 = Math.floor((o.x - r) / c), i1 = Math.floor((o.x + r) / c), j0 = Math.floor((o.z - r) / c), j1 = Math.floor((o.z + r) / c);
    if (!this.volatile) o._hk = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      let a = this.map.get(k); if (!a) { a = []; this.map.set(k, a); }
      a.push(o); if (!this.volatile) o._hk.push(k);
    }
  }
  remove(o) {
    if (!o._hk) return;
    for (const k of o._hk) { const a = this.map.get(k); if (!a) continue; const i = a.indexOf(o); if (i >= 0) a.splice(i, 1); }
    o._hk = null;
  }
  query(x, z, r, out) {
    const c = this.cell;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    out.length = 0;
    const q = ++HQ;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.map.get(this.key(i, j));
      if (a) for (let n = 0; n < a.length; n++) { const o = a[n]; if (o._hq !== q) { o._hq = q; out.push(o); } }
    }
    return out;
  }
  clear() {
    if (!this.volatile) { this.map.clear(); return; }
    if (this.map.size > 40000) { this.map.clear(); return; }
    for (const a of this.map.values()) a.length = 0;
  }
}

function emptyRes() { const o = {}; for (const k of RES) o[k] = 0; return o; }
function sumObj(o) { let s = 0; for (const k in o) s += o[k] || 0; return s; }
function dist(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); }
function clampInt(v, a, b) { v = Math.floor(Number(v) || 0); return v < a ? a : v > b ? b : v; }
function lerpAng(a, b, t) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
function costMul(cost, m) { const o = {}; for (const k in cost) o[k] = cost[k] * m; return o; }

export class Game {
  constructor(io, store, saved) {
    this.io = io;
    this.store = store;
    const seed = saved && saved.seed ? saved.seed : (Math.random() * 4294967295) >>> 0;
    // генерация мира: у сохранённого — своя (старые миры без поля gen — 1, как раньше), у нового — текущая.
    // WORLD_GEN=2 в окружении — принудительно перевести старый мир на новые реки (с миграцией построек)
    const envGen = Number(process.env.WORLD_GEN) || 0;
    const gen = envGen || (saved && saved.nextId ? (saved.gen || 1) : WORLD_GEN);
    this.world = new World(seed, gen);
    this.nav = new NavGrid(this.world);
    this.paths = new PathService(this.nav);
    this.deck = new Deck(WORLD_SIZE);   // второй ярус: платформы
    this.players = new Map();
    this.units = new Map();
    this.buildings = new Map();
    this.carriages = new Map();
    this.loot = new Map();
    this.offers = new Map();
    this.groups = new Map();
    this.sockets = new Map();   // uid -> socket
    this.nextId = 1;
    this.time = 0;
    this.rand = mulberry32(seed ^ 0x51ed27);
    this.obs = new Hash(8);      // ресурсы и постройки (статика)
    this.uhash = new Hash(6, true);    // юниты (перестраивается каждый тик)
    this.fxQ = [];                      // эффекты за тик: рассылаются пачкой и только тем, кто рядом
    this.tmp = []; this.tmp2 = []; this.tmp3 = [];
    this.pathQueue = [];
    this.dirtyRes = new Map();
    this.dirtyWh = new Set();
    this.worldDirty = false;
    this.workers = new Map();
    this.nextOreAt = saved && saved.nextOreAt ? saved.nextOreAt : this.randOreDelay();
    this.nextWolfAt = 20;
    this.mineRegenAcc = 0;
    // статические препятствия мира
    for (const r of this.world.resources) this.registerResource(r, false);
    for (const m of this.world.mines) this.nav.addMine(m, 1);
    this.peaceLoad(null);
    this.allyGroups = new Map();
    this.allyInvites = new Map();
    this.nextGroupId = 1;
    this.chatGlobal = [];
    this.chatAllies = [];
    this.chatSeq = 1;
    if (saved) this.loadWorldState(saved);
  }

  // Дополнительные шахты (миграция мира, выполняется один раз): новые входы в скалах
  // и каменистых холмах — без изменения генерации рельефа, как выкопанные игроками шахты.
  ensureExtraMines() {
    if (this.genReset) { this.genReset = false; this.migrateWorldGen(); }
    let added = 0;
    if ((this.extraMines || 0) < 1) added = this.addExtraMines();
    // v2: приподнятые входы шахт опускаются к рельефу (пол туннеля — по самой высокой точке под туннелем)
    if ((this.extraMines || 0) < 2) { this.lowerMineEntrances(); this.extraMines = 2; this.worldDirty = true; }
    // v3: алмазная шахта (одна на карту) и алмазные жилы
    if ((this.extraMines || 0) < 3) { this.addDiamonds(); this.extraMines = 3; this.worldDirty = true; }
    this.clearMineApproaches();
    this.clearMountainOres();
    this.migratePlayers();
    this.pruneAllyGroups();
    return added;
  }

  // ------------------------------------------------------------ аванпосты
  outpostsOf(p) { const out = []; for (const b of this.buildings.values()) if (b.owner === p.uid && BUILDINGS[b.type] && BUILDINGS[b.type].outpost) out.push(b); return out; }
  // зоны строительства: база (полный радиус) + построенные аванпосты (половина радиуса базы)
  buildZones(p) {
    const base = this.base(p); if (!base) return [];
    const r = buildRadius(base.level), rw = whRadius(base.level);
    const out = [{ x: base.x, z: base.z, r, rw }];
    for (const b of this.outpostsOf(p)) if (b.built) out.push({ x: b.x, z: b.z, r: Math.round(r / 2), rw: Math.round(rw / 2), id: b.id });
    return out;
  }
  // ---- территории (задачник шаг 7): влияние от построек и ядра ----
  alliesOf(uid) {
    const g = this.groupOf(uid);
    return new Set(g && g.members.length ? g.members : [uid]);
  }
  territoryZones(p) {
    const allies = this.alliesOf(p.uid);
    const mine = [], foes = [];
    for (const b of this.buildings.values()) {
      if (!b.built) continue;   // недострои влияния не дают
      const isBase = b.type === 'base';
      const def = BUILDINGS[b.type];
      if (!isBase && !def) continue;
      const own = b.owner === p.uid || allies.has(b.owner);   // п.5: союзники делят территорию
      const s = this.shapeOf(b);
      const edge = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 : (s.r || 1);
      let r;
      if (isBase) r = TERR.R_BUILD_CORE + (buildRadius(b.level || 1) - buildRadius(1));   // ядро влиятельнее; рост с уровнем — как buildRadius
      else if (def && def.outpost) { const op = this.players.get(b.owner); r = Math.round(buildRadius(op ? this.level(op) : 1) / 2); }
      else r = TERR.R_BUILD;
      if (own) mine.push({ x: b.x, z: b.z, r });
      else foes.push({ x: b.x, z: b.z, r: edge, coreR: isBase ? TERR.R_CORE : 0, owner: b.owner });
    }
    // п.3: R_core ядра не больше 0.45 дистанции до ближайшего чужого ему ядра
    for (const f of foes) {
      if (f.coreR <= 0) continue;
      let m = 1e9;
      for (const b2 of this.buildings.values()) {
        if (b2.type !== 'base' || !b2.built || b2.owner === f.owner || this.alliesOf(b2.owner).has(f.owner)) continue;
        m = Math.min(m, dist(b2.x, b2.z, f.x, f.z));
      }
      if (m < 1e9) f.coreR = Math.min(f.coreR, TERR.CORE_CAP * m);
    }
    return { mine, foes };
  }
  canPlaceTerritory(p, samples) {
    const z = this.territoryZones(p);
    return territoryErr(samples, z.mine, z.foes);
  }
  terrInfo(p) { return this.territoryZones(p); }
  outpostSpotErr(p, x, z) {
    if (this.outpostsOf(p).length >= OUTPOST.max) return 'Не больше ' + OUTPOST.max + ' аванпостов';
    for (const b of this.buildings.values()) {
      if (b.owner === p.uid) continue;
      if ((b.type === 'base' || (BUILDINGS[b.type] && BUILDINGS[b.type].outpost)) && dist(b.x, b.z, x, z) < OUTPOST.minDist) return 'Слишком близко к чужой базе или аванпосту (нужно не меньше ' + OUTPOST.minDist + ' блоков)';
    }
    return null;
  }
  cmdOutpostUpgrade(p, d) {
    const b = this.buildings.get(Number(d.id));
    if (!b || b.owner !== p.uid || !BUILDINGS[b.type] || !BUILDINGS[b.type].outpost) return { ok: false, err: 'Это не ваш аванпост' };
    if (!b.built) return { ok: false, err: 'Сначала достройте аванпост' };
    const lv = b.level || 1;
    if (lv >= OUTPOST.hp.length) return { ok: false, err: 'Аванпост уже максимального уровня' };
    const cost = OUTPOST.up[lv];
    if (!this.spend(p, cost)) return { ok: false, err: 'Не хватает: ' + Object.keys(cost).map(k => cost[k] + ' ' + k).join(', ') };
    const add = OUTPOST.hp[lv] - OUTPOST.hp[lv - 1];
    b.level = lv + 1; b.maxHp = OUTPOST.hp[lv]; b.hp = Math.min(b.maxHp, b.hp + add);
    this.updateBuilding(b);
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true };
  }

  // ------------------------------------------------------------ флаг выкопанной шахты
  addMineFlag(owner, m) {
    const W = this.world;
    const lx = -m.dz, lz = m.dx;
    let spot = null;
    for (const side of [1, -1]) for (const back of [1.5, 3, 0]) {
      const x = m.x + lx * side * (MINE_HALF_W + 1.6) - m.dx * back, z = m.z + lz * side * (MINE_HALF_W + 1.6) - m.dz * back;
      if (W.height(x, z) < 0.4 || mineBlocks(m, x, z, 0.3)) continue;
      spot = [x, z]; break;
    }
    if (!spot) spot = [m.x - m.dx * 3, m.z - m.dz * 3];
    const b = this.makeBuilding(owner, 'mine_flag', spot[0], spot[1], Math.atan2(m.dx, m.dz));
    b.built = true; b.progress = 1; b.hp = b.maxHp;
    b.mine = { x: m.x, z: m.z };
    m.dug = true;
    const mr = m.rid !== undefined ? W.resources[m.rid] : W.resources.find(q => q && q.k === K.MINE && Math.abs(q.x - (m.x + m.dx * MINE_LEN * 0.5)) < 1 && Math.abs(q.z - (m.z + m.dz * MINE_LEN * 0.5)) < 1);
    if (mr) { mr.owner = owner; mr.dug = true; mr.mineTier = mr.mineTier || 1; }
    this.addBuilding(b);
    const p = this.players.get(owner); if (p) p.dirtySave = true;
    return b;
  }
  // отличительный признак выкопанной игроком шахты (включая старые миры до флагов и тегов):
  // природные доп. шахты всегда имеют полный MINE_AMOUNT[ore], а старые кастомные — 60% (1800/1200/720/540/240)
  isDugCustomMine(r) {
    if (!r || r.k !== K.MINE || r.gone || !this.world || r.id < this.world.genCount) return false;
    if (r.dug) return true;
    const nat = (r.ore && MINE_AMOUNT[r.ore]) || MINE_AMOUNT.stone;
    return r.max > 0 && r.max < nat;
  }
  inferDugMineOwner(r) {
    if (r.owner && this.players.has(r.owner) && this.base(this.players.get(r.owner))) return r.owner;
    // Сначала ищем ближайшую не-флаг постройку рядом с холмом шахты (стены, башни, склады базы)
    let best = null, bd = 48;
    for (const o of this.buildings.values()) {
      if (o.type === 'mine_flag' || !o.owner) continue;
      const pl = this.players.get(o.owner);
      if (!pl || !this.base(pl)) continue;
      const d = dist(o.x, o.z, r.x, r.z);
      if (d < bd) { bd = d; best = o.owner; }
    }
    if (best) return best;
    // Резерв: ближайшая база игрока в радиусе 220 блоков
    bd = 220;
    for (const o of this.buildings.values()) {
      if (o.type !== 'base' && o.type !== 'outpost') continue;
      const pl = this.players.get(o.owner);
      if (!pl || !this.base(pl)) continue;
      const d = dist(o.x, o.z, r.x, r.z);
      if (d < bd) { bd = d; best = o.owner; }
    }
    return best;
  }
  // флаг снесён/разрушен — шахта исчезает вместе с холмом
  removeDugMine(b, reason) {
    const W = this.world, mm = b.mine;
    if (!mm) return;
    const mi = W.mines.findIndex(m => m.custom && !m.gone && Math.abs(m.x - mm.x) < 0.01 && Math.abs(m.z - mm.z) < 0.01);
    if (mi < 0) return;
    const m = W.mines[mi];
    let r = m.rid !== undefined ? W.resources[m.rid] : null;
    if (!r || r.k !== K.MINE || r.mine !== mi) r = W.resources.find(q => q && q.k === K.MINE && q.mine === mi) || null;
    m.gone = true;
    this.nav.addMine(m, -1);
    if (r) {
      this.unregisterResource(r);
      r.amt = 0; r.gone = true;
      this.emitAll('res:gone', { id: r.id, mx: m.x, mz: m.z });
    }
    this.worldDirty = true;
    const p = this.players.get(b.owner);
    if (p) { p.dirtySave = true; const ownFill = reason === 'demolish' || reason === 'demolished'; this.notify(p.uid, ownFill ? 'Шахта засыпана' : 'Вашу шахту разрушили — флаг шахты уничтожен', ownFill ? 'info' : 'bad'); }
  }

  // ------------------------------------------------------------ мирные договоры
  pkey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  atPeace(a, b) {
    if (!this.peace || this.peace.size === 0 || !a || !b || a === b) return false;
    return this.peace.has(a < b ? a + '|' + b : b + '|' + a);
  }
  peaceLoad(d) {
    this.peace = new Map(); this.peaceCount = new Map(); this.peaceInv = new Map();
    if (!d) return;
    for (const t of d.t || []) if (t && t.a && t.b) this.peace.set(this.pkey(t.a, t.b), t);
    for (const k in d.n || {}) this.peaceCount.set(k, d.n[k]);
  }
  peaceSave() {
    const n = {}; for (const [k, v] of this.peaceCount || []) n[k] = v;
    return { t: [...(this.peace || new Map()).values()], n };
  }
  peaceInfo(p) {
    if (!this.peace) return null;
    const list = [], inc = [], out = [];
    for (const t of this.peace.values()) {
      if (t.a !== p.uid && t.b !== p.uid) continue;
      const other = t.a === p.uid ? t.b : t.a;
      list.push({ uid: other, since: t.since, breakIn: Math.max(0, Math.ceil(PEACE.minBreak - (this.time - t.since))), ending: t.breakAt ? Math.max(0, Math.ceil(t.breakAt - this.time)) : 0, by: t.breakBy || null });
    }
    for (const [k, exp] of this.peaceInv) {
      const [from, to] = k.split('>');
      if (to === p.uid) inc.push({ uid: from, left: Math.max(0, Math.ceil(exp - this.time)) });
      else if (from === p.uid) out.push({ uid: to, left: Math.max(0, Math.ceil(exp - this.time)) });
    }
    const used = {};
    for (const [k, v] of this.peaceCount) { const [a, b] = k.split('|'); if (a === p.uid) used[b] = v; else if (b === p.uid) used[a] = v; }
    return { list, inc, out, used, max: PEACE.maxTimes };
  }
  peaceDirty(...uids) { for (const u of uids) { const q = this.players.get(u); if (q) q.dirtyMe = true; } }
  cmdPeaceInvite(p, d) {
    if (this.finalActive()) return { ok: false, err: 'В смертоносный час мирный договор заключить нельзя' };
    const q = this.players.get(String(d.uid || ''));
    if (!q || q === p) return { ok: false, err: 'Игрок не найден' };
    if (this.atPeace(p.uid, q.uid)) return { ok: false, err: 'С этим игроком уже заключён мир' };
    const k = this.pkey(p.uid, q.uid);
    if ((this.peaceCount.get(k) || 0) >= PEACE.maxTimes) return { ok: false, err: 'С этим игроком мир заключали уже ' + PEACE.maxTimes + ' раза — больше нельзя' };
    if (this.peaceInv.has(q.uid + '>' + p.uid)) return this.cmdPeaceAccept(p, { uid: q.uid });
    this.peaceInv.set(p.uid + '>' + q.uid, this.time + 300);
    this.notify(q.uid, p.name + ' предлагает заключить мир (окно «Игроки»)', 'info');
    this.peaceDirty(p.uid, q.uid);
    return { ok: true };
  }
  cmdPeaceAccept(p, d) {
    if (this.finalActive()) return { ok: false, err: 'В смертоносный час мирный договор заключить нельзя' };
    const from = String(d.uid || ''), q = this.players.get(from);
    const ik = from + '>' + p.uid;
    if (!q || !this.peaceInv.has(ik)) return { ok: false, err: 'Предложение мира не найдено или истекло' };
    this.peaceInv.delete(ik); this.peaceInv.delete(p.uid + '>' + from);
    const k = this.pkey(p.uid, from);
    if ((this.peaceCount.get(k) || 0) >= PEACE.maxTimes) return { ok: false, err: 'Лимит мирных договоров с этим игроком исчерпан' };
    this.peace.set(k, { a: p.uid, b: from, since: this.time });
    this.peaceCount.set(k, (this.peaceCount.get(k) || 0) + 1);
    // вражда забывается, текущие атаки друг на друга прекращаются
    if (p.foes) p.foes.delete(from);
    if (q.foes) q.foes.delete(p.uid);
    for (const g of [...this.groups.values()]) {
      if (g.owner !== p.uid && g.owner !== from) continue;
      const other = g.owner === p.uid ? from : p.uid;
      g.targets = g.targets.filter(r => { const e = this.refAlive(r); return e && e.owner !== other; });
      if (g.foes) g.foes.delete(other);
      for (const id of [...g.units]) {
        const u = this.units.get(id); if (!u) continue;
        const ce = u.task && u.task.cur ? this.refAlive(u.task.cur) : null;
        if (!g.targets.length || (ce && ce.owner === other)) this.setTask(u, { type: 'idle' });
      }
    }
    this.notify(p.uid, 'Мир с игроком ' + q.name + ' заключён', 'good');
    this.notify(from, 'Мир с игроком ' + p.name + ' заключён', 'good');
    this.peaceDirty(p.uid, from); this.worldDirty = true;
    return { ok: true };
  }
  cmdPeaceDecline(p, d) {
    const from = String(d.uid || '');
    const had = this.peaceInv.delete(from + '>' + p.uid) || this.peaceInv.delete(p.uid + '>' + from);
    if (had) { const q = this.players.get(from); if (q) this.notify(from, p.name + ' отклонил(а) предложение мира', 'warn'); }
    this.peaceDirty(p.uid, from);
    return { ok: true };
  }
  cmdPeaceBreak(p, d) {
    const other = String(d.uid || ''), t = this.peace.get(this.pkey(p.uid, other));
    if (!t) return { ok: false, err: 'Мирного договора нет' };
    if (t.breakAt) return { ok: false, err: 'Договор уже расторгается' };
    const left = PEACE.minBreak - (this.time - t.since);
    if (left > 0) return { ok: false, err: 'Расторгнуть договор можно через ' + this.fmtTime(Math.ceil(left)) };
    t.breakAt = this.time + PEACE.breakDelay; t.breakBy = p.uid;
    this.notify(other, p.name + ' расторгает мир — война через ' + this.fmtTime(PEACE.breakDelay), 'bad');
    this.notify(p.uid, 'Договор расторгается — война через ' + this.fmtTime(PEACE.breakDelay), 'warn');
    this.peaceDirty(p.uid, other); this.worldDirty = true;
    return { ok: true };
  }
  peaceTick() {
    if (!this.peace || this.time < (this._peaceT || 0)) return;
    this._peaceT = this.time + 1;
    for (const [k, exp] of this.peaceInv) if (this.time > exp) { this.peaceInv.delete(k); const [a, b] = k.split('>'); this.peaceDirty(a, b); }
    const now = Date.now(), offMs = PEACE.offlineDays * DAY_MS;
    for (const [k, t] of this.peace) {
      const A = this.players.get(t.a), B = this.players.get(t.b);
      let why = null;
      if (!A || !B) why = 'игрок удалён';
      else if (t.breakAt && this.time >= t.breakAt) why = 'договор расторгнут';
      else if ((!A.online && now - (A.seenAt || now) > offMs) || (!B.online && now - (B.seenAt || now) > offMs)) why = 'игрок не заходил больше ' + PEACE.offlineDays + ' дней';
      if (!why) continue;
      this.peace.delete(k); this.worldDirty = true;
      if (A) this.notify(A.uid, 'Мир с ' + (B ? B.name : '?') + ' окончен: ' + why, 'bad');
      if (B) this.notify(B.uid, 'Мир с ' + (A ? A.name : '?') + ' окончен: ' + why, 'bad');
      this.onPeaceEnded(t.a, t.b, t.breakBy);
      this.peaceDirty(t.a, t.b);
    }
    this.pruneAllyInvites();
    // таймеры в окне «Игроки» тикают раз в 5 с
    if (this.peace.size && Math.floor(this.time) % 5 === 0) for (const t of this.peace.values()) if (t.breakAt || this.time - t.since < PEACE.minBreak) this.peaceDirty(t.a, t.b);
  }

  // ------------------------------------------------------------ группы союзников и чаты
  groupOf(uid) {
    if (!this.allyGroups) return null;
    for (const g of this.allyGroups.values()) if (g.members.includes(uid)) return g;
    return null;
  }
  nameOf(uid) { const q = this.players.get(uid); return q ? q.name : uid; }
  allyGroupPublic(g) {
    return g ? { id: g.id, name: g.name, leader: g.leader, members: g.members.slice() } : null;
  }
  allyInfo(uid) {
    const g = this.groupOf(uid);
    const invites = [];
    for (const [k, inv] of this.allyInvites || []) {
      if (inv.to !== uid) continue;
      const gg = this.allyGroups.get(inv.gid);
      if (!gg) continue;
      invites.push({ gid: gg.id, name: gg.name, from: inv.from, fromName: this.nameOf(inv.from), membersCount: gg.members.length, left: Math.max(0, Math.ceil(inv.exp - this.time)) });
    }
    return { group: this.allyGroupPublic(g), invites };
  }
  pushAllyUpdate(...uids) {
    const seen = new Set();
    for (const uid of uids) {
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      const s = this.sockets.get(uid);
      if (!s || !s.connected) continue;
      const info = this.allyInfo(uid);
      const g = this.groupOf(uid);
      s.emit('ally:update', Object.assign(info, { groupChat: g ? (g.chat || []).slice(-80) : [] }));
    }
  }
  findMissingPeacePair(uids) {
    for (let i = 0; i < uids.length; i++) {
      for (let j = i + 1; j < uids.length; j++) {
        if (!this.atPeace(uids[i], uids[j])) return [uids[i], uids[j]];
      }
    }
    return null;
  }
  pruneAllyInvites() {
    if (!this.allyInvites) return;
    const notifyUids = new Set();
    for (const [k, inv] of this.allyInvites) {
      const g = this.allyGroups.get(inv.gid);
      const expired = this.time > inv.exp || !g || this.groupOf(inv.to) || g.members.some(m => !this.atPeace(m, inv.to));
      if (expired) { this.allyInvites.delete(k); notifyUids.add(inv.to); }
    }
    if (notifyUids.size) this.pushAllyUpdate(...notifyUids);
  }
  onPeaceEnded(a, b, breakBy) {
    if (!this.allyGroups) return;
    const affected = new Set([a, b]);
    for (const [gid, g] of [...this.allyGroups]) {
      if (!g.members.includes(a) || !g.members.includes(b)) continue;
      const drop = breakBy && g.members.includes(breakBy) && breakBy !== g.leader ? breakBy : (a === g.leader ? b : (b === g.leader ? a : b));
      const wasMembers = g.members.slice();
      g.members = g.members.filter(u => u !== drop);
      for (const u of wasMembers) affected.add(u);
      this.notify(drop, 'Вы исключены из группы «' + g.name + '»: завершён мирный договор внутри группы', 'bad');
      // убедиться, что у всех оставшихся сохранился попарный мир
      let bad;
      while (g.members.length >= 2 && (bad = this.findMissingPeacePair(g.members))) {
        const rem = bad[1] === g.leader ? bad[0] : bad[1];
        g.members = g.members.filter(u => u !== rem);
        this.notify(rem, 'Вы исключены из группы «' + g.name + '»: нет мирного договора со всеми участниками', 'bad');
      }
      if (g.members.length < 2) {
        const rem = g.members[0];
        if (rem) this.notify(rem, 'Группа союзников «' + g.name + '» распущена: осталось меньше 2 участников', 'warn');
        this.allyGroups.delete(gid);
        for (const [ik, inv] of this.allyInvites) if (inv.gid === gid) this.allyInvites.delete(ik);
      } else {
        if (!g.members.includes(g.leader)) g.leader = g.members[0];
        for (const u of g.members) this.notify(u, this.nameOf(drop) + ' покинул(а) группу «' + g.name + '» (мир прекращён)', 'warn');
      }
      this.worldDirty = true;
    }
    this.pruneAllyInvites();
    this.pushAllyUpdate(...affected);
  }
  pruneAllyGroups() {
    if (!this.allyGroups) return;
    for (const [gid, g] of [...this.allyGroups]) {
      g.members = [...new Set((g.members || []).filter(u => this.players.has(u)))];
      let bad;
      while (g.members.length >= 2 && (bad = this.findMissingPeacePair(g.members))) {
        const rem = bad[1] === g.leader ? bad[0] : bad[1];
        g.members = g.members.filter(u => u !== rem);
      }
      if (!g.members.length || (g.members.length < 2 && g.hadMulti)) {
        this.allyGroups.delete(gid);
      } else if (!g.members.includes(g.leader)) {
        g.leader = g.members[0];
      }
    }
  }
  cmdAllyCreate(p, d) {
    if (this.finalActive()) return { ok: false, err: 'В смертоносный час союзные группы запрещены' };
    if (this.groupOf(p.uid)) return { ok: false, err: 'Вы уже состоите в группе союзников' };
    const name = sanitizeName(d.name, 20);
    if (!name || name.length < 2) return { ok: false, err: 'Название группы: от 2 до 20 символов' };
    const rawMembers = Array.isArray(d.members) ? d.members : [];
    const others = [];
    for (const rawId of rawMembers) {
      const uid = String(rawId || '');
      if (!uid || uid === p.uid || others.includes(uid)) continue;
      if (!this.players.has(uid)) return { ok: false, err: 'Игрок не найден' };
      if (this.groupOf(uid)) return { ok: false, err: this.nameOf(uid) + ' уже состоит в другой группе' };
      others.push(uid);
    }
    const members = [p.uid, ...others];
    const miss = this.findMissingPeacePair(members);
    if (miss) return { ok: false, err: 'Нельзя создать группу: нет мирного договора между ' + this.nameOf(miss[0]) + ' и ' + this.nameOf(miss[1]) };
    const g = { id: this.nextGroupId++, name, leader: p.uid, members, created: Date.now(), hadMulti: members.length >= 2, chat: [] };
    this.allyGroups.set(g.id, g);
    this.worldDirty = true;
    for (const u of others) this.notify(u, p.name + ' создал(а) группу союзников «' + name + '» с вами', 'good');
    this.pushAllyUpdate(...members);
    return { ok: true, group: this.allyGroupPublic(g) };
  }
  cmdAllyInvite(p, d) {
    if (this.finalActive()) return { ok: false, err: 'В смертоносный час союзные группы запрещены' };
    const g = this.groupOf(p.uid);
    if (!g) return { ok: false, err: 'Вы не состоите в группе союзников' };
    const target = this.players.get(String(d.uid || ''));
    if (!target || target === p) return { ok: false, err: 'Игрок не найден' };
    if (g.members.includes(target.uid)) return { ok: false, err: 'Этот игрок уже в вашей группе' };
    if (this.groupOf(target.uid)) return { ok: false, err: target.name + ' уже состоит в другой группе' };
    const miss = this.findMissingPeacePair([...g.members, target.uid]);
    if (miss) return { ok: false, err: 'Нельзя пригласить: нет мирного договора между ' + this.nameOf(miss[0]) + ' и ' + this.nameOf(miss[1]) };
    this.allyInvites.set(g.id + '>' + target.uid, { gid: g.id, from: p.uid, to: target.uid, exp: this.time + 300 });
    this.notify(target.uid, p.name + ' приглашает вас в группу союзников «' + g.name + '» (окно «Игроки»)', 'info');
    this.pushAllyUpdate(target.uid);
    return { ok: true };
  }
  cmdAllyAccept(p, d) {
    if (this.finalActive()) return { ok: false, err: 'В смертоносный час союзные группы запрещены' };
    if (this.groupOf(p.uid)) return { ok: false, err: 'Вы уже состоите в группе союзников' };
    const gid = Number(d.gid);
    const ik = gid + '>' + p.uid;
    const inv = this.allyInvites.get(ik);
    const g = this.allyGroups.get(gid);
    if (!inv || !g || this.time > inv.exp) {
      this.allyInvites.delete(ik);
      this.pushAllyUpdate(p.uid);
      return { ok: false, err: 'Приглашение не найдено или истекло' };
    }
    const miss = this.findMissingPeacePair([...g.members, p.uid]);
    if (miss) {
      this.allyInvites.delete(ik);
      this.pushAllyUpdate(p.uid);
      return { ok: false, err: 'Вступить нельзя: нет мирного договора между ' + this.nameOf(miss[0]) + ' и ' + this.nameOf(miss[1]) };
    }
    this.allyInvites.delete(ik);
    g.members.push(p.uid);
    g.hadMulti = g.members.length >= 2;
    this.worldDirty = true;
    for (const u of g.members) if (u !== p.uid) this.notify(u, p.name + ' вступил(а) в группу «' + g.name + '»', 'good');
    this.pushAllyUpdate(...g.members);
    return { ok: true, group: this.allyGroupPublic(g) };
  }
  cmdAllyDecline(p, d) {
    const gid = Number(d.gid);
    this.allyInvites.delete(gid + '>' + p.uid);
    this.pushAllyUpdate(p.uid);
    return { ok: true };
  }
  cmdAllyLeave(p) {
    const g = this.groupOf(p.uid);
    if (!g) return { ok: false, err: 'Вы не состоите в группе союзников' };
    const prev = g.members.slice();
    g.members = g.members.filter(u => u !== p.uid);
    if (g.members.length < 2) {
      for (const u of g.members) this.notify(u, p.name + ' вышел(а) — группа «' + g.name + '» распущена', 'info');
      this.allyGroups.delete(g.id);
      for (const [ik, inv] of this.allyInvites) if (inv.gid === g.id) this.allyInvites.delete(ik);
    } else {
      if (g.leader === p.uid) g.leader = g.members[0];
      for (const u of g.members) this.notify(u, p.name + ' покинул(а) группу «' + g.name + '»', 'info');
    }
    this.worldDirty = true;
    this.pushAllyUpdate(...prev);
    return { ok: true };
  }
  cmdAllyKick(p, d) {
    const g = this.groupOf(p.uid);
    if (!g) return { ok: false, err: 'Вы не состоите в группе союзников' };
    if (g.leader !== p.uid) return { ok: false, err: 'Исключать может только лидер группы' };
    const uid = String(d.uid || '');
    if (!uid || uid === p.uid || !g.members.includes(uid)) return { ok: false, err: 'Участник не найден' };
    const prev = g.members.slice();
    g.members = g.members.filter(u => u !== uid);
    this.notify(uid, 'Вас исключили из группы «' + g.name + '»', 'warn');
    if (g.members.length < 2) {
      for (const u of g.members) this.notify(u, 'Группа «' + g.name + '» распущена: осталось меньше 2 участников', 'info');
      this.allyGroups.delete(g.id);
      for (const [ik, inv] of this.allyInvites) if (inv.gid === g.id) this.allyInvites.delete(ik);
    } else {
      for (const u of g.members) this.notify(u, this.nameOf(uid) + ' исключён(а) из группы «' + g.name + '»', 'info');
    }
    this.worldDirty = true;
    this.pushAllyUpdate(...prev);
    return { ok: true };
  }
  cmdAllyDisband(p) {
    const g = this.groupOf(p.uid);
    if (!g) return { ok: false, err: 'Вы не состоите в группе союзников' };
    if (g.leader !== p.uid) return { ok: false, err: 'Распустить может только лидер группы' };
    const prev = g.members.slice();
    this.allyGroups.delete(g.id);
    for (const [ik, inv] of this.allyInvites) if (inv.gid === g.id) this.allyInvites.delete(ik);
    for (const u of prev) if (u !== p.uid) this.notify(u, 'Лидер распустил группу союзников «' + g.name + '»', 'info');
    this.worldDirty = true;
    this.pushAllyUpdate(...prev);
    return { ok: true };
  }
  chatHistoryFor(p) {
    const g = this.groupOf(p.uid);
    const allies = [];
    for (const m of this.chatAllies || []) {
      if (!m._to || !m._to.has(p.uid)) continue;
      if (m.from !== p.uid && !this.atPeace(p.uid, m.from)) continue;
      allies.push({ id: m.id, ch: m.ch, from: m.from, name: m.name, color: m.color, text: m.text, ts: m.ts });
    }
    return {
      global: (this.chatGlobal || []).slice(-60),
      allies: allies.slice(-60),
      group: g ? (g.chat || []).slice(-60) : []
    };
  }
  cmdChatSend(p, d) {
    const now = Date.now();
    if (!p._chatT) p._chatT = [];
    p._chatT = p._chatT.filter(t => now - t < 4000);
    if (p._chatT.length >= 5) return { ok: false, err: 'Слишком частые сообщения' };
    const ch = d.ch === 'allies' || d.ch === 'group' ? d.ch : 'global';
    const text = String(d.text || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 240);
    if (!text) return { ok: false, err: 'Пустое сообщение' };
    p._chatT.push(now);
    const pub = { id: this.chatSeq++, ch, from: p.uid, name: p.name, color: p.color, text, ts: now };
    if (ch === 'global') {
      this.chatGlobal.push(pub);
      if (this.chatGlobal.length > 80) this.chatGlobal.splice(0, this.chatGlobal.length - 80);
      this.emitAll('chat:msg', pub);
      return { ok: true };
    }
    if (ch === 'allies') {
      const to = new Set([p.uid]);
      for (const o of this.players.values()) if (o.uid !== p.uid && this.atPeace(p.uid, o.uid)) to.add(o.uid);
      this.chatAllies.push(Object.assign({ _to: to }, pub));
      if (this.chatAllies.length > 100) this.chatAllies.splice(0, this.chatAllies.length - 100);
      for (const uid of to) { const s = this.sockets.get(uid); if (s && s.connected) s.emit('chat:msg', pub); }
      return { ok: true };
    }
    const g = this.groupOf(p.uid);
    if (!g) return { ok: false, err: 'Вы не состоите в группе союзников' };
    if (!g.chat) g.chat = [];
    g.chat.push(pub);
    if (g.chat.length > 80) g.chat.splice(0, g.chat.length - 80);
    for (const uid of g.members) {
      if (uid !== p.uid && !this.atPeace(p.uid, uid)) continue;
      const s = this.sockets.get(uid);
      if (s && s.connected) s.emit('chat:msg', pub);
    }
    return { ok: true };
  }

  // ------------------------------------------------------------ цвет фракции
  cmdColor(p, d) {
    const c = String(d.color || '');
    if (FACTION_COLORS.indexOf(c) < 0) return { ok: false, err: 'Недопустимый цвет' };
    if (p.color === c) return { ok: true };
    p.color = c; p.dirtySave = true; p.dirtyMe = true;
    if (this.onColor) this.onColor(p.uid, c);
    this.broadcastPlayers();
    return { ok: true, color: c };
  }
  // новая генерация мира: постройки, оказавшиеся в воде, сносятся с возвратом стоимости; юниты выходят на сушу
  migrateWorldGen() {
    let moved = 0, refunded = 0;
    for (const b of [...this.buildings.values()]) {
      if (LINEAR.has(b.type) || b.type === 'mine_flag') { if (b.type === 'mine_flag') this.removeBuilding(b, 'migrate'); continue; }
      const s = this.shapeOf(b);
      const samples = s.shape === 'rect' ? this.nav.rectSamples(b.x, b.z, s.w, s.d, b.rot) : this.nav.circleSamples(b.x, b.z, Math.min(s.r || 1, 6));
      let wet = 0;
      for (let i = 0; i < samples.length; i += 2) if (this.world.height(samples[i], samples[i + 1]) < 0.35) wet++;
      if (wet * 2 < samples.length / 2) continue;
      const p = this.players.get(b.owner);
      if (b.type === 'base') {
        if (p) { p.needsBase = true; p.baseId = null; p.dirtySave = true; }
        this.removeBuilding(b, 'migrate'); continue;
      }
      if (p) {
        const def = BUILDINGS[b.type] || CARRIAGES[b.type];
        if (def && def.cost) p.binv[b.type] = (p.binv[b.type] || 0) + 1;   // постройка возвращается в инвентарь
        if (b.store) { const st = b.store; b.store = null; for (const k of RES) if (st[k] > 0) { const put = this.deposit(p, k, st[k]); if (put < st[k]) { const bb = this.base(p); if (bb) this.dropLoot(bb.x, bb.z + BASE_RADIUS + 2, { [k]: st[k] - put }); } } }
        p.dirtySave = true;
      }
      this.removeBuilding(b, 'migrate'); refunded++;
    }
    for (const u of this.units.values()) {
      if (u.inC || u.elevated) continue;
      if (this.nav.passable(u.x, u.z)) continue;
      const np = this.nav.nearestPassable(u.x, u.z, 40);
      if (np) { u.x = np[0]; u.z = np[1]; moved++; }
      else { const p = this.players.get(u.owner), b = this.base(p); if (b) { u.x = b.x; u.z = b.z + BASE_RADIUS + 3; moved++; } }
      this.setTask(u, { type: 'idle' });
    }
    // постройки на воде/суше пересчитали — склад игроков проверяем заново
    for (const p of this.players.values()) { p.dirtySave = true; p.dirtyMe = true; }
    this.worldDirty = true;
    console.log('[world] миграция: построек возвращено в инвентарь ' + refunded + ', юнитов перенесено на сушу ' + moved);
  }
  // порох раньше был предметом инвентаря — переносим его на склады как валюту
  migratePlayers() {
    for (const p of this.players.values()) {
      const g = p.inventory && p.inventory.gunpowder;
      if (g > 0 && this.base(p)) {
        const put = this.deposit(p, 'gunpowder', g);
        p.inventory.gunpowder = g - put;
        if (p.inventory.gunpowder <= 0) delete p.inventory.gunpowder;
        p.dirtySave = true;
      }
    }
    const mines = this.world && Array.isArray(this.world.mines) ? this.world.mines : [];
    const W = this.world;
    // Связываем существующие флаги и тегируем выкопанные шахты (включая старые до обновления)
    const flagForMine = (m) => {
      for (const b of this.buildings.values()) {
        if (b.type === 'mine_flag' && b.mine && Math.abs(b.mine.x - m.x) < 0.05 && Math.abs(b.mine.z - m.z) < 0.05) return b;
      }
      return null;
    };
    if (W && Array.isArray(W.resources)) {
      for (let i = W.genCount; i < W.resources.length; i++) {
        const r = W.resources[i];
        if (!this.isDugCustomMine(r)) continue;
        const m = r.mine !== undefined ? mines[r.mine] : null;
        if (!m || m.gone) continue;
        const nat = (r.ore && MINE_AMOUNT[r.ore]) || MINE_AMOUNT.stone;
        r.dug = true; m.dug = true;
        if (!r.mineTier) r.mineTier = r.max > nat * 2 ? 3 : r.max > nat ? 2 : 1;
        const fl = flagForMine(m);
        if (fl) {
          if (!r.owner) { r.owner = fl.owner; this.worldDirty = true; }
        } else {
          const own = this.inferDugMineOwner(r);
          if (own) {
            r.owner = own;
            this.addMineFlag(own, m);
            this.worldDirty = true;
          }
        }
      }
    }
    const orphans = [];
    for (const b of this.buildings.values()) {
      if (b.type !== 'mine_flag') continue;
      const p = this.players.get(b.owner);
      const mm = b.mine;
      const hasMine = mm && mines.some(m => m.custom && !m.gone && Math.abs(m.x - mm.x) < 0.05 && Math.abs(m.z - mm.z) < 0.05);
      if (!p || !this.base(p) || !hasMine) orphans.push(b);
    }
    for (const b of orphans) this.removeBuilding(b, 'cleanup');
  }
  // одиночная жила (изумруд/алмаз) на скалистом участке, подальше от построек и таких же жил
  spawnSpecialNode(k, rand, spacing) {
    const W = this.world;
    for (let tries = 0; tries < 600; tries++) {
      const x = 90 + rand() * (WORLD_SIZE - 180), z = 90 + rand() * (WORLD_SIZE - 180);
      const h = W.height(x, z);
      if (h < 3 || W.slope(x, z) > 0.55 || !this.nav.passable(x, z) || this.onMountain(x, z, 4)) continue;
      if (tries < 400 && W.rockAt(x, z) < 0.25) continue;
      let ok = true;
      for (const b of this.buildings.values()) if (dist(b.x, b.z, x, z) < 45) { ok = false; break; }
      if (!ok) continue;
      for (let i = W.genCount; i < W.resources.length && ok; i++) { const o = W.resources[i]; if (o.k === k && o.amt > 0 && dist(o.x, o.z, x, z) < spacing) ok = false; }
      if (!ok || W.mines.some(m => dist(m.x, m.z, x, z) < 30)) continue;
      const s = 1 + rand() * 0.2;
      if (this.collides(x, z, NODE[k].r * s + 1.5, null)) continue;
      const amt = Math.round(NODE[k].amount * s);
      const r = { id: W.resources.length, k, x, z, s, rot: rand() * Math.PI * 2, amt, max: amt, r: NODE[k].r * s };
      W.resources.push(r);
      this.registerResource(r);
      this.emitAll('res:add', this.resPublic(r));
      this.worldDirty = true;
      return r;
    }
    return null;
  }
  // одиночная жила обсидиана — только в горах
  spawnObsidianNode(rand, spacing) {
    const W = this.world;
    for (let tries = 0; tries < 900; tries++) {
      const x = 90 + rand() * (WORLD_SIZE - 180), z = 90 + rand() * (WORLD_SIZE - 180);
      const h = W.height(x, z), rk = W.rockAt(x, z), sl = W.slope(x, z);
      if (h < 16 || h > 58 || rk < 0.25 || sl > 0.72) continue;
      if (this.wetAt(x, z)) continue;
      let ok = true;
      for (const b of this.buildings.values()) if (dist(b.x, b.z, x, z) < 35) { ok = false; break; }
      if (!ok) continue;
      for (let i = W.genCount; i < W.resources.length && ok; i++) {
        const o = W.resources[i]; if (o.k === K.OBSIDIAN && o.amt > 0 && dist(o.x, o.z, x, z) < spacing) ok = false;
      }
      if (!ok || W.mines.some(m => dist(m.x, m.z, x, z) < 28)) continue;
      const s = 0.95 + rand() * 0.25;
      const amt = Math.round(NODE[K.OBSIDIAN].amount * s);
      const r = { id: W.resources.length, k: K.OBSIDIAN, x, z, s, rot: rand() * Math.PI * 2, amt, max: amt, r: NODE[K.OBSIDIAN].r * s };
      W.resources.push(r);
      this.registerResource(r);
      this.emitAll('res:add', this.resPublic(r));
      this.worldDirty = true;
      return r;
    }
    return null;
  }
  // v3: обсидиановые шахты и горные жилы + алмазные и изумрудные месторождения
  addDiamonds() {
    const W = this.world, rand = mulberry32(W.seed ^ 0x51a7d0);
    let mines = 0;
    for (const ore of ['diamond', 'emerald', 'emerald']) if (this.addSpecialMine(ore, rand)) mines++;
    let obsM = 0;
    for (let i = 0; i < OBSIDIAN_MINES; i++) if (this.addSpecialMine('obsidian', rand, i < OBSIDIAN_MINES)) obsM++;
    let d = 0, e = 0, ob = 0;
    for (let i = 0; i < DIAMOND_NODES; i++) if (this.spawnSpecialNode(K.DIAMOND, rand, 150)) d++;
    for (let i = 0; i < (W.gen >= 3 ? 58 : 36); i++) if (this.spawnSpecialNode(K.EMERALD, rand, 60)) e++;
    if (W.gen >= 3) for (let i = 0; i < OBSIDIAN_NODES; i++) if (this.spawnObsidianNode(rand, 65)) ob++;
    console.log('[world] особые месторождения: шахт ' + (mines + obsM) + ' (обсид. ' + obsM + '), обсидиан в горах ' + ob + ', алмазных жил ' + d + ', изумрудных жил ' + e);
  }
  // шахта на ровном месте (вход не на возвышении): для obsidian предпочитаем горный/скальный склон
  addSpecialMine(ore, rand, mountainPref = false) {
    const W = this.world;
    const DIRS = [[1, 0], [0.70711, 0.70711], [0, 1], [-0.70711, 0.70711], [-1, 0], [-0.70711, -0.70711], [0, -1], [0.70711, -0.70711]];
    const bases = [...this.buildings.values()].filter(b => b.type === 'base');
    for (let tries = 0; tries < 5000; tries++) {
      const x = 80 + rand() * (W.size - 160), z = 80 + rand() * (W.size - 160);
      if (mountainPref && tries < 3200 && (W.rockAt(x, z) < 0.18 || W.height(x, z) < 6)) continue;
      if (W.bridges.some(br => dist((br.ax + br.bx) / 2, (br.az + br.bz) / 2, x, z) < 35)) continue;
      if (W.mines.some(m => dist(m.x, m.z, x, z) < 110)) continue;
      if (bases.some(b => dist(b.x, b.z, x, z) < BUILD_RADIUS * 0.7)) continue;
      const [dx, dz] = DIRS[Math.floor(rand() * 8)];
      const mx = x + dx * MINE_LEN / 2, mz = z + dz * MINE_LEN / 2;
      let mn = 1e9, mxh = -1e9, bad = false;
      for (let a = 0; a < 16 && !bad; a++) for (let rr = 0; rr <= MINE_MOUND_R + 2; rr += 2.5) {
        const an = a / 16 * Math.PI * 2, h = W.height(mx + Math.cos(an) * rr, mz + Math.sin(an) * rr);
        if (h < mn) mn = h; if (h > mxh) mxh = h;
      }
      if (mn < 1.6 || mxh - mn > (mountainPref ? 3.2 : 1.6)) continue;
      for (let t = -12; t <= 0; t += 2) { const px = x + dx * t, pz = z + dz * t; if (W.height(px, pz) < 1.4 || !this.nav.terrainOk(px, pz)) bad = true; }
      if (bad) continue;
      this.obs.query(mx, mz, MOUND_EXTENT + 6, this.tmp);
      if (this.tmp.some(o => o.type !== undefined || o.k === K.MINE)) continue;
      let hmax = -1e9;
      for (let a = -0.5; a <= MINE_LEN + 0.5; a += 1) for (let l = -2.4; l <= 2.4; l += 0.8) { const h = W.height(x + dx * a - dz * l, z + dz * a + dx * l); if (h > hmax) hmax = h; }
      const m = W.addCustomMine(x, z, dx, dz, hmax + 0.05, ore);
      const amt = MINE_AMOUNT[ore];
      const r = { id: W.resources.length, k: K.MINE, x: mx, z: mz, s: 1, rot: 0, amt, max: amt, r: NODE[K.MINE].r, ore, mine: W.mines.length - 1 };
      m.rid = r.id;
      W.resources.push(r);
      this.obs.query(mx, mz, MOUND_EXTENT + 1, this.tmp);
      for (const o of [...this.tmp]) if (o.k !== undefined && o !== r && o.k !== K.MINE && inMound(m, o.x, o.z, 1)) { this.unregisterResource(o); o.amt = 0; this.markRes(o); }
      this.registerResource(r);
      this.nav.addMine(m, 1);
      this.emitAll('res:add', this.resPublic(r));
      this.worldDirty = true;
      return m;
    }
    return null;
  }
  lowerMineEntrances() {
    const W = this.world;
    let n = 0;
    for (const m of W.mines) {
      if (!m.custom) continue;
      let hmax = -1e9;
      for (let a = -0.5; a <= MINE_LEN + 0.5; a += 1) for (let l = -2.4; l <= 2.4; l += 0.8) {
        const h = W.height(m.x + m.dx * a - m.dz * l, m.z + m.dz * a + m.dx * l); if (h > hmax) hmax = h;
      }
      const nh = hmax + 0.05;
      if (nh < m.h0 - 0.05) { this.nav.addMine(m, -1); m.h0 = nh; m._ramp = undefined; this.nav.addMine(m, 1); n++; }
    }
    if (n) console.log('[world] опущено входов шахт:', n);
  }
  // перед входом в шахту ничего не растёт и не лежит: деревья/камни/кусты на пандусе и подходе убираются
  clearMineApproaches() {
    const W = this.world;
    let n = 0;
    for (const m of W.mines) {
      const R = W.mineRamp(m) + 6;
      const cx = m.x - m.dx * R / 2, cz = m.z - m.dz * R / 2;
      this.obs.query(cx, cz, R / 2 + 6, this.tmp);
      for (const o of [...this.tmp]) {
        if (o.k === undefined || o.k === K.MINE || !o._obs) continue;
        const rx = o.x - m.x, rz = o.z - m.z;
        const along = rx * m.dx + rz * m.dz, lat = -rx * m.dz + rz * m.dx;
        if (along > -R && along < 1 && Math.abs(lat) < 4.2 + (o.cr || 0.5)) { this.unregisterResource(o); o.amt = 0; this.markRes(o); n++; }
      }
    }
    if (n) console.log('[world] расчищено подходов к шахтам: объектов', n);
  }
  addExtraMines() {
    const VERSION = 1;
    const W = this.world, rand = mulberry32(W.seed ^ 0x3a1ce5);
    const DIRS = [[1, 0], [0.70711, 0.70711], [0, 1], [-0.70711, 0.70711], [-1, 0], [-0.70711, -0.70711], [0, -1], [0.70711, -0.70711]];
    const bases = [...this.buildings.values()].filter(b => b.type === 'base');
    const cands = [];
    for (let z = 60; z < W.size - 60; z += 18) for (let x = 60; x < W.size - 60; x += 18) cands.push([x + (rand() - 0.5) * 12, z + (rand() - 0.5) * 12]);
    // приоритет — скалистые и холмистые места, но шахта-холм со своим насыпным курганом встаёт и на ровной земле
    for (const c of cands) c.push(W.rockAt(c[0], c[1]) * 2 + Math.min(W.height(c[0], c[1]), 30) / 15 + rand() * 0.6);
    cands.sort((a, b) => b[2] - a[2]);
    const flat = (x, z, dx, dz) => {
      const mx = x + dx * MINE_LEN * 0.5, mz = z + dz * MINE_LEN * 0.5;
      let mn = 1e9, mxh = -1e9;
      for (let a = 0; a < 16; a++) for (let rr = 0; rr <= MINE_MOUND_R; rr += 3) {
        const an = a / 16 * Math.PI * 2, h = W.height(mx + Math.cos(an) * rr, mz + Math.sin(an) * rr);
        if (h < mn) mn = h; if (h > mxh) mxh = h;
      }
      for (let t = -6; t <= 0; t += 2) if (W.height(x + dx * t, z + dz * t) < 1.4) return null;   // подход к входу — не вода
      if (mn < 1.4 || mxh - mn > 3.0) return null;
      return { ok: true, h0: mxh + 0.05 };
    };
    const want = this.world.gen >= 3 ? 52 : 30, start = W.mines.length;
    let added = 0;
    for (const [x, z] of cands) {
      if (added >= want) break;
      if (W.bridges.some(br => dist((br.ax + br.bx) / 2, (br.az + br.bz) / 2, x, z) < 35)) continue;
      let far = true;
      for (const m of W.mines) { if (dist(m.x, m.z, x, z) < 110) { far = false; break; } }
      if (!far) continue;
      if (bases.some(b => dist(b.x, b.z, x, z) < BUILD_RADIUS * 0.6)) continue;
      const d0 = Math.floor(rand() * 8);
      let ok = null;
      for (let t = 0; t < 8 && !ok; t++) {
        const [dx, dz] = DIRS[(d0 + t) % 8];
        const c = flat(x, z, dx, dz);
        if (!c) continue;
        const mx = x + dx * MINE_LEN / 2, mz = z + dz * MINE_LEN / 2;
        // свободная площадка: ни построек, ни шахт, ни зданий рядом
        this.obs.query(mx, mz, MOUND_EXTENT + 4, this.tmp);
        let busy = false;
        for (const o of this.tmp) { if (o.type !== undefined || o.k === K.MINE) { busy = true; break; } }
        if (busy) continue;
        if (!this.nav.terrainOk(x - dx * 4, z - dz * 4)) continue;
        ok = { dx, dz, h0: c.h0, mx, mz };
      }
      if (!ok) continue;
      const roll = rand();
      const ore = roll < 0.45 ? 'stone' : roll < 0.8 ? 'iron' : 'gold';
      const m = W.addCustomMine(x, z, ok.dx, ok.dz, ok.h0, ore);
      const amt = MINE_AMOUNT[ore];
      const r = { id: W.resources.length, k: K.MINE, x: ok.mx, z: ok.mz, s: 1, rot: 0, amt, max: amt, r: NODE[K.MINE].r, ore, mine: W.mines.length - 1 };
      m.rid = r.id;
      W.resources.push(r);
      // деревья/камни на месте холма шахты убираем
      this.obs.query(ok.mx, ok.mz, MOUND_EXTENT + 1, this.tmp);
      for (const o of [...this.tmp]) {
        const rr = o.k !== undefined ? o : null;
        if (rr && rr !== r && rr.k !== K.MINE && inMound(m, rr.x, rr.z, 1)) { this.unregisterResource(rr); rr.amt = 0; this.markRes(rr); }
      }
      this.registerResource(r);
      this.nav.addMine(m, 1);
      added++;
    }
    this.extraMines = VERSION;
    this.worldDirty = true;
    this._mineFlat = flat;
    console.log('[world] добавлено шахт:', added, '(всего ' + W.mines.length + ', было ' + start + ')');
    return added;
  }
  randOreDelay() { return this.time + ORE_RESPAWN_MIN + this.rand() * (ORE_RESPAWN_MAX - ORE_RESPAWN_MIN); }
  id() { return this.nextId++; }

  // ------------------------------------------------------------ ресурсы
  collR(r) {
    if (r.k <= K.ANCIENT) return NODE[r.k].r * r.s * 0.55;
    if (r.k === K.BUSH) return 0.7 * r.s;
    if (r.k === K.SAPLING) return 0.4;
    if (r.k === K.MINE) return 0;
    return NODE[r.k].r * r.s * 0.9;
  }
  registerResource(r, live = true) {
    if (r.k === K.MINE) { r._hr = MOUND_EXTENT; r.cr = MINE_MOUND_R; this.obs.insert(r); r._obs = true; return; }
    if (r.amt <= 0 && r.k !== K.SAPLING) return;     // собранные кусты, срубленные деревья и т.п. не возвращаются
    r.cr = this.collR(r);
    r._hr = Math.max(r.r, r.cr) + 0.5;
    this.obs.insert(r); r._obs = true;
    this.nav.addCircle(r.x, r.z, Math.max(0.4, r.cr * 0.8), 1);
  }
  unregisterResource(r) {
    if (!r._obs) return;
    this.obs.remove(r); r._obs = false;
    if (r.k !== K.MINE) this.nav.addCircle(r.x, r.z, Math.max(0.4, r.cr * 0.8), -1);
  }
  resAlive(r) { return r && r.k !== K.SAPLING && r.amt > 0 && (r._obs || r.k === K.MINE); }
  // шахту начинают копать, только когда она восстановилась хотя бы на 25%
  mineOpen(r) { return !r || r.k !== K.MINE || r.amt >= MINE_MIN_FILL * (r.max || 1); }
  // отправить юнита домой (к базе) — когда работа закончилась
  sendHome(u) {
    const b = this.base(this.players.get(u.owner));
    this.setTask(u, { type: 'idle' });
    if (!b) return;
    const pos = this.formation([u], b.x, b.z + BASE_RADIUS + 4)[0];
    this.setTask(u, { type: 'move' }); this.moveTo(u, pos[0], pos[1], 0); u.post = [pos[0], pos[1]];
  }
  markRes(r) { this.dirtyRes.set(r.id, r); this.worldDirty = true; }

  // ------------------------------------------------------------ сохранение / загрузка
  loadWorldState(saved) {
    const W = this.world;
    this.nextId = Math.max(this.nextId, saved.nextId || 1);
    this.time = saved.time || 0;
    this.extraMines = saved.extraMines || 0;
    this.peaceLoad(saved.peace);
    this.allyGroups = new Map();
    this.allyInvites = new Map();
    this.nextGroupId = Math.max(1, saved.nextGroupId || 1);
    for (const g of saved.allyGroups || []) {
      if (!g || !g.id || !Array.isArray(g.members)) continue;
      this.allyGroups.set(g.id, { id: g.id, name: g.name, leader: g.leader, members: g.members.slice(), created: g.created || 0, hadMulti: !!g.hadMulti, chat: [] });
      this.nextGroupId = Math.max(this.nextGroupId, g.id + 1);
    }
    this.bossNext = saved.bossNext || 0; this.bossSeq = saved.bossSeq || 0;
    this.final = saved.final && typeof saved.final === 'object' ? saved.final : null;
    this._savedBosses = Array.isArray(saved.bosses) ? saved.bosses : [];
    // монумент v2: безопасное место у центра (не у реки, ровно, без построек рядом). Старое место переносится, владелец сохраняется
    if (saved.monument && isFinite(saved.monument.x)) {
      if (saved.monument.v === 2) this.monument = { x: saved.monument.x, z: saved.monument.z, holder: saved.monument.holder || null, cap: null, contested: false, v: 2 };
      else this._monHolder = saved.monument.holder || null;
    }
    if (saved.nextId && (saved.gen || 1) !== this.world.gen) {
      // генерацию сменили вручную (WORLD_GEN): старые дельты ресурсов не подходят
      console.log('[world] генерация мира ' + (saved.gen || 1) + ' → ' + this.world.gen + ': ресурсы и шахты мира пересоздаются, постройки игроков сохраняются');
      this.genReset = true; this.extraMines = 0;
      for (const l of saved.loot || []) this.loot.set(l.id, l);
      for (const o of saved.offers || []) this.offers.set(o.id, o);
      return;
    }
    if (saved.deltas) {
      for (const id in saved.deltas) {
        const r = W.resources[id]; if (!r) continue;
        const amt = saved.deltas[id];
        if (r.k === K.MINE) { r.amt = amt; continue; }
        if (amt <= 0) { this.unregisterResource(r); r.amt = 0; }
        else r.amt = amt;
      }
    }
    for (const d of saved.dynamic || []) {
      const r = Object.assign({}, d);
      r.id = W.resources.length;
      if (r.mineData) {
        const m = W.addCustomMine(r.mineData.x, r.mineData.z, r.mineData.dx, r.mineData.dz, r.mineData.h0, r.ore);
        if (r.dug) m.dug = true;
        m.rid = r.id; r.mine = W.mines.length - 1;
        this.nav.addMine(m, 1);
      }
      W.resources.push(r);
      this.registerResource(r);
    }
    for (const l of saved.loot || []) this.loot.set(l.id, l);
    for (const o of saved.offers || []) this.offers.set(o.id, o);
  }
  serializeWorld() {
    const W = this.world, deltas = {}, dynamic = [];
    for (let i = 0; i < W.genCount; i++) { const r = W.resources[i]; if (r.amt !== r.max) deltas[i] = r.amt; }
    for (let i = W.genCount; i < W.resources.length; i++) {
      const r = W.resources[i];
      if (r.k !== K.MINE && r.amt <= 0 && r.k !== K.SAPLING) continue;
      if (r.gone) continue;
      const d = { k: r.k, x: r.x, z: r.z, s: r.s, rot: r.rot, amt: r.amt, max: r.max, r: r.r };
      if (r.growAt) d.growAt = r.growAt;
      if (r.ore) d.ore = r.ore;
      if (r.dug) d.dug = 1;
      if (r.owner) d.owner = r.owner;
      if (r.mineTier) d.mineTier = r.mineTier;
      if (r.k === K.MINE) { const m = W.mines[r.mine]; d.mineData = { x: m.x, z: m.z, dx: m.dx, dz: m.dz, h0: m.h0 }; }
      dynamic.push(d);
    }
    return { seed: W.seed, gen: W.gen, nextId: this.nextId, time: this.time, nextOreAt: this.nextOreAt, extraMines: this.extraMines || 0, deltas, dynamic, loot: [...this.loot.values()], offers: [...this.offers.values()], peace: this.peaceSave(),
      allyGroups: [...(this.allyGroups || new Map()).values()].map(g => ({ id: g.id, name: g.name, leader: g.leader, members: g.members.slice(), created: g.created || 0, hadMulti: !!g.hadMulti })),
      nextGroupId: this.nextGroupId || 1,
      monument: this.monument ? { x: this.monument.x, z: this.monument.z, holder: this.monument.holder, v: 2 } : null,
      bosses: [...this.units.values()].filter(u => u.bk).map(u => ({ bk: u.bk, x: u.x, z: u.z, hp: u.hp, hx: u.task.home ? u.task.home[0] : u.x, hz: u.task.home ? u.task.home[1] : u.z })),
      bossNext: this.bossNext || 0, bossSeq: this.bossSeq || 0, final: this.final || null };
  }
  serializePlayer(p) {
    const units = [], buildings = [], carriages = [];
    for (const u of this.units.values()) if (u.owner === p.uid) {
      const uo = {
        id: u.id, cls: u.cls, name: u.name, x: u.x, z: u.z, rot: u.rot, hp: u.hp, hand: u.hand, armor: u.armor, pack: u.pack, feet: u.feet || undefined,
        bag: u.bag, guard: u.guard, pn: u.pinned ? 1 : 0, post: u.post, pr: u.postRot, postDeck: u.postDeck ? 1 : 0, dropTo: u.dropTo, deck: u.elevated === -1 ? 1 : 0, task: this.saveTask(u), xp: u.xp || 0, pt: (u.elevated > 0 && this.buildings.has(u.elevated) && this.buildings.get(u.elevated).type === 'tower') ? u.elevated : (u.postTower || 0)
      };
      if (u.genId) uo.genId = u.genId;
      if (u.miniQueue && u.miniQueue.length) uo.miniRem = u.miniQueue.map(t => Math.max(1, Math.round(t - this.time)));
      if (u.cmdGoldAcc > 0) uo.cmdGoldAcc = Math.round(u.cmdGoldAcc * 10) / 10;
      units.push(uo);
    }
    for (const b of this.buildings.values()) if (b.owner === p.uid) {
      const o = { id: b.id, type: b.type, x: b.x, z: b.z, rot: b.rot, hp: b.hp, maxHp: b.maxHp, built: b.built, progress: b.progress, open: b.open, store: b.store, level: b.level };
      if (LINEAR.has(b.type)) Object.assign(o, { x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2 });
      if (b.lad) o.lad = 1;
      if (b.y !== undefined) o.y = b.y;
      if (b.by !== undefined) o.by = b.by;
      if (b.ey !== undefined) o.ey = b.ey;
      if (b.sup !== undefined) o.sup = b.sup;
      if (b.dig) o.dig = b.dig;
      if (b.starter) o.starter = true;
      if (b.mine) o.mine = b.mine;
      if (b.chain) o.chain = b.chain;
      if (b.smelt) o.smelt = b.smelt;
      if (b.heat) o.heat = b.heat;
      if (b.upg) o.upg = b.upg;
      if (b.tro) o.tro = b.tro;
      if (b.ammo) o.ammo = b.ammo;
      if (b.shieldUntil && b.shieldUntil > Date.now()) { o.shieldUntil = b.shieldUntil; o.shv = 3; o.shRem = b.shieldUntil - Date.now(); }
      buildings.push(o);
    }
    for (const c of this.carriages.values()) if (c.owner === p.uid) carriages.push({ id: c.id, type: c.type, x: c.x, z: c.z, rot: c.rot, hp: c.hp, cargo: c.cargo, hits: c.hits || 0 });
    return {
      uid: p.uid, name: p.name, color: p.color, inventory: p.inventory, binv: p.binv, squads: p.squads, unitOrder: p.unitOrder, stats: p.stats, ach: p.ach, queue: p.queue, unitSeq: p.unitSeq,
      baseId: p.baseId, units, buildings, carriages, lastSeen: p.online ? Date.now() : (p.seenAt || Date.now()),
      shards: p.shards || 0, shardNew: p.shardNew || {}, troFrom: p.troFrom || {}, achGold: p.achGold || {}, wins: p.wins || []
    };
  }
  loadPlayer(d) {
    const p = this.newPlayerObj(d.uid, d.name, d.color);
    Object.assign(p.inventory, d.inventory || {});
    Object.assign(p.binv, d.binv || {});
    p.squads = Array.isArray(d.squads) ? d.squads.slice(0, SQUAD_MAX) : [];
    p.unitOrder = Array.isArray(d.unitOrder) ? d.unitOrder.slice(0, 5000) : [];
    Object.assign(p.stats, d.stats || {});
    p.ach = d.ach || {};
    p.achGold = d.achGold || {};
    p.wins = Array.isArray(d.wins) ? d.wins.slice(0, 50) : [];
    this.applyHall(p);
    p.queue = d.queue || [];
    p.unitSeq = d.unitSeq || 0;
    p.seenAt = d.lastSeen || Date.now();
    p.shards = Math.max(0, d.shards | 0); p.shardNew = d.shardNew && typeof d.shardNew === 'object' ? d.shardNew : {}; p.troFrom = d.troFrom && typeof d.troFrom === 'object' ? d.troFrom : {};
    this.players.set(p.uid, p);
    for (const b of d.buildings || []) {
      const nb = this.makeBuilding(p.uid, b.type, b.x, b.z, b.rot || 0, b);
      nb.id = b.id; nb.hp = b.hp; nb.maxHp = b.maxHp || nb.maxHp; nb.built = !!b.built; nb.progress = b.progress || 0; nb.open = !!b.open;
      // прочность постройки изменилась в балансе — пересчитываем пропорционально
      const bdef = b.lad ? BUILDINGS.mtn_ladder : BUILDINGS[b.type];
      const wantHp = bdef && bdef.outpost ? OUTPOST.hp[Math.max(1, Math.min(3, b.level || 1)) - 1] : bdef && bdef.hp;
      if (bdef && wantHp && b.type !== 'base' && nb.maxHp !== wantHp) { const k = nb.hp / (nb.maxHp || 1); nb.maxHp = wantHp; nb.hp = Math.max(1, Math.round(k * wantHp)); }
      if (b.upg && b.type === 'base') nb.upg = { to: b.upg.to, p: b.upg.p || 0 };
      if (b.store) nb.store = Object.assign(emptyRes(), b.store);
      if (b.level) nb.level = b.level;
      if (b.dig) nb.dig = b.dig;
      if (b.starter) nb.starter = true;
      if (b.mine) nb.mine = b.mine;
      if (b.chain) nb.chain = b.chain;
      if (b.smelt && SMELT[b.smelt.r]) nb.smelt = Object.assign({ p: 0, busy: false, fuel: 'auto', wait: '' }, b.smelt);
      if (b.heat) nb.heat = b.heat;
      if (b.tro) nb.tro = b.tro;
      if (b.ammo) nb.ammo = b.ammo;
      if (b.shv === 3 && b.shRem > 0) nb.shieldUntil = Date.now() + b.shRem;   // 0.16: пока сервер был выключен, защита не тратилась (все были офлайн)
      else if (b.shieldUntil > Date.now()) {
        nb.shieldUntil = b.shieldUntil;
        // защита стала длиннее (база 1 ч → 3 ч, аванпост 10 мин → 1 ч): ещё идущая защита продлевается один раз
        if (b.shv !== 2) nb.shieldUntil += (b.type === 'base' ? SHIELD.base - 3600 : SHIELD.outpost - 600) * 1000;
      }
      if (b.y !== undefined) nb.y = b.y;
      if (b.by !== undefined) nb.by = b.by;
      if (b.ey !== undefined) nb.ey = b.ey;
      if (b.sup !== undefined) nb.sup = b.sup;
      if (BUILDINGS[b.type] && BUILDINGS[b.type].deck && nb.y === undefined) nb.y = this.world.height(nb.x, nb.z) + BUILDINGS[b.type].height;
      if (b.type === 'ladder' && nb.y === undefined) nb.y = this.world.height(nb.x, nb.z) + 3.2;
      this.addBuilding(nb, false);
      if (b.type === 'base') p.baseId = nb.id;
      this.nextId = Math.max(this.nextId, b.id + 1);
    }
    for (const u of d.units || []) {
      const nu = this.makeUnit(p.uid, u.cls, u.x, u.z, u.name);
      nu.id = u.id; nu.rot = u.rot || 0; nu.xp = u.xp || 0; this.applyRank(nu, false); nu.hp = Math.min(u.hp, nu.maxHp); nu.hand = u.hand || null; nu.armor = u.armor || null; nu.pack = u.pack || null; nu.feet = u.feet && ITEMS[u.feet] ? u.feet : null; if (Number.isFinite(u.pr)) nu.postRot = u.pr;
      nu.bag = Object.assign(emptyRes(), u.bag || {}); nu.bagN = sumObj(nu.bag); nu.guard = !!u.guard; nu.pinned = !!u.pn; nu.post = u.post || [u.x, u.z]; nu.postDeck = !!u.postDeck; nu.dropTo = u.dropTo || null;
      if (u.deck && this.deck.walkable(nu.x, nu.z)) { nu.elevated = -1; nu.y = this.deck.yAt(nu.x, nu.z); }
      if (u.pt) nu.postTower = u.pt;   // 0.16: после перезапуска юнит с башни поднимется на неё снова («Готов к бою»)
      else if (nu.elevated !== -1 && (!this.nav.standIdx(this.nav.cellOf(nu.x, nu.z)) || this.wetAt(nu.x, nu.z))) { const np = this.nav.nearestPassable(nu.x, nu.z, 10); if (np) { nu.x = np[0]; nu.z = np[1]; } }
      if (u.genId) nu.genId = u.genId;
      if (Array.isArray(u.miniRem)) nu.miniQueue = u.miniRem.map(r => this.time + Math.max(1, Number(r) || 60));
      if (u.cmdGoldAcc > 0) nu.cmdGoldAcc = u.cmdGoldAcc;
      if (u.task && !this.restoreTask(nu, u.task)) this.setTask(nu, { type: 'idle' });
      this.units.set(nu.id, nu);
      this.nextId = Math.max(this.nextId, u.id + 1);
    }
    for (const c of d.carriages || []) {
      const nc = this.makeCarriage(p.uid, c.type, c.x, c.z, c.rot || 0);
      nc.id = c.id; nc.hp = c.hp; nc.cargo = Object.assign(emptyRes(), c.cargo || {}); nc.cargoN = sumObj(nc.cargo); nc.hits = c.hits || 0;
      this.carriages.set(nc.id, nc);
      this.nextId = Math.max(this.nextId, c.id + 1);
    }
    p.needsBase = !p.baseId || !this.buildings.has(p.baseId);
    if (p.needsBase) p.baseId = null;
    // старые сохранения: стартовым считается первый склад
    let hasStarter = false, first = null;
    for (const b of this.buildings.values()) if (b.owner === p.uid && BUILDINGS[b.type] && BUILDINGS[b.type].warehouse) { if (b.starter) hasStarter = true; if (b.built && (!first || b.id < first.id)) first = b; }
    if (!hasStarter && first) first.starter = true;
  }
  // Восстановление игрока из резервной копии (после очистки данных сервера).
  // Все id перевыдаются (их могли занять новые объекты), конфликтующие постройки отбрасываются,
  // деревья/камни под восстановленными постройками убираются; всё рассылается остальным игрокам.
  restorePlayer(d) {
    if (this.players.has(d.uid)) return false;
    const idMap = new Map();
    const remap = (id) => { if (!idMap.has(id)) idMap.set(id, this.nextId++); return idMap.get(id); };
    const others = [...this.buildings.values()].filter(b => b.owner !== d.uid);
    const baseOld = (d.buildings || []).find(b => b.type === 'base');
    let keep = d.buildings || [];
    if (baseOld) {
      for (const o of others) if (o.type === 'base' && dist(o.x, o.z, baseOld.x, baseOld.z) < BASE_MIN_DIST) { keep = []; break; }
    } else keep = [];
    keep = keep.filter(b => {
      if (LINEAR.has(b.type)) return true;
      const s = this.shapeOf(b), rb = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 : (s.r || 1);
      for (const o of others) { if (LINEAR.has(o.type)) continue; const so = this.shapeOf(o), ro = so.shape === 'rect' ? Math.hypot(so.w, so.d) / 2 : (so.r || 1); if (dist(o.x, o.z, b.x, b.z) < (rb + ro) * 0.8) return false; }
      return true;
    });
    const remapTask = (t) => {
      if (!t || typeof t !== 'object') return t;
      const nt = Object.assign({}, t);
      if (nt.bid && idMap.has('b' + nt.bid)) nt.bid = idMap.get('b' + nt.bid);
      if (nt.lid && idMap.has('b' + nt.lid)) nt.lid = idMap.get('b' + nt.lid);
      if (nt.cid && idMap.has('c' + nt.cid)) nt.cid = idMap.get('c' + nt.cid);
      return nt;
    };
    const rBlds = keep.map(b => Object.assign({}, b, { id: remap('b' + b.id) }));
    const rCars = (d.carriages || []).map(c => Object.assign({}, c, { id: remap('c' + c.id) }));
    const rUnits = (d.units || []).map(u => {
      const nid = remap('u' + u.id);
      let dropTo = null;
      if (u.dropTo && u.dropTo.t === 'w' && idMap.has('b' + u.dropTo.id)) dropTo = { t: 'w', id: idMap.get('b' + u.dropTo.id) };
      else if (u.dropTo && u.dropTo.t === 'c' && idMap.has('c' + u.dropTo.id)) dropTo = { t: 'c', id: idMap.get('c' + u.dropTo.id) };
      return Object.assign({}, u, {
        id: nid,
        genId: u.genId && idMap.has('u' + u.genId) ? idMap.get('u' + u.genId) : u.genId,
        pt: u.pt && idMap.has('b' + u.pt) ? idMap.get('b' + u.pt) : 0,
        dropTo,
        task: remapTask(u.task)
      });
    });
    const rSquads = Array.isArray(d.squads) ? d.squads.map(s => Object.assign({}, s, {
      ids: Array.isArray(s.ids) ? s.ids.map(id => idMap.get('u' + id)).filter(Boolean) : [],
      form: Array.isArray(s.form) ? s.form.map(f => idMap.has('u' + f[0]) ? [idMap.get('u' + f[0]), f[1], f[2], f[3], f[4]] : null).filter(Boolean) : s.form
    })) : d.squads;
    const rOrder = Array.isArray(d.unitOrder) ? d.unitOrder.map(id => idMap.get('u' + id)).filter(Boolean) : d.unitOrder;
    const data = Object.assign({}, d, { buildings: rBlds, units: rUnits, carriages: rCars, squads: rSquads, unitOrder: rOrder });
    // ресурсы под постройками (мир мог «откатиться» — вырубленные деревья снова стоят)
    for (const b of data.buildings) {
      if (LINEAR.has(b.type)) continue;
      const s = this.shapeOf(b), rb = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 : (s.r || 1);
      this.obs.query(b.x, b.z, rb + 4, this.tmp);
      for (const r of [...this.tmp]) {
        if (r.k === undefined || r.k === K.MINE || r.amt <= 0) continue;
        if (dist(r.x, r.z, b.x, b.z) < rb + (r.cr || 0.5)) { this.unregisterResource(r); r.amt = 0; this.markRes(r); }
      }
    }
    this.loadPlayer(data);
    const p = this.players.get(d.uid);
    for (const b of this.buildings.values()) if (b.owner === d.uid) this.emitAll('building:add', this.buildingPublic(b));
    for (const u of this.units.values()) if (u.owner === d.uid) this.emitAll('unit:add', this.unitMeta(u));
    for (const c of this.carriages.values()) if (c.owner === d.uid) this.emitAll('carriage:add', this.carriagePublic(c));
    p.dirtyMe = true; p.dirtySave = true;
    return { buildings: data.buildings.length, dropped: (d.buildings || []).length - data.buildings.length, units: data.units.length };
  }
  async saveAll(force = false) {
    if (this._saving && !force) return;   // прошлое сохранение ещё идёт — не накладываем
    this._saving = true;
    const jobs = [];
    // по одному объекту за проход цикла событий: сериализация большого игрока/мира не склеивается в один длинный стоп
    const yieldLoop = () => force ? null : new Promise(r => setImmediate(r));
    try {
      for (const p of [...this.players.values()]) {
        if (!force && !p.dirtySave) continue;
        p.dirtySave = false;
        jobs.push(Promise.resolve(this.store.savePlayer(p.uid, this.serializePlayer(p))).catch(e => console.error('[save] player', e.message)));
        await yieldLoop();
      }
      if (force || this.worldDirty) {
        this.worldDirty = false;
        jobs.push(Promise.resolve(this.store.saveWorld(this.serializeWorld())).catch(e => console.error('[save] world', e.message)));
      }
      await Promise.all(jobs);
    } finally { this._saving = false; }
  }

  // ------------------------------------------------------------ игроки
  newPlayerObj(uid, name, color) {
    return {
      uid, name, color: color || FACTION_COLORS[0], inventory: {}, binv: {}, squads: [], unitOrder: [], stats: { wood: 0, ore: 0, crafted: 0, travel: 0, trades: 0, kills: 0, survived: 0, baseLevel: 0 },
      ach: {}, queue: [], unitSeq: 0, baseId: null, needsBase: true, online: false, dirtyMe: true, dirtySave: true, notified: {},
      shards: 0, shardNew: {}, troFrom: {}, achGold: {}, wins: []
    };
  }
  ensurePlayer(uid, name, color) {
    let p = this.players.get(uid);
    if (!p) { p = this.newPlayerObj(uid, name, color); this.players.set(uid, p); this.applyHall(p); }
    p.name = name; if (color && !p.color) p.color = color;
    return p;
  }
  base(p) { return p && p.baseId ? this.buildings.get(p.baseId) : null; }
  level(p) { const b = this.base(p); return b ? b.level : 1; }
  warehouses(p) { const out = []; for (const b of this.buildings.values()) if (b.owner === p.uid && b.built && b.store && BUILDINGS[b.type] && BUILDINGS[b.type].warehouse) out.push(b); return out.sort((a, b) => a.id - b.id); }
  totals(p) { const t = emptyRes(); for (const w of this.warehouses(p)) for (const k of RES) t[k] += w.store[k] || 0; return t; }
  capInfo(p) { let cap = 0, used = 0; for (const w of this.warehouses(p)) { cap += BUILDINGS[w.type].cap; used += sumObj(w.store); } return { cap, used, free: cap - used }; }
  canAfford(p, cost) { const t = this.totals(p); for (const k in cost) if ((t[k] || 0) < cost[k]) return false; return true; }
  spend(p, cost) {
    if (!this.canAfford(p, cost)) return false;
    const whs = this.warehouses(p);
    for (const k in cost) {
      let need = cost[k];
      for (const w of whs) { if (need <= 0) break; const take = Math.min(need, w.store[k] || 0); w.store[k] -= take; need -= take; if (take) this.dirtyWh.add(w); }
    }
    p.dirtyMe = true; p.dirtySave = true;
    return true;
  }
  deposit(p, res, n, pref) {
    let left = n;
    const whs = this.warehouses(p);
    if (pref) { const i = whs.indexOf(pref); if (i > 0) { whs.splice(i, 1); whs.unshift(pref); } }
    for (const w of whs) {
      if (left <= 0) break;
      const free = BUILDINGS[w.type].cap - sumObj(w.store);
      const put = Math.min(free, left);
      if (put > 0) { w.store[res] = (w.store[res] || 0) + put; left -= put; this.dirtyWh.add(w); }
    }
    if (left !== n) { p.dirtyMe = true; p.dirtySave = true; }
    return n - left;
  }
  population(p) { let n = 0; for (const u of this.units.values()) if (u.owner === p.uid && !(UNIT_CLASS[u.cls] && UNIT_CLASS[u.cls].pop === 0)) n++; return n; }

  notify(uid, text, kind = 'info') { const s = this.sockets.get(uid); if (s) s.emit('notify', { text, kind }); }
  notifyOnce(p, key, text, kind = 'warn', cd = 20) {
    if (!p) return;
    const t = p.notified[key] || -1e9;
    if (this.time - t < cd) return;
    p.notified[key] = this.time;
    this.notify(p.uid, text, kind);
  }
  emitAll(ev, d) { this.io.to('game').emit(ev, d); }
  fx(d) { this.fxQ.push(d); }

  publicPlayers() {
    const out = [];
    for (const p of this.players.values()) {
      const b = this.base(p);
      out.push({ uid: p.uid, name: p.name, color: p.color, online: p.online, base: b ? { x: b.x, z: b.z, level: b.level } : null, seenAt: p.online ? 0 : (p.seenAt || 0), shards: p.shards || 0, tro: (p.stats && p.stats.trophies) || 0, win: (p.wins || []).length });
    }
    return out;
  }
  broadcastPlayers() { this.emitAll('players', this.publicPlayers()); }

  // ------------------------------------------------------------ подключение
  attach(socket, uid) {
    const p = this.players.get(uid);
    const old = this.sockets.get(uid);
    if (old && old !== socket) { old.emit('kicked', 'Вход выполнен с другого устройства'); old.disconnect(true); }
    this.sockets.set(uid, socket);
    p.online = true; p.dirtyMe = true; p._lastMe = null; p.seenAt = Date.now();
    this.shieldsChanged(p);
    try {
      const h = socket.handshake || {}, hd = h.headers || {};
      const ip = String(hd['x-forwarded-for'] || hd['x-real-ip'] || h.address || '').split(',')[0].trim();
      const dev = h.auth && typeof h.auth.dev === 'string' ? h.auth.dev.slice(0, 64) : '';
      p.devKeys = [ip && !/^(::1|127\.|::ffff:127\.)/.test(ip) ? 'ip:' + ip : '', dev ? 'dev:' + dev : ''].filter(Boolean);
    } catch { p.devKeys = []; }
    this.applyHall(p);
    socket.join('game');
    p._vis = new Map();
    socket.emit('init', this.initPayload(p));
    if (p.pendingWin) { const m = p.pendingWin; p.pendingWin = null; setTimeout(() => { if (socket.connected) socket.emit('boss:win', m); }, 3000); }
    this.broadcastPlayers();
    this.emitAll('market', this.marketList());
    const on = (ev, fn) => socket.on(ev, (d, ack) => {
      try {
        if (this.sockets.get(uid) !== socket) return;
        const r = fn.call(this, p, d || {});
        if (typeof ack === 'function') ack(r || { ok: true });
      } catch (e) {
        console.error('[cmd]', ev, e);
        if (typeof ack === 'function') ack({ ok: false, err: 'Ошибка сервера' });
      }
    });
    on('base:place', this.cmdPlaceBase);
    on('base:upgrade', this.cmdUpgrade);
    on('recruit', this.cmdRecruit);
    on('cmd:move', this.cmdMove);
    on('cmd:stop', this.cmdStop);
    on('cmd:home', this.cmdHome);
    on('cmd:gather', this.cmdGather);
    on('cmd:attack', this.cmdAttack);
    on('cmd:guard', this.cmdGuard);
    on('cmd:pin', this.cmdPin);
    on('cmd:build', this.cmdBuild);
    on('cmd:pickup', this.cmdPickup);
    on('cmd:drop', this.cmdDrop);
    on('cmd:deliver', this.cmdDeliverNow);
    on('cmd:unequip', this.cmdUnequip);
    on('cmd:equip', this.cmdEquip);
    on('cmd:board', this.cmdBoard);
    on('cmd:disembark', this.cmdDisembark);
    on('cmd:carriageMove', this.cmdCarriageMove);
    on('cmd:carriageStop', this.cmdCarriageStop);
    on('cmd:ramAttack', this.cmdRamAttack);
    on('cmd:unload', this.cmdUnload);
    on('cmd:crew', this.cmdCrew);
    on('cmd:crewOff', this.cmdCrewOff);
    on('cmd:catapult', this.cmdCatapult);
    on('cmd:climb', this.cmdClimb);
    on('build:place', this.cmdPlaceBuilding);
    on('build:demolish', this.cmdDemolish);
    on('mine:demolish', this.cmdDemolishMine);
    on('build:gate', this.cmdGate);
    on('craft', this.cmdCraft);
    on('unit:rename', this.cmdRename);
    on('wh:process', this.cmdProcess);
    on('wh:start', this.cmdPlaceStartWh);
    on('outpost:upgrade', this.cmdOutpostUpgrade);
    on('peace:invite', this.cmdPeaceInvite);
    on('peace:accept', this.cmdPeaceAccept);
    on('peace:decline', this.cmdPeaceDecline);
    on('peace:break', this.cmdPeaceBreak);
    on('player:color', this.cmdColor);
    on('furnace', this.cmdFurnace);
    on('market:create', this.cmdMarketCreate);
    on('market:accept', this.cmdMarketAccept);
    on('market:cancel', this.cmdMarketCancel);
    on('build:buy', this.cmdBuyBuilding);
    on('build:saplings', this.cmdPlantMany);
    on('inv:discard', this.cmdDiscard);
    on('cmd:fish', this.cmdFish);
    on('cmd:equipBest', this.cmdEquipBest);
    on('unit:renameMany', this.cmdRenameMany);
    on('squad:save', this.cmdSquadSave);
    on('squad:delete', this.cmdSquadDelete);
    on('squad:form', this.cmdSquadForm);
    on('squad:formGo', this.cmdSquadFormGo);
    on('squad:formDel', this.cmdSquadFormDel);
    on('cmd:bandage', this.cmdBandage);
    on('cmd:ballista', this.cmdBallista);
    on('units:order', this.cmdUnitOrder);
    on('build:check', this.cmdCheckPlacement);
    on('view', this.cmdView);
    on('chat:send', this.cmdChatSend);
    on('ally:create', this.cmdAllyCreate);
    on('ally:invite', this.cmdAllyInvite);
    on('ally:accept', this.cmdAllyAccept);
    on('ally:decline', this.cmdAllyDecline);
    on('ally:leave', this.cmdAllyLeave);
    on('ally:kick', this.cmdAllyKick);
    on('ally:disband', this.cmdAllyDisband);
    on('net:ping', (pp, d) => ({ t: d }));
    socket.on('disconnect', () => {
      if (this.sockets.get(uid) !== socket) return;
      this.sockets.delete(uid);
      p.online = false; p.dirtySave = true; p.seenAt = Date.now();
      this.shieldsChanged(p);
      // офлайн: юниты доделывают свои приказы, свободные возвращаются к базе, «Готовые к бою» охраняют её
      this.broadcastPlayers();
    });
  }

  initPayload(p) {
    const W = this.world;
    const deltas = [], dynamic = [];
    for (let i = 0; i < W.genCount; i++) { const r = W.resources[i]; if (r.amt !== r.max) deltas.push(i, r.amt); }
    for (let i = W.genCount; i < W.resources.length; i++) dynamic.push(this.resPublic(W.resources[i]));
    return {
      seed: W.seed, gen: W.gen, genCount: W.genCount, deltas, dynamic, time: this.time,
      wipeEnd: Number(process.env.WIPE_END) || WIPE_END, now: Date.now(),
      players: this.publicPlayers(),
      buildings: [...this.buildings.values()].map(b => this.buildingPublic(b)),
      units: [...this.units.values()].map(u => this.unitMeta(u)),
      carriages: [...this.carriages.values()].map(c => this.carriagePublic(c)),
      loot: [...this.loot.values()],
      market: this.marketList(),
      monument: this.monPublic(),
      final: this.finalPublic(),
      bosses: [...this.units.values()].filter(u => u.bk).map(u => ({ id: u.id, bk: u.bk, name: u.name, x: Math.round(u.task.home ? u.task.home[0] : u.x), z: Math.round(u.task.home ? u.task.home[1] : u.z) })),
      chat: this.chatHistoryFor(p),
      allyGroup: this.allyInfo(p.uid).group,
      allyInvites: this.allyInfo(p.uid).invites,
      me: this.mePayload(p)
    };
  }
  resPublic(r) {
    const o = { id: r.id, k: r.k, x: r.x, z: r.z, s: r.s, rot: r.rot, amt: r.amt, max: r.max, r: r.r };
    if (r.ore) o.ore = r.ore;
    if (r.dug) o.dug = 1;
    if (r.owner) {
      o.owner = r.owner;
      const op = this.players.get(r.owner);
      if (op) { o.ownerName = op.name; o.ownerColor = op.color; }
    }
    if (r.mineTier) o.mineTier = r.mineTier;
    if (r.gone) { o.gone = 1; return o; }
    if (r.k === K.MINE && r.mine !== undefined) { const m = this.world.mines[r.mine]; o.mineData = { x: m.x, z: m.z, dx: m.dx, dz: m.dz, h0: m.h0, custom: m.custom, dug: !!m.dug, ore: m.ore }; }
    if (r.growAt) o.growIn = Math.max(0, r.growAt - this.time);
    return o;
  }
  mePayload(p) {
    const b = this.base(p);
    const cap = this.capInfo(p);
    const whs = {};
    for (const w of this.warehouses(p)) whs[w.id] = w.store;
    const lvl = b ? b.level : 1;
    return {
      uid: p.uid, name: p.name, color: p.color, needsBase: p.needsBase, res: this.totals(p), cap: cap.cap, used: cap.used,
      inventory: p.inventory, pop: this.population(p), popMax: basePop(lvl), queue: p.queue, targetsMax: baseTargets(lvl),
      baseId: p.baseId, level: lvl, stats: p.stats, ach: p.ach, warehouses: whs,
      needsWh: this.needsWh(p), whRadius: whRadius(lvl), workbench: this.hasBuilt(p, 'workbench'),
      carry: this.carryInfo(p), binv: p.binv, squads: p.squads, unitOrder: p.unitOrder, buildR: buildRadius(lvl),
      zones: this.buildZones(p), terr: this.terrInfo(p), outposts: this.outpostsOf(p).length, peace: this.peaceInfo(p),
      shards: p.shards || 0, gatherMul: Math.round(this.gatherMul(p.uid) * 100) / 100,
      wins: p.wins || [], respawnIn: p.respT !== undefined && p.respT > 0 ? Math.max(0, Math.round(RESPAWN.every - p.respT)) : 0,
      banLeft: this.finalBanLeft(p), achGold: p.achGold || {}, slippersMade: this.itemCount(p, 'wicker_slippers')
    };
  }
  // ресурсы «в пути»: рюкзаки юнитов и грузы повозок игрока
  carryInfo(p) {
    const bags = emptyRes(), carts = emptyRes();
    for (const u of this.units.values()) if (u.owner === p.uid && u.bagN > 0) for (const k of RES) bags[k] += u.bag[k] || 0;
    for (const c of this.carriages.values()) if (c.owner === p.uid && c.cargoN > 0) for (const k of RES) carts[k] += c.cargo[k] || 0;
    return { bags, carts };
  }

  // ------------------------------------------------------------ сущности: юниты
  makeUnit(owner, cls, x, z, name) {
    const c = cls === 'wolf' ? { hp: WOLF.hp, scale: 1 } : isBoss(cls) ? { hp: BOSSES[cls.slice(5)].hp, scale: BOSS_SCALE } : UNIT_CLASS[cls];
    return {
      id: this.id(), owner, cls, name: name || '', x, z, y: 0, rot: 0, hp: c.hp, maxHp: c.hp,
      hand: null, armor: null, pack: null, feet: null, bag: emptyRes(), bagN: 0, guard: false, pinned: false, post: [x, z], dropTo: null,
      task: { type: 'idle' }, path: null, pi: 0, goal: null, st: ST.IDLE, cool: 0, acc: 0, inC: 0, seat: -1, elevated: 0,
      stuck: 0, lastX: x, lastZ: z, pathWait: false, scale: c.scale || 1, sent: null, metaDirty: true
    };
  }
  unitMeta(u) {
    return {
      id: u.id, owner: u.owner, cls: u.cls, name: u.name, hand: u.hand, armor: u.armor, pack: u.pack, feet: u.feet, guard: u.guard, bk: u.bk, enr: u.enraged ? 1 : 0,
      hp: Math.ceil(u.hp), maxHp: u.maxHp, x: u.x, z: u.z, y: (u.elevated || u.tclimb) ? u.y : 0, rot: u.rot, st: u.st, bagN: u.bagN, bagCap: this.bagCap(u), inC: u.inC, seat: u.seat,
      dropTo: u.dropTo, xp: u.xp || 0, rank: u.rank || 0, held: u.heldBy ? 1 : 0,
      brn: u.burnUntil > this.time ? Math.round((u.burnUntil - this.time) * 10) / 10 : 0, tw: u.postTower || 0, pn: u.pinned ? 1 : 0
    };
  }
  // «Новая игра»: звание юнита по опыту — бонус к здоровью (урон — в unitDmg)
  applyRank(u, notify) {
    if (u.cls === 'wolf' || u.bk) return;
    const r = rankOf(u.xp), base = UNIT_CLASS[u.cls] ? UNIT_CLASS[u.cls].hp : u.maxHp;
    if (r === (u.rank || 0) && u.maxHp === Math.round(base * (1 + RANK_HP * r))) return;
    const up = r > (u.rank || 0);
    u.rank = r;
    const mx = Math.round(base * (1 + RANK_HP * r));
    if (mx > u.maxHp) u.hp += mx - u.maxHp;
    u.maxHp = mx; u.hp = Math.min(u.hp, mx);
    u.metaDirty = true;
    if (notify && up) {
      const p = this.players.get(u.owner);
      if (p) { this.notifyOnce(p, 'rank' + u.id + '_' + r, this.dispName(u) + ' получает звание «' + RANK_NAMES[r] + '»: +' + Math.round(RANK_DMG * r * 100) + '% урона, +' + Math.round(RANK_HP * r * 100) + '% здоровья', 'good', 1); p.dirtySave = true; }
      this.fx({ type: 'rankup', x: u.x, z: u.z });
    }
  }
  unitR(u) { return UNIT_RADIUS * u.scale; }
  unitCollR(u) { return Math.min(0.85, UNIT_RADIUS * u.scale); }
  // допуск сглаживания/прямых путей под радиус конкретного едока (юнит или повозка)
  padOf(e) { return e.cls !== undefined ? Math.max(0.45, this.unitCollR(e)) : 1.05; }
  bagCap(u) { return u.pack ? ITEMS[u.pack].cap : BASE_BAG; }
  spawnUnit(p, cls, x, z, opts = {}) {
    p.unitSeq++;
    const prefixName = cls === 'normal' ? 'Юнит ' + p.unitSeq : cls === 'mini' ? 'Мини ' + p.unitSeq : String(p.unitSeq);
    const np = this.nav.nearestPassable(x, z, 12) || [x, z];
    const u = this.makeUnit(p.uid, cls, np[0], np[1], prefixName);
    if (opts.genId) u.genId = opts.genId;
    this.units.set(u.id, u);
    this.emitAll('unit:add', this.unitMeta(u));
    if (cls === 'general' && !opts.skipMinis) {
      const cnt = (UNIT_CLASS.general && UNIT_CLASS.general.maxMinis) || 3;
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * Math.PI * 2;
        this.spawnUnit(p, 'mini', np[0] + Math.cos(a) * 2.2, np[1] + Math.sin(a) * 2.2, { genId: u.id, skipMinis: true });
      }
    }
    p.dirtyMe = true; p.dirtySave = true;
    return u;
  }
  removeUnit(u, killer) {
    if (!this.units.has(u.id)) return;
    if (u.cls === 'mini' && u.genId) {
      const gen = this.units.get(u.genId);
      if (gen && !u.silentDeath) {
        if (!gen.miniQueue) gen.miniQueue = [];
        gen.miniQueue.push(this.time + ((UNIT_CLASS.general && UNIT_CLASS.general.miniCd) || 60));
      }
    }
    this.setTask(u, { type: 'idle' });
    if (u.elevated > 0) { const b = this.buildings.get(u.elevated); if (b) { const i = b.occupants.indexOf(u.id); if (i >= 0) b.occupants.splice(i, 1); } }
    if (u.inC) { const c = this.carriages.get(u.inC); if (c) this.leaveCarriage(c, u, false); }
    if (u.bagN > 0) this.dropLoot(u.x, u.z, u.bag);
    this.units.delete(u.id);
    this.emitAll('unit:remove', { id: u.id, killed: !!killer });
    if (u.cls === 'wolf') this.dropLoot(u.x, u.z, { food: WOLF.food });
    const p = this.players.get(u.owner);
    if (p) { p.dirtyMe = true; p.dirtySave = true; if (!u.silentDeath) this.notifyOnce(p, 'death' + u.id, 'Погиб юнит: ' + this.dispName(u), 'bad', 1); }
    if (killer && killer !== u.owner) {
      const kp = this.players.get(killer);
      if (kp) { kp.stats.kills++; if (u.cls === 'wolf') kp.stats.wolves = (kp.stats.wolves || 0) + 1; kp.dirtySave = true; if (this.final && this.final.phase === 'active' && u.owner !== WILD) kp.finalKills = (kp.finalKills || 0) + 1; }
    }
    if (u.bk) this.bossKilled(u, killer);
  }
  dispName(u) { const c = UNIT_CLASS[u.cls]; return (u.rank ? '★'.repeat(u.rank) + ' ' : '') + (c && c.prefix ? c.prefix + ' ' + u.name : u.name); }

  // ------------------------------------------------------------ постройки
  makeBuilding(owner, type, x, z, rot, extra = {}) {
    const def = BUILDINGS[type] || CARRIAGES[type];
    const b = {
      id: this.id(), owner, type, x, z, rot: rot || 0, hp: 1, maxHp: def ? def.hp : 1000, built: false, progress: 0,
      open: false, store: null, level: 0, crew: 0, reload: 0, demolish: null, occupants: [], foodAcc: 0, attackedAt: -1e9, attackers: new Map()
    };
    if (type === 'base') { b.level = extra.level || 1; b.maxHp = baseHP(b.level); b.hp = b.maxHp; b.built = true; b.progress = 1; }
    if (BUILDINGS[type] && BUILDINGS[type].warehouse) b.store = emptyRes();
    if (type === 'path') { b.x1 = extra.x1; b.z1 = extra.z1; b.x2 = extra.x2; b.z2 = extra.z2; b.built = true; b.progress = 1; b.hp = 1; b.maxHp = 1; }
    if (type === 'bridge') { b.x1 = extra.x1; b.z1 = extra.z1; b.x2 = extra.x2; b.z2 = extra.z2; b.built = true; b.progress = 1; b.hp = b.maxHp; if (extra.lad) { b.lad = 1; b.maxHp = BUILDINGS.mtn_ladder.hp; b.hp = b.maxHp; } }
    if (CARRIAGES[type]) b.carriage = true;
    if (isDigMine(type) && extra.dig) b.dig = extra.dig;
    if (BUILDINGS[type] && BUILDINGS[type].outpost) { b.level = 1; b.maxHp = OUTPOST.hp[0]; }
    return b;
  }
  shapeOf(b) {
    if (b.type === 'base') return { shape: 'circle', r: BASE_RADIUS };
    if (b.type === 'bridge') return { shape: 'circle', r: 1 };
    const d = BUILDINGS[b.type];
    if (d) return d;
    const c = CARRIAGES[b.type];
    return { shape: 'circle', r: c ? c.r : 2 };
  }
  blocks(b) {
    if (LINEAR.has(b.type) || isDigMine(b.type)) return false;
    if (b.ey !== undefined) return false;   // постройка на платформе не мешает внизу
    if (b.sup !== undefined) return false;  // платформа на стене/платформе: внизу проходит, мешает только опора
    if (b.chain) return false;               // настил-консоль висит в воздухе
    if (!b.built) return false;
    const d = BUILDINGS[b.type];
    if (d && (d.passable || d.legless)) return false;
    if (d && d.gate && b.open) return false;
    return true;
  }
  shouldBlockDeck(b) {
    if (b.ey === undefined) return false;
    const d = BUILDINGS[b.type];
    if (!d || d.passable) return false;
    if (d.gate && b.open) return false;
    return true;
  }
  // постройки, занимающие навсетку сразу при размещении (резерв площади стройки),
  // а не только после достройки: blocks() остаётся боевым правилом (недострой — не цель)
  navWant(b) {
    if (LINEAR.has(b.type) || isDigMine(b.type)) return false;
    if (b.ey !== undefined || b.sup !== undefined || b.chain) return false;
    const d = BUILDINGS[b.type];
    if (!d) return false;
    if (d.passable || d.legless) return false;
    if (d.gate && b.open) return false;
    return true;
  }
  navApply(b, delta) {
    const s = this.shapeOf(b);
    if (s.shape === 'rect') this.nav.addRect(b.x, b.z, s.w, s.d, b.rot, delta);
    else this.nav.addCircle(b.x, b.z, s.r, delta);
    b._nav = delta > 0;
  }
  addBuilding(b, broadcast = true) {
    const s = this.shapeOf(b);
    b._hr = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 + 0.5 : (s.r || 1) + 0.5;
    if (b.type === 'path') { b._hr = Math.hypot(b.x2 - b.x1, b.z2 - b.z1) / 2 + 1; this.nav.markRoad(b.x1, b.z1, b.x2, b.z2); }
    if (b.type === 'bridge') {
      b._hr = 1;
      b.br = makePlayerBridge(this.world, b.x1, b.z1, b.x2, b.z2, undefined, !!b.lad);
      b.br.bid = b.id;
      this.world.bridges.push(b.br);
      this.nav.markBridge(b.br);
    }
    this.buildings.set(b.id, b);
    if (!LINEAR.has(b.type)) this.obs.insert(b);
    if (this.navWant(b)) { this.navApply(b, 1); this.pushUnitsOut(b); }   // резерв площади с момента размещения
    this.deckApply(b, 1);
    if (broadcast) this.emitAll('building:add', this.buildingPublic(b));
  }
  refreshBuildingNav(b) {
    const want = this.navWant(b);   // резерв держится и на стройке; снятие — только для проходных (открытые ворота, платформы)
    if (want && !b._nav) { this.navApply(b, 1); this.pushUnitsOut(b); }
    else if (!want && b._nav) this.navApply(b, -1);
    const d = BUILDINGS[b.type];
    if (d && b.ey !== undefined) {
      const wantD = this.shouldBlockDeck(b);
      if (wantD && !b._dblk) { this.deck.block(d, b.x, b.z, b.rot, 1); b._dblk = true; }
      else if (!wantD && b._dblk) { this.deck.block(d, b.x, b.z, b.rot, -1); b._dblk = false; }
    }
  }
  removeBuilding(b, reason) {
    if (!this.buildings.has(b.id)) return;
    if (b.type === 'mine_flag' && reason !== 'migrate') this.removeDugMine(b, reason);
    if (b.starter) {
      // статус «стартовый» переходит к старейшему из оставшихся складов
      let nb = null;
      for (const o of this.buildings.values()) if (o !== b && o.owner === b.owner && o.built && BUILDINGS[o.type] && BUILDINGS[o.type].warehouse && (!nb || o.id < nb.id)) nb = o;
      if (nb) { nb.starter = true; this.updateBuilding(nb); }
    }
    if (b._nav) this.navApply(b, -1);
    this.obs.remove(b);
    this.buildings.delete(b.id);
    if (b.type === 'path') this.rebuildRoads();
    if (b.br) {
      const i = this.world.bridges.indexOf(b.br); if (i >= 0) this.world.bridges.splice(i, 1);
      this.nav.unmarkBridge(b.br, this.world.bridges);
      // юниты и транспорт на снесённом мосту — на ближайший берег
      for (const u of this.units.values()) if (!u.inC && u.elevated !== -1 && !this.nav.walkOk(u.x, u.z)) { const np = this.nav.nearestPassable(u.x, u.z, 36); if (np) { u.x = np[0]; u.z = np[1]; } }
      for (const c of this.carriages.values()) if (!this.nav.walkOk(c.x, c.z)) { const np = this.nav.nearestPassable(c.x, c.z, 36); if (np) { c.x = np[0]; c.z = np[1]; c.goal = null; c.path = null; this.carriageDirty(c); } }
    }
    this.deckApply(b, -1);
    const bdf = BUILDINGS[b.type];
    if (bdf && (bdf.deck || bdf.pile || WALL_TYPES.has(b.type)) && !this._supChk) { this._supChk = true; try { this.supportCheck(); } finally { this._supChk = false; } }
    for (const id of [...b.occupants]) { const u = this.units.get(id); if (u) { this.unelevate(u); u.hp -= 15; if (u.hp <= 0) this.removeUnit(u, null); } }
    if (b.crew) { const u = this.units.get(b.crew); if (u && u.task.type === 'crew') this.setTask(u, { type: 'idle' }); if (u) { u.pinned = false; u.metaDirty = true; } }   // постройка разрушена — закрепление сброшено
    this.emitAll('building:remove', { id: b.id, reason: reason || '' });
    const p = this.players.get(b.owner); if (p) { p.dirtyMe = true; p.dirtySave = true; }
  }
  rebuildRoads() {
    this.nav.road.fill(0);
    for (const b of this.buildings.values()) if (b.type === 'path') this.nav.markRoad(b.x1, b.z1, b.x2, b.z2);
  }
  // ---- второй ярус
  deckApply(b, delta) {
    const def = BUILDINGS[b.type];
    if (!def) return;
    if (b.type === 'ladder') {
      if (!this.ladderN) this.ladderN = new Map();
      if (delta > 0 && b.built && !b._lad) { b._lad = true; this.ladderN.set(b.owner, (this.ladderN.get(b.owner) || 0) + 1); }
      else if (delta < 0 && b._lad) { b._lad = false; this.ladderN.set(b.owner, Math.max(0, (this.ladderN.get(b.owner) || 0) - 1)); }
      return;
    }
    if (def.deck) {
      if (delta > 0 && b.built && !b._deck) { this.deck.addPlatform(b.x, b.z, def.w, def.d, b.rot, b.y); b._deck = true; }
      else if (delta < 0 && b._deck) {
        this.deck.removePlatform(b.x, b.z, def.w, def.d, b.rot, b.y); b._deck = false;
        this.deckCollapse();
      }
    } else if (b.ey !== undefined) {
      if (delta > 0 && this.shouldBlockDeck(b) && !b._dblk) { this.deck.block(def, b.x, b.z, b.rot, 1); b._dblk = true; }
      else if (delta < 0 && b._dblk) { this.deck.block(def, b.x, b.z, b.rot, -1); b._dblk = false; }
    }
  }
  // платформа исчезла: постройки сверху рушатся, юниты падают вниз
  deckCollapse() {
    for (const o of [...this.buildings.values()]) {
      if (o.ey === undefined || !this.buildings.has(o.id)) continue;
      const def = BUILDINGS[o.type];
      const s = def.shape === 'rect' ? this.nav.rectSamples(o.x, o.z, def.w, def.d, o.rot) : this.nav.circleSamples(o.x, o.z, def.r);
      let ok = true;
      for (let i = 0; i < s.length; i += 2) { const c = this.deck.cellAt(s[i], s[i + 1]); if (!c || c.p <= 0) { ok = false; break; } }
      if (!ok) { if (o.store) { this.captureWhLoot(o.x, o.z, o.store, null, true); o.store = emptyRes(); } this.fx({ type: 'dust', x: o.x, z: o.z }); this.removeBuilding(o, 'destroyed'); }
    }
    for (const u of [...this.units.values()]) if (u.elevated === -1 && !u.climb && !this.deck.walkable(u.x, u.z)) this.dropFromDeck(u, 10);
  }
  dropFromDeck(u, dmg = 0) {
    const np = this.nav.nearestPassable(u.x, u.z, 10) || this.nav.nearestPassable(u.x, u.z, 36) || [u.x, u.z];
    u.x = np[0]; u.z = np[1]; u.y = 0; u.elevated = 0; u.climb = null; u.route = null; u.metaDirty = true;
    if (u.goal) this.repath(u);
    if (dmg) { u.hp -= dmg; if (u.hp <= 0) this.removeUnit(u, null); }
  }
  // лестницы игрока: нижняя и верхняя точки, связные области яруса (земля = 0, нижний настил > 0)
  laddersOf(owner) {
    const out = [];
    for (const l of this.buildings.values()) {
      if (l.type !== 'ladder' || !l.built || l.owner !== owner) continue;
      const [ix, iz] = ladderInward(l.rot);
      const tx = l.x + ix * 1.5, tz = l.z + iz * 1.5;
      if (!this.deck.walkable(tx, tz)) continue;
      const ty = this.deck.yAt(tx, tz);
      const bx = l.x - ix * 1.3, bz = l.z - iz * 1.3;
      const gOk = this.nav.walkOk(bx, bz) && !this.wetAt(bx, bz);
      const dY = this.deck.walkable(bx, bz) ? this.deck.yAt(bx, bz) : null;
      let fromComp = -1, by = 0;
      if (dY !== null && dY < ty - 0.4 && (l.by !== undefined || !gOk)) { fromComp = this.deck.comp(bx, bz); by = dY; }
      else if (gOk) { fromComp = 0; by = this.world.groundY(bx, bz); }
      else if (dY !== null && dY < ty - 0.4) { fromComp = this.deck.comp(bx, bz); by = dY; }
      if (fromComp < 0) continue;
      out.push({ kind: 'ladder', l, owner, bx, bz, by, tx, tz, ty, fromComp, toComp: this.deck.comp(tx, tz), comp: this.deck.comp(tx, tz) });
    }
    return out;
  }
  // переходы земля <-> низкие настилы (вровень с берегом или на балках у воды, без лестницы)
  deckGroundLinks() {
    const dv = this.deck.ver, nv = this.nav.ver[0];
    if (this._dgLinks && this._dgLinksVer === dv && this._dgLinksNav === nv) return this._dgLinks;
    this._dgLinksVer = dv; this._dgLinksNav = nv;
    const out = [];
    if (!this.deck.cells.size) { this._dgLinks = out; return out; }
    const seen = new Set();
    const n = this.deck.n;
    for (const [k, c] of this.deck.cells) {
      if (c.p <= 0 || c.blk > 0) continue;
      const i = k % n, j = (k / n) | 0;
      let edge = false;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = this.deck.cells.get(this.deck.key(i + di, j + dj));
        if (!nc || nc.p <= 0 || nc.blk > 0 || Math.abs(nc.y - c.y) > 1.2) { edge = true; break; }
      }
      if (!edge) continue;
      const cx = i + 0.5, cz = j + 0.5;
      if (!this.deck.walkR(cx, cz, 0.35)) continue;
      const comp = this.deck.comp(cx, cz);
      if (!comp) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ac = this.deck.cells.get(this.deck.key(i + di, j + dj));
        if (ac && ac.p > 0 && Math.abs(ac.y - c.y) <= 1.2) continue;
        for (const step of [1.5, 2.5]) {
          const nx = cx + di * step, nz = cz + dj * step;
          if (!this.nav.passable(nx, nz) || this.wetAt(nx, nz)) continue;
          const gy = this.world.groundY(nx, nz);
          if (Math.abs(c.y - gy) > 1.8) continue;
          const nc = this.nav.cellOf(nx, nz);
          const dk = comp + ':' + nc;
          if (seen.has(dk)) break;
          if (this.collides(nx, nz, 0.35)) continue;
          seen.add(dk);
          out.push({ kind: 'walk', owner: null, fromComp: 0, toComp: comp, comp, bx: nx, bz: nz, by: gy, tx: cx, tz: cz, ty: c.y });
          break;
        }
      }
    }
    this._dgLinks = out;
    return out;
  }
  deckLinks(owner) {
    return this.laddersOf(owner).concat(this.deckGroundLinks());
  }
  canReachDeckComp(owner, targetComp) {
    if (!targetComp) return false;
    const links = this.deckLinks(owner);
    const vis = new Set([0]);
    const q = [0];
    while (q.length) {
      const cur = q.shift();
      if (cur === targetComp) return true;
      for (const L of links) {
        if (L.fromComp === cur && !vis.has(L.toComp)) { vis.add(L.toComp); q.push(L.toComp); }
        else if (L.toComp === cur && !vis.has(L.fromComp)) { vis.add(L.fromComp); q.push(L.fromComp); }
      }
    }
    return false;
  }
  // цель на ярусе? (клетка над платформой, а внизу пройти нельзя)
  autoLayer(x, z) { return this.deck.walkable(x, z) && !this.nav.passable(x, z); }
  buildingPublic(b) {
    const o = { id: b.id, owner: b.owner, type: b.type, x: b.x, z: b.z, rot: b.rot, hp: Math.ceil(b.hp), maxHp: b.maxHp, built: b.built, progress: b.progress, open: b.open, level: b.level, crew: b.crew };
    if (b.store) o.fill = sumObj(b.store) / BUILDINGS[b.type].cap;
    if (LINEAR.has(b.type)) Object.assign(o, { x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2 });
    if (b.lad) o.lad = 1;
    if (b.y !== undefined) o.y = b.y;
    if (b.by !== undefined) o.by = b.by;
    if (b.ey !== undefined) o.ey = b.ey;
    if (b.sup !== undefined) o.sup = b.sup;
    if (b.demolish) o.demolish = b.demolish.p / b.demolish.dur;
    if (b.dig) o.dig = b.dig;
    if (b.starter) o.starter = 1;
    if (b.chain) o.chain = b.chain;
    if (b.type === 'cannon' || b.type === 'catapult') o.idle = b.idleCannon ? 1 : 0;
    if (b.type === 'catapult') { o.ammo = b.ammo || 'auto'; o.aim = b.aim; }
    o.burn = b.burnUntil > this.time ? Math.round((b.burnUntil - this.time) * 10) / 10 : 0;
    if (b.type === 'trap') o.trap = b.holdId || b.holdC ? 2 : b.armAt ? 0 : 1;   // 1 — взведён, 2 — держит, 0 — взводится
    if (b.tro) o.tro = b.tro;
    if (b.shieldUntil && b.shieldUntil > Date.now()) {
      o.sh = b.shieldUntil;
      // 0.16: отсчёт защиты идёт только пока владелец в игре; офлайн — защита стоит на паузе
      const op = this.players.get(b.owner);
      o.shp = op && op.online ? 0 : 1; o.shr = b.shieldUntil - Date.now();
    }
    if (b.mine && b.type === 'mine_flag') { o.mx = b.mine.x; o.mz = b.mine.z; }
    // явные null: клиент сливает обновления через Object.assign, иначе старое состояние печи/стройки «залипает»
    if (BUILDINGS[b.type] && BUILDINGS[b.type].furnace) o.smelt = null;
    if (b.type === 'base') o.upg = null;
    if (b.smelt) o.smelt = { r: b.smelt.r, left: b.smelt.left, p: Math.round(b.smelt.p * 100) / 100, busy: b.smelt.busy, wait: b.smelt.paused ? 'paused' : b.smelt.wait, fuel: b.smelt.fuel };
    if (b.upg) o.upg = { to: b.upg.to, p: Math.round(b.upg.p * 1000) / 1000, t: baseUpgradeTime(b.upg.to), n: b.builders ? b.builders.size : 0 };
    return o;
  }
  updateBuilding(b) { b._dirty = true; }
  distToB(b, x, z) {
    const s = this.shapeOf(b);
    if (s.shape === 'rect') {
      const [lx, lz] = rotWorldToLocal(x - b.x, z - b.z, b.rot);
      const qx = Math.max(Math.abs(lx) - s.w / 2, 0), qz = Math.max(Math.abs(lz) - s.d / 2, 0);
      return Math.sqrt(qx * qx + qz * qz);
    }
    return Math.max(0, dist(x, z, b.x, b.z) - s.r);
  }
  approachRaw(b, x, z, pad) {
    const s = this.shapeOf(b);
    if (s.shape === 'rect') {
      let [lx, lz] = rotWorldToLocal(x - b.x, z - b.z, b.rot);
      const hw = s.w / 2 + pad, hd = s.d / 2 + pad;
      const cx = Math.max(-hw, Math.min(hw, lx)), cz = Math.max(-hd, Math.min(hd, lz));
      if (Math.abs(cx) < hw && Math.abs(cz) < hd) { if (hw - Math.abs(cx) < hd - Math.abs(cz)) lx = Math.sign(cx || 1) * hw; else lz = Math.sign(cz || 1) * hd; }
      const px = Math.abs(lx) > hw || Math.abs(cx) === hw ? Math.sign(lx || 1) * hw : cx;
      const pz = Math.abs(lz) > hd || Math.abs(cz) === hd ? Math.sign(lz || 1) * hd : cz;
      const [wx, wz] = rotLocalToWorld(px, pz, b.rot);
      return [b.x + wx, b.z + wz];
    }
    const d = dist(x, z, b.x, b.z) || 1;
    const r = s.r + pad;
    return [b.x + (x - b.x) / d * r, b.z + (z - b.z) / d * r];
  }
  // точка подхода к постройке: если прямой край зажат соседним складом/стеной, ищем ближайшую проходимую точку по периметру
  approachB(b, x, z, pad, probeR = 0.4) {
    const first = this.approachRaw(b, x, z, pad);
    if (b.ey !== undefined || this.nav.passable(first[0], first[1]) && !this.collides(first[0], first[1], probeR, null, b)) return first;
    const s = this.shapeOf(b);
    const rr = (s.shape === 'rect' ? Math.max(s.w, s.d) / 2 : (s.r || 1)) + pad + 0.6;
    let best = first, bd = 1e9;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const pt = this.approachRaw(b, b.x + Math.cos(a) * rr * 2, b.z + Math.sin(a) * rr * 2, pad);
      if (!this.nav.passable(pt[0], pt[1]) || this.collides(pt[0], pt[1], probeR, null, b)) continue;
      const dd = dist(x, z, pt[0], pt[1]);
      if (dd < bd) { bd = dd; best = pt; }
    }
    return best;
  }
  // распределяем атакующих по периметру крупной постройки, чтобы гиганты/спец-юниты не толпились в одной точке
  approachBSpread(b, u, pad) {
    const s = this.shapeOf(b);
    const rr = (s.shape === 'rect' ? Math.max(s.w, s.d) / 2 : (s.r || 1)) + pad + 0.5;
    const baseA = Math.atan2(u.z - b.z, u.x - b.x);
    const slot = ((u.id % 9) - 4) * 0.34;
    const px = b.x + Math.cos(baseA + slot) * rr * 1.6, pz = b.z + Math.sin(baseA + slot) * rr * 1.6;
    return this.approachB(b, px, pz, pad, Math.min(0.65, this.unitCollR(u)));
  }
  // подход строителя к стройке (учитывает постройки на настилах и настилы/лестницы над водой)
  approachForBuild(b, u, r) {
    const s = this.shapeOf(b);
    const rr = (s.shape === 'rect' ? Math.max(s.w, s.d) / 2 : (s.r || 1)) + r + 0.8;
    const slot = ((u.id % 9) - 4) * 0.28;
    if (b.ey !== undefined) {
      let best = null, bd = 1e9;
      for (const pad of [r + 0.35, r + 0.75]) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + slot;
          const pt = this.approachRaw(b, b.x + Math.cos(a) * rr * 2, b.z + Math.sin(a) * rr * 2, pad);
          if (!this.deck.walkable(pt[0], pt[1])) continue;
          const y = this.deck.yAt(pt[0], pt[1]);
          if (y === null || Math.abs(y - b.ey) >= 0.5) continue;
          const dd = dist(u.x, u.z, pt[0], pt[1]);
          if (dd < bd) { bd = dd; best = pt; }
        }
        if (best) return [best[0], best[1], true];
      }
      const nw = this.deck.nearestWalkable(b.x, b.z, 5);
      return nw ? [nw[0], nw[1], true] : [b.x, b.z, true];
    }
    const a = this.approachBSpread(b, u, r + 0.3);
    if (u.elevated !== -1 && this.nav.passable(a[0], a[1]) && !this.wetAt(a[0], a[1]) && !this.collides(a[0], a[1], 0.35, null, b)) {
      return [a[0], a[1], false];
    }
    let best = null, bd = 1e9, bestDeck = false;
    const uComp = u.elevated === -1 ? this.deck.comp(u.x, u.z) : 0;
    for (const pad of [r + 0.35, r + 0.75]) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + slot;
        const pt = this.approachRaw(b, b.x + Math.cos(ang) * rr * 2, b.z + Math.sin(ang) * rr * 2, pad);
        if (this.nav.passable(pt[0], pt[1]) && !this.wetAt(pt[0], pt[1]) && !this.collides(pt[0], pt[1], 0.35, null, b)) {
          const dd = dist(u.x, u.z, pt[0], pt[1]) + (u.elevated === -1 ? 6 : 0);
          if (dd < bd) { bd = dd; best = pt; bestDeck = false; }
        }
        if (this.deck.walkR(pt[0], pt[1], 0.3)) {
          const comp = this.deck.comp(pt[0], pt[1]);
          if ((uComp && comp === uComp) || this.canReachDeckComp(u.owner, comp)) {
            const dd = dist(u.x, u.z, pt[0], pt[1]);
            if (dd < bd) { bd = dd; best = pt; bestDeck = true; }
          }
        }
      }
    }
    return best ? [best[0], best[1], bestDeck] : [a[0], a[1], undefined];
  }
  findFreeSpot(u, x0, z0, maxR = 14) {
    const r = this.unitCollR(u);
    for (const rad of [0.8, 1.5, 2.5, 3.8, 5.5, 8, 11, maxR]) {
      if (rad > maxR) break;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const px = x0 + Math.cos(a) * rad, pz = z0 + Math.sin(a) * rad;
        if (this.nav.walkOk(px, pz) && !this.wetAt(px, pz) && !this.collides(px, pz, r, u)) return [px, pz];
      }
    }
    const np = this.nav.nearestPassable(x0, z0, maxR);
    if (np && !this.collides(np[0], np[1], r * 0.85, u)) return np;
    return null;
  }
  pushUnitsOut(b) {
    for (const u of this.units.values()) {
      if (u.inC || u.elevated) continue;
      const r = this.unitCollR(u);
      if (this.distToB(b, u.x, u.z) < r) {
        const spot = this.findFreeSpot(u, u.x, u.z, 14);
        if (spot) { u.x = spot[0]; u.z = spot[1]; u.goal = null; u.path = null; }
      }
    }
  }

  // ------------------------------------------------------------ транспорт
  makeCarriage(owner, type, x, z, rot) {
    const d = CARRIAGES[type];
    return { id: this.id(), owner, type, x, z, rot, hp: d.hp, maxHp: d.hp, driver: 0, passengers: [], cargo: emptyRes(), cargoN: 0, path: null, pi: 0, goal: null, moving: false, sent: null, pathWait: false, stuck: 0, hits: 0, ram: null };
  }
  carriagePublic(c) {
    const o = { id: c.id, owner: c.owner, type: c.type, x: c.x, z: c.z, rot: c.rot, hp: Math.ceil(c.hp), maxHp: c.maxHp, driver: c.driver, passengers: c.passengers, cargoN: c.cargoN, cargo: c.cargo };
    if (isBallista(c.type)) o.tgt = c.tgt || null;
    if (isRam(c.type)) { o.hits = c.hits || 0; o.rs = c.ram ? c.ram.phase : null; o.tid = c.ram ? c.ram.tid : 0; o.held = c.heldUntil && this.time < c.heldUntil ? 1 : 0; }
    return o;
  }
  // ------------------------------------------------------------ таран
  ramCrew(c) { const a = []; if (c.driver) a.push(c.driver); for (const id of c.passengers) a.push(id); return a; }
  ramCrewN(c) { return (c.driver ? 1 : 0) + c.passengers.length; }
  cmdRamAttack(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid || !isRam(c.type)) return { ok: false, err: 'Таран не найден' };
    const b = this.buildings.get(Number(d.target));
    if (!b || LINEAR.has(b.type)) return { ok: false, err: 'Тараном бьют вражеские постройки' };
    if (b.owner === p.uid) return { ok: false, err: 'Это ваша постройка' };
    if (this.atPeace(p.uid, b.owner)) return { ok: false, err: 'С этим игроком заключён мир — атаковать нельзя' };
    { const sh = this.shieldErr(b); if (sh) return { ok: false, err: sh + ' — атаковать нельзя' }; }
    if (this.attackerShielded(p.uid, null) && this.unitShieldLeft(c) > 0) return { ok: false, err: 'Юниты под защитой не могут атаковать чужие базы и постройки' };
    if (this.ramCrewN(c) < RAM.minCrew) return { ok: false, err: 'Таран поднимают минимум ' + RAM.minCrew + ' юнита: выберите юнитов и нажмите ПКМ по тарану' };
    c.ram = { tid: b.id, phase: 'approach', t: 0, v: 0, tt: 0 };
    c.goal = null; c.path = null; c.pathWait = false;
    this.carriageDirty(c);
    return { ok: true };
  }
  // точка удара по цели и место разбега (центр тарана) перед ней
  ramPlan(c, tgt, vmax) {
    const R = c.ram;
    // после неудачных разгонов заходим с другой стороны цели (поворот точки подхода вокруг цели)
    let vx = c.x, vz = c.z;
    if (R.angOff) { const dx = c.x - tgt.x, dz = c.z - tgt.z, ca = Math.cos(R.angOff), sa = Math.sin(R.angOff); vx = tgt.x + dx * ca - dz * sa; vz = tgt.z + dx * sa + dz * ca; }
    const a = this.approachB(tgt, vx, vz, 0);
    let nx = vx - a[0], nz = vz - a[1];
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    const run = Math.max(2, vmax * RAM.accel / 2 + 1);
    let px = a[0] + nx * (run + RAM.tip), pz = a[1] + nz * (run + RAM.tip);
    for (let d = run + RAM.tip; d >= RAM.tip + 1; d -= 1.5) { px = a[0] + nx * d; pz = a[1] + nz * d; if (!this.collides(px, pz, 1.1, c)) break; }
    R.px = px; R.pz = pz;
  }
  // что под носом тарана: вражеская постройка (бьём её), препятствие ('block') или ничего
  ramHitAt(c, x, z, tgt) {
    if (this.distToB(tgt, x, z) < 0.3) return tgt;
    this.obs.query(x, z, 3, this.tmp2);
    for (const o of this.tmp2) {
      if (o.k !== undefined) {
        if (o.k === K.MINE) { const m = this.world.mines[o.mine]; if (m && mineBlocks(m, x, z, 0.2)) return 'block'; continue; }
        if ((o.amt > 0 || o.k === K.SAPLING) && dist(o.x, o.z, x, z) < (o.cr || 0.5)) return 'block';
        continue;
      }
      if (!o.type || o === tgt || !this.blocks(o)) continue;
      if (this.distToB(o, x, z) < 0.3) return (o.owner !== c.owner && !this.atPeace(c.owner, o.owner) && !this.shieldLeft(o) && !this.attackerShielded(c.owner, null)) ? o : 'block';
    }
    return null;
  }
  breakRam(c) {
    this.fx({ type: 'ramBreak', x: c.x, z: c.z, rot: Math.round(c.rot * 100) / 100, k: c.type });
    this.notify(c.owner, CARRIAGES[c.type].name + ' сломался после ' + RAM.hits + ' ударов', 'warn');
    this.removeCarriage(c);
  }
  updateRam(c, def, dt) {
    if (c.driver && !this.units.has(c.driver)) c.driver = 0;
    const np = c.passengers.filter(id => this.units.has(id));
    if (np.length !== c.passengers.length) c.passengers = np;
    if (!c.driver && c.passengers.length) c.driver = c.passengers.shift();
    const n = this.ramCrewN(c);
    if (n !== c._n) { c._n = n; this.carriageDirty(c); }
    const vmax = ramSpeed(c.type, n);
    const wasMoving = c.moving;
    c.moving = false;
    const held = c.heldUntil && this.time < c.heldUntil;
    if (c.heldUntil && !held) { c.heldUntil = 0; this.carriageDirty(c); }
    if (vmax <= 0) {
      if (c.goal || c.ram) { c.goal = null; c.path = null; if (c.ram) { c.ram = null; this.carriageDirty(c); } }
    } else if (held) {
      if (c.ram && (c.ram.phase === 'charge' || c.ram.phase === 'bounce')) { c.ram.phase = 'back'; c.ram.t = 0; c.ram.v = 0; }
    } else if (c.ram) this.ramStep(c, def, vmax, dt);
    else if (c.goal) {
      const ox = c.x, oz = c.z;
      const done = this.followPath(c, vmax, dt, 1.1);
      const moved = dist(ox, oz, c.x, c.z);
      if (moved > 0.01) { c.moving = true; const p = this.players.get(c.owner); if (p) p.stats.travel += moved; }
      if (done) { c.goal = null; c.path = null; }
    }
    if (!this.carriages.has(c.id)) return;   // сломался
    if (wasMoving !== c.moving) this.carriageDirty(c);
    const crew = this.ramCrew(c);
    for (let i = 0; i < crew.length; i++) {
      const u = this.units.get(crew[i]); if (!u) continue;
      const s = RAM_SEATS[Math.min(i, RAM_SEATS.length - 1)];
      const [wx, wz] = rotLocalToWorld(s[0], s[1], c.rot);
      u.x = c.x + wx; u.z = c.z + wz; u.rot = c.rot;
    }
  }
  ramStep(c, def, vmax, dt) {
    const R = c.ram;
    const tgt = this.buildings.get(R.tid);
    if (!tgt || tgt.owner === c.owner || this.atPeace(c.owner, tgt.owner)) {
      c.ram = null; c.goal = null; c.path = null; this.carriageDirty(c);
      if (!tgt) this.notify(c.owner, 'Цель тарана разрушена. Осталось ударов: ' + (RAM.hits - (c.hits || 0)), 'good');
      return;
    }
    R.tt += dt;
    const sx = Math.sin(R.dir || 0), sz = Math.cos(R.dir || 0);
    switch (R.phase) {
      case 'approach': {
        if (!R.px) { this.ramPlan(c, tgt, vmax); c.goal = { x: R.px, z: R.pz, r: 0.8 }; c.path = null; c.stuck = 0; c.pathWait = true; if (!c._inQ) { c._inQ = true; this.pathQueue.push(c); } }
        const ox = c.x, oz = c.z;
        const done = this.followPath(c, vmax, dt, 1.1);
        if (dist(ox, oz, c.x, c.z) > 0.01) c.moving = true;
        R.t += dt;
        // далёкая цель: время на подход — по расстоянию; если застряли далеко — перепланировать путь
        if (!R.tmax) R.tmax = 25 + dist(c.x, c.z, R.px, R.pz) / Math.max(0.5, vmax) * 2;
        const far = dist(c.x, c.z, R.px, R.pz);
        if (done || far < 1.5 || R.t > R.tmax) {
          c.goal = null; c.path = null;
          if (far > 12 && (R.replan || 0) < 3 && R.t > R.tmax) { R.replan = (R.replan || 0) + 1; R.px = 0; R.t = 0; R.tmax = 0; break; }
          if (far > 12 && done && (R.replan || 0) < 3) { R.replan = (R.replan || 0) + 1; R.px = 0; R.t = 0; R.tmax = 0; break; }
          R.phase = 'aim'; R.t = 0; this.carriageDirty(c);
        }
        break;
      }
      case 'aim': {
        if (this.distToB(tgt, c.x, c.z) > vmax * RAM.accel / 2 + RAM.tip + 10 && (R.replan || 0) < 4) { R.replan = (R.replan || 0) + 1; R.phase = 'approach'; R.px = 0; R.t = 0; R.tmax = 0; break; }
        const a = this.approachB(tgt, c.x, c.z, 0);
        const want = Math.atan2(a[0] - c.x, a[1] - c.z);
        c.rot = lerpAng(c.rot, want, Math.min(1, dt * 7));
        R.t += dt;
        if (R.t >= RAM.aim) { c.rot = want; R.dir = want; R.v = 0; R.phase = 'charge'; R.t = 0; R.dist = 0; this.carriageDirty(c); }
        break;
      }
      case 'charge': {
        R.v = Math.min(vmax, R.v + vmax / RAM.accel * dt);
        const step = R.v * dt;
        const nx = c.x + sx * step, nz = c.z + sz * step;
        const tx = nx + sx * RAM.tip, tz = nz + sz * RAM.tip;
        const hit = this.ramHitAt(c, tx, tz, tgt);
        R.t += dt;
        if (hit && hit !== 'block') {
          const frac = Math.max(0.25, Math.min(1, R.v / vmax));
          this.damage(hit, { t: 'b', id: hit.id }, def.ram.dmg * frac, c.owner, null);
          c.hits = (c.hits || 0) + 1;
          this.fx({ type: 'ramhit', x: tx, z: tz, k: c.type, f: Math.round(frac * 100) / 100 });
          this.carriageDirty(c);
          const p = this.players.get(c.owner); if (p) p.dirtySave = true;
          if (c.hits >= RAM.hits) { this.breakRam(c); return; }
          R.phase = 'bounce'; R.t = 0; R.bv = Math.max(3, R.v * 0.7); R.v = 0; R.blocked = 0;
        } else if (hit === 'block' || this.collides(nx, nz, 1.0, c) || R.t > RAM.accel * 3) {
          R.blocked = (R.blocked || 0) + 1; R.phase = 'back'; R.t = 0; R.v = 0;
          if (R.blocked >= 2 && R.blocked <= 5) {
            // дорогу перекрывает препятствие — новый заход с другой стороны цели
            const k = R.blocked - 1; R.angOff = (k % 2 ? 1 : -1) * 0.7 * Math.ceil(k / 2);
            R.phase = 'approach'; R.px = 0; R.t = 0; R.tmax = 0; R.replan = 0;
          } else if (R.blocked > 5) { c.ram = null; this.carriageDirty(c); this.notify(c.owner, 'Таран не может пробиться к цели — мешают препятствия', 'warn'); }
        } else { c.x = nx; c.z = nz; c.moving = true; }
        break;
      }
      case 'bounce': {
        R.t += dt;
        const sp = R.bv * Math.max(0, 1 - R.t / RAM.bounce);
        const nx = c.x - sx * sp * dt, nz = c.z - sz * sp * dt;
        if (!this.collides(nx, nz, 1.0, c)) { c.x = nx; c.z = nz; c.moving = true; }
        if (R.t >= RAM.bounce) { R.phase = 'back'; R.t = 0; this.carriageDirty(c); }
        break;
      }
      case 'back': {
        const run = Math.max(2, vmax * RAM.accel / 2 + 1);
        const tx = c.x + sx * RAM.tip, tz = c.z + sz * RAM.tip;
        R.t += dt;
        if (this.distToB(tgt, tx, tz) >= run || R.t > 12) { R.phase = 'aim'; R.t = 0; this.carriageDirty(c); break; }
        const sp = vmax * RAM.backSpeed;
        const nx = c.x - sx * sp * dt, nz = c.z - sz * sp * dt;
        if (this.collides(nx, nz, 1.0, c)) { R.phase = 'aim'; R.t = 0; this.carriageDirty(c); break; }
        c.x = nx; c.z = nz; c.moving = true;
        break;
      }
    }
  }
  carriageDirty(c) { c._dirty = true; }
  leaveCarriage(c, u, place = true) {
    if (c.driver === u.id) { c.driver = 0; c.path = null; c.moving = false; }
    const i = c.passengers.indexOf(u.id); if (i >= 0) c.passengers.splice(i, 1);
    u.inC = 0; u.seat = -1; u.metaDirty = true;
    if (place) {
      const np = this.nav.nearestPassable(c.x + (this.rand() - 0.5) * 4, c.z + (this.rand() - 0.5) * 4, 8);
      if (np) { u.x = np[0]; u.z = np[1]; } else { u.x = c.x; u.z = c.z; }
    }
    this.carriageDirty(c);
  }
  removeCarriage(c) {
    for (const id of [c.driver, ...c.passengers]) { const u = this.units.get(id); if (u) { this.leaveCarriage(c, u, true); this.setTask(u, { type: 'idle' }); } }
    if (c.cargoN > 0) this.dropLoot(c.x, c.z, c.cargo);
    this.carriages.delete(c.id);
    this.emitAll('carriage:remove', { id: c.id });
    const p = this.players.get(c.owner); if (p) p.dirtySave = true;
  }

  // ------------------------------------------------------------ лут
  dropLoot(x, z, items) {
    const it = {}; let n = 0;
    for (const k of RES) { const v = Math.floor(items[k] || 0); if (v > 0) { it[k] = v; n += v; } }
    if (n <= 0) return null;
    // объединяем с ближайшей кучей
    for (const l of this.loot.values()) if (dist(l.x, l.z, x, z) < 2.5) {
      for (const k in it) l.items[k] = (l.items[k] || 0) + it[k];
      l.n += n; this.emitAll('loot:update', l); this.worldDirty = true; return l;
    }
    const np = this.nav.nearestPassable(x, z, 6) || [x, z];
    const l = { id: this.id(), x: np[0], z: np[1], items: it, n };
    this.loot.set(l.id, l);
    this.emitAll('loot:add', l);
    this.worldDirty = true;
    return l;
  }

  // ------------------------------------------------------------ задачи юнитов
  setTask(u, task) {
    const t = u.task;
    if (t.type === 'build') { const b = this.buildings.get(t.bid); if (b && b.builders) b.builders.delete(u.id); }
    if (t.type === 'crew') { const b = this.buildings.get(t.bid); if (b && b.crew === u.id) { b.crew = 0; this.updateBuilding(b); } }
    if (t.type === 'attack' && t.gid) { const g = this.groups.get(t.gid); if (g) g.units.delete(u.id); }
    u.task = task;
    u.path = null; u.goal = null; u.pathWait = false; u.acc = 0;
    if (task.type === 'idle') u.st = ST.IDLE;
  }
  orderable(p, ids, allowRiding = false, allowCrew = allowRiding) {
    const out = [], seen = new Set();
    if (!Array.isArray(ids)) return out;
    let skip = 0;
    for (const id of ids.slice(0, 600)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const u = this.units.get(id);
      if (!u || u.owner !== p.uid) continue;
      if (u.inC && !allowRiding) continue;
      // 0.16: юнит у пушки/катапульты занят только ею — другие приказы не выполняет, пока его не снимут
      if (!allowCrew && u.task.type === 'crew') { skip++; continue; }
      out.push(u);
    }
    if (skip) this.notifyOnce(p, 'crewbusy', (skip > 1 ? skip + ' юнита(ов) у орудий' : 'Юнит у орудия') + ' не выполняет других приказов — сначала снимите с пушки/катапульты (кнопка «Снять с орудия»)', 'warn', 8);
    return out;
  }
  // 0.16: снять юнитов с пушек/катапульт
  cmdCrewOff(p, d) {
    let n = 0;
    const list = d && d.bid ? [this.buildings.get(Number(d.bid))].filter(b => b && b.owner === p.uid && b.crew).map(b => b.crew) : d && d.units;
    for (const u of this.orderable(p, list, false, true)) {
      if (u.task.type !== 'crew') continue;
      this.setTask(u, { type: 'idle' }); u.resume = null; u.post = [u.x, u.z];
      n++;
    }
    return n ? { ok: true, n } : { ok: false, err: 'Среди выбранных нет юнитов у орудий' };
  }
  unelevate(u) {
    if (!u.elevated) return;
    const b = this.buildings.get(u.elevated);
    if (b) { const i = b.occupants.indexOf(u.id); if (i >= 0) b.occupants.splice(i, 1); }
    const lad = b ? this.findLadder(b, u.owner) : null;
    const base = lad || b;
    let px = u.x, pz = u.z;
    if (base) { const a = this.approachB(base, u.x + 3, u.z + 3, this.unitR(u) + 0.3); px = a[0]; pz = a[1]; }
    const np = this.nav.nearestPassable(px, pz, 8) || [px, pz];
    u.x = np[0]; u.z = np[1]; u.y = 0; u.elevated = 0; u.metaDirty = true;
  }
  // на башне (слоты) — спускаемся сразу; по ярусу платформ юнит уходит сам (через лестницы)
  prepare(u) { u.postTower = 0; if (u.tclimb) this.endTClimb(u, true); if (u.elevated > 0) this.unelevate(u); }
  // ---- 0.16: подъём на сторожевую башню / спуск (анимация по лестнице на башне)
  towerFoot(b) {
    const rot = b.rot || 0;
    const [fx, fz] = rotLocalToWorld(0, -3.0, rot), [ex, ez] = rotLocalToWorld(0, -2.42, rot);
    let x0 = b.x + fx, z0 = b.z + fz;
    if (!this.nav.walkOk(x0, z0)) { const np = this.nav.nearestPassable(x0, z0, 6); if (np) { x0 = np[0]; z0 = np[1]; } }
    return { x0, z0, ex: b.x + ex, ez: b.z + ez };
  }
  towerSlot(b, i) { const a = i / 4 * Math.PI * 2 + 0.78; return [b.x + Math.cos(a) * 0.9, b.z + Math.sin(a) * 0.9]; }
  // мечник на башне при нападении на базу: спускается по лестнице и вступает в бой; потом вернётся наверх
  towerDown(u, ref) {
    if (!(u.elevated > 0) || u.tclimb || u.task.type === 'crew') return;
    const b = this.buildings.get(u.elevated);
    if (!b || b.type !== 'tower') return;
    const f = this.towerFoot(b), g0 = this.world.height(b.x, b.z);
    u.postTower = b.id;
    u.tclimb = { up: 0, t: 0, dur: 2.0, bid: b.id, sx: u.x, sz: u.z, ex: f.ex, ez: f.ez, x0: f.x0, z0: f.z0, y0: g0, y1: g0 + BUILDINGS.tower.height, rot: Math.atan2(b.x - f.ex, b.z - f.ez), after: ref };
    this.setTask(u, { type: 'idle' });
    u.metaDirty = true;
  }
  stepTClimb(u, dt) {
    const c = u.tclimb;
    const b = this.buildings.get(c.bid);
    if (!b) { this.endTClimb(u, true); return; }
    c.t = Math.min(c.dur, c.t + dt);
    const k = c.t / c.dur, lerp = (a, b2, f) => a + (b2 - a) * Math.max(0, Math.min(1, f));
    u.rot = c.rot;
    if (c.up) {
      // низ лестницы -> вплотную к стене -> вверх по перекладинам -> шаг на площадку
      if (k < 0.1) { u.x = lerp(c.x0, c.ex, k / 0.1); u.z = lerp(c.z0, c.ez, k / 0.1); u.y = c.y0; u.st = ST.MOVE; }
      else if (k < 0.88) { u.x = c.ex; u.z = c.ez; u.y = lerp(c.y0, c.y1, (k - 0.1) / 0.78); u.st = ST.CLIMB; }
      else { u.x = lerp(c.ex, c.sx, (k - 0.88) / 0.12); u.z = lerp(c.ez, c.sz, (k - 0.88) / 0.12); u.y = c.y1; u.st = ST.MOVE; }
    } else {
      if (k < 0.12) { u.x = lerp(c.sx, c.ex, k / 0.12); u.z = lerp(c.sz, c.ez, k / 0.12); u.y = c.y1; u.st = ST.MOVE; }
      else if (k < 0.9) { u.x = c.ex; u.z = c.ez; u.y = lerp(c.y1, c.y0, (k - 0.12) / 0.78); u.st = ST.CLIMB; }
      else { u.x = lerp(c.ex, c.x0, (k - 0.9) / 0.1); u.z = lerp(c.ez, c.z0, (k - 0.9) / 0.1); u.y = c.y0; u.st = ST.MOVE; }
    }
    if (c.t >= c.dur) this.endTClimb(u, false);
  }
  endTClimb(u, abort) {
    const c = u.tclimb;
    u.tclimb = null; u.metaDirty = true;
    const b = this.buildings.get(c.bid);
    if (c.up && !abort && b) {
      u.x = c.sx; u.z = c.sz; u.y = c.y1; u.elevated = b.id; u.st = ST.IDLE;
      u.post = [u.x, u.z]; u.postTower = b.id;
      if (c.back && Number.isFinite(u.postRot)) u.rot = u.postRot;
      else { u.rot = Math.atan2(u.x - b.x, u.z - b.z); u.postRot = u.rot; }
      u.postDeck = false;
      return;
    }
    // спуск закончен (или башни больше нет): на землю у подножия
    if (b) { const i = b.occupants.indexOf(u.id); if (i >= 0) b.occupants.splice(i, 1); }
    let x = c.up ? (abort ? u.x : c.x0) : c.x0, z = c.up ? (abort ? u.z : c.z0) : c.z0;
    const np = this.nav.walkOk(x, z) ? null : this.nav.nearestPassable(x, z, 8);
    if (np) { x = np[0]; z = np[1]; }
    u.x = x; u.z = z; u.y = 0; u.elevated = 0; u.st = ST.IDLE; u.goal = null; u.path = null;
    if (!c.up && !abort && c.after && this.refAlive(c.after)) this.engage(u, c.after);
  }
  // вернуться на пост после боя: на башню — по лестнице, иначе — на место в строю
  backToPost(u) {
    if (u.postTower && !(u.elevated > 0)) {
      const tb = this.buildings.get(u.postTower);
      if (tb && tb.built && tb.owner === u.owner) { this.setTask(u, { type: 'climb', bid: tb.id, lid: 0, back: 1 }); return true; }
      u.postTower = 0;
    }
    if (!u.post) return false;
    this.setTask(u, { type: 'move', auto: true, toPost: true }); this.moveTo(u, u.post[0], u.post[1], 0, !!u.postDeck && this.deck.walkable(u.post[0], u.post[1]));
    return true;
  }
  // layer: true — цель на ярусе платформ, false — на земле, undefined — определить автоматически
  moveTo(u, x, z, stopR = 0, layer) {
    u.route = null; u.ladderCheck = false;
    const onDeck = u.elevated === -1;
    const goalDeck = layer === undefined ? this.autoLayer(x, z) : !!layer;
    if (onDeck || goalDeck) {
      const legs = this.planRoute(u, x, z, stopR, goalDeck);
      if (legs) { u.route = legs; this.startLeg(u); return; }
      if (onDeck) { u.goal = null; u.path = []; return; }   // спуститься некуда — стоим
      const np = this.nav.nearestPassable(x, z, 8); if (np) { x = np[0]; z = np[1]; }
    }
    this.groundMove(u, x, z, stopR);
    if (u.cls !== 'wolf' && ((this.ladderN && this.ladderN.get(u.owner)) || this.deck.cells.size > 0)) u.ladderCheck = true;
  }
  groundMove(u, x, z, stopR) {
    u.goal = { x, z, r: stopR };
    u.path = null; u.pi = 0; u.stuck = 0;
    const d = dist(u.x, u.z, x, z);
    if (d <= stopR + 0.05) { u.path = []; return; }
    if (d < 24 && this.nav.lineClear(u.x, u.z, x, z, Math.max(0.45, this.unitCollR(u))) && this.nav.passable(x, z)) { u.path = [[x, z]]; return; }
    u.pathWait = true;
    if (!u._inQ) { u._inQ = true; this.pathQueue.push(u); }
  }
  deckMove(u, x, z, stopR) {
    u.goal = { x, z, r: stopR, deck: true };
    u.pi = 0; u.stuck = 0; u.pathWait = false;
    if (dist(u.x, u.z, x, z) <= stopR + 0.05) { u.path = []; return; }
    const r = this.deck.findPath(u.x, u.z, x, z, stopR);
    u.path = r ? r.pts : [];
  }
  _navCompAt(x, z, r = 3) {
    this.nav.ensureComp();
    const c = this.nav.cellOf(x, z);
    if (c >= 0 && this.nav.comp[c]) return this.nav.comp[c];
    const np = this.nav.nearestPassable(x, z, r);
    if (!np) return 0;
    const nc = this.nav.cellOf(np[0], np[1]);
    return nc >= 0 ? (this.nav.comp[nc] || 0) : 0;
  }
  _findDeckRoute(sx, sz, startComp, gx, gz, goalComp, stopR, owner, allowSameZero = false) {
    if (startComp === goalComp && !allowSameZero) {
      return startComp > 0 ? [{ t: 'd', x: gx, z: gz, r: stopR }] : null;
    }
    const links = this.deckLinks(owner);
    if (!links.length) return null;
    const startNav = startComp === 0 ? this._navCompAt(sx, sz, 3) : 0;
    const goalNav = goalComp === 0 ? this._navCompAt(gx, gz, 3 + stopR) : 0;
    const edges = [];
    for (const L of links) {
      const nComp = (L.fromComp === 0 || L.toComp === 0) ? this._navCompAt(L.bx, L.bz, 2) : 0;
      const pen = L.kind === 'ladder' ? 10 : 1;
      edges.push({ L, up: true, from: L.fromComp, to: L.toComp, ix: L.bx, iz: L.bz, ox: L.tx, oz: L.tz, nFrom: L.fromComp === 0 ? nComp : 0, nTo: L.toComp === 0 ? nComp : 0, pen });
      edges.push({ L, up: false, from: L.toComp, to: L.fromComp, ix: L.tx, iz: L.tz, ox: L.bx, oz: L.bz, nFrom: L.toComp === 0 ? nComp : 0, nTo: L.fromComp === 0 ? nComp : 0, pen });
    }
    const N = edges.length;
    const bestC = new Float64Array(N).fill(Infinity);
    const prevE = new Int32Array(N).fill(-1);
    const hops = new Int32Array(N).fill(0);
    const done = new Uint8Array(N);
    const pq = [];
    for (let i = 0; i < N; i++) {
      const e = edges[i];
      if (e.from !== startComp) continue;
      if (startComp === 0 && startNav && e.nFrom && e.nFrom !== startNav) continue;
      const d = dist(sx, sz, e.ix, e.iz) + e.pen;
      bestC[i] = d; hops[i] = 1;
      pq.push(i);
    }
    let goalIdx = -1, goalCost = Infinity;
    while (pq.length) {
      let bi = 0;
      for (let k = 1; k < pq.length; k++) if (bestC[pq[k]] < bestC[pq[bi]]) bi = k;
      const u = pq[bi];
      pq.splice(bi, 1);
      if (done[u]) continue;
      done[u] = 1;
      const eu = edges[u], cu = bestC[u];
      if (cu >= goalCost) break;
      if (eu.to === goalComp && (goalComp > 0 || !goalNav || !eu.nTo || eu.nTo === goalNav)) {
        const tot = cu + dist(eu.ox, eu.oz, gx, gz);
        if (tot < goalCost) { goalCost = tot; goalIdx = u; }
      }
      if (hops[u] >= 4) continue;
      for (let v = 0; v < N; v++) {
        if (done[v]) continue;
        const ev = edges[v];
        if (ev.L === eu.L) continue;
        if (ev.from !== eu.to) continue;
        if (eu.to === 0 && eu.nTo && ev.nFrom && eu.nTo !== ev.nFrom) continue;
        const nc = cu + dist(eu.ox, eu.oz, ev.ix, ev.iz) + ev.pen;
        if (nc < bestC[v]) { bestC[v] = nc; prevE[v] = u; hops[v] = hops[u] + 1; pq.push(v); }
      }
    }
    if (goalIdx < 0) return null;
    const seq = [];
    for (let cur = goalIdx; cur !== -1; cur = prevE[cur]) seq.push(edges[cur]);
    seq.reverse();
    const legs = [];
    for (const e of seq) {
      legs.push(e.from === 0 ? { t: 'g', x: e.ix, z: e.iz, r: 0.4 } : { t: 'd', x: e.ix, z: e.iz, r: 0.4 });
      if (e.L.kind === 'ladder') legs.push({ t: 'c', lid: e.L.l.id, up: e.up, toDeck: e.to > 0 });
      else legs.push({ t: 'w', bx: e.L.bx, bz: e.L.bz, by: e.L.by, tx: e.L.tx, tz: e.L.tz, ty: e.L.ty, up: e.up });
    }
    legs.push(goalComp > 0 ? { t: 'd', x: gx, z: gz, r: stopR } : { t: 'g', x: gx, z: gz, r: stopR });
    return { legs, seq, est: goalCost };
  }
  // маршрут между ярусами: участки по земле, по платформам и подъёмы/спуски по лестницам и низким краям настилов
  planRoute(u, gx, gz, stopR, goalDeck) {
    const onDeck = u.elevated === -1;
    const startComp = onDeck ? (this.deck.comp(u.x, u.z) || 0) : 0;
    const goalComp = goalDeck ? (this.deck.comp(gx, gz) || 0) : 0;
    if (startComp === goalComp) return startComp > 0 ? [{ t: 'd', x: gx, z: gz, r: stopR }] : null;
    const res = this._findDeckRoute(u.x, u.z, startComp, gx, gz, goalComp, stopR, u.owner, false);
    return res ? res.legs : null;
  }
  // по земле: не выгоднее ли через стену по лестницам или по настилам через реку?
  ladderClimbCost(L, sp) { return (Math.abs((L.ty ?? 3.2) - (L.by ?? this.world.height(L.bx, L.bz))) / 2.4 + 0.5) * sp + 8; }
  pathLen(sx, sz, r) { if (!r || !r.pts) return Infinity; let len = 0, px = sx, pz = sz; for (const q of r.pts) { len += dist(px, pz, q[0], q[1]); px = q[0]; pz = q[1]; } return len; }
  ladderShortcut(u, groundLen, groundOk = true) {
    const g = u.goal; if (!g) return null;
    const res = this._findDeckRoute(u.x, u.z, 0, g.x, g.z, 0, g.r || 0, u.owner, true);
    if (!res || !res.seq.length) return null;
    const hasLadder = res.seq.some(e => e.L.kind === 'ladder');
    const need = (c) => groundOk ? (hasLadder ? c < groundLen * 0.67 - 12 : c < groundLen * 0.85 - 6) : true;
    if (groundOk && !need(res.est)) return null;
    // проверяем крайние наземные участки и первый ярус реальными путями
    const first = res.seq[0], last = res.seq[res.seq.length - 1];
    const r1 = this.nav.findPath(u.x, u.z, first.ix, first.iz, 0.5, 9000);
    const r3 = this.nav.findPath(last.ox, last.oz, g.x, g.z, g.r || 0, 9000);
    if (!r1 || !r1.complete || !r3 || !r3.complete) return null;
    if (res.seq.length === 2 && first.to === last.from) {
      const r2 = this.deck.findPath(first.ox, first.oz, last.ix, last.iz, 0.4);
      if (!r2) return null;
      const sp = this.speedOf ? Math.max(3, this.speedOf(u)) : 7;
      const climbC = (first.L.kind === 'ladder' ? this.ladderClimbCost(first.L, sp) : 1) + (last.L.kind === 'ladder' ? this.ladderClimbCost(last.L, sp) : 1);
      const realLen = this.pathLen(u.x, u.z, r1) + (r2.len || this.pathLen(first.ox, first.oz, r2)) + this.pathLen(last.ox, last.oz, r3) + climbC;
      if (!need(realLen)) return null;
    }
    return res.legs;
  }
  startLeg(u) {
    const leg = u.route && u.route.shift();
    if (!u.route || !u.route.length) u.route = null;
    if (!leg) return false;
    if (leg.t === 'g') this.groundMove(u, leg.x, leg.z, leg.r);
    else if (leg.t === 'd') this.deckMove(u, leg.x, leg.z, leg.r);
    else if (leg.t === 'w') {
      const ty = this.deck.yAt(leg.tx, leg.tz) ?? leg.ty;
      const x0 = leg.up ? leg.bx : leg.tx, z0 = leg.up ? leg.bz : leg.tz, y0 = leg.up ? leg.by : ty;
      const x1 = leg.up ? leg.tx : leg.bx, z1 = leg.up ? leg.tz : leg.bz, y1 = leg.up ? ty : leg.by;
      if (!this.deck.walkable(leg.tx, leg.tz)) { u.route = null; u.goal = null; if (u.elevated === -1) this.dropFromDeck(u, 0); return false; }
      const sp = Math.max(3, this.speedOf ? this.speedOf(u) : 7);
      u.climb = { walk: true, x0, z0, y0, x1, z1, y1, t: 0, dur: Math.max(0.12, dist(x0, z0, x1, z1) / sp), up: leg.up, toDeck: leg.up, rot: Math.atan2(x1 - x0, z1 - z0) };
      u.elevated = -1; u.metaDirty = true;
      u.goal = { x: x1, z: z1, r: 0.5 }; u.path = []; u.pathWait = false;
    } else if (leg.t === 'c') {
      const l = this.buildings.get(leg.lid);
      if (!l) { u.route = null; u.goal = null; return false; }
      const [ix, iz] = ladderInward(l.rot);
      const tx = l.x + ix * 1.5, tz = l.z + iz * 1.5, bx = l.x - ix * 1.3, bz = l.z - iz * 1.3;
      const ty = this.deck.yAt(tx, tz) ?? (l.y || 3.2);
      const by = (this.deck.walkable(bx, bz) && (this.deck.yAt(bx, bz) < ty - 0.4) && (l.by !== undefined || !this.nav.walkOk(bx, bz) || this.wetAt(bx, bz))) ? this.deck.yAt(bx, bz) : this.world.groundY(bx, bz);
      if (!this.deck.walkable(tx, tz)) { u.route = null; u.goal = null; if (u.elevated === -1) this.dropFromDeck(u, 0); return false; }
      // лестница стоит вплотную к платформе: юнит поднимается вдоль неё
      u.climb = leg.up ? { x0: bx, z0: bz, y0: by, x1: tx, z1: tz, y1: ty, t: 0, up: true, toDeck: true } : { x0: tx, z0: tz, y0: ty, x1: bx, z1: bz, y1: by, t: 0, up: false, toDeck: !!leg.toDeck };
      u.climb.dur = Math.abs(ty - by) / 2.4 + 0.5;
      u.climb.ex = l.x + ix * 0.45; u.climb.ez = l.z + iz * 0.45;
      u.climb.rot = Math.atan2(ix, iz);
      u.elevated = -1; u.metaDirty = true;
      u.goal = { x: u.climb.x1, z: u.climb.z1, r: 0.5 }; u.path = []; u.pathWait = false;
    }
    return true;
  }
  stepClimb(u, dt) {
    const c = u.climb;
    c.t = Math.min(c.dur, c.t + dt);
    const k = c.t / c.dur, cl = (v) => Math.max(0, Math.min(1, v));
    if (c.walk) {
      u.x = c.x0 + (c.x1 - c.x0) * k;
      u.z = c.z0 + (c.z1 - c.z0) * k;
      u.y = c.y0 + (c.y1 - c.y0) * k;
      u.rot = c.rot;
      u.st = ST.MOVE;
    } else {
      // низ -> край платформы (по лестнице) -> на настил; спуск — в обратном порядке
      let ax, az, bx, bz, f;
      if (c.up) { if (k < 0.85) { ax = c.x0; az = c.z0; bx = c.ex; bz = c.ez; f = k / 0.85; } else { ax = c.ex; az = c.ez; bx = c.x1; bz = c.z1; f = (k - 0.85) / 0.15; } u.y = c.y0 + (c.y1 - c.y0) * cl((k - 0.05) / 0.8); }
      else { if (k < 0.15) { ax = c.x0; az = c.z0; bx = c.ex; bz = c.ez; f = k / 0.15; } else { ax = c.ex; az = c.ez; bx = c.x1; bz = c.z1; f = (k - 0.15) / 0.85; } u.y = c.y0 + (c.y1 - c.y0) * cl((k - 0.15) / 0.8); }
      u.x = ax + (bx - ax) * f; u.z = az + (bz - az) * f;
      u.rot = c.rot;
      u.st = ST.CLIMB;
    }
    if (c.t >= c.dur) {
      u.climb = null;
      u.x = c.x1; u.z = c.z1;
      if (c.toDeck) {
        if (this.deck.walkable(u.x, u.z)) { u.elevated = -1; u.y = this.deck.yAt(u.x, u.z) ?? c.y1; }
        else { this.dropFromDeck(u, 0); return; }
      }
      else { u.elevated = 0; u.y = 0; const np = this.nav.passable(u.x, u.z) ? null : this.nav.nearestPassable(u.x, u.z, 4); if (np) { u.x = np[0]; u.z = np[1]; } }
      u.metaDirty = true;
      if (u.route) this.startLeg(u); else u.goal = null;
    }
  }
  formation(units, x, z) {
    const out = [];
    let ring = 0, idx = 0, inRing = 1;
    for (let i = 0; i < units.length; i++) {
      if (i === 0) { out.push([x, z]); continue; }
      if (idx >= inRing) { ring++; idx = 0; inRing = Math.floor(ring * 6.2); }
      const a = idx / inRing * Math.PI * 2 + ring * 0.6, r = ring * 1.5 * Math.max(1, units[i].scale * 0.8);
      out.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
      idx++;
    }
    return out;
  }

  // строй на платформе: только по свободным клеткам настила того же яруса, ближайшие к точке, с шагом ~1.3 бл. — без кучи в одной точке
  deckFormation(units, x, z) {
    const D = this.deck;
    let cx = x, cz = z;
    if (!D.walkable(cx, cz)) { const q = D.nearestWalkable(cx, cz, 3); if (q) { cx = q[0]; cz = q[1]; } }
    const comp = D.comp(cx, cz), y0 = D.yAt(cx, cz);
    const need = units.length, pts = [];
    const sp = 1.3 * Math.max(1, ...units.map(u => (u.scale || 1) * 0.8));
    for (let R = 4; pts.length < need && R <= 40; R += 6) {
      pts.length = 0;
      const N = Math.ceil(R / sp);
      for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
        const px = cx + (i + (j & 1) * 0.5) * sp, pz = cz + j * sp * 0.866;
        const dd = Math.hypot(px - cx, pz - cz); if (dd > R) continue;
        if (!D.walkR(px, pz, 0.45) || D.comp(px, pz) !== comp) continue;
        const py = D.yAt(px, pz); if (py === null || Math.abs(py - y0) > 0.6) continue;
        pts.push([px, pz, dd]);
      }
    }
    pts.sort((a, b) => a[2] - b[2]);
    const out = [];
    for (let i = 0; i < need; i++) out.push(pts.length ? [pts[Math.min(i, pts.length - 1)][0], pts[Math.min(i, pts.length - 1)][1]] : [cx, cz]);
    return out;
  }
  cmdMove(p, d) {
    // закреплённые остаются на посту; не закреплённый расчёт орудия по-прежнему занят только орудием
    const allM = this.orderable(p, d.units, false, true);
    let pinnedN = 0;
    const us = allM.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });
    const x = Number(d.x), z = Number(d.z);
    if (!isFinite(x) || !isFinite(z)) return { ok: false };
    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };
    if (pinnedN) this.notify(p.uid, 'Закреплённые юниты остаются на посту (пропущено: ' + pinnedN + ')', 'info');
    const deck = d.deck ? (this.deck.walkable(x, z) || !!this.deck.nearestWalkable(x, z, 1.5)) : this.autoLayer(x, z);
    const pos = deck ? this.deckFormation(us, x, z) : this.formation(us, x, z);
    us.forEach((u, i) => {
      let [px, pz] = pos[i];
      if (deck && !this.deck.walkable(px, pz)) { const q = this.deck.nearestWalkable(px, pz, 6); if (q) { px = q[0]; pz = q[1]; } else { px = x; pz = z; } }
      this.prepare(u); this.setTask(u, { type: 'move', tx: px, tz: pz, deck: !!deck }); this.moveTo(u, px, pz, 0, deck);
      if (u.guard) { u.post = [px, pz]; u.postDeck = deck; }
    });
    return { ok: true };
  }
  cmdStop(p, d) {
    for (const u of this.orderable(p, d.units)) { this.setTask(u, { type: 'idle' }); u.resume = null; u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; }
    return { ok: true };
  }
  cmdHome(p, d) {
    const b = this.base(p);
    if (!b) return { ok: false, err: 'Нет базы' };
    const allH = this.orderable(p, d.units, false, true);
    let pinnedN = 0;
    const us = allH.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });
    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };
    const pos = this.formation(us, b.x, b.z + BASE_RADIUS + 4);
    us.forEach((u, i) => { this.prepare(u); this.setTask(u, { type: 'move', tx: pos[i][0], tz: pos[i][1], deck: false }); this.moveTo(u, pos[i][0], pos[i][1], 0); u.post = [pos[i][0], pos[i][1]]; });
    return { ok: true };
  }
  // множитель добычи: осколки Камня Сердца + древний монумент
  gatherMul(uid) {
    const p = this.players.get(uid);
    let m = 1 + shardBonus(p ? p.shards : 0).gather;
    if (this.monument && this.monument.holder === uid) m += this.monBonus();
    return m;
  }
  monBonus() { return monumentBonus(Number(process.env.WIPE_END) || WIPE_END, Date.now(), this.finalActive()); }
  gatherRate(u, r) {
    const res = nodeRes(r);
    if (!res) return 0;
    const cls = UNIT_CLASS[u.cls];
    const it = u.hand ? ITEMS[u.hand] : null;
    let tool = 0;
    if (res === 'wood') {
      if (it && it.kind === 'pickaxe') return 0;   // киркой деревья не рубят
      tool = it && it.kind === 'axe' ? it.mul : 0;
    } else if (res !== 'food') {
      tool = it && it.kind === 'pickaxe' ? it.mul : 0;
      const need = PICK_NEED[res];
      if (need && !(it && it.kind === 'pickaxe' && it.tier >= need)) return 0;   // изумруды — от железной кирки, алмазы — от изумрудной
    }
    if (cls.noTools) return cls.gather + tool;
    if (res === 'wood') return tool || HAND_WOOD_RATE;
    if (res === 'food') return HAND_FOOD_RATE;
    return tool;
  }
  cmdGather(p, d) {
    const us = this.orderable(p, d.units);
    if (!Array.isArray(d.targets)) return { ok: false };
    const max = baseTargets(this.level(p));
    const targets = [];
    let closed = 0;
    for (const id of d.targets.slice(0, max)) { const r = this.world.resources[id]; if (this.resAlive(r)) { if (this.mineOpen(r)) targets.push(r.id); else closed++; } }
    if (!targets.length && Array.isArray(d.queue)) for (const id of d.queue) { if (targets.length >= max) break; const r = this.world.resources[id]; if (Number.isInteger(id) && this.resAlive(r) && this.mineOpen(r) && !targets.includes(id)) targets.push(id); }
    if (!targets.length) return { ok: false, err: closed ? 'Шахта ещё не восстановилась — копать можно с ' + Math.round(MINE_MIN_FILL * 100) + '% запаса' : 'Нет доступных целей' };
    if (closed) this.notify(p.uid, 'Шахт пропущено: ' + closed + ' — их копают с ' + Math.round(MINE_MIN_FILL * 100) + '% запаса', 'warn');
    // очередь: остальные выделенные объекты берутся в работу по мере истощения текущих (одновременно — не больше лимита целей)
    const queue = [];
    if (Array.isArray(d.queue)) for (const id of d.queue.slice(0, 800)) { if (!Number.isInteger(id) || targets.includes(id) || queue.includes(id)) continue; const r = this.world.resources[id]; if (this.resAlive(r) && this.mineOpen(r)) queue.push(id); }
    const needPick = targets.concat(queue).some(id => { const r = this.world.resources[id]; return NODE[r.k].pick; });
    let rejected = 0;
    for (const u of us) {
      const valid = targets.filter(id => this.gatherRate(u, this.world.resources[id]) > 0);
      const vq = queue.filter(id => this.gatherRate(u, this.world.resources[id]) > 0);
      while (valid.length < max && vq.length) valid.push(vq.shift());
      if (!valid.length) { rejected++; continue; }
      this.prepare(u);
      const hasMine = valid.concat(vq).some(id => this.world.resources[id].k === K.MINE);
      this.setTask(u, { type: 'gather', targets: valid, queue: vq, max, cur: 0, phase: 'pick', mine: hasMine || undefined });
    }
    if (rejected && needPick) {
      const needs = targets.concat(queue).map(id => PICK_NEED[nodeRes(this.world.resources[id])] || 0);
      const top = Math.max(0, ...needs);
      const pickWhy = {
        2: ' (золотую руду добывают каменной киркой или лучше; деревянной — только камень и железо)',
        3: ' (изумрудную руду — киркой от железной)',
        5: ' (алмазы добывают только изумрудной киркой или лучше)',
        6: ' (обсидиан добывают алмазной киркой или лучше)'
      };
      if (top) this.notify(p.uid, 'Нужна ' + PICK_NEED_NAME[top] + ' кирка или лучше' + (pickWhy[top] || '') + '. Не могут: ' + rejected, 'warn');
      else this.notify(p.uid, 'Юниты без кирки не могут добывать камень и руду (' + rejected + ')', 'warn');
    } else if (rejected) this.notify(p.uid, 'Киркой нельзя рубить деревья — дайте топор или снимите кирку (' + rejected + ')', 'warn');
    return { ok: true };
  }

  // ------------------------------------------------------------ бой
  refAlive(ref) {
    if (!ref) return null;
    if (ref.t === 'u') { const u = this.units.get(ref.id); return u && (!u.inC || ref.forceInC) ? u : null; }
    if (ref.t === 'b') { const b = this.buildings.get(ref.id); return b && !LINEAR.has(b.type) ? b : null; }
    if (ref.t === 'c') return this.carriages.get(ref.id) || null;
    return null;
  }
  isEnemyRef(p, ref) {
    const e = this.refAlive(ref);
    if (!e) return false;
    if (ref.t === 'b' && this.shieldLeft(e) > 0) return false;   // под защитой новичка/нового аванпоста
    if ((ref.t === 'u' || ref.t === 'c') && this.safeFrom(e, p.uid)) return false;   // юниты новой базы под защитой
    return e.owner !== p.uid && (e.owner === WILD || !this.atPeace(p.uid, e.owner));
  }
  attackerShielded(ownerUid, attackerUnit) {
    if (this.finalActive()) return false;
    if (attackerUnit) return this.unitShieldLeft(attackerUnit) > 0;
    if (!ownerUid || ownerUid === WILD) return false;
    const p = this.players.get(ownerUid);
    const base = p && this.base(p);
    return !!(base && base.shieldUntil && base.shieldUntil > Date.now());
  }
  // защита от атак (мс реального времени): новая основная база — вся база в её радиусе, достроенный аванпост — он сам
  shieldLeft(b) {
    if (!b || this.finalActive()) return 0;
    const now = Date.now();
    if (b.shieldUntil && b.shieldUntil > now) return b.shieldUntil - now;
    if (BUILDINGS[b.type] && BUILDINGS[b.type].outpost) return 0;
    const p = this.players.get(b.owner); if (!p) return 0;
    const base = this.base(p);
    if (!base || !base.shieldUntil || base.shieldUntil <= now || base === b) return 0;
    return dist(b.x, b.z, base.x, base.z) <= buildRadius(base.level) + 4 ? base.shieldUntil - now : 0;
  }
  shieldErr(b) {
    const ms = this.shieldLeft(b); if (ms <= 0) return null;
    const m = Math.ceil(ms / 60000);
    const out = BUILDINGS[b.type] && BUILDINGS[b.type].outpost;
    const op = this.players.get(b.owner), off = !op || !op.online;
    return (out ? 'Новый аванпост' : 'Новая база') + ' под защитой от атак ещё ' + (m >= 60 ? Math.floor(m / 60) + ' ч ' + (m % 60) + ' мин' : m + ' мин') + (off ? ' (владелец не в сети — отсчёт защиты стоит)' : '');
  }
  // защита юнитов новой базы (мс): SHIELD.units с момента появления основной базы, только в радиусе SHIELD.unitRange от неё
  unitShieldLeft(o) {
    if (!o || o.cls === 'wolf' || !o.owner || o.owner === WILD || this.finalActive()) return 0;
    const p = this.players.get(o.owner); if (!p) return 0;
    const base = this.base(p);
    if (!base || !base.shieldUntil) return 0;
    const until = base.shieldUntil - SHIELD.base * 1000 + SHIELD.units * 1000, now = Date.now();
    if (until <= now) return 0;
    return dist(o.x, o.z, base.x, base.z) <= SHIELD.unitRange ? until - now : 0;
  }
  // юнита/повозку o нельзя атаковать игроку attacker (волков и чужих зверей защита не касается)
  safeFrom(o, attacker) {
    if (!attacker || attacker === WILD || attacker === o.owner || !this.players.has(attacker)) return false;
    return this.unitShieldLeft(o) > 0;
  }
  unitShieldErr(o) {
    const ms = this.unitShieldLeft(o); if (ms <= 0) return null;
    const m = Math.ceil(ms / 60000);
    const op = this.players.get(o.owner), off = !op || !op.online;
    return 'Юниты новой базы под защитой ещё ' + (m >= 60 ? Math.floor(m / 60) + ' ч ' + (m % 60) + ' мин' : m + ' мин') + ' (пока они ближе ' + SHIELD.unitRange + ' блоков к своей базе' + (off ? '; владелец не в сети — отсчёт стоит' : '') + ')';
  }
  // вокруг монумента строить нельзя (его круг + размер постройки)
  monBlockErr(x, z, rr) {
    const M = this.monument; if (!M) return null;
    return dist(x, z, M.x, M.z) < MONUMENT.r + rr ? 'Рядом с монументом строить нельзя (круг ' + MONUMENT.r + ' блоков вокруг него свободен)' : null;
  }
  cmdAttack(p, d) {
    const allA = this.orderable(p, d.units, false, true);
    let pinnedN = 0;
    const us = allA.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });   // закреплённые остаются на посту
    if (!Array.isArray(d.targets)) return { ok: false };
    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };
    if (pinnedN) this.notify(p.uid, 'Закреплённые юниты остаются на посту (пропущено: ' + pinnedN + ')', 'info');
    const targets = [];
    for (const t of d.targets.slice(0, 500)) {
      const ref = { t: t.t, id: t.id };
      if (['u', 'b', 'c'].indexOf(ref.t) < 0) continue;
      if (this.isEnemyRef(p, ref)) targets.push(ref);
    }
    if (!targets.length) {
      const peaceful = d.targets.some(t => { const e = this.refAlive({ t: t.t, id: t.id }); return e && e.owner !== p.uid && this.atPeace(p.uid, e.owner); });
      let sh = null; for (const t of d.targets) { const e = this.refAlive({ t: t.t, id: t.id }); if (!e || e.owner === p.uid) continue; if ((sh = t.t === 'b' ? this.shieldErr(e) : this.safeFrom(e, p.uid) ? this.unitShieldErr(e) : null)) break; }
      return { ok: false, err: peaceful ? 'С этим игроком заключён мир — атаковать нельзя' : sh ? sh + ' — атаковать нельзя' : 'Выберите вражеские цели' };
    }
    if (us.length && targets.every(r => r.t === 'b') && us.every(u => this.unitShieldLeft(u) > 0)) {
      return { ok: false, err: 'Юниты под защитой не могут атаковать чужие базы и постройки' };
    }
    if (!us.length) return { ok: false, err: 'Нет выбранных юнитов' };
    const gid = this.id();
    const foes = new Set(); for (const r of targets) { const e = this.refAlive(r); if (e) foes.add(e.owner); }
    const g = { id: gid, owner: p.uid, units: new Set(), targets, next: 0, foes };
    this.groups.set(gid, g);
    for (const u of us) { this.prepare(u); this.setTask(u, { type: 'attack', gid, cur: null }); g.units.add(u.id); }
    this.assignGroup(g);
    return { ok: true };
  }
  armorOf(e) { if (e.bk) return BOSSES[e.bk].armor || 0; return e.armor ? ITEMS[e.armor].reduce : 0; }
  unitDmg(u) {
    if (u.cls === 'wolf') return WOLF.dmg * (this.night ? DAY.wolfDmg : 1);
    if (u.bk) return BOSSES[u.bk].punch;
    const it = u.hand ? ITEMS[u.hand] : null;
    const base = it && it.dmg ? it.dmg : (UNIT_CLASS[u.cls] && UNIT_CLASS[u.cls].baseDmg) || HAND_DAMAGE;
    const op = this.players.get(u.owner);
    let d = base * (1 + UNIT_CLASS[u.cls].dmg) * (1 + RANK_DMG * (u.rank || 0)) * (1 + shardBonus(op ? op.shards : 0).dmg);
    if (it && it.kind === 'bow' && u.elevated) d *= 1.25;
    return d;
  }
  unitRange(u) {
    const it = u.hand ? ITEMS[u.hand] : null;
    if (it && it.kind === 'bow') return it.range * (u.elevated ? 1.5 : 1);
    return MELEE_REACH * Math.max(1, u.scale * 0.85);
  }
  isRanged(u) { const it = u.hand ? ITEMS[u.hand] : null; return !!(it && it.kind === 'bow'); }
  entR(e) { if (e.cls !== undefined) return this.unitR(e); if (e.passengers) return isRam(e.type) ? 0.6 : CARRIAGES[e.type].r; return 0; }
  distTo(u, e) {
    if (e.passengers && isRam(e.type)) {
      // таран длинный: расстояние до бревна, а не до центра
      const sx = Math.sin(e.rot), sz = Math.cos(e.rot);
      const t = Math.max(-RAM.len / 2, Math.min(RAM.len / 2, (u.x - e.x) * sx + (u.z - e.z) * sz));
      return dist(u.x, u.z, e.x + sx * t, e.z + sz * t) - this.unitR(u) - 0.6;
    }
    if (e.type && this.buildings.has(e.id) && this.buildings.get(e.id) === e) return this.distToB(e, u.x, u.z) - this.unitR(u);
    return dist(u.x, u.z, e.x, e.z) - this.unitR(u) - this.entR(e);
  }
  canHit(u, ref, e) {
    if (ref.t === 'u' && e.elevated && !this.isRanged(u) && u.elevated !== e.elevated) return false;
    return true;
  }
  assignGroup(g) {
    g.next = this.time + 1;
    const alive = [];
    for (const ref of g.targets) { const e = this.refAlive(ref); if (e) alive.push({ ref, e }); }
    g.targets = alive.map(a => a.ref);
    const units = [...g.units].map(id => this.units.get(id)).filter(Boolean);
    if (!alive.length && units.length && g.foes && g.foes.size && (g.hunt || 0) < 40) {
      // цели убиты/исчезли, а остальные враги разбегаются — продолжаем преследовать тех, кто рядом
      const found = new Map();
      for (const u of units) {
        const near = this.uhash.query(u.x, u.z, 20, this.tmp3);
        for (let i = 0; i < near.length; i++) {
          const o = near[i];
          if (o.inC || o.owner === g.owner || !g.foes.has(o.owner) || found.has(o.id) || this.safeFrom(o, g.owner)) continue;
          found.set(o.id, o);
        }
        if (found.size >= 12) break;
      }
      if (found.size) {
        g.hunt = (g.hunt || 0) + 1;
        for (const o of found.values()) { const ref = { t: 'u', id: o.id }; alive.push({ ref, e: o }); g.targets.push(ref); }
      }
    }
    if (!alive.length || !units.length) {
      for (const u of units) {
        this.setTask(u, { type: 'idle' });
        if (u.guard && u.post && !u.resume) { this.setTask(u, { type: 'move', auto: true, toPost: true }); this.moveTo(u, u.post[0], u.post[1], 0, !!u.postDeck && this.deck.walkable(u.post[0], u.post[1])); }
      }
      this.groups.delete(g.id);
      return;
    }
    const keyOf = (r) => r.t + r.id;
    const byKey = new Map(); for (const a of alive) byKey.set(keyOf(a.ref), a);
    const usable = (u, a) => this.canHit(u, a.ref, a.e);
    if (units.length < alive.length) {
      // сохраняем текущую живую цель юнита, чтобы при выборе нескольких построек юниты не бегали туда-сюда
      const free = new Set();
      const kept = new Map();
      for (const u of units) {
        const k = u.task && u.task.cur ? keyOf(u.task.cur) : null;
        const a = k ? byKey.get(k) : null;
        if (a && usable(u, a)) kept.set(k, (kept.get(k) || 0) + 1);
        else { if (u.task) u.task.cur = null; free.add(u); }
      }
      if (free.size) {
        const scored = alive.map(a => {
          const isU = a.ref.t === 'u';
          const ehp = isU ? a.e.hp / (1 - this.armorOf(a.e)) : a.e.hp * 3;
          const threat = isU ? this.unitDmg(a.e) / ATTACK_INTERVAL : 0.5;
          return { a, ehp, score: threat / Math.max(1, ehp) };
        }).sort((x, y) => y.score - x.score);
        for (const s of scored) {
          if (!free.size) break;
          if (kept.get(keyOf(s.a.ref))) continue;
          let budget = s.ehp;
          const cand = [...free].filter(u => usable(u, s.a)).sort((u1, u2) => dist(u1.x, u1.z, s.a.e.x, s.a.e.z) - dist(u2.x, u2.z, s.a.e.x, s.a.e.z));
          for (const u of cand) {
            if (budget <= 0) break;
            u.task.cur = s.a.ref; free.delete(u);
            budget -= this.unitDmg(u) * 4;
          }
        }
        for (const u of free) {
          const cand = scored.filter(s => usable(u, s.a)).sort((x, y) => dist(u.x, u.z, x.a.e.x, x.a.e.z) - dist(u.x, u.z, y.a.e.x, y.a.e.z));
          u.task.cur = cand[0] ? cand[0].a.ref : null;
        }
      }
    } else {
      // своих больше: сохраняем живую цель юнита (без скачков раз в секунду), новых распределяем по остальным целям
      const taken = new Map();
      const unassigned = [];
      for (const u of units) {
        const k = u.task && u.task.cur ? keyOf(u.task.cur) : null;
        const a = k ? byKey.get(k) : null;
        if (a && usable(u, a)) { taken.set(k, (taken.get(k) || 0) + 1); }
        else { if (u.task) u.task.cur = null; unassigned.push(u); }
      }
      for (const u of unassigned) {
        let best = null, bd = 1e9;
        for (const a of alive) {
          if (!usable(u, a)) continue;
          const load = taken.get(keyOf(a.ref)) || 0;
          const dd = dist(u.x, u.z, a.e.x, a.e.z) + load * 25 + (a.e.hp / (a.e.maxHp || 1)) * 5;
          if (dd < bd) { bd = dd; best = a; }
        }
        u.task.cur = best ? best.ref : null;
        if (best) taken.set(keyOf(best.ref), (taken.get(keyOf(best.ref)) || 0) + 1);
      }
    }
    for (const u of units) if (!u.task.cur) { this.setTask(u, { type: 'idle' }); }
  }
  damage(e, ref, amount, attackerOwner, attackerUnit) {
    if (amount <= 0 || !this.refAlive(ref) || e.hp <= 0) return;
    if (attackerOwner && e.owner && attackerOwner !== e.owner && this.atPeace(attackerOwner, e.owner)) return;   // мирный договор
    if ((ref.t === 'u' || ref.t === 'c') && this.safeFrom(e, attackerOwner)) {   // защита юнитов новой базы
      const ap = this.players.get(attackerOwner); if (ap) this.notifyOnce(ap, 'ushield' + e.owner, this.unitShieldErr(e) + ' — урон не проходит', 'warn', 20);
      return;
    }
    if (ref.t === 'u') {
      e.hp -= amount * (1 - this.armorOf(e));
      e.hitAt = this.time;
      if (attackerUnit) e.lastHitBy = attackerUnit.id;
      if (e.hp <= 0 && attackerUnit && attackerUnit.cls !== 'wolf' && this.units.has(attackerUnit.id) && e.owner !== attackerUnit.owner) {
        attackerUnit.xp = (attackerUnit.xp || 0) + (e.cls === 'wolf' ? 1 : e.bk ? 25 : 3);
        this.applyRank(attackerUnit, true);
      }
      if (attackerOwner && attackerOwner !== e.owner) this.markFoe(e.owner, attackerOwner);
      if (e.hp <= 0) this.removeUnit(e, attackerOwner);
      else if (e.cls === 'wolf') { if (attackerUnit) e.task.target = attackerUnit.id; }
      else if (e.bk) { if (attackerUnit && !e.task.target && !attackerUnit.inC) e.task.target = attackerUnit.id; }
      else if (attackerUnit) this.onAttacked(e, attackerUnit);
    } else if (ref.t === 'b') {
      if (attackerOwner && attackerOwner !== e.owner && this.attackerShielded(attackerOwner, attackerUnit)) {
        const ap = this.players.get(attackerOwner); if (ap) this.notifyOnce(ap, 'attshield' + attackerOwner, 'Юниты под защитой не могут разрушать чужие базы и постройки', 'warn', 20);
        return;
      }
      if (attackerOwner && attackerOwner !== e.owner && this.shieldLeft(e) > 0) {
        const ap = this.players.get(attackerOwner); if (ap) this.notifyOnce(ap, 'shield' + e.owner, this.shieldErr(e) + ' — урон не проходит', 'warn', 20);
        return;
      }
      if (!e.built && e.type !== 'base') amount *= 1.5;      // недостроенное (в т.ч. ждущее строителей) — хрупкое
      if (e.type === 'base' && attackerOwner && attackerOwner !== e.owner && this.players.has(attackerOwner)) this.shardDamage(e, attackerOwner, Math.min(amount, Math.max(0, e.hp)));
      e.hp -= amount;
      e.attackedAt = this.time;
      if (attackerOwner && attackerOwner !== e.owner) this.markFoe(e.owner, attackerOwner);
      if (attackerUnit) e.attackers.set(attackerUnit.id, this.time);
      this.updateBuilding(e);
      const owner = this.players.get(e.owner);
      if (owner) this.notifyOnce(owner, 'att' + (e.type === 'base' ? 'base' : 'b'), e.type === 'base' ? 'Ваша база под атакой!' : 'Ваши постройки атакуют!', 'bad', 25);
      if (e.hp <= 0) this.destroyBuilding(e, attackerOwner);
    } else if (ref.t === 'c') {
      if (isRam(e.type) && !ref.direct) {
        // таран несут юниты: удары по тарану достаются носильщикам
        let v = null, bd = 1e9;
        for (const id of this.ramCrew(e)) {
          const u = this.units.get(id); if (!u) continue;
          const d = attackerUnit ? dist(u.x, u.z, attackerUnit.x, attackerUnit.z) : this.rand();
          if (d < bd) { bd = d; v = u; }
        }
        if (v) {
          this.damage(v, { t: 'u', id: v.id, forceInC: true }, amount, attackerOwner, attackerUnit);
          const op = this.players.get(e.owner); if (op) this.notifyOnce(op, 'ramAtt' + e.id, 'Ваш таран атакуют — носильщики гибнут!', 'bad', 20);
          this.carriageDirty(e);
          return;
        }
      }
      e.hp -= amount;
      this.carriageDirty(e);
      if (e.hp <= 0) this.removeCarriage(e);
    }
  }
  // ---- осколки Камня Сердца
  shardDamage(b, attUid, amount) {
    const m = b.shardDmg || (b.shardDmg = {});
    m[attUid] = (m[attUid] || 0) + amount;
    const chunk = b.maxHp * SHARD.chunk;
    let n = 0;
    while (m[attUid] >= chunk && n < 10) { m[attUid] -= chunk; n++; this.shardChunk(this.players.get(attUid), this.players.get(b.owner)); }
  }
  shardChunk(att, vic) {
    if (!att || !vic) return;
    if ((vic.shards || 0) > 0) {
      vic.shards--; att.shards = (att.shards || 0) + 1;
      this.notify(att.uid, 'Вы отбили осколок Камня Сердца у игрока ' + vic.name + '! Осколков: ' + att.shards, 'good');
      this.notify(vic.uid, 'Игрок ' + att.name + ' отбил осколок вашего Камня Сердца. Осталось: ' + vic.shards, 'bad');
    } else {
      const now = Date.now();
      const L = ((att.shardNew || (att.shardNew = {}))[vic.uid] || []).filter(t => now - t < SHARD.pairWindow * 1000);
      if (L.length < SHARD.pairCap) {
        L.push(now); att.shards = (att.shards || 0) + 1;
        this.notify(att.uid, 'Удар по Камню Сердца игрока ' + vic.name + ' принёс осколок! Осколков: ' + att.shards, 'good');
      }
      att.shardNew[vic.uid] = L;
    }
    att.dirtyMe = vic.dirtyMe = true; att.dirtySave = vic.dirtySave = true;
    this.broadcastPlayers();
  }
  // ---- трофеи
  giveTrophy(att, key, from) {
    if (!att || !BUILDINGS[key]) return;
    let total = 0; for (const k in att.binv) if (BUILDINGS[k] && BUILDINGS[k].trophy) total += att.binv[k] || 0;
    if (total >= TROPHY_MAX) return;
    att.binv[key] = (att.binv[key] || 0) + 1;
    const L = (att.troFrom || (att.troFrom = {}))[key] || (att.troFrom[key] = []);
    L.push({ n: from ? from.name : '', c: from ? from.color : '#888888' });
    if (L.length > TROPHY_MAX) L.splice(0, L.length - TROPHY_MAX);
    att.stats.trophies = (att.stats.trophies || 0) + 1;
    att.dirtyMe = true; att.dirtySave = true;
    this.notifyOnce(att, 'tro' + key, 'Трофей: «' + BUILDINGS[key].name.replace('Трофей: ', '') + '» — поставьте его у себя на базе (Строительство → Постройки в инвентаре)', 'good', 8);
  }
  captureWhLoot(x, z, store, att, sameOwner) {
    if (!store) return;
    const rest = {}; let took = 0, dropped = 0;
    for (const k of RES) {
      const n = Math.floor(store[k] || 0); if (n <= 0) continue;
      if (att && !sameOwner) {
        const put = this.deposit(att, k, n);
        took += put;
        if (n - put > 0) { rest[k] = n - put; dropped += n - put; }
      } else { rest[k] = n; dropped += n; }
    }
    if (dropped > 0) this.dropLoot(x, z, rest);
    return { took, dropped };
  }
  destroyBuilding(b, attackerOwner) {
    const owner = this.players.get(b.owner);
    const att = this.players.get(attackerOwner);
    if (att && att.uid !== b.owner && (b.built || b.type === 'base') && TROPHY_OF[b.type]) this.giveTrophy(att, TROPHY_OF[b.type], owner);
    const attName = att ? att.name : (attackerOwner === WILD ? 'дикие звери' : 'неизвестный');
    if (b.type === 'base') {
      this.fx({ type: 'boom', x: b.x, z: b.z, big: 1 });
      const list = [...this.buildings.values()].filter(x => x.owner === b.owner && x !== b);
      let capTook = 0, capDrop = 0;
      for (const x of list) {
        if (x.type === 'mine_flag') { x.owner = WILD; this.updateBuilding(x); continue; }
        if (x.store) { const r = this.captureWhLoot(x.x, x.z, x.store, att, att && att.uid === b.owner); if (r) { capTook += r.took; capDrop += r.dropped; } }
        this.removeBuilding(x, 'destroyed');
      }
      // выкопанные шахты игрока не удаляются при падении базы — остаются ничьими (можно добывать или сломать флаг)
      for (const r of this.world.resources) {
        if (!r || !this.isDugCustomMine(r) || r.gone) continue;
        const own = r.owner || this.inferDugMineOwner(r);
        if (own === b.owner) { r.owner = WILD; this.worldDirty = true; }
      }
      for (const c of [...this.carriages.values()]) if (c.owner === b.owner) this.removeCarriage(c);
      this.removeBuilding(b, 'destroyed');
      if (att && (capTook > 0 || capDrop > 0)) this.notify(att.uid, 'Трофейные склады: ' + (capTook ? 'на ваши склады поступило ' + capTook + ' рес.' : '') + (capDrop ? (capTook ? ', ' : '') + 'выпало в мешочках: ' + capDrop : ''), 'good');
      if (owner) {
        owner.baseId = null; owner.needsBase = true; owner.queue = []; owner.dirtyMe = true; owner.dirtySave = true;
        // 0.15: база разрушена — все юниты игрока гибнут, игрок начинает с нуля (новая база снова под защитой)
        for (const u of [...this.units.values()]) if (u.owner === owner.uid) { u.silentDeath = true; this.removeUnit(u, null); }
        const keepB = {};
        for (const k in owner.binv) if (BUILDINGS[k] && BUILDINGS[k].trophy) keepB[k] = owner.binv[k];
        owner.binv = keepB; owner.inventory = {}; owner.squads = []; owner.unitOrder = []; owner.respT = 0;
        this.notify(owner.uid, 'Камень Сердца уничтожен! Атаковал: ' + attName + '. Все ваши юниты погибли — вы начинаете с нуля. Выберите новое место для базы: она снова будет под защитой.', 'bad');
        // финальный час вайпа: погибший не может поставить новую базу 1 час (и с другого аккаунта на том же устройстве)
        if (this.finalActive()) this.finalDeath(owner, att);
        // трофей «Победитель вайпа» переходит к тому, кто разрушил базу
        if (att && att !== owner && owner.wins && owner.wins.length) this.passWins(owner, att);
      }
      if (att) this.notify(att.uid, 'Вы уничтожили базу игрока ' + (owner ? owner.name : ''), 'good');
      if (att && owner && att !== owner) {
        // разрушенный Камень Сердца: все его осколки и ещё один — победителю
        const got = (owner.shards || 0) + 1;
        owner.shards = 0; att.shards = (att.shards || 0) + got;
        this.notify(att.uid, 'Осколков Камня Сердца получено: ' + got + '. Всего: ' + att.shards, 'good');
        att.dirtyMe = owner.dirtyMe = true; att.dirtySave = owner.dirtySave = true;
      }
      this.broadcastPlayers();
      return;
    }
    if (b.store) {
      const total = sumObj(b.store);
      const res = this.captureWhLoot(b.x, b.z, b.store, att, att && att.uid === b.owner);
      b.store = emptyRes();
      if (att && att.uid !== b.owner && res && (res.took > 0 || res.dropped > 0)) {
        this.notify(att.uid, 'Склад разрушен! Забрано на склады: ' + res.took + (res.dropped ? ', не влезло (упало мешочком): ' + res.dropped : ''), 'good');
      }
      if (owner) this.notify(owner.uid, 'Склад разрушен игроком ' + attName + '! Потеряно ресурсов: ' + total, 'bad');
    }
    this.fx({ type: 'boom', x: b.x, z: b.z, big: 0 });
    this.removeBuilding(b, 'destroyed');
  }
  async wipePlayerBase(nameOrUid) {
    const key = String(nameOrUid || '').trim().toLowerCase();
    if (!key) return { ok: false, err: 'Укажите ник игрока' };
    let p = null;
    for (const q of this.players.values()) {
      if (String(q.name || '').toLowerCase() === key || q.uid.toLowerCase() === key) { p = q; break; }
    }
    if (!p) return { ok: false, err: `Игрок "${nameOrUid}" не найден` };
    let count = 0;
    for (const b of this.buildings.values()) if (b.owner === p.uid && b.type !== 'mine_flag') count++;
    const base = this.base(p);
    if (base) this.destroyBuilding(base, null);
    for (const b of [...this.buildings.values()]) if (b.owner === p.uid && b.type !== 'mine_flag') this.removeBuilding(b, 'destroyed');
    for (const c of [...this.carriages.values()]) if (c.owner === p.uid) this.removeCarriage(c);
    for (const u of [...this.units.values()]) if (u.owner === p.uid) { u.silentDeath = true; this.removeUnit(u, null); }
    p.baseId = null; p.needsBase = true; p.queue = []; p.dirtyMe = true; p.dirtySave = true;
    this.broadcastPlayers();
    await this.saveAll(true);
    return { ok: true, name: p.name, buildings: count };
  }
  engage(u, ref) {
    const gid = this.id();
    const e = this.refAlive(ref);
    const g = { id: gid, owner: u.owner, units: new Set([u.id]), targets: [ref], next: this.time + 1, foes: new Set(e ? [e.owner] : []), auto: true };
    this.groups.set(gid, g);
    this.setTask(u, { type: 'attack', gid, cur: ref, auto: true, hx: u.x, hz: u.z });
  }
  // кто на нас нападал (для пушек и «Готов к бою»): владелец -> время последней атаки
  markFoe(owner, foe) {
    const p = this.players.get(owner);
    if (!p) return;
    if (!p.foes) p.foes = new Map();
    p.foes.set(foe, this.time);
  }
  isFoe(p, owner) { if (p && owner !== WILD && this.atPeace(p.uid, owner)) return false; return owner === WILD || !!(p && p.foes && this.time - (p.foes.get(owner) ?? -1e9) < 600); }
  // «Готов к бою»: юнит, которого атакуют, бросает работу и отвечает (потом вернётся к делу); готовые рядом помогают
  onAttacked(e, a) {
    if (e.task && e.task.type === 'crew') return;   // 0.16: расчёт орудия не отвлекается, пока его не снимут
    if (!e.guard || e.inC || e.pinned || !this.units.has(a.id) || a.inC || a.owner === e.owner || this.atPeace(a.owner, e.owner)) return;   // закреплённые не покидают пост
    this.defend(e, a);
    if (this.time >= (e._helpT || 0)) {
      e._helpT = this.time + 1;
      const near = this.uhash.query(e.x, e.z, 14, this.tmp3);
      for (let i = 0; i < near.length; i++) { const o = near[i]; if (o !== e && o.owner === e.owner && o.guard && !o.inC) this.defend(o, a); }
    }
  }
  defend(u, a) {
    const t = u.task;
    if (t.type === 'crew' || u.tclimb) return;
    if (t.type === 'attack') { const cur = this.refAlive(t.cur); if (cur && this.distTo(u, cur) < this.unitRange(u) + 6) return; }
    else if (!(t.type === 'idle' || WORK_TASKS.has(t.type) || (t.type === 'move' && (t.auto || u.guard)))) return;   // в «Готов к бою» отбивается и на марше к ПКМ
    if (u.elevated > 0 && !this.isRanged(u)) { if (u.guard) this.towerDown(u, { t: 'u', id: a.id }); return; }
    const ref = { t: 'u', id: a.id };
    if (!this.canHit(u, ref, a)) return;
    if (WORK_TASKS.has(t.type) || (t.type === 'move' && !t.auto && !t.toPost)) u.resume = this.saveTask(u);
    this.engage(u, ref);
  }
  // будим соседних готовых к бою союзников в радиусе 12 бл., чтобы отряд вступал в бой одновременно при столкновении
  alertSquadCombat(u, th) {
    const near = this.uhash.query(u.x, u.z, 12, this.tmp3);
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o === u || o.owner !== u.owner || !o.guard || o.inC || o.tclimb || o.elevated > 0) continue;
      if (o.task && (o.task.type === 'idle' || (o.task.type === 'move' && !o.task.toPost))) {
        const ref = { t: 'u', id: th.id };
        if (!this.canHit(o, ref, th)) continue;
        if (o.task.type === 'move' && !o.task.auto) o.resume = this.saveTask(o);
        this.engage(o, ref);
      }
    }
  }
  // враг вплотную (любой чужой юнит или волк) — для «Готов к бою» где угодно на карте
  closeThreat(u, R) {
    const near = this.uhash.query(u.x, u.z, R, this.tmp3);
    let best = null, bd = 1e9;
    const ranged = this.isRanged(u);
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o.owner === u.owner || o.inC || this.atPeace(u.owner, o.owner) || this.safeFrom(o, u.owner)) continue;
      if (o.elevated && !ranged && o.elevated !== u.elevated) continue;
      const d = dist(u.x, u.z, o.x, o.z);
      if (d < R && d < bd) { bd = d; best = o; }
    }
    return best;
  }
  cmdGuard(p, d) {
    const on = !!d.on;
    // расчёт пушки/катапульты тоже входит: «Готов к бою» на посту — орудие стреляет, юнит не уходит
    for (const u of this.orderable(p, d.units, false, true)) { u.guard = on; if (u.task.type === 'idle' || u.task.type === 'crew' || !u.post) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; } u.metaDirty = true; if (!on) u.resume = null; }
    p.dirtySave = true;
    return { ok: true };
  }
  // закрепление юнитов на посту: игнорируют приказы движения/атаки в другое место,
  // снимаются только явной командой («Открепить», «Открепить расчёт», «Снять с орудия»)
  cmdPin(p, d) {
    const on = !!d.on;
    let n = 0;
    if (d.id !== undefined) {   // закрепить расчёт постройки (пушка/катапульта)
      const b = this.buildings.get(Number(d.id));
      if (!b || b.owner !== p.uid) return { ok: false, err: 'Постройка не найдена' };
      if (b.crew) { const u = this.units.get(b.crew); if (u) { this.setPinned(u, on); n++; } }
      p.dirtySave = true;
      return { ok: true, n };
    }
    for (const u of this.orderable(p, d.units, false, true)) { this.setPinned(u, on); n++; }
    p.dirtySave = true;
    return { ok: true, n };
  }
  setPinned(u, on) {
    u.pinned = on; u.metaDirty = true;
    if (on) { if (u.task.type === 'idle' || u.task.type === 'crew' || u.elevated > 0) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; } }
    else u.resume = null;
  }

  // ------------------------------------------------------------ строительство
  canBuild(u, b) {
    if (!b || b.owner !== u.owner || b.demolish) return false;
    if (b.type === 'base' ? !b.upg : b.built) return false;
    if (isDigMine(b.type)) { const it = u.hand ? ITEMS[u.hand] : null; return !!(it && it.kind === 'pickaxe') || !!UNIT_CLASS[u.cls].noTools; }
    return !u.hand;
  }
  // следующая стройка: сначала из очереди юнита, затем любая недостроенная своя рядом; строители распределяются равномерно
  nextBuild(u, skip) {
    const t = u.task;
    const load = new Map();
    for (const o of this.units.values()) if (o !== u && o.owner === u.owner && o.task.type === 'build') load.set(o.task.bid, (load.get(o.task.bid) || 0) + 1);
    let best = null, bs = 1e9;
    const consider = (b, bonus) => {
      if (!b || b === skip || !this.canBuild(u, b) || b.type === 'base') return;
      const s = this.distToB(b, u.x, u.z) + (load.get(b.id) || 0) * 5 - bonus;
      if (s < bs) { bs = s; best = b; }
    };
    if (t && Array.isArray(t.queue)) for (const id of t.queue) consider(this.buildings.get(id), 30);
    for (const b of this.buildings.values()) if (b.owner === u.owner && !b.built && dist(b.x, b.z, u.x, u.z) < 50) consider(b, 0);
    return best;
  }
  continueBuild(u, skip) {
    const t = u.task;
    const nb = this.nextBuild(u, skip);
    if (!nb) { this.setTask(u, { type: 'idle' }); return false; }
    const queue = (Array.isArray(t.queue) ? t.queue : []).filter(id => id !== nb.id && this.canBuild(u, this.buildings.get(id)));
    this.setTask(u, { type: 'build', bid: nb.id, queue });
    return true;
  }
  cmdBuild(p, d) {
    const b = this.buildings.get(d.id);
    if (!b || b.owner !== p.uid || (b.type === 'base' ? !b.upg : b.built)) return { ok: false, err: 'Нечего строить' };
    const us = this.orderable(p, d.units);
    let bad = 0;
    for (const u of us) {
      if (!this.canBuild(u, b)) { bad++; continue; }
      const t = u.task;
      // очередь: кто уже строит другую недостроенную постройку — доделает её и придёт сюда сам
      if (d.queue && t.type === 'build' && t.bid !== b.id && this.canBuild(u, this.buildings.get(t.bid))) {
        if (!t.queue) t.queue = [];
        if (!t.queue.includes(b.id)) t.queue.push(b.id);
        continue;
      }
      const queue = t.type === 'build' && Array.isArray(t.queue) ? t.queue.filter(id => id !== b.id) : [];
      if (t.type === 'build' && t.bid !== b.id && d.queue) queue.push(t.bid);
      this.prepare(u);
      this.setTask(u, { type: 'build', bid: b.id, queue });
    }
    if (bad) this.notify(p.uid, isDigMine(b.type) ? 'Копать шахту могут только юниты с киркой (' + bad + ')' : 'Строить могут только юниты со свободными руками — снимите инструменты (' + bad + ')', 'warn');
    return { ok: true };
  }
  validPlacement(p, type, x, z, rot, info = {}) {
    const def = BUILDINGS[type] || CARRIAGES[type];
    if (!def) return 'Неизвестная постройка';
    const W = this.world;
    if (x < 30 || z < 30 || x > WORLD_SIZE - 30 || z > WORLD_SIZE - 30) return 'Слишком близко к краю мира';
    const base = this.base(p);
    if (!base && type !== 'sapling_plant') return 'Сначала установите базу';
    if (def.lvl && base && base.level < def.lvl) return 'Требуется уровень базы ' + def.lvl;
    if (def.removed) return 'Эта постройка убрана из игры';
    if (def.mineFlag) return 'Неизвестная постройка';
    if (def.outpost) { const e = this.outpostSpotErr(p, x, z); if (e) return e; }
    else if (def.warehouse) {
      // склады: прежний баланс (не дальше whRadius от базы/аванпоста); территория — общая проверка ниже
      const zones = this.buildZones(p);
      if (!zones.some(zn => dist(x, z, zn.x, zn.z) <= zn.rw)) {
        const lim = whRadius(base.level);
        return 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')';
      }
    }
    const shape = CARRIAGES[type] ? { shape: 'circle', r: def.r } : def;
    { const e = this.monBlockErr(x, z, shape.shape === 'rect' ? Math.hypot(shape.w, shape.d) / 2 : (shape.r || 1)); if (e) return e; }
    const samples = shape.shape === 'rect' ? this.nav.rectSamples(x, z, shape.w, shape.d, rot) : this.nav.circleSamples(x, z, shape.r);
    if (type !== 'sapling_plant') { const terr = this.canPlaceTerritory(p, samples); if (terr) return terr; }   // территории: п.2a–2c
    // 0.16: балка — только в воду (вся площадь — вода), верх на уровне воды
    if (def.pile) {
      for (let i = 0; i < samples.length; i += 2) {
        const c = this.nav.cellOf(samples[i], samples[i + 1]);
        if (c < 0 || this.nav.terrain[c] !== 1 || W.height(samples[i], samples[i + 1]) > PILE_TOP - 0.3) return 'Балки ставят только в воду (в реку или озеро) — без воды нельзя';
      }
      for (const b of this.world.bridges) for (let i = 0; i < samples.length; i += 2) if (W.bridgeY(b, samples[i], samples[i + 1]) !== null) return 'Нельзя ставить под мостом';
      this.obs.query(x, z, 8, this.tmp);
      for (const o of this.tmp) {
        if (!o.type || o.type === 'path') continue;
        const od = BUILDINGS[o.type];
        if (od && od.deck) continue;   // балку можно подвести и под уже лежащий настил
        for (let i = 0; i < samples.length; i += 2) if (this.distToB(o, samples[i], samples[i + 1]) < 0.02) return 'Место занято другой постройкой';
      }
      info.y = PILE_TOP;
      return null;
    }
    // постройка на платформах (второй ярус)
    if (!def.deck && !NOT_ON_DECK.has(type) && !CARRIAGES[type]) {
      // постройка на платформе должна стоять на ней ЦЕЛИКОМ — и пятном, и видимой моделью (крыльцо, труба, зубцы),
      // ничего не свисает в воздух; «край в край» с краем платформы можно
      let ymin = 1e9, ymax = -1e9, all = true, any = false;
      const r0 = shape.shape === 'rect' ? Math.hypot(shape.w, shape.d) / 2 : shape.r;
      this.obs.query(x, z, r0 + 8, this.tmp2);
      const plats = this.tmp2.filter(o => o.type && BUILDINGS[o.type] && BUILDINGS[o.type].deck && o.built);
      const cover = plats.length ? samples.concat(boxSamples(type, x, z, rot)) : samples;
      for (let i = 0; i < cover.length; i += 2) {
        let y = null;
        for (const o of plats) if (this.distToB(o, cover[i], cover[i + 1]) < 0.03) { y = y === null ? o.y : Math.max(y, o.y); }
        if (y === null) all = false; else { any = true; ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
      }
      if (any && !all) return 'Постройка выходит за край платформы — ставьте её на платформу целиком (можно вплотную к краю)';
      if (all) {
        const shrink = TIGHT.has(type) ? 0.16 : 0.1;
        const inner = shape.shape === 'rect' ? this.nav.rectSamples(x, z, shape.w - shrink, shape.d - shrink, rot) : this.nav.circleSamples(x, z, Math.max(0.3, shape.r - 0.05));
        for (const o of this.tmp2) if (o.type && o.ey !== undefined && Math.abs(o.ey - ymax) < 0.5) for (let i = 0; i < inner.length; i += 2) if (this.distToB(o, inner[i], inner[i + 1]) < 0.02) return 'Место на платформе занято';
        if (ymax - ymin > 0.35) return 'Платформы под постройкой на разной высоте';
        for (const u of this.units.values()) if (u.elevated === -1 && !u.inC && Math.abs((u.y || 0) - ymax) < 0.6) for (let i = 0; i < samples.length; i += 2) if (dist(u.x, u.z, samples[i], samples[i + 1]) < 0.5) return 'На месте стоят юниты';
        info.ey = ymax;
        return null;
      }
    }
    // стройка с момента размещения резервирует площадь: пока на ней стоят юниты — размещение запрещено
    if (info.ey === undefined && !CARRIAGES[type]) {
      const wb = { type, ey: undefined, sup: undefined, chain: undefined, open: false };
      if (this.navWant(wb)) {
        for (const u of this.units.values()) {
          if (u.inC || u.elevated) continue;
          if (u.owner === WILD) continue;   // дикие уйдут сами: резерв их вытолкнет
          if (shape.shape === 'rect') {
            const [lx, lz] = rotWorldToLocal(u.x - x, u.z - z, rot);
            if (Math.abs(lx) <= shape.w / 2 + 0.35 && Math.abs(lz) <= shape.d / 2 + 0.35) return 'На месте стройки стоят юниты — уведите их и попробуйте снова';
          } else if (dist(u.x, u.z, x, z) < shape.r + 0.5) return 'На месте стройки стоят юниты — уведите их и попробуйте снова';
        }
      }
    }
    const isDeck = !!def.deck, isLadder = type === 'ladder';
    // платформа на стене/платформе/балке: стоит сверху (с ножками — на высоту платформы, настил — прямо на опору)
    let sup = null;
    if (isDeck) {
      sup = this.deckSupport(x, z, rot, def);
      // платформа с опорами над стеной: по умолчанию «вровень» (настил на уровне верха стены, как раньше);
      // режим «сверху» (кнопка/V) — ставит её ярусом выше на стену. На другие платформы — всегда сверху.
      if (!def.legless && !info.high) {
        sup.sups = sup.sups.filter(q => !q.isWall);
        sup.top = sup.sups.length ? Math.max(...sup.sups.map(q => q.t)) : null;
      }
      if (def.legless && sup.top === null) {
        // «консоль»: до SLAB_CHAIN настилов подряд от стены, балки или берега (встык к опоре или к соседнему настилу)
        let ch = this.slabChain(x, z, rot, def);
        // 0.15: на ровной сухой земле настил кладётся прямо на землю (как пол); иначе — консоль
        let g0 = 1e9, g1 = -1e9, allGroundOk = true;
        for (let i = 0; i < samples.length; i += 2) {
          const sx = samples[i], sz = samples[i + 1];
          const h = this.world.height(sx, sz);
          g0 = Math.min(g0, h); g1 = Math.max(g1, h);
          if (!this.nav.terrainOk(sx, sz)) allGroundOk = false;
        }
        const groundOk = allGroundOk && g1 - g0 <= 1.2 && !info.forceChain;
        // край возвышенности как опора: если под настилом можно лечь на землю — только в режиме «сверху» (V)
        if (ch && ch.bank && groundOk && !info.high) ch = null;
        if (ch && ch.n <= SLAB_CHAIN && (!groundOk || ch.y - g1 > def.height + 0.6)) { info.y = Math.round(ch.y * 100) / 100; info.chain = ch.n; }
        else if (groundOk) {
          info.y = Math.round((g1 + def.height) * 100) / 100; info.gnd = 1;
        }
        else if (!ch) return 'Настил без опор кладут на ровную землю, на балку/стену/платформу или встык к ним (до ' + SLAB_CHAIN + ' подряд)';
        else return 'Не больше ' + SLAB_CHAIN + ' настилов подряд без опоры — дальше нужна опора (балка, стена или платформа)';
      }
      if (sup.top !== null) {
        info.sup = Math.round(sup.top * 100) / 100;
        info.y = Math.round((sup.top + def.height) * 100) / 100;
        for (const q of sup.sups) {
          if (q.isWall || Math.abs(q.t - sup.top) > 0.4) continue;
          for (const o of this.obs.query(x, z, 9, this.tmp3).slice()) {
            if (o.ey === undefined || Math.abs(o.ey - q.t) > 0.5) continue;
            for (let i = 0; i < samples.length; i += 2) if (this.distToB(o, samples[i], samples[i + 1]) < 0.2) return 'На платформе под ней стоит постройка';
          }
          for (const u of this.units.values()) if (u.elevated === -1 && !u.inC && Math.abs((u.y || 0) - q.t) < 0.6) for (let i = 0; i < samples.length; i += 2) if (dist(u.x, u.z, samples[i], samples[i + 1]) < 0.6) return 'На платформе под ней стоят юниты';
          break;
        }
      }
    }
    const supIds = new Set(sup ? sup.sups.map(q => q.o.id) : []);
    const isWall = WALL_TYPES.has(type);
    let hmin = 1e9, hmax = -1e9;
    for (let i = 0; i < samples.length; i += 2) {
      const sx = samples[i], sz = samples[i + 1];
      if (!isDeck && !isLadder && !this.nav.terrainOk(sx, sz) && !isDigMine(type) && !(isWall && this.wallGroundOk(sx, sz))) return isWall ? 'Стену нельзя ставить в глубокой воде и за краем карты' : 'Нельзя строить в воде или на крутом склоне';
      const h = W.height(sx, sz); if (h < hmin) hmin = h; if (h > hmax) hmax = h;
    }
    // стены (заборы) можно ставить и на склоны гор, и до самой воды — без щелей у пляжа и у гор
    if (!isDigMine(type) && !isDeck && !isLadder && hmax - hmin > (isWall ? 8 : def.warehouse || def.foodEvery ? 2.2 : 3)) return 'Слишком неровная поверхность';
    if (isDeck && !supIds.size && !info.chain && hmax - hmin > 6) return 'Слишком крутой склон для платформы';
    const rr = shape.shape === 'rect' ? Math.hypot(shape.w, shape.d) / 2 : shape.r;
    // стены и ворота встают вплотную друг к другу (без зазора): проверяем слегка ужатый контур
    const wallish = WALLISH.has(type), tight = TIGHT.has(type);
    // пересечения
    let inS = null;
    this.obs.query(x, z, rr + 10, this.tmp);
    for (const o of this.tmp) {
      if (o.k !== undefined) {
        if (o.k === K.MINE) {
          const mm = this.world.mines[o.mine];
          if (dist(o.x, o.z, x, z) < MINE_MOUND_R + rr + 1 || (mm && inMound(mm, x, z, rr + 1))) return 'Мешает шахта';
          continue;
        }
        if (!this.resAlive(o) && o.k !== K.SAPLING && o.k !== K.BUSH) continue;
        if (def.warehouse) continue;   // склад ставится даже на деревья и камни (расчищается при установке)
        const cr = o.cr || 0.5;
        for (let i = 0; i < samples.length; i += 2) if (dist(samples[i], samples[i + 1], o.x, o.z) < cr + 0.4) return 'Мешают деревья или камни';
      } else if (o.type) {
        if (o.type === 'path') continue;
        if (o.type === 'bridge') continue;
        if (o.ey !== undefined) continue;   // постройки на платформах не мешают внизу
        const okLadder = type === 'ladder';
        const od = BUILDINGS[o.type];
        if (isDeck && WALL_TYPES.has(o.type)) continue;              // платформа ложится на стену
        if (isDeck && od && od.pile) continue;                       // 0.16: настил ложится на балки
        if (isDeck && supIds.has(o.id)) continue;                    // опора (платформа под новой)
        if (isDeck && od && od.deck && info.y !== undefined && o.y !== undefined && Math.abs(o.y - info.y) > 2.5) continue;   // другой ярус
        if (isLadder && (od && (od.deck || od.pile))) continue;      // лестница вплотную к платформе или над балкой/настилом
        if (isDeck && od && od.deck && info.chain !== undefined && o.y !== undefined && Math.abs(o.y - info.y) > 0.3) continue;   // настил-консоль над/под другим ярусом
        if ((isDeck && od && od.deck) || (tight && TIGHT.has(o.type)) || (isDeck && WALLISH.has(o.type)) || (wallish && od && od.deck)) {
          const sh = this.nav.rectSamples(x, z, shape.w - 0.16, shape.d - 0.16, rot);
          for (let i = 0; i < sh.length; i += 2) if (this.distToB(o, sh[i], sh[i + 1]) < 0.02) return 'Место занято другой постройкой';
          continue;
        }
        // постройки можно ставить вплотную, «край в край» (проверка по слегка ужатому пятну)
        if (okLadder) { for (let i = 0; i < samples.length; i += 2) if (this.distToB(o, samples[i], samples[i + 1]) < 0.05) return 'Место занято другой постройкой'; }
        else { if (!inS) inS = shape.shape === 'rect' ? this.nav.rectSamples(x, z, shape.w - 0.1, shape.d - 0.1, rot) : this.nav.circleSamples(x, z, Math.max(0.3, shape.r - 0.05)); for (let i = 0; i < inS.length; i += 2) if (this.distToB(o, inS[i], inS[i + 1]) < 0.02) return 'Место занято другой постройкой'; }
      }
    }
    if (!isDeck) for (const b of this.world.bridges) for (let i = 0; i < samples.length; i += 2) if (W.bridgeY(b, samples[i], samples[i + 1]) !== null) return 'Нельзя строить на мосту';
    for (const c of this.carriages.values()) if (dist(c.x, c.z, x, z) < rr + CARRIAGES[c.type].r) return 'Мешает транспорт';
    if (isLadder) {
      // лестница: верх упирается в платформу игрока, низ стоит на земле или на нижнем настиле (в т.ч. над рекой)
      const [ix, iz] = ladderInward(rot);
      const tx = x + ix * 1.5, tz = z + iz * 1.5, bx = x - ix * 1.3, bz = z - iz * 1.3;
      let plat = null;
      for (const b of this.buildings.values()) { const bd = BUILDINGS[b.type]; if (b.owner === p.uid && bd && bd.deck && this.distToB(b, tx, tz) < 0.01 && this.distToB(b, x, z) > 0.15 && (!plat || (b.y || 0) > (plat.y || 0))) plat = b; }
      if (!plat) return 'Лестницу ставят вплотную к краю своей платформы';
      const groundOk = this.nav.walkOk(bx, bz) && !this.wetAt(bx, bz);
      let deckFootY = this.deck.walkable(bx, bz) ? this.deck.yAt(bx, bz) : null;
      if (deckFootY === null) {
        for (const b of this.buildings.values()) {
          const bd = BUILDINGS[b.type];
          if (bd && bd.deck && b.y !== undefined && b.y < (plat.y || 0) - 0.4 && this.distToB(b, bx, bz) < 0.01) {
            if (deckFootY === null || b.y > deckFootY) deckFootY = b.y;
          }
        }
      }
      const deckFootOk = deckFootY !== null && deckFootY < (plat.y || 0) - 0.4;
      if (!groundOk && !deckFootOk) return 'Низ лестницы упирается в воду или скалу';
      info.y = plat.y;
      if (deckFootOk && (!groundOk || deckFootY > this.world.groundY(bx, bz))) info.by = deckFootY;
    }
    if (isDeck) {
      if (info.sup === undefined && info.chain === undefined && !info.gnd) info.y = this.platformY(x, z, rot, samples, def);
      if (info.y - hmin > 17) return 'Слишком высоко над землёй';
    }
    return null;
  }
  // опоры новой платформы: стены, балки и платформы под её внутренней частью; top — верх самой высокой опоры
  deckSupport(x, z, rot, def, selfId) {
    const inner = this.nav.rectSamples(x, z, def.w - 0.8, def.d - 0.8, rot);
    const near = this.obs.query(x, z, 9, this.tmp3).slice();
    const sups = []; let top = null;
    for (const o of near) {
      if (!o.type || o.id === selfId) continue;
      const od = BUILDINGS[o.type]; if (!od) continue;
      const isWall = WALL_TYPES.has(o.type), isDeck = !!od.deck && o.y !== undefined, isPile = !!od.pile && o.built;
      if (!isWall && !isDeck && !isPile) continue;
      let hit = false;
      for (let i = 0; i < inner.length; i += 2) if (this.distToB(o, inner[i], inner[i + 1]) < 0.01) { hit = true; break; }
      if (!hit && isPile) { const pr = this.nav.rectSamples(o.x, o.z, od.w - 0.1, od.d - 0.1, o.rot || 0); for (let i = 0; i < pr.length && !hit; i += 2) { const [lx, lz] = rotWorldToLocal(pr[i] - x, pr[i + 1] - z, rot); if (Math.abs(lx) <= def.w / 2 && Math.abs(lz) <= def.d / 2) hit = true; } }
      if (!hit) continue;
      const t = isWall ? (o.ey !== undefined ? o.ey : this.world.height(o.x, o.z)) + od.height : isPile ? PILE_TOP : o.y;
      sups.push({ o, t, isWall });
      if (top === null || t > top) top = t;
    }
    return { sups, top };
  }
  // опора исчезла — стоявшие на ней платформы рушатся
  supportCheck() {
    let any = true;
    while (any) {
      any = false;
      for (const o of [...this.buildings.values()]) {
        if (o.sup === undefined || !this.buildings.has(o.id) || !BUILDINGS[o.type]) continue;
        const s = this.deckSupport(o.x, o.z, o.rot, BUILDINGS[o.type], o.id);
        if (!s.sups.some(q => Math.abs(q.t - o.sup) < 0.08)) {
          if (o.store) { this.captureWhLoot(o.x, o.z, o.store, null, true); o.store = emptyRes(); }
          this.fx({ type: 'dust', x: o.x, z: o.z });
          this.removeBuilding(o, 'destroyed');
          any = true;
        }
      }
      if (this.slabCheck()) any = true;
    }
  }
  // настил-консоль: ищем соседей встык — стену (n=1), балку (n=1), опёртый настил/платформу (n=1) или другую консоль (n=её+1)
  slabChain(x, z, rot, def, selfId, matchY = null) {
    const ring = this.nav.rectSamples(x, z, def.w + 1.1, def.d + 1.1, rot);
    const near = this.obs.query(x, z, Math.max(def.w, def.d) + 6, this.tmp3).slice();
    let best = null;
    for (const o of near) {
      if (!o.type || o.id === selfId || !o.built || o.demolish) continue;
      const od = BUILDINGS[o.type]; if (!od) continue;
      const isWall = WALL_TYPES.has(o.type) && !od.gate;
      const isDeck = !!od.deck && o.y !== undefined;
      const isPile = !!od.pile;
      if (!isWall && !isDeck && !isPile) continue;
      let hit = false;
      for (let i = 0; i < ring.length; i += 2) if (this.distToB(o, ring[i], ring[i + 1]) < 0.05) { hit = true; break; }
      if (!hit) continue;
      let n, y;
      if (isWall) { n = 1; y = (o.ey !== undefined ? o.ey : this.world.height(o.x, o.z)) + od.height + def.height; }
      else if (isPile) { n = 1; y = PILE_TOP + def.height; }
      else { n = o.chain ? o.chain + 1 : 1; y = o.y; }
      if (matchY !== null && Math.abs(y - matchY) > 0.6) continue;
      if (!best || n < best.n || (n === best.n && y > best.y)) best = { n, y };
    }
    // 0.16: возвышенность любого уровня (высокий берег над рекой, холм) — тоже опора: настил встык к земле
    if (!best || best.n > 1) {
      const bank = this.bankAnchor(x, z, rot, def);
      if (bank !== null) {
        const by = bank + def.height;
        if (matchY === null || Math.abs(by - matchY) <= 0.6) best = { n: 1, y: by, bank: true };
      }
    }
    return best;
  }
  // высота края возвышенности рядом с настилом (земля встык к краю настила выше земли под ним), иначе null
  bankAnchor(x, z, rot, def) {
    const ring = this.nav.rectSamples(x, z, def.w + 1.0, def.d + 1.0, rot);
    const under = this.nav.rectSamples(x, z, def.w - 0.2, def.d - 0.2, rot);
    let g1 = -1e9;
    for (let i = 0; i < under.length; i += 2) g1 = Math.max(g1, this.world.height(under[i], under[i + 1]));
    let top = -1e9, cnt = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const [lx, lz] = rotWorldToLocal(ring[i] - x, ring[i + 1] - z, rot);
      if (Math.abs(lx) < def.w / 2 - 0.05 && Math.abs(lz) < def.d / 2 - 0.05) continue;   // только кольцо снаружи
      const c = this.nav.cellOf(ring[i], ring[i + 1]);
      if (c < 0) continue;
      const tc = this.nav.terrain[c];
      if (tc === 1 || tc === 3) continue;   // вода и край карты — не опора
      const h = this.world.height(ring[i], ring[i + 1]);
      if (h > top + 0.05) { top = h; cnt = 1; } else if (h > top - 0.35) cnt++;
    }
    if (cnt < 2 || top < g1 + 0.8) return null;
    return Math.round(top * 100) / 100;
  }
  // консоли без связи со стеной (или длиннее SLAB_CHAIN) рушатся; номера в цепочке пересчитываются
  slabCheck() {
    let removed = false;
    for (let pass = 0; pass < SLAB_CHAIN + 2; pass++) {
      let changed = false;
      for (const o of [...this.buildings.values()]) {
        if (!o.chain || !this.buildings.has(o.id)) continue;
        const def = BUILDINGS[o.type]; if (!def) continue;
        const ch = this.slabChain(o.x, o.z, o.rot, def, o.id, o.y);
        if (!ch || ch.n > SLAB_CHAIN || Math.abs(ch.y - o.y) > 0.6) {
          if (o.store) { this.captureWhLoot(o.x, o.z, o.store, null, true); o.store = emptyRes(); }
          this.fx({ type: 'dust', x: o.x, z: o.z }); this.removeBuilding(o, 'destroyed'); changed = true; removed = true;
        }
        else if (ch.n !== o.chain) { o.chain = ch.n; this.updateBuilding(o); changed = true; }
      }
      if (!changed) break;
    }
    return removed;
  }
  // высота настила новой платформы: на стене — по верху стены, рядом с другой платформой — вровень с ней, иначе — на высоте стены над рельефом
  platformY(x, z, rot, samples, def) {
    this.obs.query(x, z, 8, this.tmp2);
    let wy = -1e9;
    const inner = this.nav.rectSamples(x, z, def.w - 0.8, def.d - 0.8, rot);
    for (const o of this.tmp2) {
      if (!o.type || !WALL_TYPES.has(o.type)) continue;
      let hit = false;
      for (let i = 0; i < inner.length; i += 2) if (this.distToB(o, inner[i], inner[i + 1]) < 0.01) { hit = true; break; }
      if (hit) wy = Math.max(wy, (o.ey !== undefined ? o.ey : this.world.height(o.x, o.z)) + BUILDINGS[o.type].height);
    }
    if (wy > -1e9) {
      // соседняя платформа почти на той же высоте — выравниваемся по ней (единый настил без ступенек)
      for (const o of this.tmp2) { const od = o.type && BUILDINGS[o.type]; if (od && od.deck && o.y !== undefined && dist(o.x, o.z, x, z) < 6.3 && Math.abs(o.y - wy) < 0.6) return o.y; }
      return Math.round(wy * 100) / 100;
    }
    let best = null, bd = 1e9;
    for (const o of this.tmp2) { const od = o.type && BUILDINGS[o.type]; if (!od || !od.deck || o.y === undefined) continue; const d = dist(o.x, o.z, x, z); if (d < 6.3 && d < bd) { bd = d; best = o; } }
    if (best) return best.y;
    let hmax = -1e9; for (let i = 0; i < samples.length; i += 2) hmax = Math.max(hmax, this.world.height(samples[i], samples[i + 1]));
    return Math.round((hmax + def.height) * 100) / 100;
  }
  clearResUnderBuilding(b) {
    const s = this.shapeOf(b);
    const rr = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 : (s.r || 1);
    this.obs.query(b.x, b.z, rr + 6, this.tmp);
    let n = 0;
    for (const o of [...this.tmp]) {
      if (o.k === undefined || o.k === K.MINE) continue;
      if (!this.resAlive(o) && o.k !== K.SAPLING && o.k !== K.BUSH) continue;
      if (this.distToB(b, o.x, o.z) < (o.cr || 0.5) + 0.6) {
        this.unregisterResource(o); o.amt = 0; if (o.k === K.SAPLING) { o.growAt = 0; o.gone = true; }
        this.markRes(o); n++;
      }
    }
    if (n) this.worldDirty = true;
    return n;
  }
  cmdPlaceBuilding(p, d) {
    const type = d.type;
    let x = Number(d.x), z = Number(d.z), rot = d.rot === undefined ? 0 : Number(d.rot);
    if (!isFinite(x) || !isFinite(z) || !isFinite(rot)) return { ok: false, err: 'Некорректные координаты' };
    if (type === 'path') return { ok: false, err: 'Тропинки убраны из игры' };
    if (type === 'bridge') return this.placeBridge(p, d);
    if (type === 'mtn_ladder') return this.placeMtnLadder(p, d);
    if (type === 'sapling_plant') return this.plantSapling(p, x, z);
    const def = BUILDINGS[type] || CARRIAGES[type];
    if (!def || type === 'base') return { ok: false, err: 'Неизвестная постройка' };
    if (!((p.binv[type] || 0) > 0)) return { ok: false, err: 'Сначала купите «' + def.name + '» — постройки ставятся из инвентаря' };
    let dig = null;
    const info = { high: !!d.high };
    if (isDigMine(type)) {
      const base = this.base(p);
      if (!base) return { ok: false, err: 'Сначала установите базу' };
      if (base.level < def.lvl) return { ok: false, err: 'Требуется уровень базы ' + def.lvl };
      const a = Math.round(rot / (Math.PI / 4)) * (Math.PI / 4);
      const dx = Math.round(Math.sin(a) * 100000) / 100000, dz = Math.round(Math.cos(a) * 100000) / 100000;
      const c = this.digSpot(x, z, dx, dz);
      if (!c.ok) return { ok: false, err: c.why };
      const tier = (def.dig && def.dig.tier) || 1;
      dig = { x, z, dx, dz, h0: c.h0, ore: rollDigOre(this.rand(), tier), tier };
      const mx = x + dx * MINE_LEN / 2, mz = z + dz * MINE_LEN / 2;
      const err = this.validPlacement(p, type, mx, mz, 0);
      if (err) return { ok: false, err };
      x = mx; z = mz; rot = a;
    } else {
      const err = this.validPlacement(p, type, x, z, rot, info);
      if (err) return { ok: false, err };
    }
    p.binv[type]--; if (p.binv[type] <= 0) delete p.binv[type];
    p.dirtyMe = true; p.dirtySave = true;
    const b = this.makeBuilding(p.uid, type, x, z, rot, { dig });
    if (info.y !== undefined) b.y = info.y;
    if (info.by !== undefined) b.by = info.by;
    if (info.ey !== undefined) b.ey = info.ey;
    if (info.sup !== undefined) b.sup = info.sup;
    if (info.chain !== undefined) b.chain = info.chain;
    b.hp = Math.max(1, b.maxHp * 0.1);
    b.builders = new Set();
    if (def.trophy) { const L = p.troFrom && p.troFrom[type]; b.tro = L && L.length ? L.shift() : null; }
    this.addBuilding(b);
    if (def.warehouse) this.clearResUnderBuilding(b);
    if (def.trophy || def.pile) this.completeBuilding(b);   // трофей и балка (вбивается в дно с берега) ставятся сразу, без строителей
    if (dig) this.notify(p.uid, 'Разведка: в этой шахте — ' + MINE_ORE_NAME[dig.ore] + '. Отправьте юнитов с кирками копать.', dig.ore === 'diamond' || dig.ore === 'emerald' ? 'good' : 'info');
    return { ok: true, id: b.id, ore: dig ? dig.ore : undefined };
  }
  // своя шахта: в любом месте радиуса базы (не в воде); холм шахты насыпается поверх рельефа
  // предпросмотр призрака: та же проверка, что при постройке (без списания), + высота яруса
  cmdCheckPlacement(p, d) {
    const type = String(d.type || '');
    const x = Number(d.x), z = Number(d.z), rot = Number(d.rot) || 0;
    if (!isFinite(x) || !isFinite(z)) return { ok: false, err: 'Некорректные координаты' };
    if (type === 'sapling_plant') {
      if ((p.inventory.sapling || 0) < 1) return { ok: true, err: 'Нет саженцев — создайте их в меню крафта' };
      if (!this.nav.terrainOk(x, z) || this.world.height(x, z) < 1.2) return { ok: true, err: 'Здесь нельзя посадить дерево' };
      this.obs.query(x, z, 6, this.tmp);
      for (const o of this.tmp) {
        if (o.k !== undefined) { if (o.k === K.MINE) { const mm = this.world.mines[o.mine]; if (dist(o.x, o.z, x, z) < MINE_MOUND_R + 1 || (mm && inMound(mm, x, z, 1))) return { ok: true, err: 'Мешает шахта' }; continue; } if (dist(o.x, o.z, x, z) < (o.cr || 0.5) + 1.2 && (o.amt > 0 || o.k === K.SAPLING || o.k === K.BUSH)) return { ok: true, err: 'Слишком близко к другому объекту' }; }
        else if (o.type && this.distToB(o, x, z) < 1.2) return { ok: true, err: 'Мешает постройка' };
      }
      return { ok: true, err: null };
    }
    const def = BUILDINGS[type] || CARRIAGES[type];
    if (!def || type === 'base' || type === 'path' || type === 'bridge' || type === 'mtn_ladder') return { ok: true, err: null };
    if (isDigMine(type)) {
      const base = this.base(p);
      if (!base) return { ok: true, err: 'Сначала установите базу' };
      if (base.level < def.lvl) return { ok: true, err: 'Требуется уровень базы ' + def.lvl };
      const a = Math.round(rot / (Math.PI / 4)) * (Math.PI / 4);
      const dx = Math.round(Math.sin(a) * 100000) / 100000, dz = Math.round(Math.cos(a) * 100000) / 100000;
      const c = this.digSpot(x, z, dx, dz);
      if (!c.ok) return { ok: true, err: c.why };
      return { ok: true, err: this.validPlacement(p, type, x + dx * MINE_LEN / 2, z + dz * MINE_LEN / 2, 0) || null, h0: c.h0 };
    }
    const info = { high: !!d.high };
    const err = this.validPlacement(p, type, x, z, rot, info) || null;
    return { ok: true, err, y: info.y, by: info.by, ey: info.ey, sup: info.sup };
  }
  digSpot(x, z, dx, dz) {
    const mx = x + dx * MINE_LEN * 0.5, mz = z + dz * MINE_LEN * 0.5;
    let mn = 1e9, mxh = -1e9;
    for (let a = 0; a < 16; a++) for (let r = 0; r <= MINE_MOUND_R; r += 3) {
      const an = a / 16 * Math.PI * 2, h = this.world.height(mx + Math.cos(an) * r, mz + Math.sin(an) * r);
      if (h < mn) mn = h; if (h > mxh) mxh = h;
    }
    if (mn < 1.0) return { ok: false, why: 'Слишком близко к воде' };
    if (mxh - mn > 9) return { ok: false, why: 'Слишком крутой обрыв для входа' };
    return { ok: true, h0: mxh + 0.05 };
  }
  // покупка постройки: ресурсы списываются, постройка попадает в инвентарь
  cmdBuyBuilding(p, d) {
    const type = d.type;
    const def = BUILDINGS[type] || CARRIAGES[type];
    if (!def || type === 'base' || type === 'path' || type === 'bridge' || type === 'mtn_ladder' || type === 'sapling_plant' || def.removed || def.mineFlag) return { ok: false, err: 'Это нельзя купить' };
    if (def.trophy) return { ok: false, err: 'Трофеи не продаются — их добывают, разрушая постройки врага' };
    let qty = clampInt(d.qty, 1, 50);
    if (def.outpost) {
      const have = this.outpostsOf(p).length + (p.binv[type] || 0);
      if (have >= OUTPOST.max) return { ok: false, err: 'Не больше ' + OUTPOST.max + ' аванпостов (с учётом купленных)' };
      qty = Math.min(qty, OUTPOST.max - have);
    }
    if (def.lvl && this.level(p) < def.lvl) return { ok: false, err: 'Требуется уровень базы ' + def.lvl };
    if (!this.base(p)) return { ok: false, err: 'Сначала установите базу' };
    if (!this.spend(p, costMul(def.cost, qty))) return { ok: false, err: 'Недостаточно ресурсов' };
    p.binv[type] = (p.binv[type] || 0) + qty;
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, n: p.binv[type] };
  }
  placeBridge(p, d) {
    const x1 = Number(d.x1), z1 = Number(d.z1), x2 = Number(d.x2), z2 = Number(d.z2);
    if (![x1, z1, x2, z2].every(isFinite)) return { ok: false, err: 'Некорректные координаты' };
    const base = this.base(p);
    if (!base) return { ok: false, err: 'Сначала установите базу' };
    const len = dist(x1, z1, x2, z2);
    if (len < 4) return { ok: false, err: 'Слишком короткий мост' };
    if (len > 140) return { ok: false, err: 'Максимальная длина моста — 140 блоков' };
    if (this.monument) {
      const M = this.monument, vx = x2 - x1, vz = z2 - z1, t = Math.max(0, Math.min(1, ((M.x - x1) * vx + (M.z - z1) * vz) / (len * len)));
      const e = this.monBlockErr(x1 + vx * t, z1 + vz * t, 3); if (e) return { ok: false, err: e };
    }
    const lim = buildRadius(base.level) + 30;
    if (dist(x1, z1, base.x, base.z) > lim || dist(x2, z2, base.x, base.z) > lim) return { ok: false, err: 'Мост слишком далеко от базы' };
    const W = this.world;
    for (const [x, z] of [[x1, z1], [x2, z2]]) if (W.height(x, z) < 0.9 || !this.nav.walkOk(x, z)) return { ok: false, err: 'Концы моста должны стоять на берегу' };
    for (let t = 0; t <= len; t += 1.5) {
      const x = x1 + (x2 - x1) * t / len, z = z1 + (z2 - z1) * t / len;
      this.obs.query(x, z, 4, this.tmp);
      for (const o of this.tmp) {
        if (o.k !== undefined) { if (o.k === K.MINE) { const mm = W.mines[o.mine]; if (mm && inMound(mm, x, z, 2.4)) return { ok: false, err: 'Мешает шахта' }; continue; } if (this.resAlive(o) && dist(o.x, o.z, x, z) < (o.cr || 0.5) + 2.2) return { ok: false, err: 'Мешают деревья или камни' }; }
        else if (o.type && o.ey === undefined && !BUILDINGS[o.type]?.passable && this.distToB(o, x, z) < 2.2) return { ok: false, err: 'Мешает постройка' };
      }
    }
    for (const b of W.bridges) { const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2; if (W.bridgeY(b, mx, mz) !== null || W.bridgeY(b, x1, z1) !== null && W.bridgeY(b, x2, z2) !== null) return { ok: false, err: 'Здесь уже есть мост' }; }
    const cost = { wood: Math.ceil(len) * (BUILDINGS.bridge.cost.wood || 3) };
    if (!this.spend(p, cost)) return { ok: false, err: 'Нужно древесины: ' + cost.wood };
    const b = this.makeBuilding(p.uid, 'bridge', (x1 + x2) / 2, (z1 + z2) / 2, Math.atan2(x2 - x1, z2 - z1), { x1, z1, x2, z2 });
    this.addBuilding(b);
    return { ok: true, id: b.id };
  }
  // горная лестница: нижний конец у подножия (на равнине), верхний — на горе; длина 4–80 блоков
  placeMtnLadder(p, d) {
    let x1 = Number(d.x1), z1 = Number(d.z1), x2 = Number(d.x2), z2 = Number(d.z2);
    if (![x1, z1, x2, z2].every(isFinite)) return { ok: false, err: 'Некорректные координаты' };
    const base = this.base(p);
    if (!base) return { ok: false, err: 'Сначала установите базу' };
    const W = this.world;
    if (W.height(x1, z1) > W.height(x2, z2)) { [x1, x2] = [x2, x1]; [z1, z2] = [z2, z1]; }   // 1 — низ, 2 — верх
    const len = dist(x1, z1, x2, z2);
    if (len < 4) return { ok: false, err: 'Слишком короткая лестница' };
    if (len > 80) return { ok: false, err: 'Максимальная длина горной лестницы — 80 блоков' };
    if (W.height(x2, z2) - W.height(x1, z1) < 1.5) return { ok: false, err: 'Лестницу ставят на склон: один конец внизу, другой наверху' };
    if (this.monument) {
      const M = this.monument, vx = x2 - x1, vz = z2 - z1, t = Math.max(0, Math.min(1, ((M.x - x1) * vx + (M.z - z1) * vz) / (len * len)));
      const e = this.monBlockErr(x1 + vx * t, z1 + vz * t, 3); if (e) return { ok: false, err: e };
    }
    const lim = buildRadius(base.level) + 30;
    if (dist(x1, z1, base.x, base.z) > lim && dist(x2, z2, base.x, base.z) > lim) return { ok: false, err: 'Лестница слишком далеко от базы' };
    const c1 = this.nav.cellOf(x1, z1), c2 = this.nav.cellOf(x2, z2);
    if (W.height(x1, z1) < 0.9 || c1 < 0 || !this.nav.standIdx(c1) && this.nav.terrain[c1] !== 5) return { ok: false, err: 'Нижний конец должен стоять на земле у подножия' };
    if (c2 < 0 || this.nav.terrain[c2] === 1 || this.nav.terrain[c2] === 3) return { ok: false, err: 'Верхний конец должен стоять на горе' };
    // верх — на скале или плато: там должна быть клетка, где можно стоять (иначе сдвигаем на ближайшую)
    if (this.nav.terrain[c2] === 4) {
      let best = null, bd = 1e9;
      for (let ox = -4; ox <= 4; ox += 1) for (let oz = -4; oz <= 4; oz += 1) {
        const c = this.nav.cellOf(x2 + ox, z2 + oz);
        if (c >= 0 && this.nav.standIdx(c) && ox * ox + oz * oz < bd) { bd = ox * ox + oz * oz; best = [x2 + ox, z2 + oz]; }
      }
      if (!best) return { ok: false, err: 'Наверху некуда выйти — поставьте верхний конец на площадку или склон' };
      [x2, z2] = best;
    }
    // сам пролёт: не через воду и не сквозь постройки
    const L2 = dist(x1, z1, x2, z2);
    for (let t = 0; t <= L2; t += 1.5) {
      const x = x1 + (x2 - x1) * t / L2, z = z1 + (z2 - z1) * t / L2;
      if (W.height(x, z) < 0.3) return { ok: false, err: 'Лестница не может идти через воду' };
      this.obs.query(x, z, 3, this.tmp);
      for (const o of this.tmp) {
        if (o.k !== undefined) { if (o.k === K.MINE) { const mm = W.mines[o.mine]; if (mm && inMound(mm, x, z, 1.6)) return { ok: false, err: 'Мешает шахта' }; continue; } if (this.resAlive(o) && dist(o.x, o.z, x, z) < (o.cr || 0.5) + 1.4) return { ok: false, err: 'Мешают деревья или камни' }; }
        else if (o.type && o.ey === undefined && !BUILDINGS[o.type]?.passable && !WALL_TYPES.has(o.type) && this.distToB(o, x, z) < 1.4) return { ok: false, err: 'Мешает постройка' };
      }
    }
    for (const b of W.bridges) { const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2; if (W.bridgeY(b, mx, mz) !== null) return { ok: false, err: 'Здесь уже есть мост или лестница' }; }
    const def = BUILDINGS.mtn_ladder, n = Math.ceil(L2);
    const cost = { wood: n * def.cost.wood, stone: n * def.cost.stone };
    if (!this.spend(p, cost)) return { ok: false, err: 'Нужно: древесины ' + cost.wood + ', камня ' + cost.stone };
    const b = this.makeBuilding(p.uid, 'bridge', (x1 + x2) / 2, (z1 + z2) / 2, Math.atan2(x2 - x1, z2 - z1), { x1, z1, x2, z2, lad: 1 });
    this.addBuilding(b);
    return { ok: true, id: b.id };
  }
  // несколько саженцев сразу (точки из выделенной области)
  cmdPlantMany(p, d) {
    if (!Array.isArray(d.pts)) return { ok: false };
    let ok = 0, err = '';
    for (const q of d.pts.slice(0, 200)) {
      if ((p.inventory.sapling || 0) < 1) { err = 'Саженцы закончились'; break; }
      const x = Number(q[0]), z = Number(q[1]);
      if (!isFinite(x) || !isFinite(z)) continue;
      const r = this.plantSapling(p, x, z);
      if (r.ok) ok++; else err = r.err || err;
    }
    return ok ? { ok: true, n: ok, err } : { ok: false, err: err || 'Здесь нельзя посадить деревья' };
  }
  // удалить ненужные предметы/постройки из инвентаря (с возвратом 50% ресурсов)
  cmdDiscard(p, d) {
    const inv = d.b ? p.binv : p.inventory;
    const key = String(d.item || '');
    const have = inv[key] || 0;
    if (!have) return { ok: false, err: 'Нет такого предмета' };
    const def = d.b ? (BUILDINGS[key] || CARRIAGES[key]) : ITEMS[key];
    if (d.b && def && def.trophy) return { ok: false, err: 'Трофей нельзя удалить' };
    const n = d.all ? have : clampInt(d.qty, 1, have);
    inv[key] = have - n; if (inv[key] <= 0) delete inv[key];
    const refund = {}, lost = {};
    if (def && def.cost) {
      const mul = n / (def.yield || 1);
      for (const k in def.cost) {
        const amt = Math.floor(def.cost[k] * mul * 0.5);
        if (amt > 0) refund[k] = amt;
      }
      for (const k in refund) {
        const put = this.deposit(p, k, refund[k]);
        if (put < refund[k]) lost[k] = refund[k] - put;
      }
      if (Object.keys(lost).length) {
        const bb = this.base(p);
        if (bb) this.dropLoot(bb.x, bb.z + BASE_RADIUS + 2, lost);
      }
    }
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, n, refund };
  }
  placePath(p, d) {
    const x1 = Number(d.x1), z1 = Number(d.z1), x2 = Number(d.x2), z2 = Number(d.z2);
    if (![x1, z1, x2, z2].every(isFinite)) return { ok: false, err: 'Некорректные координаты' };
    const base = this.base(p);
    if (!base) return { ok: false, err: 'Сначала установите базу' };
    const len = dist(x1, z1, x2, z2);
    if (len < 2) return { ok: false, err: 'Слишком короткая тропинка' };
    if (len > 80) return { ok: false, err: 'Максимальная длина тропинки — 80 блоков' };
    const lim = buildRadius(base.level) + 30;
    if (dist(x1, z1, base.x, base.z) > lim || dist(x2, z2, base.x, base.z) > lim) return { ok: false, err: 'Тропинка слишком далеко от базы' };
    for (let t = 0; t <= len; t += 1) {
      const x = x1 + (x2 - x1) * t / len, z = z1 + (z2 - z1) * t / len;
      if (!this.nav.terrainOk(x, z)) return { ok: false, err: 'Тропинка проходит через воду или скалы' };
    }
    const cost = { gold: Math.ceil(len / BUILDINGS.path.perBlocks) };
    if (!this.spend(p, cost)) return { ok: false, err: 'Нужно золото: ' + cost.gold };
    const b = this.makeBuilding(p.uid, 'path', (x1 + x2) / 2, (z1 + z2) / 2, Math.atan2(x2 - x1, z2 - z1), { x1, z1, x2, z2 });
    this.addBuilding(b);
    return { ok: true, id: b.id };
  }
  plantSapling(p, x, z) {
    if ((p.inventory.sapling || 0) < 1) return { ok: false, err: 'Нет саженцев — создайте их в меню крафта' };
    if (!this.nav.terrainOk(x, z) || this.world.height(x, z) < 1.2) return { ok: false, err: 'Здесь нельзя посадить дерево' };
    this.obs.query(x, z, 6, this.tmp);
    for (const o of this.tmp) {
      if (o.k !== undefined) { if (o.k === K.MINE) { const mm = this.world.mines[o.mine]; if (dist(o.x, o.z, x, z) < MINE_MOUND_R + 1 || (mm && inMound(mm, x, z, 1))) return { ok: false, err: 'Мешает шахта' }; continue; } if (dist(o.x, o.z, x, z) < (o.cr || 0.5) + 1.2 && (o.amt > 0 || o.k === K.SAPLING || o.k === K.BUSH)) return { ok: false, err: 'Слишком близко к другому объекту' }; }
      else if (o.type && this.distToB(o, x, z) < 1.2) return { ok: false, err: 'Мешает постройка' };
    }
    p.inventory.sapling--; p.dirtyMe = true; p.dirtySave = true;
    const W = this.world;
    const r = { id: W.resources.length, k: K.SAPLING, x, z, s: 1, rot: this.rand() * Math.PI * 2, amt: 0, max: 0, r: NODE[K.SAPLING].r, growAt: this.time + SAPLING_GROW };
    W.resources.push(r);
    this.registerResource(r);
    this.worldDirty = true;
    this.emitAll('res:add', this.resPublic(r));
    return { ok: true };
  }
  cmdDemolish(p, d) {
    const b = this.buildings.get(d.id);
    if (!b || b.owner !== p.uid) return { ok: false, err: 'Это не ваша постройка' };
    if (b.type === 'base') return { ok: false, err: 'Базу нельзя снести' };
    if (BUILDINGS[b.type] && BUILDINGS[b.type].warehouse && b.built) {
      let others = 0;
      for (const o of this.buildings.values()) if (o !== b && o.owner === p.uid && o.built && !o.demolish && BUILDINGS[o.type] && BUILDINGS[o.type].warehouse) others++;
      if (!others) return { ok: false, err: 'Нельзя снести последний склад — сначала постройте другой' };
    }
    if (b.demolish) return { ok: true };
    const def = BUILDINGS[b.type] || CARRIAGES[b.type];
    b.demolish = { p: 0, dur: Math.max(3, (def.time || 10) * 0.4) };
    this.updateBuilding(b);
    return { ok: true };
  }
  cmdDemolishMine(p, d) {
    const W = this.world;
    const rid = Number(d && d.id);
    const r = Number.isInteger(rid) ? W.resources[rid] : null;
    if (!r || !this.isDugCustomMine(r)) return { ok: false, err: 'Это не выкопанная вами шахта' };
    const m = r.mine !== undefined ? W.mines[r.mine] : null;
    if (!m || m.gone) return { ok: false, err: 'Шахта уже засыпана' };
    // Сначала пробуем через флаг этой шахты (если он есть)
    let flag = null;
    for (const b of this.buildings.values()) {
      if (b.type === 'mine_flag' && b.mine && Math.abs(b.mine.x - m.x) < 0.05 && Math.abs(b.mine.z - m.z) < 0.05) { flag = b; break; }
    }
    if (flag) return this.cmdDemolish(p, { id: flag.id });
    const own = r.owner || this.inferDugMineOwner(r);
    if (own !== p.uid) return { ok: false, err: 'Это чужая шахта' };
    m.gone = true;
    this.nav.addMine(m, -1);
    this.unregisterResource(r);
    r.amt = 0; r.gone = true;
    this.worldDirty = true;
    p.dirtySave = true;
    this.emitAll('res:gone', { id: r.id, mx: m.x, mz: m.z });
    this.notify(p.uid, 'Шахта засыпана', 'info');
    return { ok: true, instant: true };
  }
  cmdGate(p, d) {
    const b = this.buildings.get(d.id);
    if (!b || b.owner !== p.uid || !BUILDINGS[b.type] || !BUILDINGS[b.type].gate || !b.built) return { ok: false };
    b.open = !b.open;
    this.refreshBuildingNav(b);
    this.updateBuilding(b);
    p.dirtySave = true;
    return { ok: true, open: b.open };
  }
  findLadder(b, owner) {
    for (const l of this.buildings.values()) if (l.owner === owner && l.type === 'ladder' && l.built && this.distToB(b, l.x, l.z) < 2.2) return l;
    return null;
  }
  cmdClimb(p, d) {
    const b = this.buildings.get(d.id);
    if (!b || b.owner !== p.uid || !b.built) return { ok: false, err: 'Нельзя подняться' };
    const def = BUILDINGS[b.type];
    if (!def || !(def.climb || def.climbLadder || def.support)) return { ok: false, err: 'На это сооружение нельзя подняться' };
    if (def.deck) {
      if (!this.canReachDeckComp(p.uid, this.deck.comp(b.x, b.z))) return { ok: false, err: 'Поставьте лестницу к этой платформе (или к соединённой с ней)' };
      const us = this.orderable(p, d.units);
      // ПКМ по настилу: строй встаёт там, куда кликнули (если точка — на этом же ярусе), иначе — у центра платформы
      const hasPt = Number.isFinite(d.x) && Number.isFinite(d.z) && this.deck.walkable(d.x, d.z) && this.deck.comp(d.x, d.z) === this.deck.comp(b.x, b.z);
      const pos = hasPt ? this.deckFormation(us, d.x, d.z) : this.formation(us, b.x, b.z);
      us.forEach((u, i) => {
        let [px, pz] = pos[i] || [b.x, b.z];
        if (!this.deck.walkable(px, pz)) { const q = this.deck.nearestWalkable(px, pz, 8); if (q) { px = q[0]; pz = q[1]; } else { px = b.x; pz = b.z; } }
        this.prepare(u); this.setTask(u, { type: 'move' }); this.moveTo(u, px, pz, 0, true);
        if (u.guard) { u.post = [px, pz]; u.postDeck = true; }
      });
      return { ok: true };
    }
    const ladder = def.climb ? null : this.findLadder(b, p.uid);
    if (!def.climb && !ladder) return { ok: false, err: 'Нужна лестница рядом с сооружением' };
    for (const u of this.orderable(p, d.units)) { this.prepare(u); this.setTask(u, { type: 'climb', bid: b.id, lid: ladder ? ladder.id : 0 }); }
    return { ok: true };
  }
  cmdCrew(p, d) {
    const b = this.buildings.get(d.id);
    if (!b || b.owner !== p.uid || !(b.type === 'cannon' || b.type === 'catapult') || !b.built) return { ok: false, err: 'Нужна готовая пушка или катапульта' };
    let us = this.orderable(p, d.units, false, true);
    if (!us.length) {
      // кнопка «Назначить расчёт» без выбранных: ближайший свободный юнит
      let best = null, bd = 90;
      for (const o of this.units.values()) {
        if (o.owner !== p.uid || o.inC || o.cls === 'wolf' || !(o.task.type === 'idle' || (o.task.type === 'move' && o.task.auto))) continue;
        const dd = dist(o.x, o.z, b.x, b.z); if (dd < bd) { bd = dd; best = o; }
      }
      if (!best) return { ok: false, err: 'Нет свободных юнитов рядом — выберите юнита и нажмите ПКМ по пушке' };
      us = [best];
    }
    const u = us[0];
    if (b.crew && b.crew !== u.id) { const old = this.units.get(b.crew); if (old) this.setTask(old, { type: 'idle' }); }
    this.prepare(u);
    this.setTask(u, { type: 'crew', bid: b.id });
    return { ok: true };
  }

  // ------------------------------------------------------------ база
  cmdPlaceBase(p, d) {
    if (!p.needsBase) return { ok: false, err: 'База уже установлена' };
    { const ms = this.finalBanLeft(p); if (ms > 0) return { ok: false, err: 'Финальная битва: вы погибли — новую базу можно поставить через ' + Math.ceil(ms / 60000) + ' мин' }; }
    const x = Number(d.x), z = Number(d.z);
    if (!isFinite(x) || !isFinite(z)) return { ok: false, err: 'Некорректные координаты' };
    const err = this.validBaseSpot(p, x, z);
    if (err) return { ok: false, err };
    const b = this.makeBuilding(p.uid, 'base', x, z, 0, { level: 1 });
    b.shieldUntil = Date.now() + SHIELD.base * 1000;   // новая база: 3 часа защиты от атак (и её юниты у базы)
    this.addBuilding(b);
    p.baseId = b.id; p.needsBase = false; p.baseSince = this.time;
    p.stats.baseLevel = Math.max(p.stats.baseLevel, 1);
    // стартовый склад игрок ставит сам (бесплатно, в радиусе whRadius(1) от базы) — см. cmdPlaceStartWh
    // стартовые юниты (до 3)
    let have = this.population(p);
    for (let i = have; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + 0.5;
      this.spawnUnit(p, 'normal', x + Math.cos(a) * (BASE_RADIUS + 3), z + Math.sin(a) * (BASE_RADIUS + 3));
    }
    p.dirtyMe = true; p.dirtySave = true;
    this.broadcastPlayers();
    this.notify(p.uid, 'База основана! Первые 3 часа она под защитой от атак. Теперь выберите место для бесплатного стартового склада (до ' + whRadius(1) + ' блоков от базы).', 'good');
    return { ok: true };
  }
  // нужен ли игроку бесплатный стартовый склад (нет ни одного склада)
  needsWh(p) {
    if (!this.base(p)) return false;
    for (const b of this.buildings.values()) if (b.owner === p.uid && BUILDINGS[b.type] && BUILDINGS[b.type].warehouse) return false;
    return true;
  }
  cmdPlaceStartWh(p, d) {
    if (!this.needsWh(p)) return { ok: false, err: 'Стартовый склад уже есть' };
    const x = Number(d.x), z = Number(d.z), rot = Number(d.rot) || 0;
    if (!isFinite(x) || !isFinite(z)) return { ok: false, err: 'Некорректные координаты' };
    const err = this.validPlacement(p, 'wh_wood', x, z, rot);
    if (err) return { ok: false, err };
    const w = this.makeBuilding(p.uid, 'wh_wood', x, z, rot);
    w.built = true; w.progress = 1; w.hp = w.maxHp; w.starter = true;
    this.addBuilding(w);
    this.clearResUnderBuilding(w);
    p.dirtyMe = true; p.dirtySave = true;
    this.notify(p.uid, 'Стартовый склад построен! Юниты будут сдавать сюда ресурсы. Этот склад снести нельзя.', 'good');
    return { ok: true, id: w.id };
  }
  hasBuilt(p, type) { for (const b of this.buildings.values()) if (b.owner === p.uid && b.type === type && b.built) return true; return false; }
  // лечение юнитов ягодами (едой со складов): 1 еда = HEAL_PER_FOOD HP
  cmdHeal(p, d) {
    const us = this.orderable(p, d.units, true).filter(u => u.hp < u.maxHp);
    if (!us.length) return { ok: false, err: 'Выбранные юниты здоровы' };
    let food = this.totals(p).food || 0;
    if (food <= 0) return { ok: false, err: 'Нет еды на складах — соберите ягоды или постройте ферму' };
    let spent = 0, healed = 0;
    us.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    for (const u of us) {
      if (food <= 0) break;
      const need = Math.ceil((u.maxHp - u.hp) / HEAL_PER_FOOD);
      const use = Math.min(need, food);
      u.hp = Math.min(u.maxHp, u.hp + use * HEAL_PER_FOOD);
      food -= use; spent += use; healed++;
      u.metaDirty = true;
      this.fx({ type: 'heal', x: u.x, z: u.z });
    }
    this.spend(p, { food: spent });
    return { ok: true, healed, spent };
  }
  // ---- печи: плавка руды и выжиг угля
  // сколько штук рецепта можно загрузить прямо сейчас (сырьё и топливо со складов)
  smeltMax(p, b, rec, fuel) {
    const t = this.totals(p), F = BUILDINGS[b.type].furnace;
    let n = Infinity;
    for (const k in rec.in) n = Math.min(n, Math.floor((t[k] || 0) / rec.in[k]));
    if (!isFinite(n)) n = 0;
    if (!rec.noFuel) {
      const heat = (b.heat || 0) + (fuel !== 'wood' ? (t.coal || 0) * FUEL.coal : 0) + (fuel !== 'coal' ? (t.wood || 0) * FUEL.wood : 0);
      n = Math.min(n, Math.floor(heat / F.fuel));
    }
    return Math.max(0, n);
  }
  // вернуть на склады загруженное в печь сырьё (не переплавленное)
  // забрать загруженное сырьё: ровно столько, сколько помещается на складах; остальное остаётся в печи (ничего не теряется и не «переполняет» склады)
  furnaceTakeBack(p, b) {
    const sm = b.smelt;
    if (!sm) return { back: 0, left: 0 };
    const rec = SMELT[sm.r];
    if (!rec || !sm.loaded || sm.left <= 0) { b.smelt = null; this.updateBuilding(b); p.dirtyMe = true; return { back: 0, left: 0 }; }
    const per = Object.values(rec.in).reduce((a, v) => a + v, 0) || 1;
    const free = Math.max(0, this.capInfo(p).free);
    const n = Math.min(sm.left, Math.floor(free / per));
    let back = 0;
    if (n > 0) {
      const items = costMul(rec.in, n);
      for (const k in items) {
        const put = this.deposit(p, k, items[k]);
        back += put;
        if (put < items[k]) { this.dropLoot(b.x, b.z, { [k]: items[k] - put }); }   // страховка (не должно случаться)
      }
      sm.left -= n;
    }
    if (sm.left <= 0) b.smelt = null;
    else { sm.busy = false; sm.p = 0; sm.paused = true; }
    this.updateBuilding(b);
    p.dirtyMe = true; p.dirtySave = true;
    return { back, left: b.smelt ? sm.left * per : 0 };
  }
  cmdFurnace(p, d) {
    const b = this.buildings.get(Number(d.id));
    if (!b || b.owner !== p.uid) return { ok: false, err: 'Это не ваша печь' };
    const def = BUILDINGS[b.type];
    if (!def || !def.furnace) return { ok: false, err: 'Это не печь' };
    if (!b.built) return { ok: false, err: 'Печь ещё строится' };
    if (d.resume) { if (b.smelt) { b.smelt.paused = false; this.updateBuilding(b); } return { ok: true }; }
    if (d.stop || d.takeBack) {
      const r = this.furnaceTakeBack(p, b);
      if (r.left > 0) return { ok: true, back: r.back, left: r.left, warn: 'На складах не хватает места: забрано ' + r.back + ', в печи осталось ' + r.left + ' (печь на паузе). Освободите место и заберите остальное или продолжите плавку.' };
      return { ok: true, back: r.back };
    }
    const rec = SMELT[d.recipe];
    if (!rec) return { ok: false, err: 'Неизвестный рецепт' };
    if (!!rec.forge !== !!def.furnace.forge) return { ok: false, err: rec.forge ? '«' + rec.name + '» сплавляют только в Горне' : 'В горне только сплавляют металлы (флюрит, цинубий) — руду плавят в печи' };
    if (b.smelt && b.smelt.r !== d.recipe) return { ok: false, err: 'Печь занята: идёт «' + SMELT[b.smelt.r].name + '». Дождитесь окончания или нажмите «Забрать загруженное»' };
    const fuel = d.fuel === 'coal' || d.fuel === 'wood' ? d.fuel : 'auto';
    const max = this.smeltMax(p, b, rec, fuel);
    const qty = Math.min(clampInt(d.qty, 1, 9999), max);
    if (qty < 1) {
      const t = this.totals(p);
      const noOre = Object.keys(rec.in).some(k => (t[k] || 0) < rec.in[k]);
      return { ok: false, err: noOre ? 'Недостаточно сырья на складах' : 'Недостаточно топлива (уголь или древесина)' };
    }
    // сырьё сразу загружается в печь (списывается со складов) — его можно забрать обратно кнопкой
    this.spend(p, costMul(rec.in, qty));
    if (b.smelt) { b.smelt.left += qty; b.smelt.fuel = fuel; b.smelt.paused = false; }
    else b.smelt = { r: d.recipe, left: qty, p: 0, busy: false, fuel, wait: '', loaded: true };
    this.updateBuilding(b);
    p.dirtyMe = true;
    return { ok: true, qty };
  }
  // забрать топливо для одной плавки (true — хватило)
  takeFuel(p, b, need) {
    if ((b.heat || 0) >= need) { b.heat -= need; return true; }
    const t = this.totals(p), mode = b.smelt.fuel;
    let heat = b.heat || 0;
    const plan = { coal: 0, wood: 0 };
    const order = mode === 'coal' ? ['coal'] : mode === 'wood' ? ['wood'] : ['coal', 'wood'];
    for (const k of order) {
      while (heat < need && (t[k] || 0) - plan[k] > 0) { plan[k]++; heat += FUEL[k]; }
    }
    if (heat < need) return false;
    this.spend(p, plan);
    b.heat = heat - need;
    return true;
  }
  updateFurnace(b, def, dt) {
    const sm = b.smelt;
    if (!sm || sm.paused) return;
    const p = this.players.get(b.owner);
    if (!p) return;
    const rec = SMELT[sm.r];
    if (!rec) { b.smelt = null; this.updateBuilding(b); return; }
    const F = def.furnace;
    // старое сохранение: сырьё не было загружено — загружаем сколько есть
    if (!sm.loaded) {
      let n = sm.left;
      for (const k in rec.in) n = Math.min(n, Math.floor((this.totals(p)[k] || 0) / rec.in[k]));
      sm.left = Math.max(0, n); sm.loaded = true; sm.busy = false; sm.p = 0;
      if (sm.left > 0) this.spend(p, costMul(rec.in, sm.left));
    }
    const setWait = (w) => { if (sm.wait !== w) { sm.wait = w; this.updateBuilding(b); } };
    if (!sm.busy) {
      if (sm.left <= 0) { b.smelt = null; this.updateBuilding(b); this.notifyOnce(p, 'smeltDone' + b.id, BUILDINGS[b.type].name + ': плавка завершена', 'good', 5); return; }
      if (!rec.noFuel && !this.takeFuel(p, b, F.fuel)) { setWait('fuel'); this.notifyOnce(p, 'nofuel' + b.id, BUILDINGS[b.type].name + ': нет топлива (уголь или древесина)', 'warn', 30); return; }
      sm.busy = true; sm.p = 0; setWait('');
      this.updateBuilding(b);
    }
    if (sm.wait === 'full') {
      if (this.deposit(p, rec.out, 1) < 1) return;
      sm.busy = false; sm.left--; sm.p = 0; setWait('');
      this.updateBuilding(b);
      return;
    }
    const old = sm.p;
    sm.p = Math.min(1, sm.p + dt * F.speed / rec.time);
    if (Math.floor(old * 5) !== Math.floor(sm.p * 5)) this.updateBuilding(b);
    if (sm.p >= 1) {
      if (this.deposit(p, rec.out, 1) < 1) { sm.p = 1; setWait('full'); this.notifyOnce(p, 'whfull', 'Склады заполнены — печь ждёт места', 'warn', 30); return; }
      sm.busy = false; sm.left--; sm.p = 0;
      p.dirtyMe = true;
      this.updateBuilding(b);
    }
  }
  validBaseSpot(p, x, z) {
    const W = this.world;
    if (x < 70 || z < 70 || x > WORLD_SIZE - 70 || z > WORLD_SIZE - 70) return 'Слишком близко к краю мира';
    for (const q of this.players.values()) {
      if (q.uid === p.uid) continue;
      const b = this.base(q);
      // дистанция новых баз считается по зонам МАКСИМАЛЬНОГО уровня (TERR.MAX_LVL): две базы,
      // поставленные по этому правилу, никогда не пересекутся зонами в будущем; касание запрещено
      const coreMax = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));
      const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST, coreMax * 2);
      if (b && dist(b.x, b.z, x, z) <= minBD) return 'Слишком близко к базе игрока ' + q.name + ' (нужно минимум ' + minBD + ' блоков между ядрами — зоны на ' + TERR.MAX_LVL + ' уровне не должны пересекаться)';
    }
    { const e = this.monBlockErr(x, z, BASE_RADIUS + 4); if (e) return e; }
    const s = this.nav.circleSamples(x, z, BASE_RADIUS + 1);
    let mn = 1e9, mx = -1e9;
    for (let i = 0; i < s.length; i += 2) {
      const h = W.height(s[i], s[i + 1]);
      if (h < 0.8 || !this.nav.terrainOk(s[i], s[i + 1])) return 'Нельзя ставить базу в воде';
      if (W.slope(s[i], s[i + 1]) > 0.42) return 'Слишком крутой склон';
      mn = Math.min(mn, h); mx = Math.max(mx, h);
    }
    if (mx - mn > 3) return 'Слишком крутой склон';
    this.obs.query(x, z, BASE_RADIUS + 12, this.tmp);
    for (const o of this.tmp) {
      if (o.k === K.MINE) { if (dist(o.x, o.z, x, z) < MINE_MOUND_R + BASE_RADIUS + 3) return 'Слишком близко к шахте'; continue; }
      if (o.k !== undefined && (o.amt > 0 || o.k === K.BUSH || o.k === K.SAPLING) && dist(o.x, o.z, x, z) < BASE_RADIUS + (o.cr || 0.5) + 0.5) return 'Место занято деревьями или камнями';
      if (o.type && o.type !== 'path' && this.distToB(o, x, z) < BASE_RADIUS + 1) return 'Место занято';
    }
    for (const b of W.bridges) if (W.bridgeY(b, x, z) !== null || dist((b.ax + b.bx) / 2, (b.az + b.bz) / 2, x, z) < b.len / 2 + 12) return 'Слишком близко к мосту';
    return null;
  }
  // улучшение базы — стройка: ресурсы списываются сразу, уровень растёт, когда строители закончат
  cmdUpgrade(p, d) {
    const b = this.base(p);
    if (!b) return { ok: false, err: 'Нет базы' };
    if (b.level >= BASE_MAX_LEVEL) return { ok: false, err: 'Максимальный уровень' };
    if (b.upg) return { ok: false, err: 'Улучшение уже строится — отправьте больше строителей, чтобы ускорить' };
    const cost = baseUpgradeCost(b.level + 1);
    if (!this.spend(p, cost)) return { ok: false, err: 'Недостаточно золота' };
    b.upg = { to: b.level + 1, p: 0 };
    b.builders = new Set();
    // строители: выбранные юниты со свободными руками, иначе — свободные юниты рядом с базой
    let us = this.orderable(p, (d && d.units) || []).filter(u => !u.hand);
    if (!us.length) us = [...this.units.values()].filter(u => u.owner === p.uid && !u.hand && !u.inC && !u.elevated && u.task.type === 'idle' && dist(u.x, u.z, b.x, b.z) < 70).slice(0, 4);
    for (const u of us) { this.prepare(u); this.setTask(u, { type: 'build', bid: b.id }); }
    this.updateBuilding(b);
    p.dirtyMe = true; p.dirtySave = true;
    this.notify(p.uid, 'Улучшение до уровня ' + b.upg.to + ' начато (' + this.fmtTime(baseUpgradeTime(b.upg.to)) + ' одним строителем). ' + (us.length ? 'Строителей: ' + us.length + '.' : 'Отправьте юнитов со свободными руками строить базу (ПКМ по базе).'), 'good');
    return { ok: true, builders: us.length };
  }
  fmtTime(sec) { return sec >= 60 ? Math.floor(sec / 60) + ' мин' + (sec % 60 ? ' ' + (sec % 60) + ' с' : '') : sec + ' с'; }
  finishUpgrade(b) {
    const p = this.players.get(b.owner);
    const oldMax = b.maxHp;
    b.level = b.upg.to;
    b.upg = null;
    for (const id of b.builders || []) { const u = this.units.get(id); if (u && u.task.type === 'build' && u.task.bid === b.id) this.setTask(u, { type: 'idle' }); }
    b.builders = null;
    b.maxHp = baseHP(b.level);
    b.hp = Math.min(b.maxHp, b.hp + (b.maxHp - oldMax));
    this.updateBuilding(b);
    if (!p) return;
    p.stats.baseLevel = Math.max(p.stats.baseLevel, b.level);
    p.dirtyMe = true; p.dirtySave = true;
    this.broadcastPlayers();
    const unlock = Object.entries(UNIT_CLASS).find(([k, c]) => c.level === b.level && k !== 'normal');
    this.notify(p.uid, 'База улучшена до уровня ' + b.level + (unlock ? '. Открыт найм: ' + unlock[1].name : ''), 'good');
  }
  cmdRecruit(p, d) {
    const b = this.base(p);
    if (!b) return { ok: false, err: 'Нет базы' };
    const cls = UNIT_CLASS[d.cls];
    if (!cls || cls.summon) return { ok: false, err: 'Неизвестный класс' };
    if (b.level < cls.level) return { ok: false, err: 'Требуется уровень базы ' + cls.level };
    if (this.population(p) + p.queue.length >= basePop(b.level)) return { ok: false, err: 'Достигнут лимит населения' };
    if (p.queue.length >= 10) return { ok: false, err: 'Очередь найма заполнена' };
    if (!this.spend(p, cls.cost)) return { ok: false, err: 'Недостаточно ресурсов' };
    p.queue.push({ cls: d.cls, t: cls.time, total: cls.time });
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true };
  }

  // ------------------------------------------------------------ экипировка, крафт
  cmdCraft(p, d) {
    if (d.res) {
      const cr = CRAFT_RES[d.res];
      if (!cr) return { ok: false, err: 'Неизвестный материал' };
      const qty = clampInt(d.qty, 1, 9999);
      if (this.level(p) < cr.lvl) return { ok: false, err: 'Требуется уровень базы ' + cr.lvl };
      if (!this.hasBuilt(p, 'workbench')) return { ok: false, err: 'Крафт возможен только на верстаке — постройте верстак (вкладка «Строительство»)' };
      if (!this.spend(p, costMul(cr.cost, qty))) return { ok: false, err: 'Недостаточно ресурсов' };
      const out = cr.out * qty, put = this.deposit(p, d.res, out);
      if (put < out) { const b = this.base(p); if (b) this.dropLoot(b.x, b.z + BASE_RADIUS + 2, { [d.res]: out - put }); this.notify(p.uid, 'Склады заполнены — часть лежит у базы', 'warn'); }
      p.stats.crafted += qty;
      p.dirtyMe = true; p.dirtySave = true;
      return { ok: true, n: out };
    }
    const it = ITEMS[d.item];
    if (!it) return { ok: false, err: 'Неизвестный предмет' };
    const qty = clampInt(d.qty, 1, 9999);
    if (this.level(p) < it.lvl) return { ok: false, err: 'Требуется уровень базы ' + it.lvl };
    if (!this.hasBuilt(p, 'workbench')) return { ok: false, err: 'Крафт возможен только на верстаке — постройте верстак (вкладка «Строительство»)' };
    if (it.max) {
      const have = this.itemCount(p, d.item);
      if (have + qty > it.max) return { ok: false, err: '«' + it.name + '»: не больше ' + it.max + ' пар всего (в инвентаре и на юнитах). Сейчас: ' + have };
    }
    if (!this.spend(p, costMul(it.cost, qty))) return { ok: false, err: 'Недостаточно ресурсов' };
    p.inventory[d.item] = (p.inventory[d.item] || 0) + qty * (it.yield || 1);
    p.stats.crafted += qty;
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true };
  }
  cmdEquip(p, d) {
    const it = ITEMS[d.item];
    if (!it || it.slot === 'item') return { ok: false, err: 'Этот предмет нельзя надеть' };
    const have = p.inventory[d.item] || 0;
    const us = this.orderable(p, d.units).slice(0, have);
    if (!us.length) return { ok: false, err: 'Нет предметов или юнитов' };
    const slot = it.slot === 'hand' ? 'hand' : it.slot === 'armor' ? 'armor' : it.slot === 'feet' ? 'feet' : 'pack';
    for (const u of us) {
      if (u[slot] === d.item) continue;
      if (u[slot]) p.inventory[u[slot]] = (p.inventory[u[slot]] || 0) + 1;
      u[slot] = d.item;
      p.inventory[d.item]--;
      if (slot === 'pack') {
        const cap = this.bagCap(u);
        if (u.bagN > cap) {
          const excess = {}; let over = u.bagN - cap;
          for (const k of RES) { const t = Math.min(over, u.bag[k]); if (t > 0) { excess[k] = t; u.bag[k] -= t; over -= t; } }
          u.bagN = sumObj(u.bag);
          this.dropLoot(u.x, u.z, excess);
        }
      }
      u.metaDirty = true;
      if (slot === 'hand' && u.task.type === 'build') this.setTask(u, { type: 'idle' });
    }
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, count: us.length };
  }
  cmdUnequip(p, d) {
    const slot = ['hand', 'armor', 'pack', 'feet'].indexOf(d.slot) >= 0 ? d.slot : 'hand';
    for (const u of this.orderable(p, d.units, false)) {
      if (!u[slot]) continue;
      p.inventory[u[slot]] = (p.inventory[u[slot]] || 0) + 1;
      u[slot] = null;
      if (slot === 'pack' && u.bagN > BASE_BAG) {
        const excess = {}; let over = u.bagN - BASE_BAG;
        for (const k of RES) { const t = Math.min(over, u.bag[k]); if (t > 0) { excess[k] = t; u.bag[k] -= t; over -= t; } }
        u.bagN = sumObj(u.bag);
        this.dropLoot(u.x, u.z, excess);
      }
      if (slot === 'hand' && (u.task.type === 'gather' || u.task.type === 'attack')) {
        if (u.task.type === 'gather') { const ok = u.task.targets.filter(id => this.world.resources[id] && this.gatherRate(u, this.world.resources[id]) > 0); if (!ok.length) this.setTask(u, { type: 'idle' }); else u.task.targets = ok; }
      }
      u.metaDirty = true;
    }
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true };
  }
  cmdRename(p, d) {
    const u = this.units.get(d.id);
    if (!u || u.owner !== p.uid) return { ok: false, err: 'Юнит не найден' };
    const name = sanitizeName(d.name, 10);
    if (!name) return { ok: false, err: 'Пустое имя' };
    u.name = name; u.metaDirty = true; p.dirtySave = true;
    return { ok: true };
  }
  cmdProcess(p, d) {
    const rate = PROCESS_RATE[d.res];
    if (!rate) return { ok: false, err: 'Этот ресурс нельзя переработать' };
    if (!this.warehouses(p).length) return { ok: false, err: 'Для переработки нужен склад' };
    if (!Number.isInteger(Number(d.gold)) || !(Number(d.gold) >= 1)) return { ok: false, err: 'Укажите целое количество золота' };
    let gold = clampInt(d.gold, 1, 100000), need = Math.ceil(gold * rate);
    if (rate < 1) { need = Math.max(1, Math.floor(gold * rate)); gold = Math.round(need / rate); }
    if (!this.canAfford(p, { [d.res]: need })) return { ok: false, err: 'Недостаточно ресурса' };
    // золото должно поместиться на склады (после списания сырья место освобождается)
    const room = this.capInfo(p).free + need;
    if (gold > room) return { ok: false, err: 'Недостаточно места на складах: поместится не больше ' + Math.max(0, Math.floor(room)) + ' золота' };
    this.spend(p, { [d.res]: need });
    const put = this.deposit(p, 'gold', gold);
    if (put < gold) { const b = this.base(p); if (b) this.dropLoot(b.x, b.z + BASE_RADIUS + 2, { gold: gold - put }); }
    return { ok: true, gold, spent: need };
  }
  cmdDrop(p, d) {
    let target = null;
    if (d.target && d.target.t === 'w') { const w = this.buildings.get(d.target.id); if (w && w.owner === p.uid && w.store) target = { t: 'w', id: w.id }; }
    if (d.target && d.target.t === 'c') { const c = this.carriages.get(d.target.id); if (c && c.owner === p.uid) target = { t: 'c', id: c.id }; }
    const list = d.all ? [...this.units.values()].filter(u => u.owner === p.uid) : this.orderable(p, d.units, true);
    for (const u of list) { u.dropTo = target; u.metaDirty = true; }
    p.dirtySave = true;
    return { ok: true };
  }
  // «Сдать сейчас»: выбранные юниты сразу несут содержимое рюкзаков на склад, потом возвращаются к работе
  cmdDeliverNow(p, d) {
    let n = 0;
    for (const u of this.orderable(p, d.units, false)) {
      if (!(u.bagN > 0)) continue;
      const t = u.task;
      if (u.elevated) this.unelevate(u);
      if (t.type === 'gather' || t.type === 'pickup') { t.phase = 'deliver'; t.drop = null; t.dropKey = null; t.dropCheck = 0; u.goal = null; u.path = null; }
      else this.setTask(u, { type: 'deliver' });
      n++;
    }
    if (!n) return { ok: false, err: 'У выбранных юнитов пустые рюкзаки' };
    return { ok: true, count: n };
  }
  cmdPickup(p, d) {
    const raw = Array.isArray(d.ids) && d.ids.length ? d.ids : [d.id];
    const us = this.orderable(p, d.units);
    if (!us.length) return { ok: false, err: 'Нет выбранных юнитов' };
    let ux = 0, uz = 0; for (const u of us) { ux += u.x; uz += u.z; } ux /= us.length; uz /= us.length;
    const valid = [];
    const seen = new Set();
    for (const rid of raw) {
      const id = Number(rid);
      if (seen.has(id)) continue;
      seen.add(id);
      const l = this.loot.get(id);
      if (l) valid.push(l);
    }
    if (!valid.length) return { ok: false, err: 'Лут исчез' };
    valid.sort((a, b) => dist(ux, uz, a.x, a.z) - dist(ux, uz, b.x, b.z));
    const ids = valid.map(l => l.id);
    for (const u of us) { this.prepare(u); this.setTask(u, { type: 'pickup', lid: ids[0], queue: ids.slice(1), phase: 'go' }); }
    return { ok: true, count: ids.length };
  }

  // ------------------------------------------------------------ транспорт: команды
  cmdBoard(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid) return { ok: false, err: 'Транспорт не найден' };
    for (const u of this.orderable(p, d.units)) { this.prepare(u); this.setTask(u, { type: 'board', cid: c.id }); }
    return { ok: true };
  }
  cmdDisembark(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid) return { ok: false };
    for (const id of [...c.passengers, c.driver]) { const u = this.units.get(id); if (u) { this.leaveCarriage(c, u, true); this.setTask(u, { type: 'idle' }); } }
    return { ok: true };
  }
  cmdCarriageMove(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid) return { ok: false };
    if (isRam(c.type)) { if (this.ramCrewN(c) < RAM.minCrew) return { ok: false, err: 'Таран поднимают минимум ' + RAM.minCrew + ' юнита: выберите юнитов и нажмите ПКМ по тарану' }; if (c.ram) { c.ram = null; this.carriageDirty(c); } }
    else if (!c.driver) return { ok: false, err: 'Карете нужен возница — отправьте к ней юнита' };
    const x = Number(d.x), z = Number(d.z);
    if (!isFinite(x) || !isFinite(z)) return { ok: false };
    c.goal = { x, z, r: 0 }; c.path = null; c.pathWait = true; c.stuck = 0;
    if (!c._inQ) { c._inQ = true; this.pathQueue.push(c); }
    return { ok: true };
  }
  cmdCarriageStop(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid) return { ok: false };
    c.path = null; c.goal = null; c.moving = false; c.ram = null; this.carriageDirty(c);
    return { ok: true };
  }
  cmdUnload(p, d) {
    const c = this.carriages.get(d.id);
    if (!c || c.owner !== p.uid) return { ok: false };
    let w = null, bd = 1e9;
    for (const x of this.warehouses(p)) { const dd = this.distToB(x, c.x, c.z); if (dd < bd) { bd = dd; w = x; } }
    if (!w || bd > 14) return { ok: false, err: 'Подъедьте к своему складу (до 14 блоков)' };
    let moved = 0;
    for (const k of RES) { if (!c.cargo[k]) continue; const put = this.deposit(p, k, c.cargo[k], w); c.cargo[k] -= put; moved += put; }
    c.cargoN = sumObj(c.cargo);
    this.carriageDirty(c);
    if (c.cargoN > 0) this.notify(p.uid, 'Склады заполнены — часть груза осталась в карете', 'warn');
    return { ok: true, moved };
  }

  // ------------------------------------------------------------ рынок
  marketList() { return [...this.offers.values()]; }
  cmdMarketCreate(p, d) {
    const gr = d.giveRes, wr = d.wantRes;
    if (!MARKET_SET.has(gr) || !MARKET_SET.has(wr) || gr === wr) return { ok: false, err: 'На рынке можно обменивать только разрешённые ресурсы (включая ягоды и золото)' };
    const rawGa = Number(d.giveAmt), rawWa = Number(d.wantAmt);
    if (!Number.isInteger(rawGa) || !Number.isInteger(rawWa) || !(rawGa >= 1) || !(rawWa >= 1)) return { ok: false, err: 'На рынке можно указывать только целое количество ресурсов' };
    const ga = clampInt(rawGa, 1, 1000000), wa = clampInt(rawWa, 1, 1000000);
    let mine = 0; for (const o of this.offers.values()) if (o.seller === p.uid) mine++;
    if (mine >= 10) return { ok: false, err: 'Не более 10 активных предложений' };
    if (!this.spend(p, { [gr]: ga })) return { ok: false, err: 'Недостаточно ресурсов для предложения' };
    const o = { id: this.id(), seller: p.uid, sellerName: p.name, giveRes: gr, giveAmt: ga, wantRes: wr, wantAmt: wa, t: Date.now() };
    this.offers.set(o.id, o);
    this.worldDirty = true;
    this.emitAll('market', this.marketList());
    return { ok: true };
  }
  cmdMarketAccept(p, d) {
    const o = this.offers.get(d.id);
    if (!o) return { ok: false, err: 'Предложение уже недоступно' };
    if (o.seller === p.uid) return { ok: false, err: 'Нельзя принять своё предложение' };
    const seller = this.players.get(o.seller);
    if (!seller) return { ok: false, err: 'Продавец не найден' };
    if (!this.canAfford(p, { [o.wantRes]: o.wantAmt })) return { ok: false, err: 'Недостаточно ресурсов для оплаты' };
    const bc = this.capInfo(p);
    if (bc.free + o.wantAmt < o.giveAmt) return { ok: false, err: 'Недостаточно места на ваших складах' };
    const sc = this.capInfo(seller);
    if (sc.free < o.wantAmt) return { ok: false, err: 'У продавца нет места на складах' };
    // атомарный обмен (однопоточный цикл событий Node.js)
    this.spend(p, { [o.wantRes]: o.wantAmt });
    this.deposit(p, o.giveRes, o.giveAmt);
    this.deposit(seller, o.wantRes, o.wantAmt);
    this.offers.delete(o.id);
    p.stats.trades++; seller.stats.trades++;
    p.dirtySave = seller.dirtySave = true; seller.dirtyMe = true;
    this.worldDirty = true;
    this.notify(seller.uid, 'Игрок ' + p.name + ' принял вашу сделку', 'good');
    this.emitAll('market', this.marketList());
    return { ok: true };
  }
  cmdMarketCancel(p, d) {
    const o = this.offers.get(d.id);
    if (!o || o.seller !== p.uid) return { ok: false, err: 'Предложение не найдено' };
    if (this.capInfo(p).free < o.giveAmt) return { ok: false, err: 'Недостаточно места на складах для возврата' };
    this.deposit(p, o.giveRes, o.giveAmt);
    this.offers.delete(o.id);
    this.worldDirty = true;
    this.emitAll('market', this.marketList());
    return { ok: true };
  }

  // ================================================================ ТИК
  tick() {
    const dt = TICK;
    this.time += dt;
    this.tickN = (this.tickN || 0) + 1;
    // хэш юнитов
    this.uhash.clear();
    for (const u of this.units.values()) { if (u.inC) continue; u._hr = this.unitR(u); this.uhash.insert(u); }
    // число работников на целях
    this.workers.clear();
    for (const u of this.units.values()) if (u.task.type === 'gather' && u.task.cur) this.workers.set(u.task.cur, (this.workers.get(u.task.cur) || 0) + 1);
    this.safe('paths', () => this.processPaths());
    for (const g of [...this.groups.values()]) if (this.time >= g.next) this.safe('group', () => this.assignGroup(g));
    // фаза 1: все готовые к бою юниты одновременно оценивают столкновения/угрозы до начала движения и ударов
    this.safe('preCombat', () => this.preCombatScan());
    // фаза 2: одновременный шаг всех юнитов и сбор атак в общую очередь (без преимущества по порядку ID)
    this._hitQueue = [];
    try {
      for (const u of [...this.units.values()]) { if (!this.units.has(u.id)) continue; try { this.updateUnit(u, dt); } catch (e) { this.unitError(u, e); } }
    } finally {
      const hits = this._hitQueue; this._hitQueue = null;
      this.safe('combatHits', () => {
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          this.damage(h.e, h.ref, h.dmg, h.owner, h.u);
        }
      });
    }
    for (const g of [...this.groups.values()]) if (this.time >= g.next) this.safe('group', () => this.assignGroup(g));
    this.safe('checkUnreach', () => this.checkUnreach());
    this.safe('flushUnreach', () => this.flushUnreach());
    this.safe('separate', () => this.separate());
    for (const c of [...this.carriages.values()]) this.safe('carriage', () => this.updateCarriage(c, dt));
    this.safe('buildings', () => this.updateBuildings(dt));
    this.safe('players', () => this.updatePlayers(dt));
    this.safe('resources', () => this.updateResources(dt));
    this.safe('wolves', () => this.updateWolves(dt));
    this.safe('bosses', () => this.updateBosses(dt));
    this.safe('statuses', () => this.updateStatuses(dt));
    this.safe('final', () => this.updateFinal());
    this.safe('shields', () => this.updateShields());
    this.safe('day', () => this.updateDay());
    this.safe('monument', () => this.updateMonument());
    this.broadcast();
  }
  // этап тика с защитой: сбой одного этапа не останавливает рассылку состояния (иначе мир «замирает» у всех)
  safe(name, f) {
    try { f(); } catch (e) { const k = '_err_' + name; this[k] = (this[k] || 0) + 1; if (this[k] <= 3 || this[k] % 600 === 0) console.error('[tick:' + name + ']', e && e.stack || e); }
  }
  unitError(u, e) {
    u._errN = (u._errN || 0) + 1;
    if (u._errN <= 3) console.error('[unit ' + u.id + ']', e && e.stack || e);
    // битые ссылки на предметы чистим, задачу сбрасываем — юнит продолжает жить
    for (const k of ['hand', 'armor', 'pack', 'feet']) if (u[k] && !ITEMS[u[k]]) { u[k] = null; u.metaDirty = true; }
    if (u._errN >= 3) { try { this.setTask(u, { type: 'idle' }); } catch { u.task = { type: 'idle' }; } u.path = null; u.goal = null; u._errN = 0; }
  }
  // ---- древний монумент в центре карты
  initMonument() {
    const c = WORLD_SIZE / 2, W = this.world;
    // место выбираем, не меняя мир: без деревьев/камней/кустов и построек рядом, на ровной суше и подальше от воды
    const near = W.resources.filter(r => r && !r.gone && (r.amt === undefined || r.amt > 0) && Math.abs(r.x - c) < 480 && Math.abs(r.z - c) < 480);
    const clearRes = (x, z, R) => { for (const r of near) if ((r.x - x) ** 2 + (r.z - z) ** 2 < (R + (r.r || 1)) ** 2) return false; return true; };
    const blds = [...this.buildings.values()];
    const clearB = (x, z, R) => { for (const b of blds) { const sb = this.shapeOf(b); const rb = sb.shape === 'rect' ? Math.hypot(sb.w, sb.d) / 2 : (sb.r || 1); if (LINEAR.has(b.type)) { if (b.x1 !== undefined) { const vx = b.x2 - b.x1, vz = b.z2 - b.z1, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - b.x1) * vx + (z - b.z1) * vz) / L2)); if (dist(x, z, b.x1 + vx * t, b.z1 + vz * t) < R + 3) return false; } continue; } if (dist(x, z, b.x, b.z) < R + rb) return false; } return true; };
    const water = (x, z, R) => { for (let rr = 4; rr <= R; rr += 4) { const n = Math.max(8, Math.round(rr * 0.9)); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; if (W.height(x + Math.cos(a) * rr, z + Math.sin(a) * rr) < 0.9) return true; } } return W.height(x, z) < 0.9; };
    const flat = (x, z, tol) => { let mn = 1e9, mx = -1e9; for (let rr = 0; rr <= 10; rr += 2.5) for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, h = W.height(x + Math.cos(a) * rr, z + Math.sin(a) * rr); mn = Math.min(mn, h); mx = Math.max(mx, h); if (W.slope(x + Math.cos(a) * rr, z + Math.sin(a) * rr) > 0.3) return false; } return mx - mn <= tol; };
    const passRing = (x, z) => { for (const rr of [5, 9, 13]) for (let k = 0; k < 16; k++) { const b = k / 16 * Math.PI * 2; if (!this.nav.passable(x + Math.cos(b) * rr, z + Math.sin(b) * rr)) return false; } return true; };
    // ступени по строгости: сначала далеко от рек и ровно, потом мягче
    const passes = [{ w: 40, f: 1.4, res: 9, R: 320 }, { w: 28, f: 2.0, res: 8, R: 420 }, { w: 18, f: 2.8, res: 7.5, R: 480 }, { w: 10, f: 4.0, res: 7.5, R: 480 }];
    let spot = null;
    for (const P of passes) {
      for (let r = 0; r <= P.R && !spot; r += 4) {
        const n = Math.max(1, Math.round(r * 0.8));
        for (let i = 0; i < n && !spot; i++) {
          const a = i / n * Math.PI * 2, x = c + Math.cos(a) * r, z = c + Math.sin(a) * r;
          if (W.height(x, z) < 2 || W.slope(x, z) > 0.25) continue;
          if (!flat(x, z, P.f) || water(x, z, P.w) || !clearRes(x, z, P.res) || !clearB(x, z, MONUMENT.r + 6) || !passRing(x, z)) continue;
          spot = [x, z];
        }
      }
      if (spot) break;
    }
    if (!spot) spot = [c, c];
    const holder = this._monHolder && this.players.has(this._monHolder) ? this._monHolder : null;
    this._monHolder = null;
    this.monument = { x: Math.round(spot[0] * 10) / 10, z: Math.round(spot[1] * 10) / 10, holder, cap: null, contested: false, v: 2 };
    this.worldDirty = true;
    console.log('[monument] место: ' + this.monument.x + ', ' + this.monument.z);
  }
  monPublic() {
    const M = this.monument; if (!M) return null;
    return { x: M.x, z: M.z, r: MONUMENT.r, holder: M.holder, cap: M.cap ? { uid: M.cap.uid, p: Math.floor(M.cap.p) } : null, need: MONUMENT.capture, contested: M.contested ? 1 : 0, bonus: this.monBonus() };
  }
  updateMonument() {
    if (this.time < (this._monT || 0) - 1e-6) return;
    this._monT = this.time + 0.5;
    const step = Math.min(2, this.time - (this._monLast ?? this.time - 0.5)); this._monLast = this.time;
    if (!this.monument) this.initMonument();
    const M = this.monument;
    const present = new Set();
    const near = this.uhash.query(M.x, M.z, MONUMENT.r, this.tmp3);
    for (let i = 0; i < near.length; i++) { const o = near[i]; if (o.cls === 'wolf' || o.inC || !this.players.has(o.owner)) continue; if (dist(o.x, o.z, M.x, M.z) <= MONUMENT.r) present.add(o.owner); }
    const before = JSON.stringify(this.monPublic());
    M.contested = present.size > 1;
    if (present.size === 1) {
      const uid = present.values().next().value;
      if (uid === M.holder) M.cap = null;
      else {
        if (!M.cap || M.cap.uid !== uid) M.cap = { uid, p: 0 };
        M.cap.p += step;
        if (M.cap.p >= MONUMENT.capture) {
          const prev = this.players.get(M.holder), np = this.players.get(uid);
          M.holder = uid; M.cap = null; this.worldDirty = true;
          for (const q of this.players.values()) if (q.online) this.notify(q.uid, 'Игрок ' + (np ? np.name : '') + ' захватил древний монумент в центре карты' + (prev ? ' у игрока ' + prev.name : '') + '!', q.uid === uid ? 'good' : q.uid === (prev && prev.uid) ? 'bad' : 'info');
          if (prev) prev.dirtyMe = true;
          if (np) np.dirtyMe = true;
        }
      }
    } else if (present.size === 0 && M.cap) { M.cap.p -= step; if (M.cap.p <= 0) M.cap = null; }
    const now = JSON.stringify(this.monPublic());
    if (now !== before) this.emitAll('monument', this.monPublic());
  }
  // «Новая игра»: сутки и отдых у дома (раз в секунду)
  updateDay() {
    if (this.time < (this._dayT || 0)) return;
    this._dayT = this.time + 1;
    const di = dayInfo();
    if (di.night !== this.night) {
      const was = this.night; this.night = di.night;
      if (was !== undefined) for (const p of this.players.values()) if (p.online !== false) this.notifyOnce(p, 'day' + Math.floor(Date.now() / 60000), di.night ? 'Наступила ночь: волки рыщут стаями и кусают сильнее. Держите юнитов у дома!' : 'Рассвет: волки успокаиваются.', di.night ? 'bad' : 'info', 1);
    }
    // Медпункт: свои юниты в радиусе 50 блоков лечатся на 1 HP/с, пока их не бьют (несколько медпунктов не складываются)
    const healed = this._healed || (this._healed = new Set());
    healed.clear();
    for (const b of this.buildings.values()) {
      const md = b.built && BUILDINGS[b.type] && BUILDINGS[b.type].medic;
      if (!md) continue;
      const near = this.uhash.query(b.x, b.z, md.radius, this.tmp3);
      for (let i = 0; i < near.length; i++) {
        const u = near[i];
        if (u.owner !== b.owner || u.cls === 'wolf' || u.inC || u.hp >= u.maxHp || healed.has(u.id)) continue;
        if (this.time - (u.hitAt ?? -1e9) < md.calm) continue;
        if (dist(u.x, u.z, b.x, b.z) > md.radius) continue;
        healed.add(u.id);
        u.hp = Math.min(u.maxHp, u.hp + md.hps);
      }
    }
    this.peaceTick();
  }

  pathAlive(e) { return e.cls !== undefined ? this.units.get(e.id) === e : this.carriages.get(e.id) === e; }
  processPaths() {
    const S = this.paths, Q = this.pathQueue;
    // 1) готовые пути из фонового потока
    if (S.lost) { for (const P of S.lost) for (const e of [P.e, ...P.followers]) if (e.pathWait && !e._inQ) { e._inQ = true; Q.push(e); } S.lost = null; }
    if (S.done.length) {
      const arr = S.done; S.done = [];
      const navVer = this.nav.ver[0];
      for (const r of arr) {
        const P = S.pending.get(r.id);
        if (!P) continue;
        S.pending.delete(r.id);
        if ((r.ver !== undefined && r.ver !== navVer) || (P.q.ver !== undefined && P.q.ver !== navVer)) {
          for (const e of [P.e, ...P.followers]) if (e.pathWait && !e._inQ && this.pathAlive(e)) { e._inQ = true; Q.push(e); }
          continue;
        }
        const rec = { sx: P.q.sx, sz: P.q.sz, gx: P.q.gx, gz: P.q.gz, r: P.q.stopR, pts: r.pts, complete: r.complete, unreach: r.unreach, t: this.time, ver: navVer };
        if (r.pts.length) S.addRecent(rec, this.time);
        const e = P.e;
        if (e.goal === P.goal && e.pathWait && e._preq === r.id && this.pathAlive(e)) this.applyPath(e, r);
        for (const f of P.followers) {
          if (!f.goal || !f.pathWait || f._preq !== r.id || !this.pathAlive(f)) continue;
          f._preq = 0;
          if (!this.sharePath(f, rec) && !f._inQ) { f._inQ = true; Q.push(f); }
        }
      }
    }
    if (S.pending.size > 3000) for (const [id, P] of S.pending) if (this.time - P.t > 60) S.pending.delete(id);
    // 2) новые запросы: свежий путь соседа по группе -> уже летящий запрос -> новый запрос в фоновый поток
    const t0 = performance.now(), batch = [];
    let qi = 0;
    while (qi < Q.length) {
      const e = Q[qi];
      if (!e.goal || !e.pathWait || !this.pathAlive(e)) { qi++; e._inQ = false; continue; }
      if (e.goal.deck) { qi++; e._inQ = false; const r = this.deck.findPath(e.x, e.z, e.goal.x, e.goal.z, e.goal.r); e.pathWait = false; e.path = r ? r.pts : []; e.pi = 0; continue; }
      if (this.sharePath(e)) { qi++; e._inQ = false; continue; }
      if (!S.worker && performance.now() - t0 > 6) break;   // лимит времени — только на новые A*-поиски; общие пути раздаются сразу всему отряду
      qi++;
      e._inQ = false;
      if (S.worker) {
        const P = S.findPending(e);
        if (P && Math.abs((P.q.pad || 0.45) - this.padOf(e)) < 0.05) { P.followers.push(e); e._preq = P.q.id; continue; }
        const q = { id: S.seq++, sx: e.x, sz: e.z, gx: e.goal.x, gz: e.goal.z, stopR: e.goal.r, pad: this.padOf(e), ver: this.nav.ver[0], maxExpand: e.passengers ? 40000 : 30000 };
        S.pending.set(q.id, { q, e, goal: e.goal, followers: [], t: this.time });
        e._preq = q.id;
        batch.push(q);
      } else {
        const far = dist(e.x, e.z, e.goal.x, e.goal.z) > 70;
        const r = this.nav.findPath(e.x, e.z, e.goal.x, e.goal.z, e.goal.r, e.passengers ? 30000 : far ? 20000 : 7000, this.padOf(e));
        const res = { pts: r ? r.pts : [], complete: !!(r && r.complete), unreach: !(r && r.complete) };
        if (res.pts.length) S.addRecent({ sx: e.x, sz: e.z, gx: e.goal.x, gz: e.goal.z, r: e.goal.r, pts: res.pts, complete: res.complete, unreach: false, t: this.time, ver: this.nav.ver[0] }, this.time);
        this.applyPath(e, res);
      }
    }
    if (qi) Q.splice(0, qi);
    S.send(batch);
  }
  applyPath(e, r) {
    e.pathWait = false; e._preq = 0;
    e.path = r.pts; e.pi = 0;
    e.pathPart = !r.complete;
    e.unreach = !!r.unreach;
    // «не может пройти» — только если юнит реально встал далеко от цели (проверка в checkUnreach), а не по прогнозу поиска пути
    if (r.unreach && e.cls !== undefined && e.cls !== 'wolf' && e.goal) e._uc = { t: this.time, gx: e.goal.x, gz: e.goal.z, lx: e.x, lz: e.z, still: 0, tt: e.task && !e.task.auto ? e.task.type : '' };
    else if (e.cls !== undefined) e._uc = null;
    if (e.ladderCheck && e.cls !== undefined) {
      e.ladderCheck = false;
      // реальная длина наземного пути; неполный путь, кончившийся у цели, тоже считается дошедшим
      let len = 0, px = e.x, pz = e.z;
      for (const q of r.pts) { len += dist(px, pz, q[0], q[1]); px = q[0]; pz = q[1]; }
      const gl = e.goal, rest = gl ? Math.max(0, dist(px, pz, gl.x, gl.z) - (gl.r || 0)) : 0;
      const groundOk = !!(r.complete || rest < 3);
      const sc = (groundOk ? len > 30 : true) ? this.ladderShortcut(e, groundOk ? len + rest : Infinity, groundOk) : null;
      if (sc) { e.route = sc; this.startLeg(e); }
    }
  }
  // путь соседа по группе: подключаемся к его маршруту и в конце идём к своей точке строя
  sharePath(e, only) {
    const g = e.goal, small = g.r <= 0.6, list = only ? [only] : this.paths.recent;
    const nav = this.nav;
    const curVer = nav.ver[0];
    for (let n = list.length - 1; n >= 0; n--) {
      const R = list[n];
      if (R.ver !== undefined && R.ver !== curVer) continue;
      if ((R.r <= 0.6) !== small || !R.pts.length) continue;
      if (Math.hypot(R.gx - g.x, R.gz - g.z) > (small ? 26 : 6) || Math.hypot(R.sx - e.x, R.sz - e.z) > 40) continue;
      if (!only && this.time - R.t > 2.5) continue;
      const pts = R.pts;
      let k = -1;
      for (let i = Math.min(pts.length - 1, 3); i >= 0; i--) {
        if (dist(e.x, e.z, pts[i][0], pts[i][1]) < 50 && nav.lineClear(e.x, e.z, pts[i][0], pts[i][1], this.padOf(e))) { k = i; break; }
      }
      if (k < 0) continue;
      const path = pts.slice(k);
      if (R.complete && small) {
        const L = path.length, last = path[L - 1];
        if (dist(last[0], last[1], g.x, g.z) > 0.3 && nav.passable(g.x, g.z)) {
          if (L >= 2 && nav.lineClear(path[L - 2][0], path[L - 2][1], g.x, g.z)) path[L - 1] = [g.x, g.z];
          else if (nav.lineClear(last[0], last[1], g.x, g.z)) path.push([g.x, g.z]);
          else continue;   // от конца чужого пути до своей цели не дойти по прямой — нужен свой путь
        }
      }
      this.applyPath(e, { pts: path, complete: R.complete, unreach: R.unreach });
      return true;
    }
    return false;
  }
  // «юнит не может пройти дальше» — одно сообщение на игрока за тик, не чаще раза в 4 с на юнита
  noteUnreach(u, force) {
    const t = u.task;
    if (!force && (!t || t.auto || !(t.type === 'move' || t.type === 'attack' || t.type === 'gather' || t.type === 'build' || t.type === 'deliver'))) return;
    if (this.time - (u._unreachT || -1e9) < 4) return;
    u._unreachT = this.time;
    if (!this._unreach) this._unreach = new Map();
    let L = this._unreach.get(u.owner); if (!L) this._unreach.set(u.owner, L = []);
    L.push(u);
  }
  checkUnreach() {
    if (this.time < (this._ucT || 0)) return;
    this._ucT = this.time + 1;
    for (const u of this.units.values()) {
      const c = u._uc; if (!c) continue;
      const g = u.goal;
      if (!g) { u._uc = null; if (c.tt === 'move' && dist(u.x, u.z, c.gx, c.gz) > 8 && !u.inC && !u.climb) this.noteUnreach(u, true); continue; }   // приказ «идти» кончился далеко от цели
      if (Math.abs(g.x - c.gx) > 0.5 || Math.abs(g.z - c.gz) > 0.5 || u.inC || u.climb || u.route) { u._uc = null; continue; }
      const dg = dist(u.x, u.z, g.x, g.z);
      if (dg <= (g.r || 0) + 3) { u._uc = null; continue; }
      const moved = dist(u.x, u.z, c.lx, c.lz); c.lx = u.x; c.lz = u.z;
      // стоит на месте, пытаясь идти, и цель далеко (очередь у шахты/ресурса не считается)
      c.still = moved < 0.4 && u.st === ST.MOVE && dg > (g.r || 0) + 10 ? c.still + 1 : 0;
      if (c.still >= 4) { u._uc = null; this.noteUnreach(u); }
    }
  }
  flushUnreach() {
    if (!this._unreach || !this._unreach.size) return;
    for (const [uid, L] of this._unreach) {
      const p = this.players.get(uid); if (!p) continue;
      const nm = (u) => (UNIT_CLASS[u.cls] && UNIT_CLASS[u.cls].prefix ? UNIT_CLASS[u.cls].prefix + ' ' : '') + (u.name || '#' + u.id);
      const msg = L.length === 1 ? (/^Юнит/.test(nm(L[0])) ? '' : 'Юнит ') + nm(L[0]) + ' не может пройти дальше (нет прохода: вода без моста, стены, скалы или склон горы — наверх нужна горная лестница)'
        : 'Юниты не могут пройти дальше: ' + L.slice(0, 3).map(nm).join(', ') + (L.length > 3 ? ' и ещё ' + (L.length - 3) : '') + ' (нет прохода; на гору — по горной лестнице)';
      this.notifyOnce(p, 'unreach' + (L.length === 1 ? L[0].id : 'g'), msg, 'warn', 4);
    }
    this._unreach.clear();
  }

  // земля под стеной: равнина, склон, гора, скала или мелководье у берега (но не глубокая вода и не край карты)
  wallGroundOk(x, z) {
    const c = this.nav.cellOf(x, z); if (c < 0) return false;
    const t = this.nav.terrain[c];
    if (t === 3) return false;
    if (t === 1) return this.world.height(x, z) > -0.9;
    return true;
  }
  // точка в воде (не на мосту): юниты туда не заходят
  wetAt(x, z) {
    if (this.world.height(x, z) >= 0.05) return false;
    const c = this.nav.cellOf(x, z);
    if (c >= 0 && this.nav.terrain[c] === 0 && this.world.groundY(x, z) > 0.2) return false;   // мост / настил над водой
    return true;
  }
  // ---- горы: классификация клеток (один раз по рельефу): склоны гор, скалы и плато, куда без лестницы не попасть
  mountainMap() {
    if (this._mtn) return this._mtn;
    const nav = this.nav, n = nav.n, N = n * n, T = nav.terrain;
    const comp = new Int32Array(N), q = new Int32Array(N), size = [0], hsum = [0], rsum = [0], wet = [0];
    const ok = (c) => T[c] === 0 || T[c] === 2;
    let label = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (comp[s0] || !ok(s0)) continue;
      label++; let qh = 0, qt = 0; q[qt++] = s0; comp[s0] = label; let sz = 0, hs = 0, rs = 0, wt = 0;
      while (qh < qt) {
        const c = q[qh++]; sz++; hs += nav.hgt[c]; rs += this.world.rockAt((c % n + 0.5) * CELL, ((c / n | 0) + 0.5) * CELL);
        const i = c % n;
        if (!wt && (T[c - 1] === 1 || T[c + 1] === 1 || T[c - n] === 1 || T[c + n] === 1 || nav.bmask[c])) wt = 1;
        if (i > 0 && !comp[c - 1] && ok(c - 1)) { comp[c - 1] = label; q[qt++] = c - 1; }
        if (i < n - 1 && !comp[c + 1] && ok(c + 1)) { comp[c + 1] = label; q[qt++] = c + 1; }
        if (c >= n && !comp[c - n] && ok(c - n)) { comp[c - n] = label; q[qt++] = c - n; }
        if (c < N - n && !comp[c + n] && ok(c + n)) { comp[c + n] = label; q[qt++] = c + n; }
      }
      size.push(sz); hsum.push(hs / sz); rsum.push(rs / sz); wet.push(wt);
    }
    // плато: небольшая область на горе (окружена склонами гор/скалами)
    const plateau = new Uint8Array(label + 1);
    // (у воды или у моста — это низина/остров, а не плато; крупные области — равнины)
    let big = 0; for (let l = 1; l <= label; l++) if (size[l] > size[big]) big = l;
    for (let l = 1; l <= label; l++) if (l !== big && size[l] < 4000 && !wet[l]) plateau[l] = 1;
    const mtn = new Uint8Array(N);
    for (let c = 0; c < N; c++) mtn[c] = T[c] === 5 || T[c] === 4 ? 1 : (comp[c] && plateau[comp[c]] ? 1 : 0);
    this._mtn = mtn;
    return mtn;
  }
  // на горе: в радиусе r нет ни одной клетки равнины
  onMountain(x, z, r = 2) {
    const mtn = this.mountainMap(), nav = this.nav;
    for (let ox = -r; ox <= r; ox += CELL) for (let oz = -r; oz <= r; oz += CELL) {
      const c = nav.cellOf(x + ox, z + oz);
      if (c >= 0 && !mtn[c] && (nav.terrain[c] === 0 || nav.terrain[c] === 2)) return false;
    }
    return true;
  }
  // руды и камни на горах (куда без лестницы не дойти) убираются — один раз при запуске и для новых месторождений
  clearMountainOres() {
    const W = this.world, ORE = new Set([K.ROCK, K.IRON, K.GOLD, K.EMERALD, K.DIAMOND]);
    let n = 0;
    for (const r of W.resources) {
      if (!r || !ORE.has(r.k) || r.amt <= 0) continue;
      if (!this.onMountain(r.x, r.z, Math.ceil((r.cr || 1) + 2))) continue;
      this.unregisterResource(r); r.amt = 0; r.gone = r.id >= W.genCount ? true : r.gone; this.markRes(r); n++;
    }
    if (n) { this.worldDirty = true; console.log('[world] убрано руд и камней на горах: ' + n); }
    return n;
  }

  // ---- движение с коллизиями
  collides(x, z, r, self, ignore) {
    if (self && self.elevated === -1) return !this.deck.walkR(x, z, r * 0.8);
    if (!this.nav.walkOk(x, z)) return true;
    if (!this.nav.onBridgeOk(x, z, r)) return true;     // на мосту — только между перилами
    if (this.wetAt(x, z)) return true;                  // в воду не заходят (даже краем клетки у берега)
    if (self && self.x !== undefined) {                 // склон горы: только вниз (наверх — по горной лестнице)
      const nav = this.nav, c1 = nav.cellOf(x, z);
      if (c1 >= 0 && nav.terrain[c1] === 5) { const c0 = nav.cellOf(self.x, self.z); if (c0 !== c1 && c0 >= 0 && nav.hgt[c1] > nav.hgt[c0] + 0.4) return true; }
    }
    this.obs.query(x, z, r + 3, this.tmp2);
    for (const o of this.tmp2) {
      if (o === ignore) continue;
      if (o.k !== undefined) {
        if (o.k === K.MINE) {
          const m = this.world.mines[o.mine];
          if (!m) continue;
          // холм шахты непроходим целиком (та же форма, что рисуется у клиента), открыт только туннель
          if (mineBlocks(m, x, z, r * 0.5)) return true;
          continue;
        }
        if (o.amt <= 0 && o.k !== K.BUSH && o.k !== K.SAPLING) continue;
        const cr = o.cr + r;
        const dx = x - o.x, dz = z - o.z;
        if (dx * dx + dz * dz < cr * cr) return true;
      } else if (o.type && this.blocks(o)) {
        if (this.distToB(o, x, z) < r) return true;
      }
    }
    return false;
  }
  stepToward(e, tx, tz, speed, dt, r) {
    const dx = tx - e.x, dz = tz - e.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-4) return true;
    const step = Math.min(d, speed * dt);
    const nx = e.x + dx / d * step, nz = e.z + dz / d * step;
    e.rot = Math.atan2(dx, dz);
    if (!this.collides(nx, nz, r, e)) { e.x = nx; e.z = nz; }
    else if (!this.collides(nx, e.z, r, e)) e.x = nx;
    else if (!this.collides(e.x, nz, r, e)) e.z = nz;
    else {
      // скольжение по касательной
      const sx = -dz / d * step, sz = dx / d * step;
      if (!this.collides(e.x + sx, e.z + sz, r, e)) { e.x += sx; e.z += sz; }
      else if (!this.collides(e.x - sx, e.z - sz, r, e)) { e.x -= sx; e.z -= sz; }
      else if (this.collides(e.x, e.z, r, e)) {
      // выход из застревания: только в реально свободное место (построения учитываются),
      // иначе «по terrain» сквозь стены
      if (e.elevated === -1) { if (this.deck.walkR(nx, nz, r * 0.8)) { e.x = nx; e.z = nz; } }
      else { const np = this.nav.nearestPassable(e.x, e.z, 6); if (np && !this.collides(np[0], np[1], r, e)) { e.x = np[0]; e.z = np[1]; } }
    }
    }
    return step >= d - 1e-4;
  }
  // true = цель достигнута
  followPath(e, speed, dt, r) {
    if (e.climb) return false;
    const done = this.followPath0(e, speed, dt, r);
    if (e.elevated === -1 && !e.climb) { const y = this.deck.yAt(e.x, e.z); if (y !== null) e.y = y; }
    if (done && e.route) { this.startLeg(e); return false; }
    return done;
  }
  followPath0(e, speed, dt, r) {
    if (!e.goal) return true;
    if (e.pathWait) return false;
    if (!e.path) { this.repath(e); return false; }
    if (e.pi >= e.path.length) {
      const d = dist(e.x, e.z, e.goal.x, e.goal.z);
      if (d <= e.goal.r + 0.6 || e.path.length === 0) return true;
      if (e.unreach) { e.unreach = false; return true; }   // путь лучший из возможных — не молотим перепланированиями в упор
      // финальный подход напрямую
      this.stepToward(e, e.goal.x, e.goal.z, speed, dt, r);
      e.stuck += dt;
      return e.stuck > 1.2;
    }
    const wp = e.path[e.pi];
    const ox = e.x, oz = e.z;
    const reached = this.stepToward(e, wp[0], wp[1], speed, dt, r);
    const moved = dist(ox, oz, e.x, e.z);
    if (reached || dist(e.x, e.z, wp[0], wp[1]) < 0.35) e.pi++;
    if (e.goal.r > 0 && dist(e.x, e.z, e.goal.x, e.goal.z) <= e.goal.r) { e.pi = e.path.length; return true; }
    if (moved < speed * dt * 0.2) {
      e.stuck += dt;
      if (e.stuck > 1.2) {
        // застряли: сначала пробуем обойти препятствие сбоку (временная точка), потом — новый путь, а при долгом клине — сдвиг на проходимую клетку
        e.stuck = 0; e.stuckN = (e.stuckN || 0) + 1;
        if (e.stuckN >= 3 && e.elevated !== -1 && this.collides(e.x, e.z, r * 0.85, e)) {
          const np = this.findFreeSpot(e, e.x, e.z, 12);
          if (np) { e.x = np[0]; e.z = np[1]; e.stuckN = 0; this.repath(e); return false; }
        }
        if (!(e.stuckN % 3 !== 0 && this.detour(e, wp[0], wp[1], r))) this.repath(e);
      }
    } else { e.stuck = Math.max(0, e.stuck - dt); if (moved > speed * dt * 0.6) e.stuckN = 0; }
    return false;
  }
  // обход: свободная точка сбоку от направления движения, к которой можно пройти по прямой
  detour(e, tx, tz, r) {
    if (!e.path || e.elevated === -1) return false;
    const base = Math.atan2(tx - e.x, tz - e.z), sg = (e.id || 0) % 2 ? 1 : -1;
    for (const R of [2.5, 4, 6, 8]) for (const da of [0.8, -0.8, 1.3, -1.3, 0.45, -0.45, 1.9, -1.9, 2.6, -2.6]) {
      const a = base + da * sg, sx = Math.sin(a), sz = Math.cos(a);
      const x = e.x + sx * R, z = e.z + sz * R;
      if (this.collides(x, z, r, e) || !this.nav.lineClear(e.x, e.z, x, z, Math.max(0.45, r))) continue;
      let ok = true;
      for (let q = 0.6; q < R && ok; q += 0.6) if (this.collides(e.x + sx * q, e.z + sz * q, r * 0.9, e)) ok = false;
      if (!ok) continue;
      e.path.splice(e.pi, 0, [x, z]);
      return true;
    }
    return false;
  }
  repath(e) {
    if (!e.goal) return;
    if (e.goal.deck) { this.deckMove(e, e.goal.x, e.goal.z, e.goal.r); return; }
    e.pathWait = true; e.path = null;
    if (!e._inQ) { e._inQ = true; this.pathQueue.push(e); }
  }

  speedOf(u) {
    if (u.cls === 'wolf') return WOLF.speed;
    if (u.bk) return BOSSES[u.bk].speed;
    let s = UNIT_CLASS[u.cls].speed;
    if (u.feet && ITEMS[u.feet] && ITEMS[u.feet].speed) s *= 1 + ITEMS[u.feet].speed;   // плетёные шлёпанцы: +15%
    if (u.frozenUntil && this.time < u.frozenUntil) return 0;
    if (u.slowUntil && this.time < u.slowUntil) s *= u.slowMul || 0.5;
    if (u.elevated === -1) return s;
    const c = this.nav.cellOf(u.x, u.z);
    if (c >= 0 && this.nav.road[c]) s *= 1.25;
    else if (c >= 0 && (this.nav.terrain[c] === 2 || this.nav.terrain[c] === 5)) s *= 0.7;   // склон
    return s;
  }

  separate() {
    for (const u of this.units.values()) {
      if (u.inC || u.elevated > 0 || u.climb || u.tclimb || u.heldBy) continue;
      const r = this.unitCollR(u);
      this.uhash.query(u.x, u.z, r + 2.5, this.tmp);
      for (const o of this.tmp) {
        if (o === u || o.id < u.id || o.inC || o.elevated > 0 || o.climb || o.tclimb || o.elevated !== u.elevated) continue;
        const ro = this.unitCollR(o);
        const dx = o.x - u.x, dz = o.z - u.z;
        const d2 = dx * dx + dz * dz, rr = (r + ro) * 0.88;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (rr - d) * 0.5;
        const nx = dx / d, nz = dz / d;
        const wu = u.st === ST.IDLE || u.st === ST.MOVE ? 1 : 0.2;
        const wo = o.st === ST.IDLE || o.st === ST.MOVE ? 1 : 0.2;
        const ux = u.x - nx * push * wu, uz = u.z - nz * push * wu;
        const ox = o.x + nx * push * wo, oz = o.z + nz * push * wo;
        if (!this.collides(ux, uz, r * 0.8, u)) { u.x = ux; u.z = uz; }
        if (!this.collides(ox, oz, ro * 0.8, o)) { o.x = ox; o.z = oz; }
      }
    }
  }

  // ---- поиск склада/точки сдачи
  dropTarget(u) {
    const p = this.players.get(u.owner);
    if (!p) return null;
    if (u.dropTo && u.dropTo.t === 'c') {
      const c = this.carriages.get(u.dropTo.id);
      if (c && c.cargoN < CARRIAGES[c.type].cargo) return { c };
    }
    if (u.dropTo && u.dropTo.t === 'w') {
      const w = this.buildings.get(u.dropTo.id);
      if (w && w.built && w.store && sumObj(w.store) < BUILDINGS[w.type].cap) return { w };
    }
    let best = null, bd = 1e9;
    for (const w of this.warehouses(p)) {
      if (sumObj(w.store) >= BUILDINGS[w.type].cap) continue;
      const d = this.distToB(w, u.x, u.z);
      if (d < bd) { bd = d; best = w; }
    }
    return best ? { w: best } : null;
  }
  depositBag(u, tgt) {
    const p = this.players.get(u.owner);
    if (tgt.w) {
      for (const k of RES) { if (!u.bag[k]) continue; const put = this.deposit(p, k, u.bag[k], tgt.w); u.bag[k] -= put; }
    } else if (tgt.c) {
      const c = tgt.c, cap = CARRIAGES[c.type].cargo;
      for (const k of RES) { if (!u.bag[k]) continue; const put = Math.min(u.bag[k], cap - c.cargoN); if (put > 0) { c.cargo[k] += put; c.cargoN += put; u.bag[k] -= put; } }
      this.carriageDirty(c);
    }
    u.bagN = sumObj(u.bag);
  }
  // общий цикл "отнести рюкзак". Возвращает true, когда завершено
  deliverStep(u, dt) {
    const t = u.task;
    // 0.16: все склады полны — юнит идёт к базе и ждёт, пока освободится место (задача сохраняется)
    if (t.whWait && !t.drop && this.time < (t.dropCheck || 0)) return this.whWaitStep(u, dt);
    if (!t.drop || this.time > (t.dropCheck || 0)) {
      const d = this.dropTarget(u);
      t.dropCheck = this.time + 3;
      if (!d) {
        const p = this.players.get(u.owner);
        if (p && this.warehouses(p).length) {
          if (!t.whWait) { t.whWait = true; t.whGo = false; t.whStay = false; u.goal = null; u.path = null; }
          this.notifyOnce(p, 'whfullAll', 'Все склады заполнены! Юниты ждут у базы и продолжат работу, как только освободится место (постройте склад или потратьте ресурсы).', 'warn', 60);
          return this.whWaitStep(u, dt);
        }
        this.notifyOnce(p, 'nowh', 'Нет свободного склада для сдачи ресурсов! Постройте склад.', 'warn', 30);
        return 'fail';
      }
      if (t.whWait) { t.whWait = false; t.whGo = false; t.whStay = false; u.goal = null; u.path = null; }
      const key = d.w ? 'w' + d.w.id : 'c' + d.c.id;
      if (t.dropKey !== key) {
        t.drop = d; t.dropKey = key; t.dropTry = 0;
        this.deliverApproach(u, d, 0);
      }
    }
    const d = t.drop;
    const e = d.w || d.c;
    if ((d.w && !this.buildings.has(e.id)) || (d.c && !this.carriages.has(e.id))) { t.drop = null; t.dropKey = null; return false; }
    const reach = d.w ? this.distToB(d.w, u.x, u.z) - this.unitCollR(u) : dist(u.x, u.z, e.x, e.z) - CARRIAGES[e.type].r - this.unitCollR(u);
    // сдача: вплотную к складу (с запасом, чтобы юниты не лезли в узкие щели между примыкающими складами)
    if (reach < 2.2 || (t.dropArrived && reach < 4.0)) {
      this.depositBag(u, d);
      t.drop = null; t.dropKey = null; t.dropArrived = false; t.dropTry = 0; u.goal = null; u.path = null;
      if (u.bagN > 0) { t.dropCheck = 0; return false; }
      return 'done';
    }
    u.st = ST.MOVE;
    const arrived = this.followPath(u, this.speedOf(u), dt, this.unitCollR(u));
    if (arrived) {
      t.dropArrived = true;
      if (reach >= 4.0) {
        t.dropTry = (t.dropTry || 0) + 1;
        if (t.dropTry > 6) { t.dropTry = 0; t.drop = null; t.dropKey = null; t.dropArrived = false; t.dropCheck = this.time + 1.5; u.goal = null; u.path = null; return false; }
        t.dropArrived = false;
        this.deliverApproach(u, d, t.dropTry);
      }
    }
    return false;
  }
  // ожидание места на складах: подойти к базе и стоять
  whWaitStep(u, dt) {
    const t = u.task;
    const p = this.players.get(u.owner), b = p && this.base(p);
    if (!b) { u.st = ST.IDLE; return false; }
    const d = dist(u.x, u.z, b.x, b.z);
    if (d > BASE_RADIUS + 10 && !u.elevated && !t.whStay) {
      if (!t.whGo) {
        t.whGo = true;
        const a = Math.atan2(u.x - b.x, u.z - b.z) + (u.id % 7 - 3) * 0.12, R = BASE_RADIUS + 4 + (u.id % 3) * 1.5;
        const np = this.nav.nearestPassable(b.x + Math.sin(a) * R, b.z + Math.cos(a) * R, 8) || [b.x + Math.sin(a) * R, b.z + Math.cos(a) * R];
        this.moveTo(u, np[0], np[1], 0.8);
      }
      u.st = ST.MOVE;
      if (this.followPath(u, this.speedOf(u), dt, this.unitR(u))) { u.goal = null; t.whStay = true; }
      return false;
    }
    u.goal = null; u.path = null; u.st = ST.IDLE;
    return false;
  }
  // точка подхода к складу/повозке; try>0 — обходим по периметру на 90° за попытку
  deliverApproach(u, d, tryN) {
    const e = d.w || d.c;
    let ox = u.x, oz = u.z;
    if (tryN > 0) {
      const a = tryN * Math.PI / 2, vx = u.x - e.x, vz = u.z - e.z, c = Math.cos(a), s = Math.sin(a);
      ox = e.x + vx * c - vz * s; oz = e.z + vx * s + vz * c;
    }
    if (d.w) {
      const a = this.approachB(d.w, ox, oz, this.unitCollR(u) + 0.45, Math.min(0.65, this.unitCollR(u)));
      this.moveTo(u, a[0], a[1], 0.6);
    } else this.moveTo(u, e.x, e.z, CARRIAGES[d.c.type].r + this.unitCollR(u));
  }

  // вытолкнуть юнита/повозку, оказавшихся внутри холма шахты, к ближайшей свободной точке перед входом или сбоку
  ejectFromMine(e, m) {
    const cx = m.x + m.dx * MINE_LEN * 0.5, cz = m.z + m.dz * MINE_LEN * 0.5;
    let ax = e.x - cx, az = e.z - cz; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    for (let rr = 0; rr < 30; rr += 1.5) {
      for (let k = 0; k < 16; k++) {
        const a = Math.atan2(az, ax) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.39;
        const px = cx + Math.cos(a) * (MOUND_EXTENT + 1 + rr), pz = cz + Math.sin(a) * (MOUND_EXTENT + 1 + rr);
        if (!mineBlocks(m, px, pz, 0.6) && this.nav.passable(px, pz)) { e.x = px; e.z = pz; e.path = null; e.goal = null; return true; }
      }
    }
    const np = this.nav.nearestPassable(m.x - m.dx * 4, m.z - m.dz * 4, 14); if (np) { e.x = np[0]; e.z = np[1]; e.path = null; }
    return false;
  }
  // после загрузки (и после изменения формы холма) никого не должно остаться внутри горы
  ejectAllFromMines() {
    let n = 0;
    for (const coll of [this.units, this.carriages]) for (const e of coll.values()) {
      if (e.inC || e.elevated) continue;
      for (const m of this.world.mines) {
        if (m.gone) continue;
        const dx = e.x - m.x, dz = e.z - m.z; if (dx * dx + dz * dz > 900) continue;
        if (mineBlocks(m, e.x, e.z, 0.2)) { this.ejectFromMine(e, m); n++; break; }
      }
    }
    if (n) console.log('[mine] выведено из холмов шахт:', n);
  }
  mineSlot(r, u) {
    const m = this.world.mines[r.mine];
    const slot = (u.id + ((u.task && u.task.slotOff) || 0)) % 8;
    const along = 4 + (slot >> 1) * 2.2, lat = (slot & 1) ? 0.55 : -0.55;
    return [m.x + m.dx * along - m.dz * lat, m.z + m.dz * along + m.dx * lat, m];
  }

  // одновременная проверка столкновений с врагом для всех юнитов (перед движением и атаками в тике)
  preCombatScan() {
    for (const u of this.units.values()) {
      if (u.cls === 'wolf' || u.bk || u.inC || u.climb || u.tclimb || u.heldBy) continue;
      if (u.frozenUntil && this.time < u.frozenUntil) continue;
      const t = u.task;
      if (!t || !u.guard) continue;
      if (u.elevated > 0 && !this.isRanged(u)) continue;
      const onMove = t.type === 'move' && !t.toPost;
      if (!WORK_TASKS.has(t.type) && !onMove) continue;
      if (this.time < (u.nextScan || 0)) continue;
      u.nextScan = this.time + (onMove ? 0.2 : 0.5);
      const encR = Math.max(GUARD_RADIUS, this.isRanged(u) ? this.unitRange(u) : 0);
      const th = this.closeThreat(u, encR);
      if (th) {
        u.resume = this.saveTask(u);
        this.engage(u, { t: 'u', id: th.id });
        this.alertSquadCombat(u, th);
      }
    }
  }

  updateUnit(u, dt) {
    if (u.cls === 'wolf') return this.updateWolf(u, dt);
    if (u.bk) return this.updateBoss(u, dt);
    u.cool = Math.max(0, u.cool - dt);
    if (u.inC) { u.st = ST.RIDE; return; }
    if (u.frozenUntil && this.time < u.frozenUntil) { u.st = ST.IDLE; return; }   // заморожен ледяным дыханием
    if (u.climb) { this.stepClimb(u, dt); return; }
    if (u.tclimb) { this.stepTClimb(u, dt); return; }
    // «Готов к бою»: реагирует на ближайшую угрозу в равном локальном радиусе (при прямом вызове updateUnit вне tick)
    const onMove = u.task.type === 'move' && !u.task.toPost;
    if (u.guard && (WORK_TASKS.has(u.task.type) || onMove) && !(u.elevated > 0 && !this.isRanged(u)) && this.time >= (u.nextScan || 0)) {
      u.nextScan = this.time + (onMove ? 0.2 : 0.5);
      const encR = Math.max(GUARD_RADIUS, this.isRanged(u) ? this.unitRange(u) : 0);
      const th = this.closeThreat(u, encR);
      if (th) { u.resume = this.saveTask(u); this.engage(u, { t: 'u', id: th.id }); this.alertSquadCombat(u, th); return; }
    }
    if (u.task.type !== 'idle') u.idleT = 0;
    const t = u.task;
    // Генерал: воскрешает погибших мини-юнитов по одному через 60 с
    if (u.cls === 'general' && u.miniQueue && u.miniQueue.length && u.miniQueue[0] <= this.time) {
      let aliveM = 0; for (const o of this.units.values()) if (o.genId === u.id) aliveM++;
      const maxM = (UNIT_CLASS.general && UNIT_CLASS.general.maxMinis) || 3;
      if (aliveM < maxM) {
        u.miniQueue.shift();
        const op = this.players.get(u.owner);
        if (op) {
          const a = this.rand() * Math.PI * 2;
          this.spawnUnit(op, 'mini', u.x + Math.cos(a) * 2.2, u.z + Math.sin(a) * 2.2, { genId: u.id, skipMinis: true });
        }
      } else u.miniQueue.length = 0;
    }
    // Командир: стоит в покое 2 мин → приносит 100 золота на склад
    if (u.cls === 'commander') {
      if (t.type === 'idle' && !u.inC && !u.heldBy) {
        u.cmdGoldAcc = (u.cmdGoldAcc || 0) + dt;
        const every = (UNIT_CLASS.commander && UNIT_CLASS.commander.idleGoldEvery) || 120;
        if (u.cmdGoldAcc >= every) {
          u.cmdGoldAcc -= every;
          const op = this.players.get(u.owner);
          const amt = (UNIT_CLASS.commander && UNIT_CLASS.commander.idleGold) || 100;
          if (op && this.base(op)) {
            const put = this.deposit(op, 'gold', amt);
            if (put > 0) this.fx({ type: 'coin', x: u.x, z: u.z, n: put });
          }
        }
      } else { u.cmdGoldAcc = 0; }
    }
    if (u.heldBy && (this.time >= u.heldUntil || !this.buildings.has(u.heldBy))) { u.heldBy = 0; u.metaDirty = true; }
    const speed = u.heldBy ? 0 : this.speedOf(u), r = this.unitCollR(u);
    switch (t.type) {
      case 'idle': {
        u.st = ST.IDLE;
        if (u.resume) { const rt = this.restoreTask(u, u.resume); u.resume = null; if (rt) { this.setTask(u, rt); break; } }
        if (!u.guard && u.postTower && !(u.elevated > 0) && this.time > (u.ptTry || 0)) { u.ptTry = this.time + 5; if (this.backToPost(u)) break; }
        if (u.guard || (u.elevated > 0 && this.isRanged(u))) this.guardScan(u);   // лучники на башне стреляют всегда
        else this.idleHome(u, dt);
        break;
      }
      case 'fish': this.updateFish(u, dt, speed, r); break;
      case 'move': {
        u.st = ST.MOVE;
        if (!u.goal && Number.isFinite(t.tx) && Number.isFinite(t.tz)) {
          const deck = !!t.deck && this.deck.walkable(t.tx, t.tz);
          this.moveTo(u, t.tx, t.tz, 0, deck);
        }
        if (this.followPath(u, speed, dt, r)) {
          const back = t.auto && t.toPost, fr = t.faceRot;
          this.setTask(u, { type: 'idle' });
          // вернулся на пост после боя — встаёт как стоял (поворот); приказ «построиться» — поворот из строя
          if (back && Number.isFinite(u.postRot)) u.rot = u.postRot;
          else if (Number.isFinite(fr)) { u.rot = fr; u.post = [u.x, u.z]; u.postRot = fr; u.postDeck = u.elevated === -1; }
          else if (!t.auto) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; }
        }
        break;
      }
      case 'gather': this.updateGather(u, dt, speed, r); break;
      case 'deliver': {
        const res = this.deliverStep(u, dt);
        if (res === 'done' || res === 'fail' || !(u.bagN > 0)) this.setTask(u, { type: 'idle' });
        break;
      }
      case 'build': {
        const b = this.buildings.get(t.bid);
        if (!b || (b.type === 'base' ? !b.upg : b.built)) { this.continueBuild(u, b); break; }
        const rawD = this.distToB(b, u.x, u.z);
        if (!b.built && !isDigMine(b.type) && u.elevated !== -1 && rawD < r) {
          const ap = this.approachB(b, u.x, u.z, r + 0.5);
          if (!this.collides(ap[0], ap[1], r, u)) { u.x = ap[0]; u.z = ap[1]; }
        }
        const dd = rawD - r;
        const isDig = isDigMine(b.type);
        if (dd < 1.2 || (isDig && dd < 3) || (u.pathPart && dd < 3.2)) {   // у зарезервированной стройки строим с периметра
          u.st = isDig ? ST.DIG : ST.BUILD;
          u.goal = null; u.path = null;
          u.rot = Math.atan2(b.x - u.x, b.z - u.z);
          if (!b.builders) b.builders = new Set();
          b.builders.add(u.id);
        } else {
          u.st = ST.MOVE;
          if (!u.goal) {
            const ap = this.approachForBuild(b, u, r);
            this.moveTo(u, ap[0], ap[1], 0.3, ap[2]);
          }
          if (this.followPath(u, speed, dt, r)) { u.goal = null; if (dd > 3) { t.fails = (t.fails || 0) + 1; if (t.fails > 6) { if (t.queue) t.queue = t.queue.filter(id => id !== b.id); this.continueBuild(u, b); } } }
        }
        break;
      }
      case 'attack': this.updateAttack(u, dt, speed, r); break;
      case 'pickup': {
        let l = this.loot.get(t.lid);
        if (t.phase === 'deliver') {
          const res = this.deliverStep(u, dt);
          if (res === 'done') {
            if (!l && Array.isArray(t.queue)) {
              while (t.queue.length && !l) { t.lid = t.queue.shift(); l = this.loot.get(t.lid); }
            }
            if (l) { t.phase = 'go'; u.goal = null; } else this.setTask(u, { type: 'idle' });
          } else if (res === 'fail') this.setTask(u, { type: 'idle' });
          break;
        }
        if (!l && Array.isArray(t.queue)) {
          while (t.queue.length && !l) { t.lid = t.queue.shift(); l = this.loot.get(t.lid); u.goal = null; }
        }
        if (!l) { if (u.bagN > 0) { t.phase = 'deliver'; } else this.setTask(u, { type: 'idle' }); break; }
        const cap = this.bagCap(u);
        if (u.bagN >= cap) { t.phase = 'deliver'; u.goal = null; break; }
        if (dist(u.x, u.z, l.x, l.z) < r + 1.5) {
          for (const k of RES) {
            const take = Math.min(l.items[k] || 0, cap - u.bagN);
            if (take > 0) { u.bag[k] += take; u.bagN += take; l.items[k] -= take; l.n -= take; }
          }
          if (l.n <= 0) { this.loot.delete(l.id); this.emitAll('loot:remove', { id: l.id }); l = null; }
          else this.emitAll('loot:update', l);
          this.worldDirty = true;
          if (u.bagN < cap && Array.isArray(t.queue) && !l) {
            while (t.queue.length && !l) { t.lid = t.queue.shift(); l = this.loot.get(t.lid); }
            if (l) { u.goal = null; t.f = 0; break; }
          }
          t.phase = 'deliver'; u.goal = null;
        } else {
          u.st = ST.MOVE;
          if (!u.goal) this.moveTo(u, l.x, l.z, 0.8);
          if (this.followPath(u, speed, dt, r) && dist(u.x, u.z, l.x, l.z) > r + 1.5) { t.f = (t.f || 0) + 1; u.goal = null; if (t.f > 5) this.setTask(u, { type: 'idle' }); }
        }
        break;
      }
      case 'board': {
        const c = this.carriages.get(t.cid);
        if (!c) { this.setTask(u, { type: 'idle' }); break; }
        const cr = CARRIAGES[c.type].r;
        if (dist(u.x, u.z, c.x, c.z) < cr + r + 1.2) {
          if (!c.driver) { c.driver = u.id; u.inC = c.id; u.seat = 0; }
          else if (c.passengers.length < CARRIAGES[c.type].seats - (isRam(c.type) ? 1 : 0)) { c.passengers.push(u.id); u.inC = c.id; u.seat = c.passengers.length; }
          else { this.notify(u.owner, 'В транспорте нет мест', 'warn'); this.setTask(u, { type: 'idle' }); break; }
          u.metaDirty = true; this.carriageDirty(c);
          this.setTask(u, { type: 'ride', cid: c.id });
          u.st = ST.RIDE;
        } else {
          u.st = ST.MOVE;
          if (!u.goal || dist(u.goal.x, u.goal.z, c.x, c.z) > 3) this.moveTo(u, c.x, c.z, cr + r + 0.5);
          this.followPath(u, speed, dt, r);
        }
        break;
      }
      case 'ride': u.st = ST.RIDE; break;
      case 'crew': {
        const b = this.buildings.get(t.bid);
        if (!b) { this.setTask(u, { type: 'idle' }); break; }
        const dd = this.distToB(b, u.x, u.z) - r;
        if (dd < 1.2 && (b.ey === undefined || u.elevated === -1)) {
          u.st = ST.CREW; u.goal = null; u.path = null;
          if (b.crew !== u.id) { b.crew = u.id; this.updateBuilding(b); }
          if (b.target) u.rot = b.rot;
          else if (b.aim !== undefined) u.rot = b.aim;
        } else {
          u.st = ST.MOVE;
          if (!u.goal) {
            // точка расчёта: за пушкой; пушка на платформе — расчёт поднимается на ярус
            const onDeck = b.ey !== undefined;
            let px = b.x, pz = b.z, found = false;
            for (let k = 0; k < 8 && !found; k++) {
              const cr = b.type === 'catapult' ? 3.4 : 2.3;
              const [bx, bz] = rotLocalToWorld(Math.sin(k * 0.785) * cr, -Math.cos(k * 0.785) * cr, b.rot);
              px = b.x + bx; pz = b.z + bz;
              found = onDeck ? this.deck.walkable(px, pz) : this.nav.passable(px, pz);
            }
            this.moveTo(u, px, pz, 0.4, onDeck);
          }
          if (this.followPath(u, speed, dt, r) && dd > 1.5) { u.goal = null; t.fails = (t.fails || 0) + 1; if (t.fails > 8) { this.notify(u.owner, 'Расчёт не может подойти к пушке', 'warn'); this.setTask(u, { type: 'idle' }); } }
        }
        break;
      }
      case 'climb': {
        const b = this.buildings.get(t.bid);
        const l = t.lid ? this.buildings.get(t.lid) : null;
        if (!b || (t.lid && !l)) { this.setTask(u, { type: 'idle' }); break; }
        if (b.type === 'tower' && !l) {
          // 0.16: к лестнице башни и вверх по ней (анимация подъёма)
          const f = this.towerFoot(b);
          if (dist(u.x, u.z, f.x0, f.z0) < 1.4 || this.distToB(b, u.x, u.z) - r < 0.8 || (t.f > 3 && this.distToB(b, u.x, u.z) - r < 1.6)) {
            const def = BUILDINGS.tower;
            b.occupants = b.occupants.filter(id => this.units.has(id) && id !== u.id);
            if (b.occupants.length >= (def.slots || 4)) { this.notify(u.owner, 'Наверху нет места', 'warn'); this.setTask(u, { type: 'idle' }); break; }
            let i = 0; const taken = new Set(b.occupants.map(id => { const o = this.units.get(id); return o && o.tslot; }));
            while (taken.has(i) && i < 4) i++;
            b.occupants.push(u.id); u.tslot = i;
            const [sx, sz] = this.towerSlot(b, i), g0 = this.world.height(b.x, b.z);
            u.tclimb = { up: 1, t: 0, dur: 2.6, bid: b.id, x0: u.x, z0: u.z, ex: f.ex, ez: f.ez, sx, sz, y0: g0, y1: g0 + def.height, rot: Math.atan2(b.x - f.ex, b.z - f.ez), back: t.back ? 1 : 0 };
            u.goal = null; u.path = null;
            this.setTask(u, { type: 'idle' });
            break;
          }
          u.st = ST.MOVE;
          if (!u.goal) this.moveTo(u, f.x0, f.z0, 0.2);
          if (this.followPath(u, speed, dt, r) && dist(u.x, u.z, f.x0, f.z0) > 1.2) { t.f = (t.f || 0) + 1; u.goal = null; if (t.f > 6) { if (!t.back) this.notify(u.owner, 'Юнит не может подойти к лестнице башни', 'warn'); this.setTask(u, { type: 'idle' }); } }
          break;
        }
        const anchor = l || b;
        const dd = this.distToB(anchor, u.x, u.z) - r;
        if (dd < 1.3) {
          const def = BUILDINGS[b.type];
          const slots = def.slots || 8;
          if (b.occupants.length >= slots) { this.notify(u.owner, 'Наверху нет места', 'warn'); this.setTask(u, { type: 'idle' }); break; }
          b.occupants.push(u.id);
          const i = b.occupants.length - 1;
          let px, pz;
          if (b.type === 'tower') { const a = i / 4 * Math.PI * 2 + 0.78; px = b.x + Math.cos(a) * 0.9; pz = b.z + Math.sin(a) * 0.9; }
          else { const s = this.shapeOf(b); const lx = ((i % 3) - 1) * (s.w / 3.2), lz = (Math.floor(i / 3) - 0.5) * (s.d > 2 ? s.d / 3 : 0); const [wx, wz] = rotLocalToWorld(lx, lz, b.rot); px = b.x + wx; pz = b.z + wz; }
          u.x = px; u.z = pz;
          u.y = this.world.height(b.x, b.z) + def.height + (b.type === 'tower' ? 0 : 0);
          u.elevated = b.id; u.metaDirty = true;
          this.setTask(u, { type: 'idle' });
          u.post = [u.x, u.z];
        } else {
          u.st = ST.MOVE;
          if (!u.goal) { const a = this.approachB(anchor, u.x, u.z, r + 0.2); this.moveTo(u, a[0], a[1], 0.3); }
          if (this.followPath(u, speed, dt, r) && dd > 1.6) { t.f = (t.f || 0) + 1; u.goal = null; if (t.f > 5) this.setTask(u, { type: 'idle' }); }
        }
        break;
      }
      default: this.setTask(u, { type: 'idle' });
    }
  }

  updateGather(u, dt, speed, rU) {
    const t = u.task;
    const W = this.world;
    const cap = this.bagCap(u);
    if (t.phase === 'deliver') {
      const res = this.deliverStep(u, dt);
      if (res === 'done') { t.phase = 'pick'; t.cur = 0; }
      else if (res === 'fail') { this.setTask(u, { type: 'idle' }); }
      return;
    }
    if (t.phase === 'pick') {
      if (u.bagN >= cap) { t.phase = 'deliver'; t.drop = null; t.dropKey = null; return; }
      t.targets = t.targets.filter(id => this.resAlive(W.resources[id]));
      if (t.queue && t.queue.length) {
        while (t.targets.length < (t.max || 3) && t.queue.length) { const id = t.queue.shift(); if (this.resAlive(W.resources[id]) && this.mineOpen(W.resources[id]) && !t.targets.includes(id)) t.targets.push(id); }
      }
      if (!t.targets.length) {
        // всё выкопано: отнести остаток на склад, потом — домой к базе (шахта) или стоять
        if (u.bagN > 0) { t.phase = 'deliver'; t.final = true; t.drop = null; t.dropKey = null; } else if (t.mine) this.sendHome(u); else this.setTask(u, { type: 'idle' });
        return;
      }
      let best = null, bd = 1e9;
      for (const id of t.targets) {
        const r = W.resources[id];
        const w = this.workers.get(id) || 0;
        const full = w >= NODE[r.k].workers;
        const d = dist(u.x, u.z, r.x, r.z) + (full ? 40 : 0) + w * 3;
        if (d < bd) { bd = d; best = r; }
      }
      t.cur = best.id; t.phase = 'go'; u.goal = null; t.fails = 0;
      this.workers.set(best.id, (this.workers.get(best.id) || 0) + 1);
      return;
    }
    const r = W.resources[t.cur];
    if (!this.resAlive(r)) { t.phase = 'pick'; return; }
    let inReach, faceX = r.x, faceZ = r.z;
    if (r.k === K.MINE) {
      const [sx, sz, m] = this.mineSlot(r, u);
      inReach = dist(u.x, u.z, sx, sz) < 1.0;
      faceX = u.x + m.dx; faceZ = u.z + m.dz;
      if (t.phase === 'go' && !u.goal) this.moveTo(u, sx, sz, 0);
    } else {
      const reach = r.cr + rU + 0.45;
      inReach = dist(u.x, u.z, r.x, r.z) < reach + 0.35;
      if (t.phase === 'go' && !u.goal) {
        const d = dist(u.x, u.z, r.x, r.z) || 1;
        // после неудачной попытки подходим с другой стороны (а не считаем тот же недостижимый путь снова)
        let ang = Math.atan2(u.z - r.z, u.x - r.x) + (t.fails || 0) * 2.1;
        if (!t.fails && d < 1e-3) ang = 0;
        const ax = r.x + Math.cos(ang) * (r.cr + rU + 0.1), az = r.z + Math.sin(ang) * (r.cr + rU + 0.1);
        this.moveTo(u, ax, az, 0.2);
      }
    }
    if (t.phase === 'go') {
      if (inReach) { t.phase = 'work'; u.goal = null; u.path = null; u.acc = 0; }
      else {
        u.st = ST.MOVE;
        if (this.followPath(u, speed, dt, rU) && !inReach) {
          u.goal = null; t.fails = (t.fails || 0) + 1;
          if (r.k === K.MINE) t.slotOff = (t.slotOff || 0) + 3;   // место в забое недоступно — пробуем другое
          if (t.fails > 4) { t.targets = t.targets.filter(id => id !== r.id); t.phase = 'pick'; }
        }
        return;
      }
    }
    if (t.phase === 'work') {
      if (!inReach) { t.phase = 'go'; return; }
      if (u.bagN >= cap) { t.phase = 'deliver'; t.drop = null; t.dropKey = null; return; }
      u.rot = Math.atan2(faceX - u.x, faceZ - u.z);
      const resType = nodeRes(r);
      const it = u.hand ? ITEMS[u.hand] : null;
      u.st = resType === 'wood' ? ST.CHOP : resType === 'food' ? ST.GATHER : ST.MINE;
      const rate = this.gatherRate(u, r);
      if (rate <= 0) { this.setTask(u, { type: 'idle' }); return; }
      const n = this.workers.get(r.id) || 1;
      const coop = Math.min(COOP_MAX, 1 + COOP_BONUS * (n - 1));
      u.acc += rate * coop * this.gatherMul(u.owner) * dt / GATHER_TIME[resType];
      if (u.acc >= 1) {
        const whole = Math.min(Math.floor(u.acc), r.amt, cap - u.bagN);
        u.acc -= Math.floor(u.acc);
        if (whole > 0) {
          r.amt -= whole;
          u.bag[resType] += whole; u.bagN += whole;
          const p = this.players.get(u.owner);
          if (p) { if (resType === 'wood') p.stats.wood += whole; else if (resType !== 'food') p.stats.ore += whole; }
          if (r.k !== K.MINE && NODE[r.k].pick && this.rand() < 0.25) this.fx({ type: 'chip', x: r.x, z: r.z, res: resType });
          this.markRes(r);
          if (r.amt <= 0) this.depleteResource(r);
        }
      }
    }
  }
  depleteResource(r) {
    r.amt = 0;
    if (r.k === K.MINE) { this.markRes(r); return; }
    this.unregisterResource(r);
    this.markRes(r);
    if (r.k === K.BUSH) this.fx({ type: 'bushGone', id: r.id, x: r.x, z: r.z });
    else if (r.k <= K.ANCIENT) this.fx({ type: 'treeFall', id: r.id, x: r.x, z: r.z });
    else this.fx({ type: 'rockBreak', id: r.id, x: r.x, z: r.z });
  }

  updateAttack(u, dt, speed, r) {
    const t = u.task;
    const g = this.groups.get(t.gid);
    let e = this.refAlive(t.cur);
    if (!e) {
      if (g && this.time < g.next - 0.5) g.next = this.time;
      if (!g) { this.setTask(u, { type: 'idle' }); }
      u.st = ST.IDLE;
      return;
    }
    if (t.cur.t === 'u' && !this.canHit(u, t.cur, e)) { t.cur = null; if (g) g.next = this.time; return; }
    // поводок: преследуем не дальше ~40 блоков от места вступления в бой/поста (одинаково для волков и игроков)
    const lx = t.hx !== undefined ? t.hx : u.post ? u.post[0] : u.x, lz = t.hz !== undefined ? t.hz : u.post ? u.post[1] : u.z;
    if (t.auto && u.guard && dist(u.x, u.z, lx, lz) > GUARD_RADIUS * 2.5) {
      if (u.resume || (!u.post && !u.postTower)) { this.setTask(u, { type: 'idle' }); return; }
      if (!this.backToPost(u)) this.setTask(u, { type: 'idle' });
      return;
    }
    const range = this.unitRange(u);
    let d = this.distTo(u, e);
    // по пути к далёкой цели (или зданию) столкнулись с вражеским юнитом — сразу вступаем в бой, не дожидаясь точки
    if (d > range + 1.5 && !u.elevated && (!t.auto || u.guard)) {
      const hitR = Math.max(range + 3.5, 5.5);
      const th = this.closeThreat(u, hitR);
      if (th && th !== e && this.canHit(u, { t: 'u', id: th.id }, th)) {
        const ref = { t: 'u', id: th.id };
        t.cur = ref;
        if (g && !g.auto) {
          if (!g.targets.some(x => x.t === 'u' && x.id === th.id)) g.targets.unshift(ref);
          if (g.foes) g.foes.add(th.owner);
        }
        e = th;
        d = this.distTo(u, e);
      }
    }
    if (d <= range) {
      u.goal = null; u.path = null;
      u.rot = Math.atan2(e.x - u.x, e.z - u.z);
      const ranged = this.isRanged(u);
      u.st = ranged ? ST.SHOOT : ST.MELEE;
      if (u.cool <= 0) {
        u.cool = ATTACK_INTERVAL * (ranged ? 1.3 : 1);
        let dmg = this.unitDmg(u);
        if (t.cur.t === 'b') {
          const it = u.hand ? ITEMS[u.hand] : null;
          if (it && (it.kind === 'axe' || it.kind === 'pickaxe')) dmg *= 2.5;
        }
        if (ranged) this.fx({ type: 'arrow', x: u.x, z: u.z, y: u.elevated ? u.y : 0, tx: e.x, tz: e.z, ty: e.elevated ? e.y : 0 });
        else this.fx({ type: 'hit', x: e.x, z: e.z, b: t.cur.t === 'b' ? 1 : 0 });
        if (Array.isArray(this._hitQueue)) this._hitQueue.push({ e, ref: t.cur, dmg, owner: u.owner, u });
        else this.damage(e, t.cur, dmg, u.owner, u);
      }
    } else {
      if (u.elevated > 0 || (u.elevated === -1 && t.auto && u.guard && this.isRanged(u))) {
        if (g) { g.targets = g.targets.filter(x => !(x.t === t.cur.t && x.id === t.cur.id)); g.next = this.time + 0.5; }
        t.cur = null; u.st = ST.IDLE; return;
      }
      u.st = ST.MOVE;
      let gx = e.x, gz = e.z, stop = this.entR(e) + r + range * 0.8;
      if (t.cur.t === 'b') { const a = this.approachBSpread(e, u, r + 0.25); gx = a[0]; gz = a[1]; stop = Math.max(0.35, range * 0.7); }
      const tgtDeck = t.cur.t === 'b' ? (e.ey !== undefined ? true : undefined) : (t.cur.t === 'u' && e.elevated === -1 ? true : undefined);
      const holdOk = this.time >= (t.holdT || 0);   // в окне удержания не перезаказываем путь: unreach-конец должен дойти до проверки ниже
      if ((!u.goal && holdOk) || (u.goal && dist(u.goal.x, u.goal.z, gx, gz) > Math.max(2.5, d * 0.3)) || (!u.pathWait && u.path && u.pi >= u.path.length && holdOk && !u.unreach)) this.moveTo(u, gx, gz, stop, tgtDeck);
      if (this.followPath(u, speed, dt, r) && this.distTo(u, e) > range && holdOk) {
        // путь закончился, а цель всё ещё вне досягаемости (за стеной/в кармане): атакуем блокирующую
        // вражескую постройку на линии либо держим осадное положение — без шторма перепланирований
        t.holdT = this.time + 2;
        const blk = this.firstBlocker(u, e);
        if (blk && !(t.cur.t === 'b' && t.cur.id === blk.id)) {
          t.cur = { t: 'b', id: blk.id };
          if (g && !g.targets.some(x => x.t === 'b' && x.id === blk.id)) { g.targets.unshift(t.cur); g.foes.add(blk.owner); }
        }
        u.goal = null; u.path = null; u.unreach = false; u.st = ST.IDLE;
      }
      if (t.cur.t === 'b' && !u.goal && this.distTo(u, e) > range) this.stepToward(u, e.x, e.z, speed, dt, r);   // дожимаем к постройке: допуск прихода пути (goal.r+0.6) шире радиуса атаки
    }
  }
  // первая вражеская постройка, перекрывающая линию к цели (стена/ворота на пути)
  firstBlocker(u, e) {
    const dx = e.x - u.x, dz = e.z - u.z;
    const len = Math.hypot(dx, dz);
    if (len < 1.5) return null;
    const steps = Math.min(48, Math.ceil(len / 1.2));
    for (let s = 1; s <= steps; s++) {
      const x = u.x + dx * s / steps, z = u.z + dz * s / steps;
      this.obs.query(x, z, 0.4, this.tmp2);
      for (const o of this.tmp2) {
        if (!o.type || o.owner === undefined || o.owner === u.owner || LINEAR.has(o.type)) continue;
        if (!this.blocks(o)) continue;
        if (this.distToB(o, x, z) >= 0.7) continue;
        if (this.atPeace(u.owner, o.owner) || this.shieldLeft(o) > 0) continue;
        return o;
      }
    }
    return null;
  }

  guardScan(u) {
    if (this.time < (u.nextScan || 0)) return;
    u.nextScan = this.time + 0.5;
    const range = Math.max(GUARD_RADIUS, this.isRanged(u) ? this.unitRange(u) : 0);
    this.uhash.query(u.x, u.z, range, this.tmp);
    let best = null, bd = 1e9;
    for (const o of this.tmp) {
      if (o.owner === u.owner || o.inC || this.atPeace(u.owner, o.owner) || this.safeFrom(o, u.owner)) continue;
      if (o.elevated && !this.isRanged(u)) continue;
      const d = dist(u.x, u.z, o.x, o.z);
      if (d <= range && d < bd) { bd = d; best = o; }
    }
    if (!best) best = this.findThreat(u, range);
    if (!best) {
      // защита построек рядом: откликаются только юниты в пределах локальной видимости, а не вся база
      const defendR = range + 4;
      for (const x of this.buildings.values()) {
        if (x.owner !== u.owner || this.time - x.attackedAt > 5) continue;
        if (dist(u.x, u.z, x.x, x.z) > defendR + 8) continue;
        for (const [aid, at] of x.attackers) {
          if (this.time - at > 5) continue;
          const a = this.units.get(aid);
          if (a && a.owner !== u.owner && !a.inC && !this.atPeace(u.owner, a.owner) && !this.safeFrom(a, u.owner) && (!a.elevated || this.isRanged(u))) {
            const d = dist(u.x, u.z, a.x, a.z);
            if (d <= defendR && d < bd) { bd = d; best = a; }
          }
        }
      }
    }
    if (!best) {
      // вражеский таран рядом: бьём носильщиков (сами они ответить не могут)
      let bc = null, bcd = range + 4;
      for (const c of this.carriages.values()) {
        if (c.owner === u.owner || !isRam(c.type) || !this.ramCrewN(c) || this.atPeace(u.owner, c.owner)) continue;
        const d = this.distTo(u, c);
        if (d < bcd) { bcd = d; bc = c; }
      }
      if (bc) { if (u.elevated > 0 && !this.isRanged(u)) { if (u.guard) this.towerDown(u, { t: 'c', id: bc.id }); return; } this.engage(u, { t: 'c', id: bc.id }); return; }
    }
    if (best && u.elevated > 0 && !this.isRanged(u)) {
      // мечник на башне: спускается, только если враг в зоне видимости башни
      if (u.guard && dist(u.x, u.z, best.x, best.z) <= range + 4) this.towerDown(u, { t: 'u', id: best.id });
      return;
    }
    if (best) this.engage(u, { t: 'u', id: best.id });
    else if (u.postTower && !(u.elevated > 0) && u.guard) this.backToPost(u);
    else if (u.post && dist(u.x, u.z, u.post[0], u.post[1]) <= 3 && Number.isFinite(u.postRot) && this.time - (u.hitAt ?? -1e9) > 3) u.rot = u.postRot;
    else if (u.post && dist(u.x, u.z, u.post[0], u.post[1]) > 3 && !(u.elevated > 0)) this.backToPost(u);
  }
  // чужие у базы: враги игроков и волки в зоне базы (до самых дальних построек и стен + запас)
  zoneOf(p) {
    const b = this.base(p);
    if (!b) return null;
    if (!p._zone || this.time >= p._zone.t) {
      let R = 30;
      for (const o of this.buildings.values()) if (o.owner === p.uid && !LINEAR.has(o.type)) R = Math.max(R, dist(o.x, o.z, b.x, b.z) + 14);
      p._zone = { t: this.time + 10, R: Math.min(R, buildRadius(b.level) + 20), x: b.x, z: b.z };
    }
    if (p._intrT === undefined || this.time >= p._intrT) {
      p._intrT = this.time + 0.5;
      const z = p._zone, out = [];
      for (const o of this.units.values()) if (o.owner !== p.uid && !o.inC && dist(o.x, o.z, z.x, z.z) < z.R && !this.atPeace(p.uid, o.owner)) out.push(o);
      p._intr = out;
    }
    return p._zone;
  }
  // ближайший нарушитель в зоне базы — строго в равном локальном радиусе вокруг юнита
  findThreat(u, near) {
    const p = this.players.get(u.owner);
    const z = p ? this.zoneOf(p) : null;
    if (!z || !p._intr.length) return null;
    const ranged = this.isRanged(u);
    const maxD = near > 0 ? near : Math.max(GUARD_RADIUS, ranged ? this.unitRange(u) : 0);
    let best = null, bd = 1e9;
    for (const o of p._intr) {
      if (!this.units.has(o.id) || o.inC || this.safeFrom(o, u.owner)) continue;
      if (o.elevated && !ranged && o.elevated !== u.elevated) continue;
      const d = dist(u.x, u.z, o.x, o.z);
      if (d > maxD) continue;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  // свободный юнит игрока, который вышел из игры, возвращается к базе
  idleHome(u, dt) {
    const p = this.players.get(u.owner);
    if (!p || p.online || u.elevated) return;
    u.idleT = (u.idleT || 0) + dt;
    if (u.idleT < 8) return;
    u.idleT = -30;
    const b = this.base(p);
    if (!b || dist(u.x, u.z, b.x, b.z) < BASE_RADIUS + 18) return;
    const a = this.rand() * Math.PI * 2, rr = BASE_RADIUS + 4 + this.rand() * 8;
    this.setTask(u, { type: 'move' });
    this.moveTo(u, b.x + Math.cos(a) * rr, b.z + Math.sin(a) * rr, 0, false);
  }
  // ---- задачи: сохранение (переживают перезапуск сервера) и восстановление
  saveTask(u) {
    const t = u.resume && u.task.type === 'attack' ? u.resume : u.task;
    if (!t) return null;
    if (t.type === 'move' && Number.isFinite(t.tx) && Number.isFinite(t.tz)) return { type: 'move', tx: t.tx, tz: t.tz, deck: !!t.deck, auto: !!t.auto, toPost: !!t.toPost, faceRot: t.faceRot };
    if (t.type === 'gather') return { type: 'gather', targets: (t.targets || []).slice(0, 60), queue: (t.queue || []).slice(0, 800), max: t.max || 3 };
    if (t.type === 'fish') return { type: 'fish', sx: t.sx, sz: t.sz, wx: t.wx, wz: t.wz };
    if (t.type === 'build') return { type: 'build', bid: t.bid, queue: Array.isArray(t.queue) ? t.queue.slice(0, 200) : undefined };
    return null;
  }
  restoreTask(u, d) {
    if (!d || typeof d !== 'object') return null;
    if (d.type === 'move' && Number.isFinite(d.tx) && Number.isFinite(d.tz)) {
      const deck = !!d.deck && this.deck.walkable(d.tx, d.tz);
      return { type: 'move', tx: d.tx, tz: d.tz, deck, auto: !!d.auto, toPost: !!d.toPost, faceRot: d.faceRot };
    }
    if (d.type === 'gather' && Array.isArray(d.targets)) {
      const ok = (id) => Number.isInteger(id) && this.resAlive(this.world.resources[id]);
      const targets = d.targets.filter(ok), queue = Array.isArray(d.queue) ? d.queue.filter(ok) : [];
      if (!targets.length && !queue.length) return null;
      return { type: 'gather', targets, queue, max: clampInt(d.max, 1, 60), cur: 0, phase: 'pick' };
    }
    if (d.type === 'fish' && [d.sx, d.sz, d.wx, d.wz].every(Number.isFinite)) return { type: 'fish', sx: d.sx, sz: d.sz, wx: d.wx, wz: d.wz, phase: 'go', acc: 0 };
    if (d.type === 'build' && Number.isInteger(d.bid)) return { type: 'build', bid: d.bid, queue: Array.isArray(d.queue) ? d.queue.filter(Number.isInteger) : [] };
    return null;
  }

  // ------------------------------------------------------------ рыбалка
  // где можно рыбачить: реки и озёра, а у края карты — только светлое мелководье (тёмно-синее «море» за краем — не вода)
  fishable(x, z) {
    const h = this.world.height(x, z);
    if (h >= 0.35) return false;
    const e = Math.min(x, z, WORLD_SIZE - x, WORLD_SIZE - z);
    return e >= 80 || h > -3;
  }
  shoreSpots(x, z, n) {
    const nav = this.nav, C = CELL;
    const cand = [];
    const ci = Math.floor(x / C), cj = Math.floor(z / C), R = 9;
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 1 || j < 1 || i >= nav.n - 1 || j >= nav.n - 1) continue;
      const c = j * nav.n + i;
      if (!nav.passIdx(c)) continue;
      let wx = 0, wz = 0, wn = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (nav.terrain[(j + dj) * nav.n + i + di] === 1 && this.fishable((i + di + 0.5) * C, (j + dj + 0.5) * C)) { wx += di; wz += dj; wn++; }
      if (!wn) continue;
      const px = (i + 0.5) * C, pz = (j + 0.5) * C;
      cand.push({ x: px, z: pz, wx: px + wx / wn * 3, wz: pz + wz / wn * 3, d: dist(px, pz, x, z) });
    }
    cand.sort((a, b) => a.d - b.d);
    const out = [];
    for (const c of cand) { if (out.length >= n) break; if (out.some(o => dist(o.x, o.z, c.x, c.z) < 1.9)) continue; out.push(c); }
    return out;
  }
  cmdFish(p, d) {
    const x = Number(d.x), z = Number(d.z);
    if (!isFinite(x) || !isFinite(z)) return { ok: false };
    const us = this.orderable(p, d.units).filter(u => u.hand && ITEMS[u.hand] && ITEMS[u.hand].kind === 'rod');
    if (!us.length) return { ok: false, err: 'Рыбачить могут только юниты с удочкой' };
    if (this.world.height(x, z) < 0.35 && !this.fishable(x, z)) return { ok: false, err: 'Здесь не вода, а край карты — рыбачить можно в реках, озёрах и на светлом мелководье у берега' };
    const spots = this.shoreSpots(x, z, us.length);
    if (!spots.length) return { ok: false, err: 'Рядом нет берега — кликните по воде у берега' };
    us.forEach((u, i) => {
      const s = spots[i % spots.length];
      this.prepare(u);
      this.setTask(u, { type: 'fish', sx: s.x, sz: s.z, wx: s.wx, wz: s.wz, phase: 'go', acc: 0 });
    });
    return { ok: true, n: us.length };
  }
  updateFish(u, dt, speed, r) {
    const t = u.task;
    const it = u.hand ? ITEMS[u.hand] : null;
    if (!it || it.kind !== 'rod') { this.setTask(u, { type: 'idle' }); return; }
    const cap = this.bagCap(u);
    if (t.phase === 'deliver') {
      const res = this.deliverStep(u, dt);
      if (res === 'done') { t.phase = 'go'; u.goal = null; }
      else if (res === 'fail') this.setTask(u, { type: 'idle' });
      return;
    }
    if (u.bagN >= cap) { t.phase = 'deliver'; t.drop = null; t.dropKey = null; u.goal = null; return; }
    if (t.phase === 'go') {
      if (dist(u.x, u.z, t.sx, t.sz) < 0.9) { t.phase = 'work'; u.goal = null; u.path = null; return; }
      u.st = ST.MOVE;
      if (!u.goal) this.moveTo(u, t.sx, t.sz, 0.3, false);
      if (this.followPath(u, speed, dt, r) && dist(u.x, u.z, t.sx, t.sz) > 1.6) { u.goal = null; t.fails = (t.fails || 0) + 1; if (t.fails > 5) this.setTask(u, { type: 'idle' }); }
      return;
    }
    if (dist(u.x, u.z, t.sx, t.sz) > 2.5) { t.phase = 'go'; return; }
    u.st = ST.FISH;
    u.rot = Math.atan2(t.wx - u.x, t.wz - u.z);
    t.acc = (t.acc || 0) + dt;
    if (t.acc >= fishEvery(u.hand)) {
      t.acc = 0;
      const [a, b] = it.catch;
      // улов — случайный в диапазоне удочки; рюкзак не обрезает улов (лишнее юнит несёт сразу на склад)
      const n = a + Math.floor(this.rand() * (b - a + 1));
      if (n > 0) { u.bag[it.mat] = (u.bag[it.mat] || 0) + n; u.bagN += n; u.metaDirty = true; { const fp = this.players.get(u.owner); if (fp) fp.stats.fish = (fp.stats.fish || 0) + 1; } this.fx({ type: 'fish', x: t.wx, z: t.wz, res: it.mat, n }); }
    }
  }

  // ------------------------------------------------------------ умное снаряжение
  itemScore(id) {
    const it = ITEMS[id];
    if (!it) return 0;
    if (it.kind === 'pack') return it.cap;
    if (it.kind === 'armor') return it.reduce * 100;
    return (it.mul || 0) * 100 + (it.dmg || 0) + (it.tier || 0);
  }
  setSlot(p, u, slot, item) {
    if (u[slot] === item) return;
    if (u[slot]) p.inventory[u[slot]] = (p.inventory[u[slot]] || 0) + 1;
    if (item) { p.inventory[item]--; if (p.inventory[item] <= 0) delete p.inventory[item]; }
    u[slot] = item || null;
    if (slot === 'pack' && u.bagN > this.bagCap(u)) {
      const excess = {}; let over = u.bagN - this.bagCap(u);
      for (const k of RES) { const t = Math.min(over, u.bag[k]); if (t > 0) { excess[k] = t; u.bag[k] -= t; over -= t; } }
      u.bagN = sumObj(u.bag);
      this.dropLoot(u.x, u.z, excess);
    }
    if (slot === 'hand') {
      if (u.task.type === 'build' && item) this.setTask(u, { type: 'idle' });
      else if (u.task.type === 'gather') { const ok = u.task.targets.filter(id => this.world.resources[id] && this.gatherRate(u, this.world.resources[id]) > 0); if (!ok.length) this.setTask(u, { type: 'idle' }); else u.task.targets = ok; }
      else if (u.task.type === 'fish' && !(item && ITEMS[item].kind === 'rod')) this.setTask(u, { type: 'idle' });
    }
    u.metaDirty = true;
  }
  // лучшее — по приоритету: всем выделенным выдаются лучшие предметы из инвентаря и с них самих;
  // у кого уже лучший — не трогаем, не хватило — снимаем худшее
  cmdEquipBest(p, d) {
    const slot = ['hand', 'armor', 'pack', 'feet'].includes(d.slot) ? d.slot : 'hand';
    const kind = slot === 'hand' ? String(d.kind || '') : slot;
    const fits = (id) => { const it = ITEMS[id]; return it && it.slot === slot && (slot !== 'hand' || it.kind === kind); };
    if (slot === 'hand' && !['pickaxe', 'axe', 'sword', 'bow', 'rod'].includes(kind)) return { ok: false, err: 'Неизвестный тип инструмента' };
    const us = this.orderable(p, d.units, true).filter(u => slot === 'hand' ? !UNIT_CLASS[u.cls].noTools || kind === 'sword' || kind === 'bow' || kind === 'rod' : true);
    if (!us.length) return { ok: false, err: 'Выберите юнитов' };
    const pool = [];
    for (const k in p.inventory) if (fits(k)) for (let i = 0; i < p.inventory[k]; i++) pool.push(k);
    for (const u of us) if (u[slot] && fits(u[slot])) pool.push(u[slot]);
    if (!pool.length) return { ok: false, err: 'Нет подходящих предметов' };
    pool.sort((a, b) => this.itemScore(b) - this.itemScore(a));
    const target = pool.slice(0, Math.min(us.length, pool.length));
    const left = new Map(); for (const k of target) left.set(k, (left.get(k) || 0) + 1);
    const need = [];
    for (const u of us) {
      const cur = u[slot];
      if (cur && fits(cur) && (left.get(cur) || 0) > 0) { left.set(cur, left.get(cur) - 1); continue; }
      need.push(u);
    }
    const give = [];
    for (const [k, n] of left) for (let i = 0; i < n; i++) give.push(k);
    give.sort((a, b) => this.itemScore(b) - this.itemScore(a));
    // сначала снимаем лишнее (чтобы вещи вернулись в пул), затем надеваем
    let changed = 0, removed = 0;
    for (const u of need) if (u[slot]) { this.setSlot(p, u, slot, null); removed++; }
    need.forEach((u, i) => { if (i < give.length && (p.inventory[give[i]] || 0) > 0) { this.setSlot(p, u, slot, give[i]); changed++; } });
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, changed, removed: Math.max(0, removed - changed) };
  }
  cmdRenameMany(p, d) {
    if (!Array.isArray(d.names)) return { ok: false };
    let n = 0;
    for (const e of d.names.slice(0, 2000)) {
      const u = this.units.get(e && e.id);
      if (!u || u.owner !== p.uid) continue;
      const name = sanitizeName(e.name, 10);
      if (!name || name === u.name) continue;
      u.name = name; u.metaDirty = true; n++;
    }
    p.dirtySave = true;
    return { ok: true, n };
  }
  cmdSquadSave(p, d) {
    if (!Array.isArray(p.squads)) p.squads = [];
    const name = sanitizeName(d.name, 16);
    if (!name) return { ok: false, err: 'Введите название отряда' };
    const ids = Array.isArray(d.units) ? [...new Set(d.units.map(Number))].filter(id => { const u = this.units.get(id); return u && u.owner === p.uid; }).slice(0, 2000) : [];
    if (!ids.length) return { ok: false, err: 'Выберите юнитов для отряда' };
    // мёртвые юниты из старых отрядов убираем, чтобы не мешали
    for (const s of p.squads) s.ids = (s.ids || []).filter(id => this.units.has(id));
    const i = p.squads.findIndex(s => s.name === name);
    if (i >= 0) p.squads[i] = d.add ? Object.assign({}, p.squads[i], { ids: [...new Set([...p.squads[i].ids, ...ids])].slice(0, 2000) }) : { name, ids };
    else { if (p.squads.length >= SQUAD_MAX) return { ok: false, err: 'Не больше ' + SQUAD_MAX + ' отрядов' }; p.squads.push({ name, ids }); }
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, squads: p.squads };
  }
  cmdSquadDelete(p, d) {
    if (!Array.isArray(p.squads)) p.squads = [];
    let i = typeof d.name === 'string' ? p.squads.findIndex(s => s.name === d.name) : -1;
    if (i < 0 && d.name === undefined) i = clampInt(d.i, 0, 1000);
    if (i < 0 || !p.squads[i]) return { ok: false, err: 'Отряд не найден', squads: p.squads };
    p.squads.splice(i, 1);
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, squads: p.squads };
  }
  cmdUnitOrder(p, d) {
    if (!Array.isArray(d.ids)) return { ok: false };
    p.unitOrder = d.ids.filter(id => Number.isInteger(id)).slice(0, 5000);
    p.dirtySave = true;
    return { ok: true };
  }

  // ======================================================== 0.15
  // ---- строй отряда: запомнить расположение и поворот юнитов отряда и потом построиться (на месте или в другой точке)
  cmdSquadForm(p, d) {
    if (!Array.isArray(p.squads)) p.squads = [];
    const s = p.squads.find(q => q.name === d.name);
    if (!s) return { ok: false, err: 'Отряд не найден', squads: p.squads };
    const us = (s.ids || []).map(id => this.units.get(id)).filter(u => u && u.owner === p.uid);
    if (!us.length) return { ok: false, err: 'В отряде нет живых юнитов', squads: p.squads };
    const r2 = (v) => Math.round(v * 100) / 100;
    s.form = us.map(u => [u.id, r2(u.x), r2(u.z), Math.round(u.rot * 1000) / 1000, u.elevated === -1 ? 1 : 0]);
    s.fx = r2(us.reduce((a, u) => a + u.x, 0) / us.length); s.fz = r2(us.reduce((a, u) => a + u.z, 0) / us.length);
    // сохранённая позиция становится и «постом» (куда возвращаться после боя)
    for (const u of us) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; }
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, squads: p.squads, n: us.length };
  }
  // ---- 0.16.1: забыть строй отряда. Сам отряд остаётся; юниты, стоявшие на местах строя, больше туда не бегут
  // («пост» = где стоят сейчас)
  cmdSquadFormDel(p, d) {
    if (!Array.isArray(p.squads)) p.squads = [];
    const s = p.squads.find(q => q.name === d.name);
    if (!s) return { ok: false, err: 'Отряд не найден', squads: p.squads };
    if (!Array.isArray(s.form) || !s.form.length) return { ok: false, err: 'У отряда нет сохранённого строя', squads: p.squads };
    let n = 0;
    for (const f of s.form) {
      const u = this.units.get(f[0]);
      if (!u || u.owner !== p.uid) continue;
      if (u.post && Math.abs(u.post[0] - f[1]) < 0.6 && Math.abs(u.post[1] - f[2]) < 0.6) {
        u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; n++;
      }
    }
    delete s.form; delete s.fx; delete s.fz;
    p.dirtyMe = true; p.dirtySave = true;
    return { ok: true, squads: p.squads, n };
  }
  cmdSquadFormGo(p, d) {
    if (!Array.isArray(p.squads)) p.squads = [];
    const s = p.squads.find(q => q.name === d.name);
    if (!s) return { ok: false, err: 'Отряд не найден' };
    if (!Array.isArray(s.form) || !s.form.length) return { ok: false, err: 'Сначала сохраните строй отряда (кнопка «Запомнить строй»)' };
    let ox = 0, oz = 0;
    const here = d.here && Number.isFinite(Number(d.x)) && Number.isFinite(Number(d.z));
    if (here) { ox = Number(d.x) - s.fx; oz = Number(d.z) - s.fz; }
    let n = 0;
    for (const f of s.form) {
      const [id, x, z, rot, dk] = f;
      const u = this.units.get(id);
      if (!u || u.owner !== p.uid || u.inC || u.climb || u.task.type === 'crew') continue;
      this.prepare(u);
      const tx = Math.max(31, Math.min(WORLD_SIZE - 31, x + ox)), tz = Math.max(31, Math.min(WORLD_SIZE - 31, z + oz));
      this.setTask(u, { type: 'move', faceRot: rot }); u.resume = null;
      this.moveTo(u, tx, tz, 0, !here && !!dk && this.deck.walkable(tx, tz));
      n++;
    }
    if (!n) return { ok: false, err: 'В отряде нет свободных юнитов' };
    return { ok: true, n };
  }
  // ---- бинты: каждый бинт мгновенно и полностью лечит одного выбранного раненого юнита (сначала самых раненых)
  cmdBandage(p, d) {
    // общий кулдаун на игрока: бинты применяются не чаще BANDAGE_CD секунд, независимо от цели
    const cdLeft = Math.ceil((p.bandageCd || 0) - this.time);
    if (cdLeft > 0) return { ok: false, err: 'Бинты будут готовы через ' + cdLeft + ' с', cd: cdLeft };
    let have = p.inventory.bandage || 0;
    if (have <= 0) return { ok: false, err: 'Нет бинтов — создайте их на верстаке (Крафт → «Бинт», 1000 ягод)' };
    const us = this.orderable(p, d.units, true).filter(u => u.hp < u.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    if (!us.length) return { ok: false, err: 'Выбранные юниты здоровы' };
    let n = 0;
    for (const u of us) {
      if (have <= 0) break;
      u.hp = u.maxHp; u.burnUntil = 0; u.slowUntil = 0; u.frozenUntil = 0; u.metaDirty = true;
      have--; n++;
      this.fx({ type: 'heal', x: u.x, z: u.z });
    }
    if (have > 0) p.inventory.bandage = have; else delete p.inventory.bandage;
    p.stats.bandages = (p.stats.bandages || 0) + n;
    p.dirtyMe = true; p.dirtySave = true;
    if (n > 0) p.bandageCd = this.time + BANDAGE_CD;
    return { ok: true, n, left: have, cd: n > 0 ? BANDAGE_CD : 0 };
  }
  itemCount(p, id) {
    let n = p.inventory[id] || 0;
    for (const u of this.units.values()) if (u.owner === p.uid && (u.feet === id || u.hand === id || u.armor === id || u.pack === id)) n++;
    return n;
  }
  // ---- золото за достижения (один раз за каждое)
  payAch(p, a) {
    if (!a.gold) return 0;
    if (!p.achGold) p.achGold = {};
    if (p.achGold[a.id]) return 0;
    const b = this.base(p);
    if (!b) return 0;
    p.achGold[a.id] = a.gold;
    const put = this.deposit(p, 'gold', a.gold);
    if (put < a.gold) this.dropLoot(b.x, b.z + BASE_RADIUS + 2, { gold: a.gold - put });
    p.dirtyMe = true; p.dirtySave = true;
    return a.gold;
  }
  // ---- баллиста на колёсах
  cmdBallista(p, d) {
    const c = this.carriages.get(Number(d.id));
    if (!c || c.owner !== p.uid || !isBallista(c.type)) return { ok: false, err: 'Баллиста не найдена' };
    if (d.clear) { c.tgt = null; this.carriageDirty(c); return { ok: true }; }
    const t = d.t === 'c' ? 'c' : 'u', id = Number(d.tid);
    const e = t === 'u' ? this.units.get(id) : this.carriages.get(id);
    if (!e || e.owner === p.uid) return { ok: false, err: 'Цель не найдена' };
    if (e.owner !== WILD && this.atPeace(p.uid, e.owner)) return { ok: false, err: 'С этим игроком заключён мир — атаковать нельзя' };
    if (this.safeFrom(e, p.uid)) return { ok: false, err: this.unitShieldErr(e) || 'Цель под защитой' };
    c.tgt = { t, id }; c.scanAt = 0; this.carriageDirty(c);
    const R = CARRIAGES[c.type].ballista.range;
    return { ok: true, far: dist(c.x, c.z, e.x, e.z) > R, range: R };
  }
  updateBallista(c, def, dt) {
    const B = def.ballista;
    c.reload = Math.max(0, (c.reload || 0) - dt);
    const crew = (c.driver && this.units.has(c.driver) ? 1 : 0) + c.passengers.length;
    if (!crew || c.reload > 0 || this.time < (c.scanAt || 0)) return;
    c.scanAt = this.time + 0.4;
    const p = this.players.get(c.owner); if (!p) return;
    const okU = (o) => o && !o.inC && o.owner !== c.owner && this.units.has(o.id) && !(o.owner !== WILD && this.atPeace(c.owner, o.owner)) && !this.safeFrom(o, c.owner);
    let tgt = null, tt = 'u';
    if (c.tgt) {
      const e = c.tgt.t === 'u' ? this.units.get(c.tgt.id) : this.carriages.get(c.tgt.id);
      const okC = (o) => o && o.owner !== c.owner && !(o.owner !== WILD && this.atPeace(c.owner, o.owner)) && !this.safeFrom(o, c.owner);
      if (!e || (c.tgt.t === 'u' ? !okU(e) : !okC(e))) { c.tgt = null; this.carriageDirty(c); }
      else if (dist(c.x, c.z, e.x, e.z) <= B.range) { tgt = e; tt = c.tgt.t; }
    }
    if (!tgt) {
      const z = this.zoneOf(p);
      const near = this.uhash.query(c.x, c.z, B.range, this.tmp3);
      let bd = 1e9;
      for (let i = 0; i < near.length; i++) {
        const o = near[i];
        if (!okU(o)) continue;
        const d = dist(o.x, o.z, c.x, c.z);
        if (d > B.range || d < 2.5) continue;
        if (!(o.owner === WILD || this.isFoe(p, o.owner) || (z && dist(o.x, o.z, z.x, z.z) < z.R))) continue;
        const sc = d - (o.bk ? 30 : 0);
        if (sc < bd) { bd = sc; tgt = o; tt = 'u'; }
      }
      if (!tgt) for (const o of this.carriages.values()) {
        if (o.owner === c.owner || !(isRam(o.type) || isBallista(o.type)) || this.atPeace(c.owner, o.owner) || this.safeFrom(o, c.owner)) continue;
        const d = dist(o.x, o.z, c.x, c.z); if (d > B.range) continue;
        if (!(this.isFoe(p, o.owner) || (z && dist(o.x, o.z, z.x, z.z) < z.R + 10))) continue;
        if (d < bd) { bd = d; tgt = o; tt = 'c'; }
      }
    }
    if (!tgt) return;
    if (this.canAfford(p, { gunpowder: B.powder })) this.spend(p, { gunpowder: B.powder });
    else if ((p.inventory.gunpowder || 0) >= B.powder) { p.inventory.gunpowder -= B.powder; if (p.inventory.gunpowder <= 0) delete p.inventory.gunpowder; p.dirtySave = true; }
    else { this.notifyOnce(p, 'bpowder', 'Баллисте не хватает пороха: ' + B.powder + ' за выстрел (Крафт → Материалы → Порох)', 'warn', 30); c.reload = 2; return; }
    p.dirtyMe = true;
    c.reload = crew >= 2 ? B.reload2 : B.reload;
    c.aim = Math.atan2(tgt.x - c.x, tgt.z - c.z);
    this.fx({ type: 'bolt', x: c.x, z: c.z, tx: tgt.x, tz: tgt.z, ty: tgt.elevated ? tgt.y : 0, id: c.id, a: Math.round(c.aim * 1000) / 1000 });
    if (tt === 'c') this.damage(tgt, { t: 'c', id: tgt.id, direct: 1 }, B.dmgCarriage, c.owner, null);
    else this.damage(tgt, { t: 'u', id: tgt.id }, tgt.bk ? B.dmgBoss : B.dmgUnit, c.owner, null);
  }

  // ---- боссы
  bossSpot() {
    const M = this.monument;
    const bases = [...this.buildings.values()].filter(b => b.type === 'base' || (BUILDINGS[b.type] && BUILDINGS[b.type].outpost));
    const nav = this.nav;
    const flat = (x, z) => { const c = nav.cellOf(x, z); return c >= 0 && nav.terrain[c] === 0 && !!nav.standIdx(c); };
    for (let i = 0; i < 400; i++) {
      const x = 90 + this.rand() * (WORLD_SIZE - 180), z = 90 + this.rand() * (WORLD_SIZE - 180);
      if (bases.some(b => dist(b.x, b.z, x, z) < BOSS_SPAWN.minBaseDist)) continue;
      if (M && dist(M.x, M.z, x, z) < (MONUMENT.r || 14) + 30) continue;
      if (!flat(x, z) || this.wetAt(x, z) || this.onMountain(x, z, 8)) continue;
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) { const a = k / 8 * Math.PI * 2; if (!flat(x + Math.cos(a) * 6, z + Math.sin(a) * 6)) ok = false; }
      if (!ok || this.collides(x, z, 1.2, null)) continue;
      return [x, z];
    }
    return null;
  }
  spawnBoss(bk, x, z, hp, hx, hz) {
    const B = BOSSES[bk];
    const u = this.makeUnit(WILD, 'boss_' + bk, x, z, B.name);
    u.bk = bk; u.task = { type: 'boss', home: [Number.isFinite(hx) ? hx : x, Number.isFinite(hz) ? hz : z] }; u.cds = { summon: 8, boulder: 4 }; u.minions = [];
    if (hp) u.hp = Math.max(1, Math.min(u.maxHp, hp));
    this.units.set(u.id, u);
    this.emitAll('unit:add', this.unitMeta(u));
    this.worldDirty = true;
    return u;
  }
  updateBosses() {
    if (this.tickN % 10) return;   // раз в секунду
    if (this.finalActive()) return;   // в смертоносный час новые боссы не появляются
    if (this._savedBosses) { for (const b of this._savedBosses) if (BOSSES[b.bk] && isFinite(b.x) && isFinite(b.z)) this.spawnBoss(b.bk, b.x, b.z, b.hp, b.hx, b.hz); this._savedBosses = null; }
    const now = Date.now();
    let alive = 0; for (const u of this.units.values()) if (u.bk) alive++;
    this._bossAlive = alive;
    if (alive && this.tickN % 300 === 0) this.worldDirty = true;
    if (alive >= BOSS_SPAWN.max) return;
    if (!this.bossNext) { this.bossNext = now + (BOSS_SPAWN.firstMin + this.rand() * (BOSS_SPAWN.firstMax - BOSS_SPAWN.firstMin)) * 1000; return; }
    if (now < this.bossNext) return;
    let anyBase = false; for (const p of this.players.values()) if (p.baseId) { anyBase = true; break; }
    if (!anyBase) { this.bossNext = now + 120000; return; }
    const spot = this.bossSpot();
    if (!spot) { this.bossNext = now + 60000; return; }
    const bk = BOSS_ORDER[(this.bossSeq || 0) % BOSS_ORDER.length];
    this.bossSeq = (this.bossSeq || 0) + 1;
    this.bossNext = now + 7 * 86400e3;   // пока босс жив, новый не появляется; время следующего — после победы
    const u = this.spawnBoss(bk, spot[0], spot[1]);
    const B = BOSSES[bk];
    for (const p of this.players.values()) this.notify(p.uid, 'Появился босс «' + B.name + '» (X ' + Math.round(u.x) + ', Z ' + Math.round(u.z) + ')! ' + B.desc + ' Награда — игроку, чей юнит нанесёт последний удар.', 'warn');
    this.emitAll('boss', { ev: 'spawn', id: u.id, bk, name: B.name, x: Math.round(u.x), z: Math.round(u.z) });
  }
  bossKilled(u, killer) {
    const B = BOSSES[u.bk];
    this.worldDirty = true;
    this.bossNext = Date.now() + (BOSS_SPAWN.nextMin + this.rand() * (BOSS_SPAWN.nextMax - BOSS_SPAWN.nextMin)) * 1000;
    for (const id of u.minions || []) { const w = this.units.get(id); if (w) this.removeUnit(w, null); }
    this.fx({ type: 'boom', x: u.x, z: u.z, big: 1 });
    const p = killer ? this.players.get(killer) : null;
    this.emitAll('boss', { ev: 'dead', id: u.id, bk: u.bk, name: B.name, by: p ? p.name : '' });
    for (const q of this.players.values()) if (q !== p) this.notify(q.uid, p ? 'Игрок ' + p.name + ' победил босса «' + B.name + '»!' : 'Босс «' + B.name + '» повержен', 'info');
    if (!p) return;
    const R = B.reward, lines = [], drop = {};
    const b = this.base(p);
    for (const [k, v] of Object.entries(R.res || {})) {
      const put = b ? this.deposit(p, k, v) : 0;
      if (put < v) drop[k] = v - put;
      lines.push({ r: k, n: v });
    }
    if (Object.keys(drop).length) { if (b) this.dropLoot(b.x, b.z + BASE_RADIUS + 3, drop); else this.dropLoot(u.x, u.z, drop); }
    for (const [k, v] of Object.entries(R.binv || {})) { p.binv[k] = (p.binv[k] || 0) + v; lines.push({ b: k, n: v }); }
    for (const [k, v] of Object.entries(R.items || {})) { p.inventory[k] = (p.inventory[k] || 0) + v; lines.push({ i: k, n: v }); }
    p.stats.bosses = (p.stats.bosses || 0) + 1;
    p.dirtyMe = true; p.dirtySave = true;
    const msg = { name: B.name, bk: u.bk, lines, dropped: Object.keys(drop).length > 0 };
    const s = this.sockets.get(p.uid);
    if (s) s.emit('boss:win', msg); else p.pendingWin = msg;
    this.notify(p.uid, 'Победа над боссом «' + B.name + '»!', 'good');
  }
  bossNear(u, R, cx = u.x, cz = u.z) {
    const out = [];
    for (const o of this.uhash.query(cx, cz, R + 3, this.tmp3)) if (o.owner !== WILD && !o.inC && this.units.has(o.id) && dist(o.x, o.z, cx, cz) <= R + this.unitR(o)) out.push(o);
    return out;
  }
  bossAoe(u, cx, cz, R, dmg, fn) {
    const hit = this.bossNear(u, R, cx, cz);
    for (const o of hit) {
      if (!this.units.has(o.id)) continue;
      if (fn && fn(o) === false) continue;
      if (dmg > 0) this.damage(o, { t: 'u', id: o.id }, dmg, WILD, u);
    }
    return hit.length;
  }
  bossShout(u, text) {
    const B = BOSSES[u.bk];
    for (const p of this.players.values()) {
      if (!p.online) continue;
      let near = false;
      for (const o of this.uhash.query(u.x, u.z, 120, this.tmp3)) if (o.owner === p.uid) { near = true; break; }
      if (near) this.notify(p.uid, B.name + ' ' + text, 'warn');
    }
  }
  updateBoss(u, dt) {
    const B = BOSSES[u.bk], t = u.task;
    if (!t.home) t.home = [u.x, u.z];
    if (!u.cds) u.cds = {};
    u.cool = Math.max(0, u.cool - dt);
    for (const k in u.cds) u.cds[k] -= dt;
    const enr = B.enrage && u.hp < u.maxHp * B.enrage.at ? B.enrage.mul : 1;
    if (enr > 1 && !u.enraged) { u.enraged = 1; u.metaDirty = true; this.fx({ type: 'roar', x: u.x, z: u.z, bk: u.bk }); this.bossShout(u, 'приходит в ярость!'); }
    if (B.regen && this.time - (u.hitAt ?? -1e9) > B.regen.calm && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * B.regen.perSec * dt);
    const r = this.unitR(u), rm = 1.2, home = t.home, leash = BOSS_SPAWN.leash;
    if (u.dash) {   // рывок Ящера
      const D = u.dash;
      u.st = ST.MOVE;
      this.stepToward(u, D.tx, D.tz, B.speed * 3.5, dt, rm);
      if (dist(u.x, u.z, D.tx, D.tz) < 2.5 || this.time > D.until) {
        u.dash = null;
        this.fx({ type: 'stomp', x: u.x, z: u.z, r: 5, bk: u.bk });
        this.bossAoe(u, u.x, u.z, 5, B.charge.dmg, o => { o.frozenUntil = Math.max(o.frozenUntil || 0, this.time + 0.6); });
      }
      return;
    }
    let target = t.target ? this.units.get(t.target) : null;
    if (target && (target.inC || target.owner === WILD || dist(target.x, target.z, home[0], home[1]) > leash + 20)) target = null;
    if (!target && this.time > (t.scan || 0)) {
      t.scan = this.time + 0.6;
      let bd = 1e9;
      for (const o of this.bossNear(u, BOSS_SPAWN.aggro)) { if (dist(o.x, o.z, home[0], home[1]) > leash + 20) continue; const d = dist(u.x, u.z, o.x, o.z); if (d < bd) { bd = d; target = o; } }
    }
    t.target = target ? target.id : 0;
    if (!target) {
      if (dist(u.x, u.z, home[0], home[1]) > 6) {
        u.st = ST.MOVE;
        if (!u.goal) this.moveTo(u, home[0], home[1], 3);
        if (this.followPath(u, B.speed * 0.7, dt, rm)) u.goal = null;
      } else { u.st = ST.IDLE; u.goal = null; u.path = null; }
      return;
    }
    const d = dist(u.x, u.z, target.x, target.z) - r - this.unitR(target);
    if (this.bossAbility(u, B, target, d, enr)) return;
    if (d < B.reach) {
      u.st = ST.MELEE; u.goal = null; u.path = null; u.rot = Math.atan2(target.x - u.x, target.z - u.z);
      if (u.cool <= 0) {
        u.cool = B.punchCd / enr;
        this.fx({ type: 'bosshit', x: target.x, z: target.z, bk: u.bk });
        const hp0 = Math.max(0, target.hp);
        this.damage(target, { t: 'u', id: target.id }, B.punch, WILD, u);
        if (B.drain) u.hp = Math.min(u.maxHp, u.hp + Math.max(0, hp0 - Math.max(0, target.hp)) * B.drain * 10);
      }
    } else {
      u.st = ST.MOVE;
      if (!u.goal || dist(u.goal.x, u.goal.z, target.x, target.z) > 3) this.moveTo(u, target.x, target.z, r + this.unitR(target) + B.reach * 0.6);
      this.followPath(u, B.speed * (enr > 1 ? 1.15 : 1), dt, rm);
      if (dist(u.x, u.z, home[0], home[1]) > leash) { t.target = 0; u.goal = null; }
    }
  }
  // способности босса; true — способность заняла этот тик
  bossAbility(u, B, tgt, d, enr) {
    const cd = (k, v) => { if ((u.cds[k] || 0) > 0) return false; u.cds[k] = v / enr; return true; };
    const ang = (o) => Math.atan2(o.x - u.x, o.z - u.z);
    if (B.stomp && d < B.stomp.r * 0.8 && cd('stomp', B.stomp.cd)) {
      this.fx({ type: 'stomp', x: u.x, z: u.z, r: B.stomp.r, bk: u.bk });
      this.bossAoe(u, u.x, u.z, B.stomp.r, B.stomp.dmg, o => { o.frozenUntil = Math.max(o.frozenUntil || 0, this.time + 0.8); });
      u.st = ST.DIG; u.cool = Math.max(u.cool, 0.9); u.goal = null; u.path = null;
      return true;
    }
    if (B.roots && this.bossNear(u, B.roots.r).length >= 2 && cd('roots', B.roots.cd)) {
      this.fx({ type: 'roots', x: u.x, z: u.z, r: B.roots.r });
      this.bossAoe(u, u.x, u.z, B.roots.r, B.roots.dmg, o => { o.slowUntil = this.time + B.roots.dur; o.slowMul = B.roots.slow; });
    }
    if (B.summon && cd('summon', B.summon.cd)) {
      u.minions = (u.minions || []).filter(id => this.units.has(id));
      const k = Math.min(B.summon.n, 8 - u.minions.length);
      let made = 0;
      for (let i = 0; i < k; i++) {
        const a = this.rand() * Math.PI * 2;
        const np = this.nav.nearestPassable(u.x + Math.cos(a) * 5, u.z + Math.sin(a) * 5, 6); if (!np) continue;
        const w = this.makeUnit(WILD, 'wolf', np[0], np[1], u.bk === 'shadow' ? 'Теневой волк' : 'Лесной волк');
        w.task = { type: 'wild', home: [u.task.home[0], u.task.home[1]], target: tgt.id }; w.minion = 1;
        this.units.set(w.id, w); this.emitAll('unit:add', this.unitMeta(w)); u.minions.push(w.id); made++;
      }
      if (made) this.fx({ type: 'summon', x: u.x, z: u.z, bk: u.bk });
    }
    if (B.breath && d < B.breath.range && cd('breath', B.breath.cd)) {
      const a0 = ang(tgt); u.rot = a0;
      this.fx({ type: 'breath', x: u.x, z: u.z, a: Math.round(a0 * 1000) / 1000, r: B.breath.range });
      this.bossAoe(u, u.x, u.z, B.breath.range, B.breath.dmg, o => {
        let da = ang(o) - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        if (Math.abs(da) > B.breath.cone) return false;
        o.frozenUntil = this.time + B.breath.freeze;
      });
      u.st = ST.SHOOT; u.goal = null; u.path = null; u.cool = Math.max(u.cool, 1);
      return true;
    }
    if (B.boulder && (u.cds.boulder || 0) <= 0) {
      let far = null, fd = 10;
      for (const o of this.bossNear(u, B.boulder.range)) { const dd = dist(o.x, o.z, u.x, u.z); if (dd > fd) { fd = dd; far = o; } }
      if (far) {
        u.cds.boulder = B.boulder.cd / enr; u.rot = ang(far);
        this.fx({ type: 'boulder', x: u.x, z: u.z, tx: far.x, tz: far.z });
        this.bossAoe(u, far.x, far.z, B.boulder.r, B.boulder.dmg);
        u.st = ST.SHOOT; u.cool = Math.max(u.cool, 0.8);
        return true;
      }
      u.cds.boulder = 2;
    }
    if (B.ring && this.bossNear(u, B.ring.r).length >= 2 && cd('ring', B.ring.cd)) {
      this.fx({ type: 'firering', x: u.x, z: u.z, r: B.ring.r });
      this.bossAoe(u, u.x, u.z, B.ring.r, 0, o => { o.burnUntil = this.time + B.ring.dur; o.burnDps = B.ring.dps; (this.burning || (this.burning = new Set())).add(o.id); });
    }
    if (B.charge && (u.cds.charge || 0) <= 0) {
      const dd = dist(u.x, u.z, tgt.x, tgt.z);
      if (dd >= B.charge.min && dd <= B.charge.max) {
        u.cds.charge = B.charge.cd / enr;
        u.dash = { tx: tgt.x, tz: tgt.z, until: this.time + 2.2 }; u.goal = null; u.path = null; u.rot = ang(tgt);
        this.fx({ type: 'roar', x: u.x, z: u.z, bk: u.bk });
        return true;
      }
    }
    if (B.blink && (u.cds.blink || 0) <= 0) {
      let far = null, fd = B.blink.min;
      for (const o of this.bossNear(u, BOSS_SPAWN.aggro + 12)) { if (dist(o.x, o.z, u.task.home[0], u.task.home[1]) > BOSS_SPAWN.leash) continue; const dd = dist(o.x, o.z, u.x, u.z); if (dd > fd) { fd = dd; far = o; } }
      if (far) {
        const np = this.nav.nearestPassable(far.x + (this.rand() - 0.5) * 5, far.z + (this.rand() - 0.5) * 5, 8);
        if (np) {
          u.cds.blink = B.blink.cd / enr;
          this.fx({ type: 'blink', x: u.x, z: u.z });
          u.x = np[0]; u.z = np[1]; u.goal = null; u.path = null; u.task.target = far.id; u.metaDirty = true;
          this.fx({ type: 'blink', x: u.x, z: u.z });
          return true;
        }
      }
      u.cds.blink = 2;
    }
    return false;
  }
  // горение (огненное кольцо): урон раз в 0,5 с
  updateStatuses() {
    this.updateShots();
    if (this.tickN % 5) return;
    if (this.burning && this.burning.size) for (const id of [...this.burning]) {
      const u = this.units.get(id);
      if (!u || !(u.burnUntil > this.time)) { this.burning.delete(id); if (u) u.metaDirty = true; continue; }
      this.damage(u, { t: 'u', id: u.id }, (u.burnDps || 10) * 0.5, u.burnBy || WILD, null);
    }
    // 0.16: горящие постройки (горючие камни катапульты)
    if (this.burningB && this.burningB.size) for (const id of [...this.burningB]) {
      const b = this.buildings.get(id);
      if (!b) { this.burningB.delete(id); continue; }
      if (!(b.burnUntil > this.time)) { this.burningB.delete(id); b.burnUntil = 0; this.updateBuilding(b); continue; }
      this.damage(b, { t: 'b', id: b.id }, (b.burnDps || 5) * 0.5, b.burnBy || null, null);
    }
  }
  // ---- 0.16: катапульта
  catapultAmmo(p, b) {
    const want = b.ammo || 'auto';
    const has = (k) => { const r = CATAPULT[k].res; return this.canAfford(p, { [r]: 1 }); };
    if (want === 'fire') return has('fire') ? 'fire' : null;
    if (want === 'stone') return has('stone') ? 'stone' : null;
    return has('fire') ? 'fire' : has('stone') ? 'stone' : null;
  }
  updateCatapult(b, def, dt) {
    b.reload = Math.max(0, b.reload - dt);
    if (b.reload > 0) return;
    const p = this.players.get(b.owner);
    if (!p) return;
    const crew = b.crew ? this.units.get(b.crew) : null;
    const crewed = !!(crew && crew.task.type === 'crew' && crew.st === ST.CREW);
    if (!crewed) { if (b.idleCannon !== true) { b.idleCannon = true; this.updateBuilding(b); } return; }
    if (b.idleCannon) { b.idleCannon = false; this.updateBuilding(b); }
    if (this.time < (b.scanAt || 0)) return;
    b.scanAt = this.time + 0.6;
    const z = this.zoneOf(p), R = def.range, Rmin = CATAPULT.minRange;
    let tgt = null, bd = 1e9, isB = false;
    const near = this.uhash.query(b.x, b.z, R, this.tmp3);
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o.owner === b.owner || o.inC || this.atPeace(b.owner, o.owner) || this.safeFrom(o, b.owner)) continue;
      const d = dist(o.x, o.z, b.x, b.z);
      if (d >= R || d < Rmin) continue;
      if (!(this.isFoe(p, o.owner) || (z && dist(o.x, o.z, z.x, z.z) < z.R))) continue;
      if (d < bd) { bd = d; tgt = o; }
    }
    if (!tgt) for (const c of this.carriages.values()) {
      if (c.owner === b.owner || !(isRam(c.type) || isBallista(c.type)) || this.atPeace(b.owner, c.owner) || this.safeFrom(c, b.owner)) continue;
      const d = dist(c.x, c.z, b.x, b.z);
      if (d >= R || d < Rmin) continue;
      if (!(this.isFoe(p, c.owner) || (z && d < z.R + 10))) continue;
      if (d < bd) { bd = d; tgt = c; }
    }
    if (!tgt) {
      const obs = this.obs.query(b.x, b.z, R, this.tmp3);
      for (const o of obs) { if (!o.type || o.owner === b.owner || o.type === 'path' || o.type === 'bridge' || o.type === 'mine_flag' || !this.isFoe(p, o.owner) || this.shieldLeft(o) > 0) continue; const d = dist(o.x, o.z, b.x, b.z); if (d < R && d >= Rmin && d < bd) { bd = d; tgt = o; isB = true; } }
    }
    if (!tgt) return;
    const kind = this.catapultAmmo(p, b);
    if (!kind) { this.notifyOnce(p, 'catammo', 'Катапульте нечем стрелять — создайте горючие камни или каменные снаряды на верстаке (Крафт → Материалы)', 'warn', 30); b.reload = 2; return; }
    this.spend(p, { [CATAPULT[kind].res]: 1 });
    p.dirtyMe = true;
    b.reload = def.reload;
    b.aim = Math.atan2(tgt.x - b.x, tgt.z - b.z);
    const tx = tgt.x, tz = tgt.z;
    const fl = CATAPULT.flight * (0.7 + 0.3 * bd / R);
    this.fx({ type: 'catapult', x: b.x, z: b.z, y: b.ey, tx, tz, id: b.id, a: Math.round(b.aim * 1000) / 1000, fire: kind === 'fire' ? 1 : 0, fl: Math.round(fl * 100) / 100 });
    this.updateBuilding(b);
    (this.shots || (this.shots = [])).push({ at: this.time + fl, owner: b.owner, kind, tx, tz, bid: isB ? tgt.id : 0 });
  }
  updateShots() {
    if (!this.shots || !this.shots.length) return;
    const now = this.time;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.at > now) continue;
      this.shots.splice(i, 1);
      this.catapultImpact(s);
    }
  }
  catapultImpact(s) {
    const A = CATAPULT[s.kind], fire = s.kind === 'fire';
    this.fx({ type: 'catHit', x: s.tx, z: s.tz, fire: fire ? 1 : 0 });
    const hit = this.uhash.query(s.tx, s.tz, A.aoe + 1, this.tmp3).slice();
    for (const o of hit) {
      if (o.owner === s.owner || o.inC || dist(o.x, o.z, s.tx, s.tz) >= A.aoe) continue;
      if (this.atPeace(s.owner, o.owner) || this.safeFrom(o, s.owner)) continue;
      this.damage(o, { t: 'u', id: o.id }, A.dmgUnit, s.owner, null);
      if (fire && this.units.has(o.id)) this.ignite(o, A.burn, A.burnUnit / A.burn, s.owner);
    }
    for (const c of [...this.carriages.values()]) {
      if (c.owner === s.owner || !(isRam(c.type) || isBallista(c.type)) || dist(c.x, c.z, s.tx, s.tz) > A.aoe + (isRam(c.type) ? RAM.len / 2 : 2)) continue;
      this.damage(c, { t: 'c', id: c.id }, A.dmgUnit, s.owner, null);
    }
    const p = this.players.get(s.owner);
    // постройки: в прямую цель — полный урон, соседние в радиусе — тоже (камень большой)
    const obs = this.obs.query(s.tx, s.tz, A.aoe + 6, this.tmp3).slice();
    for (const o of obs) {
      if (!o.type || o.owner === s.owner || o.type === 'path' || o.type === 'bridge' || o.type === 'mine_flag' || !this.buildings.has(o.id)) continue;
      if (o.id !== s.bid && (!p || !this.isFoe(p, o.owner) || this.distToB(o, s.tx, s.tz) > A.aoe * 0.6)) continue;
      if (this.shieldLeft(o) > 0) continue;
      this.damage(o, { t: 'b', id: o.id }, A.dmgBuilding, s.owner, null);
      if (fire && this.buildings.has(o.id)) this.igniteB(o, A.burn, A.burnBuilding / A.burn, s.owner);
    }
  }
  ignite(u, dur, dps, by) {
    const was = u.burnUntil > this.time;
    u.burnUntil = this.time + dur; u.burnDps = dps; u.burnBy = by;
    (this.burning || (this.burning = new Set())).add(u.id);
    if (!was) u.metaDirty = true;
  }
  igniteB(b, dur, dps, by) {
    const was = b.burnUntil > this.time;
    b.burnUntil = this.time + dur; b.burnDps = dps; b.burnBy = by;
    (this.burningB || (this.burningB = new Set())).add(b.id);
    this.updateBuilding(b);
    if (!was) this.fx({ type: 'ignite', x: b.x, z: b.z });
  }
  cmdCatapult(p, d) {
    const b = this.buildings.get(Number(d.id));
    if (!b || b.owner !== p.uid || b.type !== 'catapult') return { ok: false, err: 'Катапульта не найдена' };
    b.ammo = ['auto', 'fire', 'stone'].includes(d.ammo) ? d.ammo : 'auto';
    this.updateBuilding(b);
    return { ok: true };
  }

  // ---- финальный час вайпа
  wipeEndMs() { return Number(process.env.WIPE_END) || WIPE_END; }
  // 0.16: защита базы/аванпостов/юнитов тратится только пока владелец онлайн — офлайн срок окончания сдвигается вперёд
  updateShields() {
    const now = Date.now();
    const last = this._shT || now; this._shT = now;
    const el = now - last;
    if (el <= 0 || el > 60000) return;
    for (const b of this.buildings.values()) {
      if (!b.shieldUntil || b.shieldUntil <= now) continue;
      const p = this.players.get(b.owner);
      if (!p || !p.online) b.shieldUntil += el;
    }
  }
  // при входе/выходе игрока — разослать новое состояние его щитов (пауза/отсчёт)
  shieldsChanged(p) {
    const now = Date.now();
    for (const b of this.buildings.values()) if (b.owner === p.uid && b.shieldUntil > now) this.updateBuilding(b);
  }
  finalActive() { return !!(this.final && this.final.phase === 'active'); }
  finalPublic() {
    const f = this.final, start = this.wipeEndMs(), warnMs = (FINAL.warnSec || 60) * 1000, now = Date.now();
    return {
      start, end: start + FINAL.len * 1000, warnAt: start - warnMs, warnSec: FINAL.warnSec || 60,
      warn: !!(f && f.phase === 'none' && now >= start - warnMs && now < start),
      phase: f ? f.phase : 'none', winner: f && f.winner ? f.winner : null, places: f && f.places ? f.places : [], w: FINAL.wipeN
    };
  }
  alivePlayers() { return [...this.players.values()].filter(p => p.baseId && this.buildings.has(p.baseId)); }
  updateFinal() {
    if (this.tickN % 10) return;
    const now = Date.now(), start = this.wipeEndMs(), end = start + FINAL.len * 1000, warnMs = (FINAL.warnSec || 60) * 1000;
    if (!this.final) this.final = { phase: 'none', dead: {}, devs: {} };
    const F = this.final;
    if (!F.dead) F.dead = {}; if (!F.devs) F.devs = {};
    if (F.phase === 'none' && !F.warned && now >= start - warnMs && now < start) {
      F.warned = true; this.worldDirty = true;
      this.emitAll('final', this.finalPublic());
    }
    if (F.phase === 'none' && now >= start) {
      if (now >= end + 6 * 3600e3) { F.phase = 'skipped'; return; }   // сервер был выключен и финальный час давно прошёл
      F.phase = 'active'; F.at = now; F.startAlive = this.alivePlayers().length; this.worldDirty = true;
      for (const p of this.players.values()) { p.finalKills = 0; p.finalBases = 0; }
      // снимаем все защиты баз и аванпостов
      for (const b of this.buildings.values()) if (b.shieldUntil) { b.shieldUntil = 0; this.updateBuilding(b); }
      // расторгаем все мирные договоры и союзные группы
      if (this.peace) this.peace.clear();
      if (this.peaceInv) this.peaceInv.clear();
      if (this.allyGroups) this.allyGroups.clear();
      if (this.allyInvites) this.allyInvites.clear();
      this.pushAllyUpdate(...this.players.keys());
      for (const p of this.players.values()) {
        p.dirtyMe = true;
        this.notify(p.uid, 'СМЕРТОНОСНЫЙ ЧАС! Все защиты сняты, мир и союзы расторгнуты, монумент даёт ×3 к добыче, боссы не приходят. Уничтожь всех и захвати цивилизации!', 'warn');
      }
      this.emitAll('monument', this.monPublic());
      this.emitAll('final', this.finalPublic());
      this.broadcastPlayers();
      return;
    }
    if (F.phase !== 'active') return;
    const alive = this.alivePlayers();
    if ((F.startAlive >= 2 && alive.length <= 1) || now >= end) this.finishFinal(alive);
  }
  finishFinal(alive) {
    const F = this.final; F.phase = 'done'; F.doneAt = Date.now(); this.worldDirty = true;
    let win = null;
    if (alive.length === 1) win = alive[0];
    else if (alive.length > 1) {
      alive.sort((a, b) => (b.finalBases || 0) - (a.finalBases || 0) || (b.finalKills || 0) - (a.finalKills || 0) || this.level(b) - this.level(a) || (this.base(b).hp - this.base(a).hp));
      win = alive[0];
    }
    // 0.16: места 1–3 — сначала выжившие (по тем же правилам), затем павшие в финальном часу: кто продержался дольше — выше
    const ranking = [];
    if (alive.length > 1) ranking.push(...alive); else if (win) ranking.push(win);
    const order = Array.isArray(F.order) ? F.order.slice().reverse() : [];
    for (const uid of order) { const q = this.players.get(uid); if (q && !ranking.includes(q)) ranking.push(q); }
    F.places = [];
    for (let i = 0; i < Math.min(FINAL_PLACES, ranking.length); i++) {
      const q = ranking[i];
      F.places.push({ uid: q.uid, name: q.name, place: i + 1 });
      this.giveWin(q, { w: FINAL.wipeN, place: i + 1, at: Date.now() });
    }
    if (win) F.winner = { uid: win.uid, name: win.name };
    this.emitAll('final', this.finalPublic());
    const plTxt = F.places.length ? ' Места: ' + F.places.map(x => x.place + ' — ' + x.name).join(', ') + '.' : '';
    for (const p of this.players.values()) this.notify(p.uid, win ? 'Финальная битва окончена! Победитель ' + FINAL.wipeN + ' Вайпа — ' + win.name + (alive.length > 1 ? ' (выжили несколько игроков: больше всех разрушенных баз и побед за финальный час)' : '') + '.' + plTxt + ' Трофеи переходят в следующий вайп.' : 'Финальная битва окончена: выживших нет.' + plTxt, F.places.some(x => x.uid === p.uid) ? 'good' : 'info');
  }
  finalDeath(owner, att) {
    const F = this.final, until = Date.now() + FINAL.deathBan * 1000;
    F.dead[owner.uid] = until; this.worldDirty = true;
    if (!Array.isArray(F.order)) F.order = [];
    if (!F.order.includes(owner.uid)) F.order.push(owner.uid);   // порядок выбывания — для 2 и 3 места
    for (const k of owner.devKeys || []) F.devs[k] = until;
    if (att && att !== owner) att.finalBases = (att.finalBases || 0) + 1;
    this.notify(owner.uid, 'Вы погибли в финальной битве: новую базу можно поставить только через 1 час (в том числе с другого аккаунта).', 'bad');
  }
  finalBanLeft(p) {
    const F = this.final; if (!F || !F.dead) return 0;
    let until = F.dead[p.uid] || 0;
    for (const k of p.devKeys || []) until = Math.max(until, F.devs[k] || 0);
    return Math.max(0, until - Date.now());
  }
  // трофей «Победитель N Вайпа»: хранится отдельно от мира (переживает вайп), в инвентаре, не ставится
  giveWin(p, w) {
    if (!p.wins) p.wins = [];
    p.wins.push(w);
    p.dirtyMe = true; p.dirtySave = true;
    this.saveHall(p);
    this.broadcastPlayers();
    const s = this.sockets.get(p.uid);
    if (s) s.emit('wipe:win', { w: w.w, place: w.place || 1 });
  }
  passWins(from, to) {
    const L = from.wins.splice(0);
    if (!to.wins) to.wins = [];
    for (const w of L) to.wins.push(Object.assign({}, w, { from: from.name, at2: Date.now() }));
    from.dirtyMe = from.dirtySave = to.dirtyMe = to.dirtySave = true;
    this.saveHall(from); this.saveHall(to);
    this.notify(to.uid, 'Вы забрали ' + (L.length > 1 ? 'трофеи вайпа (' + L.length + ')' : 'трофей вайпа') + ' у игрока ' + from.name + '!', 'good');
    this.notify(from.uid, (L.length > 1 ? 'Ваши трофеи вайпа перешли' : 'Ваш трофей вайпа перешёл') + ' к игроку ' + to.name, 'bad');
    this.broadcastPlayers();
  }
  applyHall(p) {
    const h = this.hall && this.hall[p.uid];
    if (h && Array.isArray(h.wins)) p.wins = h.wins.slice();
  }
  saveHall(p) {
    if (!this.hall) this.hall = {};
    this.hall[p.uid] = { name: p.name, wins: (p.wins || []).slice() };
    if (this.store && this.store.setMeta) this.store.setMeta('hall', this.hall).catch(e => console.error('[hall]', e.message));
  }

  // ---- волки
  updateWolf(u, dt) {
    const t = u.task;
    if (!t.home) t.home = [u.x, u.z];
    u.cool = Math.max(0, u.cool - dt);
    let target = t.target ? this.units.get(t.target) : null;
    if (target && (target.inC || target.elevated || dist(target.x, target.z, t.home[0], t.home[1]) > WOLF.leash)) target = null;
    if (!target && this.time > (t.scan || 0)) {
      t.scan = this.time + 0.7;
      this.uhash.query(u.x, u.z, WOLF.aggro * (this.night ? DAY.wolfAggro : 1), this.tmp);
      let bd = 1e9;
      for (const o of this.tmp) { if (o.cls === 'wolf' || o.owner === WILD || o.inC || o.elevated) continue; const d = dist(u.x, u.z, o.x, o.z); if (d < bd) { bd = d; target = o; } }
    }
    t.target = target ? target.id : 0;
    const r = this.unitR(u);
    if (target) {
      const d = dist(u.x, u.z, target.x, target.z) - r - this.unitR(target);
      if (d < 0.9) {
        u.st = ST.MELEE; u.goal = null; u.rot = Math.atan2(target.x - u.x, target.z - u.z);
        if (u.cool <= 0) { u.cool = 1.1; this.fx({ type: 'bite', x: target.x, z: target.z }); this.damage(target, { t: 'u', id: target.id }, WOLF.dmg * (this.night ? DAY.wolfDmg : 1), WILD, u); }
      } else {
        u.st = ST.MOVE;
        if (!u.goal || dist(u.goal.x, u.goal.z, target.x, target.z) > 2) this.moveTo(u, target.x, target.z, r + this.unitR(target) + 0.4);
        this.followPath(u, WOLF.speed, dt, r);
      }
      return;
    }
    if (!u.goal) {
      if (this.rand() < 0.01) {
        const a = this.rand() * Math.PI * 2, rr = 4 + this.rand() * 14;
        this.moveTo(u, t.home[0] + Math.cos(a) * rr, t.home[1] + Math.sin(a) * rr, 0);
      }
      u.st = ST.IDLE;
    } else {
      u.st = ST.MOVE;
      if (this.followPath(u, WOLF.speed * 0.5, dt, r)) { u.goal = null; u.st = ST.IDLE; }
    }
  }
  updateWolves() {
    if (this.time < this.nextWolfAt) return;
    this.nextWolfAt = this.time + (this.night ? 30 : 60);
    let n = 0; for (const u of this.units.values()) if (u.cls === 'wolf' && !u.minion) n++;
    if (n >= WOLF.max + (this.night ? DAY.wolfExtra : 0)) return;
    const W = this.world;
    for (let tries = 0; tries < 30; tries++) {
      const r = W.resources[Math.floor(this.rand() * W.genCount)];
      if (!r || r.k > K.ANCIENT) continue;
      let far = true;
      for (const b of this.buildings.values()) if (b.type === 'base' && dist(b.x, b.z, r.x, r.z) < 150) { far = false; break; }
      if (!far) continue;
      const np = this.nav.nearestPassable(r.x + 3, r.z + 3, 6);
      if (!np) continue;
      const k = 2 + Math.floor(this.rand() * 3);
      for (let i = 0; i < k; i++) {
        const w = this.makeUnit(WILD, 'wolf', np[0] + (this.rand() - 0.5) * 3, np[1] + (this.rand() - 0.5) * 3, 'Волк');
        w.task = { type: 'wild', home: [np[0], np[1]] };
        this.units.set(w.id, w);
        this.emitAll('unit:add', this.unitMeta(w));
      }
      break;
    }
  }

  // ---- транспорт
  updateCarriage(c, dt) {
    const def = CARRIAGES[c.type];
    if (def.ram) return this.updateRam(c, def, dt);
    if (c.driver && !this.units.has(c.driver)) { c.driver = 0; this.carriageDirty(c); }
    c.passengers = c.passengers.filter(id => this.units.has(id));
    const wasMoving = c.moving;
    c.moving = false;
    if (c.goal && c.driver) {
      const ox = c.x, oz = c.z;
      const done = this.followPath(c, UNIT_SPEED * def.speed, dt, Math.min(1.1, def.r * 0.55));
      const moved = dist(ox, oz, c.x, c.z);
      if (moved > 0.01) {
        c.moving = true;
        const p = this.players.get(c.owner);
        if (p) { p.stats.travel += moved; }
      }
      if (done) { c.goal = null; c.path = null; }
    }
    if (wasMoving !== c.moving) this.carriageDirty(c);
    for (const id of [c.driver, ...c.passengers]) { const u = this.units.get(id); if (u) { u.x = c.x; u.z = c.z; u.rot = c.rot; } }
    if (def.ballista) this.updateBallista(c, def, dt);
  }

  // ---- постройки
  updateBuildings(dt) {
    for (const b of [...this.buildings.values()]) {
      const def = BUILDINGS[b.type] || CARRIAGES[b.type];
      if (!b.built && b.builders) {
        for (const id of [...b.builders]) { const u = this.units.get(id); if (!u || u.task.type !== 'build' || u.task.bid !== b.id) b.builders.delete(id); }
        const n = b.builders.size;
        if (n > 0) {
          const old = b.progress;
          b.progress = Math.min(1, b.progress + dt * n / def.time);
          b.hp = Math.min(b.maxHp, b.hp + (b.progress - old) * b.maxHp * 0.9);
          if (Math.floor(old * 50) !== Math.floor(b.progress * 50)) this.updateBuilding(b);
          if (b.progress >= 1) this.completeBuilding(b);
        }
      }
      if (b.upg) {
        if (!b.builders) b.builders = new Set();
        for (const id of [...b.builders]) { const u = this.units.get(id); if (!u || u.task.type !== 'build' || u.task.bid !== b.id) b.builders.delete(id); }
        const n = b.builders.size;
        if (n > 0) {
          const old = b.upg.p;
          // каждый следующий строитель ускоряет стройку (как при обычном строительстве)
          b.upg.p = Math.min(1, b.upg.p + dt * n / baseUpgradeTime(b.upg.to));
          if (Math.floor(old * 100) !== Math.floor(b.upg.p * 100)) this.updateBuilding(b);
          if (b.upg.p >= 1) this.finishUpgrade(b);
        }
        if (b._upgN !== n) { b._upgN = n; this.updateBuilding(b); }
      }
      if (b.demolish) {
        b.demolish.p += dt;
        if (Math.floor((b.demolish.p - dt) * 4) !== Math.floor(b.demolish.p * 4)) this.updateBuilding(b);
        if (b.demolish.p >= b.demolish.dur) {
          const p = this.players.get(b.owner);
          if (b.store && p) {
            // содержимое сносимого склада переносится на остальные склады, не поместившееся выпадает рядом
            const st = b.store; b.store = null;
            const left = {};
            for (const k of RES) { const n = st[k] || 0; if (n > 0) { const put = this.deposit(p, k, n); if (n - put > 0) left[k] = n - put; } }
            if (Object.keys(left).length) { this.dropLoot(b.x, b.z, left); this.notify(p.uid, 'Не всё поместилось на другие склады — часть ресурсов лежит на месте снесённого склада', 'warn'); }
          }
          if (p && def && def.cost) { const refund = {}, lost = {}; for (const k in def.cost) refund[k] = Math.floor(def.cost[k] * (b.built ? 0.5 : 0.8)); for (const k in refund) { const put = this.deposit(p, k, refund[k]); if (put < refund[k]) lost[k] = refund[k] - put; } if (Object.keys(lost).length) this.dropLoot(b.x, b.z, lost); }
          this.fx({ type: 'dust', x: b.x, z: b.z });
          this.removeBuilding(b, 'demolished');
          continue;
        }
      }
      if (!b.built) continue;
      if (def && def.foodEvery) {
        const p = this.players.get(b.owner);
        b.foodAcc = (b.foodAcc || 0) + dt;
        if (b.foodAcc >= def.foodEvery) { b.foodAcc = 0; if (p && this.base(p)) this.deposit(p, 'food', def.food || 1); }
      } else if (b.type === 'spikes') {
        this.uhash.query(b.x, b.z, def.r + 1.5, this.tmp);
        for (const o of this.tmp) {
          if (o.owner === b.owner || o.inC || o.elevated || this.atPeace(b.owner, o.owner) || this.safeFrom(o, b.owner)) continue;
          if (this.distToB(b, o.x, o.z) < this.unitR(o) * 0.9) this.damage(o, { t: 'u', id: o.id }, def.dps * dt, b.owner, null);
        }
      } else if (def && def.trap) this.updateTrap(b, def.trap);
      else if (b.type === 'cannon') this.updateCannon(b, def, dt);
      else if (b.type === 'catapult') this.updateCatapult(b, def, dt);
      else if (def && def.furnace) this.updateFurnace(b, def, dt);
      else if (b.type === 'base' && b.hp < b.maxHp && this.time - b.attackedAt > 30) { b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.002 * dt); if (Math.random() < 0.05) this.updateBuilding(b); }
    }
  }
  completeBuilding(b) {
    b.progress = 1; b.hp = b.maxHp;
    const p = this.players.get(b.owner);
    if (BUILDINGS[b.type] && BUILDINGS[b.type].outpost) { b.shieldUntil = Date.now() + SHIELD.outpost * 1000; if (p) this.notify(p.uid, 'Аванпост достроен — ' + (SHIELD.outpost >= 3600 ? Math.round(SHIELD.outpost / 3600) + ' ч' : Math.round(SHIELD.outpost / 60) + ' мин') + ' он под защитой от атак', 'good'); }
    // строители сразу переходят к следующей недостроенной постройке (своей очереди или ближайшей)
    const crew = [...(b.builders || [])];
    b.builders = null;
    for (const id of crew) { const u = this.units.get(id); if (u && u.task.type === 'build' && u.task.bid === b.id) this.continueBuild(u, b); }
    if (b.carriage) {
      const c = this.makeCarriage(b.owner, b.type, b.x, b.z, b.rot);
      this.removeBuilding(b, 'complete');
      this.carriages.set(c.id, c);
      this.emitAll('carriage:add', this.carriagePublic(c));
      if (p) this.notify(p.uid, CARRIAGES[c.type].name + ' готова! Отправьте к ней юнита-возницу.', 'good');
      return;
    }
    if (isDigMine(b.type)) {
      const d = b.dig;
      const def = BUILDINGS[b.type] || BUILDINGS.mine_dig;
      const tier = d.tier || (def.dig && def.dig.tier) || 1;
      const ore = d.ore || rollDigOre(this.rand(), tier);
      const W = this.world;
      const m = W.addCustomMine(d.x, d.z, d.dx, d.dz, d.h0, ore);
      m.dug = true;
      const amt = digMineAmount(ore, b.type);
      const r = { id: W.resources.length, k: K.MINE, x: b.x, z: b.z, s: 1, rot: 0, amt, max: amt, r: NODE[K.MINE].r, ore, mine: W.mines.length - 1, dug: true, owner: b.owner, mineTier: tier };
      m.rid = r.id;
      W.resources.push(r);
      this.removeBuilding(b, 'complete');
      this.registerResource(r);
      this.nav.addMine(m, 1);
      this.addMineFlag(b.owner, m);
      for (const u of this.units.values()) {
        if (u.inC || u.elevated) continue;
        if (mineBlocks(m, u.x, u.z, 0.3)) this.ejectFromMine(u, m);
      }
      this.worldDirty = true;
      this.emitAll('res:add', this.resPublic(r));
      if (p) this.notify(p.uid, 'Шахта выкопана! Найдено: ' + MINE_ORE_NAME[ore] + (ore !== 'stone' ? ' (плавится в печи)' : ''), 'good');
      return;
    }
    b.built = true;
    this.refreshBuildingNav(b);
    this.deckApply(b, 1);
    this.updateBuilding(b);
    if (p) { p.dirtyMe = true; p.dirtySave = true; }
  }
  // Пушка: стреляет сама (с расчётом — вдвое чаще), 1 порох за выстрел, дальность def.range.
  // Цели: волки, враги (кто нападал в последние 10 мин) и любые чужие юниты в зоне базы; постройки — только врагов.
  // капкан: держит наступившего врага (или вражеский таран) hold секунд, потом взводится rearm секунд
  updateTrap(b, T) {
    if (b.holdId || b.holdC) {
      const u = b.holdId ? this.units.get(b.holdId) : null, c = b.holdC ? this.carriages.get(b.holdC) : null;
      if (this.time >= b.holdUntil || (b.holdId && (!u || u.inC)) || (b.holdC && !c)) {
        if (u && u.heldBy === b.id) { u.heldBy = 0; u.metaDirty = true; }
        b.holdId = 0; b.holdC = 0; b.armAt = this.time + T.rearm; this.updateBuilding(b);
      }
      return;
    }
    if (b.armAt) { if (this.time < b.armAt) return; b.armAt = 0; this.updateBuilding(b); }
    const near = this.uhash.query(b.x, b.z, T.r + 1.5, this.tmp);
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o.owner === b.owner || o.cls === 'wolf' || o.bk || o.inC || o.elevated || o.climb || o.heldBy || this.atPeace(b.owner, o.owner) || this.safeFrom(o, b.owner)) continue;
      if (dist(o.x, o.z, b.x, b.z) > T.r + this.unitR(o) * 0.5) continue;
      o.heldBy = b.id; o.heldUntil = this.time + T.hold; o.x = b.x; o.z = b.z; o.metaDirty = true;
      b.holdId = o.id; b.holdUntil = o.heldUntil;
      this.trapNotify(b, o.owner);
      return;
    }
    for (const c of this.carriages.values()) {
      if (c.owner === b.owner || !isRam(c.type) || !this.ramCrewN(c) || this.atPeace(b.owner, c.owner) || (c.heldUntil && this.time < c.heldUntil)) continue;
      if (Math.abs(c.x - b.x) > 6 || Math.abs(c.z - b.z) > 6) continue;
      const sx = Math.sin(c.rot), sz = Math.cos(c.rot);
      const t = Math.max(-RAM.len / 2, Math.min(RAM.len / 2, (b.x - c.x) * sx + (b.z - c.z) * sz));
      if (dist(b.x, b.z, c.x + sx * t, c.z + sz * t) > T.r + 0.7) continue;
      c.heldUntil = this.time + T.hold; this.carriageDirty(c);
      b.holdC = c.id; b.holdUntil = c.heldUntil;
      this.trapNotify(b, c.owner);
      return;
    }
  }
  trapNotify(b, victim) {
    this.updateBuilding(b);
    this.fx({ type: 'trap', x: b.x, z: b.z });
    const vp = this.players.get(victim), op = this.players.get(b.owner);
    if (vp) this.notifyOnce(vp, 'trapped', 'Ваш юнит попал в капкан — 15 секунд не может сойти с места', 'bad', 10);
    if (op) this.notifyOnce(op, 'trapHit', 'Враг попался в ваш капкан', 'good', 10);
  }
  updateCannon(b, def, dt) {
    b.reload = Math.max(0, b.reload - dt);
    if (b.reload > 0) return;
    const p = this.players.get(b.owner);
    if (!p) return;
    const crew = b.crew ? this.units.get(b.crew) : null;
    const crewed = !!(crew && crew.task.type === 'crew' && crew.st === ST.CREW);
    // пушка стреляет только с расчётом (ПКМ по пушке выбранным юнитом)
    if (!crewed) { if (b.idleCannon !== true) { b.idleCannon = true; this.updateBuilding(b); } return; }
    if (b.idleCannon) { b.idleCannon = false; this.updateBuilding(b); }
    if (this.time < (b.scanAt || 0)) return;
    b.scanAt = this.time + 0.5;
    const z = this.zoneOf(p);
    const near = this.uhash.query(b.x, b.z, def.range, this.tmp3);
    let tgt = null, bd = 1e9, isB = false;
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o.owner === b.owner || o.inC || this.atPeace(b.owner, o.owner) || this.safeFrom(o, b.owner)) continue;
      const d = dist(o.x, o.z, b.x, b.z);
      if (d >= def.range || d < 2.5) continue;
      const hostile = this.isFoe(p, o.owner) || (z && dist(o.x, o.z, z.x, z.z) < z.R);
      if (!hostile) continue;
      if (d < bd) { bd = d; tgt = o; }
    }
    if (!tgt) {
      for (const c of this.carriages.values()) {
        if (c.owner === b.owner || !isRam(c.type) || !this.ramCrewN(c) || this.atPeace(b.owner, c.owner) || this.safeFrom(c, b.owner)) continue;
        const d = dist(c.x, c.z, b.x, b.z);
        if (d >= def.range || d < 2.5) continue;
        if (!(this.isFoe(p, c.owner) || (z && d < z.R + 10))) continue;
        if (d < bd) { bd = d; tgt = c; }
      }
    }
    if (!tgt && !this.attackerShielded(b.owner, null)) {
      const obs = this.obs.query(b.x, b.z, def.range, this.tmp3);
      for (const o of obs) { if (!o.type || o.owner === b.owner || o.type === 'path' || o.type === 'bridge' || this.shieldLeft(o) > 0 || !this.isFoe(p, o.owner)) continue; const d = dist(o.x, o.z, b.x, b.z); if (d < def.range && d < bd) { bd = d; tgt = o; isB = true; } }
    }
    if (!tgt) return;
    if (this.canAfford(p, { gunpowder: 1 })) this.spend(p, { gunpowder: 1 });
    else if ((p.inventory.gunpowder || 0) > 0) { p.inventory.gunpowder--; if (p.inventory.gunpowder <= 0) delete p.inventory.gunpowder; p.dirtySave = true; }
    else { this.notifyOnce(p, 'powder', 'Пушке не хватает пороха — создайте порох на верстаке (Крафт → Материалы)', 'warn', 30); b.reload = 2; return; }
    p.dirtyMe = true;
    b.reload = def.reload;
    b.aim = Math.atan2(tgt.x - b.x, tgt.z - b.z);
    const tx = tgt.x, tz = tgt.z;
    this.fx({ type: 'cannon', x: b.x, z: b.z, y: b.ey, tx, tz, id: b.id, a: Math.round(b.aim * 1000) / 1000 });
    const blast = (cx, cz) => {
      const hit = this.uhash.query(cx, cz, CANNON.aoe + 1, this.tmp3).slice();
      for (const o of hit) {
        if (o.owner === b.owner || o.inC) continue;
        if (dist(o.x, o.z, cx, cz) < CANNON.aoe) this.damage(o, { t: 'u', id: o.id }, CANNON.dmgUnit, b.owner, null);
      }
      for (const c of [...this.carriages.values()]) {
        if (c.owner === b.owner || !isRam(c.type) || dist(c.x, c.z, cx, cz) > CANNON.aoe + RAM.len / 2) continue;
        this.damage(c, { t: 'c', id: c.id }, CANNON.dmgUnit, b.owner, null);
      }
    };
    if (isB) { this.damage(tgt, { t: 'b', id: tgt.id }, CANNON.dmgBuilding, b.owner, null); return; }
    blast(tx, tz);
  }

  // ---- игроки: найм, достижения
  updatePlayers(dt) {
    this.carryAcc = (this.carryAcc || 0) + dt;
    const carryCheck = this.carryAcc >= 1;
    if (carryCheck) this.carryAcc = Math.min(0.5, this.carryAcc - 1);
    for (const p of this.players.values()) {
      const b = this.base(p);
      // раз в секунду: изменилось содержимое рюкзаков/повозок — обновить вкладку «Валюты»
      if (carryCheck && p.online) {
        let sig = 0;
        for (const u of this.units.values()) if (u.owner === p.uid) sig = (sig * 31 + u.bagN) % 1e9;
        for (const c of this.carriages.values()) if (c.owner === p.uid) sig = (sig * 37 + c.cargoN) % 1e9;
        if (sig !== p._carrySig) { p._carrySig = sig; p.dirtyMe = true; }
      }
      if (b) {
        p.stats.survived += dt;
        if (p.queue.length) {
          const q = p.queue[0];
          q.t -= dt;
          if (q.t <= 0) {
            p.queue.shift();
            const a = this.rand() * Math.PI * 2;
            const u = this.spawnUnit(p, q.cls, b.x + Math.cos(a) * (BASE_RADIUS + 2.5), b.z + Math.sin(a) * (BASE_RADIUS + 2.5));
            this.notify(p.uid, 'Рождён новый юнит: ' + this.dispName(u), 'good');
          }
          if (Math.floor((q.t + dt) * 2) !== Math.floor(q.t * 2)) p.dirtyMe = true;
        }
      }
      // 0.15: все юниты погибли и призвать не на что — каждые 3 минуты появляется 1 юнит
      if (carryCheck && b) {
        const none = !p.queue.length && this.population(p) === 0 && (this.totals(p).food || 0) < UNIT_CLASS.normal.cost.food;
        if (none) {
          const was = p.respT || 0;
          p.respT = was + 1;
          if (!was) { this.notify(p.uid, 'Все юниты погибли, а еды на призыв нет: через 3 минуты у базы появится новый юнит', 'warn'); p.dirtyMe = true; }
          if (p.respT >= RESPAWN.every) {
            p.respT = 0;
            const a = this.rand() * Math.PI * 2;
            const u = this.spawnUnit(p, 'normal', b.x + Math.cos(a) * (BASE_RADIUS + 2.5), b.z + Math.sin(a) * (BASE_RADIUS + 2.5));
            this.notify(p.uid, 'Возрождение: у базы появился юнит ' + this.dispName(u), 'good');
          }
          if (p.respT % 15 === 0) p.dirtyMe = true;
        } else if (p.respT) { p.respT = 0; p.dirtyMe = true; }
      }
      if (this.tickN % 20 === 0) this.checkAchievements(p);
    }
  }
  checkAchievements(p) {
    for (const a of ACHIEVEMENTS) {
      if (p.ach[a.id]) continue;
      if ((p.stats[a.stat] || 0) >= a.goal) {
        p.ach[a.id] = Date.now(); p.dirtySave = true; p.dirtyMe = true;
        const gold = this.payAch(p, a);
        const s = this.sockets.get(p.uid);
        if (s) s.emit('achievement', { id: a.id, gold });
      }
    }
    // золото за достижения, полученные до 0.15 (один раз)
    if (this.base(p)) {
      let sum = 0;
      for (const a of ACHIEVEMENTS) if (p.ach[a.id] && !(p.achGold && p.achGold[a.id])) sum += this.payAch(p, a);
      if (sum) this.notify(p.uid, 'Награда за прежние достижения: ' + sum + ' золота', 'good');
    }
  }

  // ---- ресурсы: кусты, саженцы, шахты, новые месторождения
  updateResources(dt) {
    const W = this.world;
    if (this.tickN % 10 === 0) {
      for (let i = 0; i < W.resources.length; i++) {
        const r = W.resources[i];
        if (r.k === K.SAPLING && r.growAt && this.time >= r.growAt) {
          this.unregisterResource(r);
          const roll = this.rand();
          r.k = roll < 0.36 ? K.OAK : roll < 0.68 ? K.PINE : roll < 0.95 ? K.BIRCH : K.ANCIENT;
          r.s = 0.9 + this.rand() * 0.25; r.r = NODE[r.k].r * r.s;
          r.amt = r.max = Math.round(NODE[r.k].amount * r.s); r.growAt = 0;
          this.registerResource(r);
          this.worldDirty = true;
          this.emitAll('res:replace', this.resPublic(r));
        }
      }
    }
    this.mineRegenAcc += dt;
    if (this.mineRegenAcc >= MINE_REGEN) {
      this.mineRegenAcc = 0;
      this.mineTick = (this.mineTick || 0) + 1;
      for (const m of W.mines) {
        const r = W.resources[m.rid];
        if (!r || r.amt >= r.max) continue;
        const every = MINE_REGEN_ORE[r.ore];
        if (every && this.mineTick % Math.max(1, Math.round(every / MINE_REGEN)) !== 0) continue;
        r.amt++; this.markRes(r);
      }
    }
    // алмазные жилы: на карте всегда не больше 10; выработанная появляется заново в другом месте через 20–40 мин
    if (this.tickN % 200 === 0) {
      if (this.nextDiamondAt === undefined) this.nextDiamondAt = this.time + 1200 + this.rand() * 1200;
      if (this.time >= this.nextDiamondAt) {
        this.nextDiamondAt = this.time + 1200 + this.rand() * 1200;
        let n = 0;
        for (let i = W.genCount; i < W.resources.length; i++) { const r = W.resources[i]; if (r.k === K.DIAMOND && r.amt > 0) n++; }
        if (n < DIAMOND_NODES) this.spawnSpecialNode(K.DIAMOND, this.rand.bind(this), 150);
      }
    }
    if (this.time >= this.nextOreAt) { this.nextOreAt = this.randOreDelay(); this.spawnOreField(); }
  }
  spawnOreField() {
    const W = this.world;
    for (let tries = 0; tries < 200; tries++) {
      const x = 80 + this.rand() * (WORLD_SIZE - 160), z = 80 + this.rand() * (WORLD_SIZE - 160);
      if (W.height(x, z) < 2 || W.slope(x, z) > 0.5 || !this.nav.passable(x, z) || this.onMountain(x, z, 12)) continue;
      let ok = true;
      for (const b of this.buildings.values()) if (dist(b.x, b.z, x, z) < 30) { ok = false; break; }
      if (!ok || W.mines.some(m => dist(m.x, m.z, x, z) < 40)) continue;
      const kinds = [K.ROCK, K.ROCK, K.IRON, K.IRON, K.IRON, K.GOLD, K.GOLD, K.EMERALD];
      const n = 3 + Math.floor(this.rand() * 4);
      const added = [];
      for (let i = 0; i < n * 3 && added.length < n; i++) {
        const px = x + (this.rand() - 0.5) * 18, pz = z + (this.rand() - 0.5) * 18;
        const k = kinds[Math.floor(this.rand() * kinds.length)];
        const s = 0.9 + this.rand() * 0.4;
        if (!this.nav.passable(px, pz) || W.slope(px, pz) > 0.6 || this.onMountain(px, pz, 3)) continue;
        if (this.collides(px, pz, NODE[k].r * s + 1.2, null)) continue;
        let tooClose = false;
        for (const a of added) if (dist(a.x, a.z, px, pz) < 4) tooClose = true;
        if (tooClose) continue;
        const amt = Math.round(NODE[k].amount * s * 1.2);
        const r = { id: W.resources.length, k, x: px, z: pz, s, rot: this.rand() * Math.PI * 2, amt, max: amt, r: NODE[k].r * s };
        W.resources.push(r);
        this.registerResource(r);
        added.push(r);
        this.emitAll('res:add', this.resPublic(r));
      }
      if (added.length) {
        this.worldDirty = true;
        this.emitAll('notify', { text: 'Обнаружено новое месторождение руды в точке (' + Math.round(x) + ', ' + Math.round(z) + ')', kind: 'info', ping: { x, z } });
        return;
      }
    }
  }

  // ---- рассылка
  // область интереса клиента: центр камеры и радиус обзора (клиент присылает при движении камеры)
  cmdView(p, d) {
    const x = Number(d.x), z = Number(d.z), r = Number(d.r);
    if (!isFinite(x) || !isFinite(z) || !isFinite(r)) return { ok: false };
    p.view = { x, z, r: Math.max(90, Math.min(1200, r)) };
    return { ok: true };
  }
  viewOf(p) {
    if (p.view) return p.view;
    const b = this.base(p);
    return b ? { x: b.x, z: b.z, r: 400 } : null;
  }
  // Состояние юнитов — бинарно (17 байт на юнита вместо ~45 в JSON) и только тем клиентам,
  // в чьей области интереса юнит находится (свои юниты — всегда). Вошедший в область юнит отправляется целиком.
  encodeUnit(u) {
    const e = u._enc || (u._enc = new Uint8Array(UREC));
    const dv = u._dv || (u._dv = new DataView(e.buffer));
    let rot = u.rot % (Math.PI * 2); if (rot > Math.PI) rot -= Math.PI * 2; else if (rot < -Math.PI) rot += Math.PI * 2;
    const cl = (v, a, b) => v < a ? a : v > b ? b : v;
    dv.setUint32(0, u.id, true);
    dv.setUint16(4, cl(Math.round(u.x * POS_SCALE), 0, 65535), true);
    dv.setUint16(6, cl(Math.round(u.z * POS_SCALE), 0, 65535), true);
    dv.setInt16(8, (u.elevated || u.tclimb) ? cl(Math.round(u.y * 100), -32000, 32000) : 0, true);
    dv.setInt16(10, Math.round(rot * 10000), true);
    e[12] = u.st & 255;
    const hk = u.maxHp > 65000 ? Math.ceil(u.maxHp / 65000) : 1;   // боссы: здоровье больше 65535 — передаём в масштабе
    dv.setUint16(13, cl(Math.ceil(u.hp / hk), 0, 65535), true);
    dv.setUint16(15, cl(u.bagN | 0, 0, 65535), true);
  }
  broadcast() {
    const tick = this.tickN || 0;
    for (const u of this.units.values()) {
      const x = Math.round(u.x * POS_SCALE), z = Math.round(u.z * POS_SCALE), y = (u.elevated || u.tclimb) ? Math.round(u.y * 100) : 0, rot = Math.round(u.rot * 1000), hp = Math.ceil(u.hp);
      if (u.climb) u.st = ST.CLIMB;
      const s = u.sent;
      if (!s || s[0] !== x || s[1] !== z || s[2] !== y || s[3] !== rot || s[4] !== u.st || s[5] !== hp || s[6] !== u.bagN) {
        if (s) { s[0] = x; s[1] = z; s[2] = y; s[3] = rot; s[4] = u.st; s[5] = hp; s[6] = u.bagN; } else u.sent = [x, z, y, rot, u.st, hp, u.bagN];
        this.encodeUnit(u); u._chg = tick;
      }
      if (u.metaDirty) { u.metaDirty = false; this.emitAll('unit:meta', this.unitMeta(u)); }
    }
    const carr = [];
    for (const c of this.carriages.values()) {
      const x = Math.round(c.x * 10), z = Math.round(c.z * 10), rot = Math.round(c.rot * 100);
      const s = c.sent;
      if (!s || s[0] !== x || s[1] !== z || s[2] !== rot) { c.sent = [x, z, rot]; carr.push(c.id, x, z, rot, c.moving ? 1 : 0); }
      if (c._dirty) { c._dirty = false; this.emitAll('carriage:update', this.carriagePublic(c)); }
    }
    const fxq = this.fxQ; this.fxQ = [];
    for (const [uid, sock] of this.sockets) {
      const p = this.players.get(uid); if (!p) continue;
      // канал игрока забит (медленный туннель/интернет): пропускаем этот кадр состояния — изменения уйдут следующим,
      // команды и ответы сервера не стоят в очереди за устаревшими позициями (иначе «Сервер не отвечает»)
      const cn = sock.conn;
      if (cn && ((cn.writeBuffer && cn.writeBuffer.length > 6) || (cn.transport && cn.transport.writable === false))) { p._skipN = (p._skipN || 0) + 1; if (p._skipN < 20) continue; }
      // после пропуска досылаем все повозки (их изменения общие для всех и в пропущенных кадрах потерялись)
      let pc = carr;
      if (p._skipN) { pc = []; for (const c of this.carriages.values()) if (c.sent) pc.push(c.id, c.sent[0], c.sent[1], c.sent[2], c.moving ? 1 : 0); }
      p._skipN = 0;
      const v = this.viewOf(p);
      if (!(p._vis instanceof Map)) p._vis = new Map();
      const vis = p._vis;                       // id -> тик последней отправки этому игроку
      const R = v ? v.r + 40 : 1e9, R2 = R * R, vx = v ? v.x : 0, vz = v ? v.z : 0;
      const N2 = R2 * 0.2;                      // ближняя зона (~0.45 R) — каждый тик, дальше — реже (клиент сглаживает)
      const list = this._blist || (this._blist = []);
      list.length = 0;
      for (const u of this.units.values()) {
        const dx = u.x - vx, dz = u.z - vz, d2 = dx * dx + dz * dz;
        const inI = u.owner === uid || d2 < R2;
        if (inI) {
          const last = vis.get(u.id);
          if (last === undefined) { vis.set(u.id, tick); if (u._enc) list.push(u); }
          else if (u._chg > last && tick - last >= (d2 < N2 ? 1 : d2 < R2 ? 2 : 4)) { vis.set(u.id, tick); list.push(u); }
        } else if (vis.has(u.id)) vis.delete(u.id);
      }
      if (tick % 600 === 0) for (const id of vis.keys()) if (!this.units.has(id)) vis.delete(id);
      if (list.length || pc.length) {
        const buf = Buffer.allocUnsafe(list.length * UREC);
        for (let i = 0; i < list.length; i++) buf.set(list[i]._enc, i * UREC);
        sock.emit('s', { b: buf, c: pc, t: this.time });
      }
      if (fxq.length) {
        const mine = [];
        for (const f of fxq) {
          if (f.x === undefined || !v) { mine.push(f); continue; }
          const dx = f.x - vx, dz = f.z - vz;
          if (dx * dx + dz * dz < R2) mine.push(f);
        }
        if (mine.length) sock.emit('fxs', mine);
      }
    }
    for (const b of this.buildings.values()) if (b._dirty) { b._dirty = false; this.emitAll('building:update', this.buildingPublic(b)); }
    if (this.dirtyWh.size) {
      const fills = [];
      for (const w of this.dirtyWh) { if (this.buildings.has(w.id)) { fills.push(w.id, Math.round(sumObj(w.store) / BUILDINGS[w.type].cap * 1000) / 1000); const p = this.players.get(w.owner); if (p) p.dirtyMe = true; } }
      this.dirtyWh.clear();
      this.emitAll('whfill', fills);
    }
    if (this.dirtyRes.size) {
      const out = [];
      for (const r of this.dirtyRes.values()) out.push(r.id, r.amt);
      this.dirtyRes.clear();
      this.emitAll('res', out);
    }
    for (const p of this.players.values()) {
      if (!p.dirtyMe) continue;
      p.dirtyMe = false;
      const s = this.sockets.get(p.uid);
      if (!s) continue;
      const full = this.mePayload(p);
      if (!p._lastMe) {
        p._lastMe = {};
        for (const k in full) p._lastMe[k] = JSON.stringify(full[k]);
        s.emit('me', full);
      } else {
        const diff = { _patch: true };
        let ch = false;
        for (const k in full) {
          const sv = JSON.stringify(full[k]);
          if (sv !== p._lastMe[k]) { diff[k] = full[k]; p._lastMe[k] = sv; ch = true; }
        }
        if (ch) s.emit('me', diff);
      }
    }
  }
}
