// =====================================================================
//  Ядро поиска пути (A*), общее для основного потока и фонового потока
//  (worker_threads). Сетка хранится в SharedArrayBuffer: основной поток
//  меняет её (постройки, мосты, ворота), фоновый — только читает.
// =====================================================================
export const CELL = 2;
const SQRT2 = Math.SQRT2;

export function sharedArray(Type, len) {
  try { return new Type(new SharedArrayBuffer(len * Type.BYTES_PER_ELEMENT)); }
  catch (e) { return new Type(len); }
}

export class PathCore {
  // d: { n, terrain, occ, road, bmask, ver, hgt }
  constructor(d) {
    this.n = d.n;
    this.terrain = d.terrain;   // 1 вода, 2 крутой склон (холм), 3 край карты, 4 отвесная скала, 5 крутой склон горы (только вниз)
    this.hgt = d.hgt;           // высота центра клетки (для правила «по горе — только вниз»)
    this.occ = d.occ;           // динамические препятствия (счётчик)
    this.road = d.road;         // ускорение
    this.bmask = d.bmask;       // клетки моста над водой/скалой (ходить только между перилами)
    this.ver = d.ver;           // Int32Array(1): версия сетки (растёт при каждом изменении)
    this.gen = 1;
    this.comp = null; this.compVer = -1;
  }
  bump() { this.ver[0] = (this.ver[0] + 1) | 0; }
  _scratch() {
    if (this.stamp) return;
    const N = this.n * this.n;
    this.stamp = new Uint32Array(N);
    this.gScore = new Float32Array(N);
    this.came = new Int32Array(N);
    this.closed = new Uint32Array(N);
    this.heapI = new Int32Array(N);
    this.heapF = new Float32Array(N);
  }
  cellOf(x, z) {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }
  passIdx(c) { return c >= 0 && (this.terrain[c] === 0 || this.terrain[c] === 2) && this.occ[c] === 0; }
  // клетка, на которой можно стоять (в т.ч. склон горы — с него можно только спускаться)
  standIdx(c) { return c >= 0 && (this.terrain[c] === 0 || this.terrain[c] === 2 || this.terrain[c] === 5) && this.occ[c] === 0; }
  passable(x, z) { return this.passIdx(this.cellOf(x, z)); }

