// =====================================================================
//  Навигационная сетка и поиск пути A* (с ограничением бюджета).
// =====================================================================
import { WORLD_SIZE } from '../public/shared/data.js';
import { BRIDGE_HALF_W, MINE_MOUND_R, MINE_LEN, MINE_HALF_W } from '../public/shared/terrain.js';
import { mineBlocks, MOUND_EXTENT } from '../public/shared/mine.js';

import { PathCore, sharedArray, CELL } from './pathcore.js';
export { CELL };

export class NavGrid extends PathCore {
  constructor(world) {
    const n = WORLD_SIZE / CELL;
    super({ n, terrain: sharedArray(Uint8Array, n * n), occ: sharedArray(Uint16Array, n * n), road: sharedArray(Uint8Array, n * n), bmask: sharedArray(Uint8Array, n * n), ver: sharedArray(Int32Array, 1), hgt: sharedArray(Float32Array, n * n) });
    this.world = world;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.hgt[j * n + i] = world.height((i + 0.5) * CELL, (j + 0.5) * CELL);
    this.markStamp = new Uint32Array(n * n);
    this.markGen = 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.terrain[j * n + i] = this.terrainCode(i, j);
    for (const b of world.bridges) this.markBridge(b);
  }
  // данные для фонового потока поиска пути (общая память)
  shared() { return { n: this.n, terrain: this.terrain, occ: this.occ, road: this.road, bmask: this.bmask, ver: this.ver, hgt: this.hgt }; }

