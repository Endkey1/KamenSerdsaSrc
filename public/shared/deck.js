// =====================================================================
//  «Второй ярус»: каменные/железные платформы (на стенах или без опоры).
//  Сетка 1×1 м: где можно ходить наверху и на какой высоте. Лестницы связывают ярус с землёй.
//  Используется сервером (движение, поиск пути) и клиентом (призрак постройки на платформе).
// =====================================================================
export const DCELL = 1;
const SQ2 = Math.SQRT2;

export class Deck {
  constructor(size) {
    this.n = Math.ceil(size / DCELL);
    this.cells = new Map();   // key -> { y, p: число платформ, blk: число построек сверху }
    this.ver = 0; this._compVer = -1; this._comp = new Map();
  }
  // номер связной области яруса (для выбора лестниц)
  comp(x, z) {
    if (this._compVer !== this.ver) {
      this._compVer = this.ver; this._comp.clear();
      let id = 0;
      for (const [k, c] of this.cells) {
        if (c.p <= 0 || this._comp.has(k)) continue;
        id++;
        const st = [k]; this._comp.set(k, id);
        while (st.length) {
          const q = st.pop(), i = q % this.n, j = (q / this.n) | 0;
          const cq = this.cells.get(q);
          for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
            if (!di && !dj) continue;
            const nk = this.key(i + di, j + dj), nc = this.cells.get(nk);
            if (!nc || nc.p <= 0 || this._comp.has(nk) || Math.abs(nc.y - cq.y) > 1.2) continue;
            if (di && dj) {
              const c1 = this.cells.get(this.key(i + di, j)), c2 = this.cells.get(this.key(i, j + dj));
              if (!c1 || c1.p <= 0 || Math.abs(c1.y - cq.y) > 1.2 || !c2 || c2.p <= 0 || Math.abs(c2.y - cq.y) > 1.2) continue;
            }
            this._comp.set(nk, id); st.push(nk);
          }
        }
      }
    }
    return this._comp.get(this.key(Math.floor(x / DCELL), Math.floor(z / DCELL))) || 0;
  }
  key(i, j) { return j * this.n + i; }
  cellAt(x, z) { return this.cells.get(this.key(Math.floor(x / DCELL), Math.floor(z / DCELL))); }
  // перебор клеток, центры которых внутри повёрнутого прямоугольника (grow > 0 — с запасом)
  forRect(x, z, w, d, rot, grow, fn) {
    const c = Math.cos(rot || 0), s = Math.sin(rot || 0);
    const R = Math.hypot(w, d) / 2 + 1.5;
    const i0 = Math.floor((x - R) / DCELL), i1 = Math.floor((x + R) / DCELL);
    const j0 = Math.floor((z - R) / DCELL), j1 = Math.floor((z + R) / DCELL);
    const hw = w / 2 + grow, hd = d / 2 + grow;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) * DCELL - x, dz = (j + 0.5) * DCELL - z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) fn(this.key(i, j), i, j);
    }
  }
  forCircle(x, z, r, fn) {
    const i0 = Math.floor((x - r) / DCELL), i1 = Math.floor((x + r) / DCELL);
    const j0 = Math.floor((z - r) / DCELL), j1 = Math.floor((z + r) / DCELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) * DCELL - x, dz = (j + 0.5) * DCELL - z;
      if (dx * dx + dz * dz <= r * r) fn(this.key(i, j), i, j);
    }
  }
  // платформы могут стоять друг на друге: в клетке хранится список высот, ходят по самой верхней
  addPlatform(x, z, w, d, rot, y) {
    this.forRect(x, z, w, d, rot, 0.25, (k) => {
      let c = this.cells.get(k);
      if (!c) { c = { y, p: 0, blk: 0, ys: [] }; this.cells.set(k, c); }
      if (!c.ys) c.ys = [];
      c.ys.push(y);
      if (c.p === 0 || y > c.y) c.y = y;
      c.p++;
    });
    this.ver++;
  }
  removePlatform(x, z, w, d, rot, y) {
    this.forRect(x, z, w, d, rot, 0.25, (k) => {
      const c = this.cells.get(k); if (!c) return;
      c.p--;
      if (c.ys && c.ys.length) {
        let bi = 0;
        if (y !== undefined) for (let i = 1; i < c.ys.length; i++) if (Math.abs(c.ys[i] - y) < Math.abs(c.ys[bi] - y)) bi = i;
        c.ys.splice(bi, 1);
        if (c.ys.length) c.y = Math.max(...c.ys);
      }
      if (c.p <= 0 && c.blk <= 0) this.cells.delete(k); else if (c.p < 0) c.p = 0;
    });
    this.ver++;
  }
  // постройка наверху: клетки под ней непроходимы для тех, кто ходит по ярусу
  block(shape, x, z, rot, delta) {
    const fn = (k) => {
      let c = this.cells.get(k);
      if (!c) { if (delta < 0) return; c = { y: 0, p: 0, blk: 0 }; this.cells.set(k, c); }
      c.blk += delta;
      if (c.p <= 0 && c.blk <= 0) this.cells.delete(k);
    };
    if (shape.shape === 'rect') this.forRect(x, z, shape.w, shape.d, rot, 0.2, fn);
    else this.forCircle(x, z, (shape.r || 1) + 0.2, fn);
    this.ver++;
  }
  // площадка под постройку: все точки над платформами и свободны
  covers(samples) {
    let y = -1e9;
    for (let i = 0; i < samples.length; i += 2) {
      const c = this.cellAt(samples[i], samples[i + 1]);
      if (!c || c.p <= 0 || c.blk > 0) return null;
      if (c.y > y) y = c.y;
    }
    return y;
  }
  walkable(x, z) { const c = this.cellAt(x, z); return !!c && c.p > 0 && c.blk <= 0; }
  walkR(x, z, r) {
    if (!this.walkable(x, z)) return false;
    const q = r * 0.7;
    return this.walkable(x + q, z) && this.walkable(x - q, z) && this.walkable(x, z + q) && this.walkable(x, z - q);
  }
  yAt(x, z) { const c = this.cellAt(x, z); return c && c.p > 0 ? c.y : null; }
  nearestWalkable(x, z, R = 3) {
    if (this.walkable(x, z)) return [x, z];
    let best = null, bd = 1e9;
    const i0 = Math.floor((x - R) / DCELL), i1 = Math.floor((x + R) / DCELL);
    const j0 = Math.floor((z - R) / DCELL), j1 = Math.floor((z + R) / DCELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = this.cells.get(this.key(i, j));
      if (!c || c.p <= 0 || c.blk > 0) continue;
      const cx = (i + 0.5) * DCELL, cz = (j + 0.5) * DCELL, d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bd) { bd = d; best = [cx, cz]; }
    }
    return best && bd <= R * R ? best : null;
  }
  lineClear(x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), steps = Math.ceil(len / 0.35);
    let prevY = this.yAt(x1, z1);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, px = x1 + dx * t, pz = z1 + dz * t;
      if (!this.walkR(px, pz, 0.4)) return false;
      const cy = this.yAt(px, pz);
      if (prevY !== null && cy !== null && Math.abs(cy - prevY) > 1.2) return false;
      prevY = cy;
    }
    return true;
  }
  // A* по клеткам яруса (8 направлений), затем сглаживание
  findPath(sx, sz, gx, gz, stopR = 0, maxIter = 9000) {
    const st = this.nearestWalkable(sx, sz, 2.5), gl = this.nearestWalkable(gx, gz, 3 + stopR);
    if (!st || !gl) return null;
    const n = this.n;
    const si = Math.floor(st[0] / DCELL), sj = Math.floor(st[1] / DCELL);
    const ti = Math.floor(gl[0] / DCELL), tj = Math.floor(gl[1] / DCELL);
    const start = this.key(si, sj), goal = this.key(ti, tj);
    const open = [[0, start]], g = new Map([[start, 0]]), came = new Map(), closed = new Set();
    const h = (k) => { const i = k % n, j = (k / n) | 0, dx = Math.abs(i - ti), dz = Math.abs(j - tj); return (dx > dz ? dx + (SQ2 - 1) * dz : dz + (SQ2 - 1) * dx) * DCELL; };
    const push = (f, k) => { open.push([f, k]); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
    const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[c][0] >= open[i][0]) break; [open[c], open[i]] = [open[i], open[c]]; i = c; } } return top; };
    const ok = (k, py) => { const c = this.cells.get(k); return !!c && c.p > 0 && c.blk <= 0 && (py === undefined || Math.abs(c.y - py) <= 1.2); };
    let found = false, it = 0;
    while (open.length && it++ < maxIter) {
      const [, cur] = pop();
      if (closed.has(cur)) continue;
      if (cur === goal) { found = true; break; }
      closed.add(cur);
      const ci = cur % n, cj = (cur / n) | 0, g0 = g.get(cur);
      const cq = this.cells.get(cur), cy = cq ? cq.y : undefined;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const nk = this.key(ci + di, cj + dj);
        if (closed.has(nk) || !ok(nk, cy)) continue;
        if (di && dj && (!ok(this.key(ci + di, cj), cy) || !ok(this.key(ci, cj + dj), cy))) continue;
        const ng = g0 + (di && dj ? SQ2 : 1) * DCELL;
        if (ng < (g.has(nk) ? g.get(nk) : 1e9)) { g.set(nk, ng); came.set(nk, cur); push(ng + h(nk), nk); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = goal; k !== undefined; k = came.get(k)) { cells.push(k); if (k === start) break; }
    cells.reverse();
    const pts = cells.map(k => [(k % n + 0.5) * DCELL, (((k / n) | 0) + 0.5) * DCELL]);
    if (stopR <= 0.01 && this.walkable(gx, gz) && Math.abs((this.yAt(gx, gz) ?? 0) - (this.yAt(gl[0], gl[1]) ?? 0)) <= 1.2) pts.push([gx, gz]);
    const out = [];
    let a = [sx, sz], i = 0;
    while (i < pts.length) {
      let j = Math.min(pts.length - 1, i + 24);
      while (j > i && !this.lineClear(a[0], a[1], pts[j][0], pts[j][1])) j--;
      out.push(pts[j]); a = pts[j]; i = j + 1;
    }
    return { pts: out, len: g.get(goal) || 0 };
  }
}