  nearestPassable(x, z, maxR = 8) {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    if (this.passIdx(this.cellOf(x, z))) return [x, z];
    for (let r = 1; r <= maxR; r++) {
      let best = null, bd = 1e9;
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.abs(i - ci) !== r && Math.abs(j - cj) !== r) continue;
        if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
        const c = j * this.n + i;
        if (!this.passIdx(c)) continue;
        const px = (i + 0.5) * CELL, pz = (j + 0.5) * CELL;
        const d = (px - x) * (px - x) + (pz - z) * (pz - z);
        if (d < bd) { bd = d; best = [px, pz]; }
      }
      if (best) return best;
    }
    return null;
  }

  lineClear(x1, z1, x2, z2, pad = 0.45) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.sqrt(dx * dx + dz * dz);
    const steps = Math.ceil(len / 0.5);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = x1 + dx * t, z = z1 + dz * t;
      if (!this.passable(x, z)) return false;
      if (!this.passable(x + pad, z) || !this.passable(x - pad, z) || !this.passable(x, z + pad) || !this.passable(x, z - pad)) return false;
    }
    return true;
  }

  // связные области проходимых клеток (4-связность: диагональ разрешена только при свободных соседях)
  labelComponents() {
    const verSnap = this.ver[0];
    const n = this.n, N = n * n;
    if (!this.comp) { this.comp = new Int32Array(N); this.cq = new Int32Array(N); }
    const comp = this.comp, q = this.cq;
    comp.fill(0);
    let label = 0;
    for (let s = 0; s < N; s++) {
      if (comp[s] !== 0 || !this.passIdx(s)) continue;
      label++;
      let qh = 0, qt = 0;
      q[qt++] = s; comp[s] = label;
      while (qh < qt) {
        const c = q[qh++];
        const i = c % n;
        if (i > 0) { const o = c - 1; if (comp[o] === 0 && this.passIdx(o)) { comp[o] = label; q[qt++] = o; } }
        if (i < n - 1) { const o = c + 1; if (comp[o] === 0 && this.passIdx(o)) { comp[o] = label; q[qt++] = o; } }
        if (c >= n) { const o = c - n; if (comp[o] === 0 && this.passIdx(o)) { comp[o] = label; q[qt++] = o; } }
        if (c < N - n) { const o = c + n; if (comp[o] === 0 && this.passIdx(o)) { comp[o] = label; q[qt++] = o; } }
      }
    }
    this.compVer = verSnap;
  }
  ensureComp() { if (!this.comp || this.compVer !== this.ver[0]) this.labelComponents(); }
  // достижима ли цель (любая проходимая клетка в радиусе stopR + клетка) из клетки start
  reachable(start, gx, gz, stopR) {
    this.ensureComp();
    const n = this.n, cs = this.comp[start];
    const R = Math.min(20, Math.ceil((Math.max(stopR, 0) + CELL * 1.5) / CELL));
    const gi = Math.floor(gx / CELL), gj = Math.floor(gz / CELL);
    const lim = (Math.max(stopR, 0) + CELL * 1.5) ** 2;
    const descend = this.hgt && this.hgt[start] > this.hgtAt(gx, gz) + 1.5;   // с горы вниз можно спуститься по склону
    if (!cs) {
      if (!this.standIdx(start)) return false;
      const sx = (start % n + 0.5) * CELL - gx, sz = (((start / n) | 0) + 0.5) * CELL - gz;
      if (sx * sx + sz * sz <= lim) return true;
      if (descend) return true;
      const neigh = new Set();
      const seen = new Set([start]), bfs = [start];
      for (let bi = 0; bi < bfs.length && bfs.length < 64; bi++) {
        const cur = bfs[bi], ci = cur % n, cj = (cur / n) | 0;
        for (let d = 0; d < 8; d++) {
          const ni = ci + (d === 0 || d === 4 || d === 5 ? 1 : d === 1 || d === 6 || d === 7 ? -1 : 0);
          const nj = cj + (d === 2 || d === 4 || d === 6 ? 1 : d === 3 || d === 5 || d === 7 ? -1 : 0);
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          const nb = nj * n + ni;
          const c2 = this.comp[nb];
          if (c2) { neigh.add(c2); continue; }
          if (!seen.has(nb) && this.standIdx(nb)) { seen.add(nb); bfs.push(nb); }
        }
      }
      if (!neigh.size) return false;
      for (let j = gj - R; j <= gj + R; j++) for (let i = gi - R; i <= gi + R; i++) {
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const px = (i + 0.5) * CELL - gx, pz = (j + 0.5) * CELL - gz;
        if (px * px + pz * pz > lim) continue;
        if (neigh.has(this.comp[j * n + i])) return true;
      }
      return false;
    }
    for (let j = gj - R; j <= gj + R; j++) for (let i = gi - R; i <= gi + R; i++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const px = (i + 0.5) * CELL - gx, pz = (j + 0.5) * CELL - gz;
      if (px * px + pz * pz > lim) continue;
      if (this.comp[j * n + i] === cs) return true;
    }
    return descend;
  }
  hgtAt(x, z) { const c = this.cellOf(x, z); return c >= 0 && this.hgt ? this.hgt[c] : 0; }

  // A*: путь к точке с радиусом остановки stopR
  findPath(sx, sz, gx, gz, stopR = 0, maxExpand = 24000, pad = 0.45) {
    this._scratch();
    const n = this.n;
    let start = this.cellOf(sx, sz);
    if (start < 0) return null;
    if (!this.passIdx(start) && !this.standIdx(start)) {
      const np = this.nearestPassable(sx, sz, 3);
      if (!np) return null;
      start = this.cellOf(np[0], np[1]);
    }
    if (stopR <= 0.01 && !this.passable(gx, gz)) {
      const np = this.nearestPassable(gx, gz, 10);
      if (!np) return null;
      gx = np[0]; gz = np[1];
    }
    const goalR = Math.max(stopR, 0.01) + CELL * 0.8;
    const goalR2 = goalR * goalR;
    // старт в зоне достижимости цели и по прямой свободно (клеточный уровень, pad=0: ±pad-пробы
    // у конечной точки ложно отклоняют линию при goal в упор) — идём в ТОЧКУ цели, а не в центр клетки
    if ((sx - gx) * (sx - gx) + (sz - gz) * (sz - gz) <= goalR2 && this.lineClear(sx, sz, gx, gz, 0)) {
      return { pts: [[gx, gz]], complete: true, expanded: 0 };
    }
    const gen = ++this.gen;
    const gS = this.gScore, came = this.came, closed = this.closed, stamp = this.stamp;
    let hI = this.heapI, hF = this.heapF;
    let hs = 0;
    const push = (i, f) => {
      if (hs >= hI.length) {   // куча переполнена — расширяем
        const nI = new Int32Array(hI.length * 2), nF = new Float32Array(hF.length * 2);
        nI.set(hI); nF.set(hF); hI = this.heapI = nI; hF = this.heapF = nF;
      }
      let k = hs++;
      while (k > 0) { const p = (k - 1) >> 1; if (hF[p] <= f) break; hI[k] = hI[p]; hF[k] = hF[p]; k = p; }
      hI[k] = i; hF[k] = f;
    };
    const pop = () => {
      const top = hI[0];
      const li = hI[--hs], lf = hF[hs];
      let k = 0;
      while (true) {
        let c = 2 * k + 1;
        if (c >= hs) break;
        if (c + 1 < hs && hF[c + 1] < hF[c]) c++;
        if (hF[c] >= lf) break;
        hI[k] = hI[c]; hF[k] = hF[c]; k = c;
      }
      hI[k] = li; hF[k] = lf;
      return top;
    };
    const gi = gx / CELL - 0.5, gj = gz / CELL - 0.5;
    const heur = (c) => {
      const i = c % n, j = (c / n) | 0;
      const dx = Math.abs(i - gi), dz = Math.abs(j - gj);
      const d = (dx > dz ? dx + (SQRT2 - 1) * dz : dz + (SQRT2 - 1) * dx) * CELL - stopR;
      return d > 0 ? d : 0;
    };
    const terrain = this.terrain, occ = this.occ, road = this.road;
    const hgt = this.hgt;
    const pass0 = (c) => (terrain[c] === 0 || terrain[c] === 2) && occ[c] === 0;
    // склон горы (5): только вниз — на клетку ниже текущей; подняться можно лишь по горной лестнице
    let curH = 0;
    const pass = (c) => pass0(c) || (terrain[c] === 5 && occ[c] === 0 && hgt && hgt[c] < curH - 0.05);
    stamp[start] = gen; gS[start] = 0; came[start] = -1;
    push(start, heur(start) * 1.15);
    let best = start, bestH = heur(start), found = -1, expanded = 0;
    while (hs > 0) {
      const cur = pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      const ci = cur % n, cj = (cur / n) | 0;
      const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL;
      if ((cx - gx) * (cx - gx) + (cz - gz) * (cz - gz) <= goalR2) { found = cur; break; }
      const h = heur(cur);
      if (h < bestH) { bestH = h; best = cur; }
      if (++expanded > maxExpand) break;
      const g0 = gS[cur];
      curH = hgt ? hgt[cur] : 0;
      for (let d = 0; d < 8; d++) {
        const di = d === 0 ? 1 : d === 1 ? -1 : d === 2 ? 0 : d === 3 ? 0 : d === 4 ? 1 : d === 5 ? 1 : d === 6 ? -1 : -1;
        const dj = d === 0 ? 0 : d === 1 ? 0 : d === 2 ? 1 : d === 3 ? -1 : d === 4 ? 1 : d === 5 ? -1 : d === 6 ? 1 : -1;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nc = nj * n + ni;
        if (closed[nc] === gen || !pass(nc)) continue;
        if (d >= 4 && (!pass(cj * n + ni) || !pass(nj * n + ci))) continue;
        let cost = (d >= 4 ? SQRT2 : 1) * CELL;
        if (road[nc]) cost *= 0.8;
        else if (terrain[nc] === 2 || terrain[nc] === 5) cost *= 1.7;
        const ng = g0 + cost;
        if (stamp[nc] !== gen || ng < gS[nc]) {
          stamp[nc] = gen; gS[nc] = ng; came[nc] = cur;
          push(nc, ng + heur(nc) * 1.15);
        }
      }
    }
    const end = found >= 0 ? found : best;
    const cells = [];
    for (let c = end; c !== -1; c = came[c]) { cells.push(c); if (cells.length > 100000) break; }
    cells.reverse();
    const pts = cells.map(c => [(c % n + 0.5) * CELL, (((c / n) | 0) + 0.5) * CELL]);
    if (found >= 0 && stopR <= 0.01 && this.passable(gx, gz)) pts.push([gx, gz]);
    // сглаживание (string pulling)
    const out = [];
    let anchor = [sx, sz];
    let i = 0;
    while (i < pts.length) {
      let j = Math.min(pts.length - 1, i + 28);
      while (j > i && !this.lineClear(anchor[0], anchor[1], pts[j][0], pts[j][1], pad)) j--;
      out.push(pts[j]);
      anchor = pts[j];
      i = j + 1;
    }
    return { pts: out, complete: found >= 0, expanded };
  }

  // полный запрос: проверка достижимости + поиск с подходящим бюджетом
  solve(q) {
    let start = this.cellOf(q.sx, q.sz);
    if (start >= 0 && !this.passIdx(start) && !this.standIdx(start)) { const np = this.nearestPassable(q.sx, q.sz, 3); start = np ? this.cellOf(np[0], np[1]) : -1; }
    let reach = true;
    if (start >= 0) reach = this.reachable(start, q.gx, q.gz, q.stopR);
    // достижимая цель — ищем до конца; недостижимая — ограниченно (идём как можно ближе)
    const r = this.findPath(q.sx, q.sz, q.gx, q.gz, q.stopR, reach ? 400000 : (q.maxExpand || 30000), q.pad || 0.45);
    return { id: q.id, pts: r ? r.pts : [], complete: !!(r && r.complete), unreach: !reach, ver: this.ver[0] };
  }
}