  terrainCode(i, j) {
    const n = this.n;
    if (i < 4 || j < 4 || i >= n - 4 || j >= n - 4) return 3;
    const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
    const W = this.world;
    if (W.height(x, z) < 0.35) return 1;
    // вода у берега: если заметная часть клетки под водой — это вода (юниты не заходят в воду даже краем)
    let wet = 0;
    for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) if (W.height(x + ox, z + oz) < 0.05) wet++;
    if (wet >= 2) return 1;
    const sl = W.slope(x, z);
    if (sl > 2.4) return 4;
    // крутой склон горы (горный массив или высоко) — подняться нельзя, только спуститься; холмы на равнине — как раньше
    if (sl > 0.85) return (W.rockAt(x, z) > 0.1 || W.height(x, z) > 16) ? 5 : 2;
    return 0;
  }
  // клетки моста: центр клетки должен лежать между перилами с запасом (юниты не выходят за перила)
  bridgeCells(b, fn) {
    const n = this.n, hw = (b.hw || BRIDGE_HALF_W) - 0.9;
    const minX = Math.floor(Math.min(b.ax, b.bx) / CELL) - 3, maxX = Math.ceil(Math.max(b.ax, b.bx) / CELL) + 3;
    const minZ = Math.floor(Math.min(b.az, b.bz) / CELL) - 3, maxZ = Math.ceil(Math.max(b.az, b.bz) / CELL) + 3;
    for (let j = minZ; j <= maxZ; j++) for (let i = minX; i <= maxX; i++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      const rx = x - b.ax, rz = z - b.az;
      const along = rx * b.dx + rz * b.dz, lat = -rx * b.dz + rz * b.dx;
      if (along >= -1 && along <= b.len + 1 && Math.abs(lat) <= hw) fn(j * n + i, i, j);
    }
  }
  unmarkBridge(b, bridges) {
    this.bridgeCells(b, (c, i, j) => { this.terrain[c] = this.terrainCode(i, j); this.bmask[c] = 0; });
    for (const o of bridges) if (o !== b) this.markBridge(o);
    this.bump();
  }
  markBridge(b) {
    this.bridgeCells(b, (c, i, j) => {
      const t0 = this.terrainCode(i, j);
      if (t0 !== 0 && t0 !== 2 && t0 !== 5) this.bmask[c] = 1;
      this.terrain[c] = 0;
    });
    this.bump();
  }
  // точка на мосту над водой: внутри перил?
  onBridgeOk(x, z, r) {
    const c = this.cellOf(x, z);
    if (c < 0 || !this.bmask[c]) return true;
    for (const b of this.world.bridges) {
      const rx = x - b.ax, rz = z - b.az;
      const along = rx * b.dx + rz * b.dz;
      if (along < -1.5 || along > b.len + 1.5) continue;
      const lat = -rx * b.dz + rz * b.dx;
      if (Math.abs(lat) <= (b.hw || BRIDGE_HALF_W) - Math.max(0.35, r)) return true;
    }
    return false;
  }

  terrainOk(x, z) { const c = this.cellOf(x, z); return c >= 0 && this.terrain[c] === 0; }
  walkOk(x, z) { const c = this.cellOf(x, z); return c >= 0 && (this.terrain[c] === 0 || this.terrain[c] === 2 || this.terrain[c] === 5); }
  steep(x, z) { const c = this.cellOf(x, z); return c >= 0 && (this.terrain[c] === 2 || this.terrain[c] === 5); }
  mtnSlope(x, z) { const c = this.cellOf(x, z); return c >= 0 && this.terrain[c] === 5; }

  // Консервативная разметка формы по точкам-выборкам
  _markSamples(samples, delta) {
    this.markGen++;
    const g = this.markGen;
    for (let k = 0; k < samples.length; k += 2) {
      const c = this.cellOf(samples[k], samples[k + 1]);
      if (c < 0 || this.markStamp[c] === g) continue;
      this.markStamp[c] = g;
      const v = this.occ[c] + delta;
      this.occ[c] = v < 0 ? 0 : v;
    }
    this.bump();
  }
  circleSamples(x, z, r) {
    const out = [x, z];
    for (let rr = 0.5; rr <= r; rr += 0.7) {
      const steps = Math.max(6, Math.ceil(rr * 6));
      for (let s = 0; s < steps; s++) { const a = s / steps * Math.PI * 2; out.push(x + Math.cos(a) * rr, z + Math.sin(a) * rr); }
    }
    return out;
  }
  rectSamples(x, z, w, d, rot) {
    const out = [];
    const c = Math.cos(rot), s = Math.sin(rot);
    const nx = Math.max(2, Math.ceil(w / 0.6)), nz = Math.max(2, Math.ceil(d / 0.6));
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
      const lx = -w / 2 + w * a / nx, lz = -d / 2 + d * b / nz;
      out.push(x + lx * c + lz * s, z - lx * s + lz * c);
    }
    return out;
  }
  addCircle(x, z, r, delta) { this._markSamples(this.circleSamples(x, z, r), delta); }
  addRect(x, z, w, d, rot, delta) { this._markSamples(this.rectSamples(x, z, w, d, rot), delta); }
  addMine(m, delta) {
    const mx = m.x + m.dx * MINE_LEN * 0.5, mz = m.z + m.dz * MINE_LEN * 0.5;
    // вся площадь холма (та же форма, что у модели), кроме прохода в туннель
    const out = [], R = MOUND_EXTENT, n = this.n;
    // клетки сетки, центр которых лежит в проходе (пандус + туннель до забоя), всегда открыты:
    // иначе на клетке 2×2 край прохода «съедает» туннель целиком (особенно у диагональных шахт)
    const corridorCell = (c) => {
      const cx = (c % n + 0.5) * CELL, cz = (((c / n) | 0) + 0.5) * CELL;
      const rx = cx - m.x, rz = cz - m.z;
      const along = rx * m.dx + rz * m.dz, lat = -rx * m.dz + rz * m.dx;
      return along >= -Math.max(7, this.world.mineRamp(m) + 2) && along <= MINE_LEN - 1.2 && Math.abs(lat) <= MINE_HALF_W - 0.15;
    };
    for (let x = mx - R; x <= mx + R; x += 0.5) for (let z = mz - R; z <= mz + R; z += 0.5) {
      if (mineBlocks(m, x, z, 0) && !this.world.inMineCorridor(m, x, z, 0.7)) {
        const c = this.cellOf(x, z);
        if (c >= 0 && corridorCell(c)) continue;
        out.push(x, z);
      }
    }
    this._markSamples(out, delta);
    // пол туннеля и пандус ровные — флаг «крутой склон» с них снимаем
    if (delta > 0) {
      const ci0 = Math.floor((m.x - 16) / CELL), ci1 = Math.floor((m.x + 16) / CELL), cj0 = Math.floor((m.z - 16) / CELL), cj1 = Math.floor((m.z + 16) / CELL);
      for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) {
        if (i < 4 || j < 4 || i >= n - 4 || j >= n - 4) continue;
        const c = j * n + i;
        if ((this.terrain[c] === 2 || this.terrain[c] === 5) && corridorCell(c)) this.terrain[c] = 0;
      }
      this.bump();
    }
  }
  markRoad(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    for (let t = 0; t <= len; t += 0.8) {
      const x = x1 + (x2 - x1) * (t / Math.max(len, 0.001)), z = z1 + (z2 - z1) * (t / Math.max(len, 0.001));
      for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = this.cellOf(x + ox, z + oz); if (c >= 0) this.road[c] = 1; }
    }
  }

}