// типы построек, которые образуют ярус
export const DECK_TYPES = new Set(['platform_stone', 'platform_iron', 'platform_slab', 'platform_slab_iron']);
// что нельзя ставить на платформы
export const NOT_ON_DECK = new Set(['base', 'pile', 'path', 'mine_dig', 'mine_dig_2', 'mine_dig_3', 'sapling_plant', 'bridge', 'platform_stone', 'platform_iron', 'platform_slab', 'platform_slab_iron', 'ladder', 'outpost', 'mine_flag', 'farm', 'farm_good', 'farm_best']);
export const PLATFORM_THICK = 0.4;
// лестница: «внутрь» (к платформе) — локальная ось -Z
export function ladderInward(rot) { return [-Math.sin(rot || 0), -Math.cos(rot || 0)]; }

// мост игрока: та же структура, что у мостов мира ({ax, az, bx, bz, dx, dz, len, samples})
export const MTN_LADDER_HW = 2.0;
export function makePlayerBridge(world, x1, z1, x2, z2, halfW = 3.0, lad = false) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
  const N = Math.max(2, Math.ceil(len / 2)), samples = new Float32Array(N + 1);
  const ha = world.height(x1, z1), hb = world.height(x2, z2);
  if (lad) {
    // горная лестница: ступени по склону (ровный подъём, но не ниже рельефа под лестницей)
    const hw = MTN_LADDER_HW;
    for (let s = 0; s <= N; s++) {
      const t = s / N, px = x1 + dx * len * t, pz = z1 + dz * len * t;
      let th = world.height(px, pz);
      for (const l of [-hw * 0.6, hw * 0.6]) th = Math.max(th, world.height(px - dz * l, pz + dx * l));
      samples[s] = Math.max(ha + (hb - ha) * t, th + 0.12);
    }
    samples[0] = ha + 0.04; samples[N] = hb + 0.04;
    return { ax: x1, az: z1, bx: x2, bz: z2, dx, dz, len, samples, player: true, hw, lad: true };
  }
  for (let s = 0; s <= N; s++) {
    const t = s / N, px = x1 + dx * len * t, pz = z1 + dz * len * t;
    let th = world.height(px, pz);
    for (const l of [-halfW - 0.4, halfW + 0.4]) th = Math.max(th, world.height(px - dz * l, pz + dx * l));
    const base = ha + (hb - ha) * t + Math.min(1.4, len * 0.04) * 4 * t * (1 - t);
    samples[s] = Math.max(base, th + 0.15, 0.9);
  }
  samples[0] = Math.max(ha, samples[0] - 0.3) + 0.02;
  samples[N] = Math.max(hb, samples[N] - 0.3) + 0.02;
  return { ax: x1, az: z1, bx: x2, bz: z2, dx, dz, len, samples, player: true };
}
export const LINEAR = new Set(['path', 'bridge']);
export const WALL_TYPES = new Set(['wall_stone', 'wall_iron', 'wall_obsidian']);
