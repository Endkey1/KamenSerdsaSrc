// =====================================================================
//  Детерминированная генерация мира (одинаковая на сервере и клиенте).
//  Используется только целочисленная/IEEE-арифметика без sin/cos/pow,
//  чтобы результат совпадал во всех JS-движках.
// =====================================================================
import { WORLD_SIZE, K, NODE, MINE_AMOUNT } from './data.js';

export const HM_STEP = 6;
export const HM_N = WORLD_SIZE / HM_STEP;   // 256 ячеек
export const HM_V = HM_N + 1;               // 257 вершин
export const MINE_LEN = 14;                 // длина туннеля
export const MINE_HALF_W = 1.7;             // полуширина туннеля
export const MINE_MOUND_R = 9;
export const BRIDGE_HALF_W = 3.0;
// версия генерации для НОВЫХ миров: 3 — карта ×1.75 (2688), шире реки, озёра, в 2 раза больше деревьев, больше шахт и обсидиан в горах
export const WORLD_GEN = 3;

const TAU = 6.283185307179586;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smooth(a, b, x) {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

const GRAD = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

export class Simplex {
  constructor(rand) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    this.perm = new Uint8Array(512); this.pm12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) { this.perm[i] = p[i & 255]; this.pm12[i] = this.perm[i] % 12; }
  }
  n(xin, yin) {
    const perm = this.perm, pm12 = this.pm12;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) { const g = GRAD[pm12[ii + perm[jj]]]; t0 *= t0; n0 = t0 * t0 * (g[0] * x0 + g[1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) { const g = GRAD[pm12[ii + i1 + perm[jj + j1]]]; t1 *= t1; n1 = t1 * t1 * (g[0] * x1 + g[1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) { const g = GRAD[pm12[ii + 1 + perm[jj + 1]]]; t2 *= t2; n2 = t2 * t2 * (g[0] * x2 + g[1] * y2); }
    return 70 * (n0 + n1 + n2);
  }
  fbm(x, y, oct) {
    let a = 1, f = 1, sum = 0, norm = 0;
    for (let o = 0; o < oct; o++) { sum += a * this.n(x * f, y * f); norm += a; a *= 0.5; f *= 2.03; }
    return sum / norm;
  }
}

export class World {
  constructor(seed, gen = WORLD_GEN) {
    this.seed = seed >>> 0;
    this.gen = gen >= 3 ? 3 : gen >= 2 ? 2 : 1;
    this.size = WORLD_SIZE;
    this.noise = new Simplex(mulberry32(this.seed));
    this.lakes = this.gen >= 3 ? this._pickLakes() : [];
    this.heights = new Float32Array(HM_V * HM_V);
    this.river = new Float32Array(HM_V * HM_V);
    this.rock = new Float32Array(HM_V * HM_V);
    this.mines = [];      // {id, x, z (вход), dx, dz, h0, custom, rid}
    this.bridges = [];    // {ax, az, bx, bz, dx, dz, len, samples:Float32Array}
    this.resources = [];  // {id, k, x, z, s, rot, amt, max, r}
    this.generate();
  }

  _pickLakes() {
    const s = this.noise, W = this.size, out = [], lr = mulberry32(this.seed ^ 0x51a7e3);
    const cands = [];
    for (let z = 300; z <= W - 300; z += 140) for (let x = 300; x <= W - 300; x += 140) {
      cands.push([x + (lr() - 0.5) * 80, z + (lr() - 0.5) * 80]);
    }
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(lr() * (i + 1)); const t = cands[i]; cands[i] = cands[j]; cands[j] = t;
    }
    const cx = W * 0.5, cz = W * 0.5;
    for (const [x, z] of cands) {
      if (out.length >= 3) break;
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < 360 * 360) continue;
      let ok = true;
      for (const l of out) if ((l.x - x) * (l.x - x) + (l.z - z) * (l.z - z) < 500 * 500) { ok = false; break; }
      if (!ok) continue;
      const rv = Math.abs(s.n(x / 720 + 7.7, z / 720 - 3.3) + 0.22 * s.n(x / 190 - 1.1, z / 190 + 4.4));
      if (rv < 0.16) continue;
      const mBase = s.n(x / 650 + 100.5, z / 650 - 77.1) * 0.8 + s.n(x / 260 + 5.5, z / 260 + 9.1) * 0.25;
      if (mBase > 0.24) continue;
      const n1 = s.fbm(x / 380, z / 380, 4);
      const h = 6.5 + n1 * 5.5;
      if (h < 3.2 || h > 13.5) continue;
      out.push({ x, z, r: 46 + lr() * 18 });
    }
    return out;
  }

  rawSample(x, z) {
    const s = this.noise, W = this.size;
    const n1 = s.fbm(x / 380, z / 380, 4);
    let h = 6.5 + n1 * 5.5;
    const hill = s.fbm(x / 170 + 31.7, z / 170 - 12.3, 3);
    h += (hill > 0 ? hill : 0) * 9;
    const mBase = s.n(x / 650 + 100.5, z / 650 - 77.1) * 0.8 + s.n(x / 260 + 5.5, z / 260 + 9.1) * 0.25;
    let mm = smooth(0.24, 0.56, mBase);
    const rv = Math.abs(s.n(x / 720 + 7.7, z / 720 - 3.3) + 0.22 * s.n(x / 190 - 1.1, z / 190 + 4.4));
    mm *= this.gen >= 3 ? smooth(0.13, 0.26, rv) : this.gen >= 2 ? smooth(0.1, 0.22, rv) : smooth(0.06, 0.16, rv);
    const rf = s.fbm(x / 190 + 300, z / 190 + 300, 4);
    const ridge = 1 - Math.abs(rf);
    h += mm * (ridge * ridge * 70 + 8);
    // генерация 3: реки ещё шире + пресные озёра; генерация 2 — вдвое шире gen 1
    const riverMask = this.gen >= 3
      ? 1 - smooth(0.072, 0.098, rv)
      : this.gen >= 2
        ? 1 - smooth(0.05, 0.07, rv)
        : 1 - smooth(0.016, 0.042, rv);
    let lakeMask = 0;
    for (let i = 0; i < this.lakes.length; i++) {
      const lk = this.lakes[i];
      const dx = x - lk.x, dz = z - lk.z;
      if (dx * dx + dz * dz > (lk.r + 30) * (lk.r + 30)) continue;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const effR = lk.r * (1 + 0.14 * s.n(x / 65 + lk.x * 0.01, z / 65 + lk.z * 0.01));
      const lm = 1 - smooth(effR - 14, effR + 6, dist);
      if (lm > lakeMask) lakeMask = lm;
    }
    const waterMask = riverMask > lakeMask ? riverMask : lakeMask;
    const waterDepth = this.gen >= 2 ? -4.4 : -3.2;
    h = h * (1 - waterMask) + waterDepth * waterMask;
    if (lakeMask > 0) mm *= (1 - lakeMask);
    const edge = Math.min(x, z, W - x, W - z);
    const em = smooth(12, 70, edge);
    h = h * em + (-5) * (1 - em);
    return [h, waterMask > (1 - em) ? waterMask : (1 - em), mm];
  }

  riverValue(x, z) {
    const s = this.noise;
    return s.n(x / 720 + 7.7, z / 720 - 3.3) + 0.22 * s.n(x / 190 - 1.1, z / 190 + 4.4);
  }

  // Высота с той же триангуляцией, что и меш ландшафта
  height(x, z) {
    let fx = x / HM_STEP, fz = z / HM_STEP;
    if (fx < 0) fx = 0; if (fz < 0) fz = 0;
    if (fx > HM_N - 0.0001) fx = HM_N - 0.0001; if (fz > HM_N - 0.0001) fz = HM_N - 0.0001;
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const H = this.heights;
    const h00 = H[j * HM_V + i], h10 = H[j * HM_V + i + 1], h01 = H[(j + 1) * HM_V + i], h11 = H[(j + 1) * HM_V + i + 1];
    if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  slope(x, z) {
    const e = 1.5;
    const dx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const dz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return Math.sqrt(dx * dx + dz * dz);
  }

  rockAt(x, z) {
    const i = Math.max(0, Math.min(HM_N, Math.round(x / HM_STEP)));
    const j = Math.max(0, Math.min(HM_N, Math.round(z / HM_STEP)));
    return this.rock[j * HM_V + i];
  }

  // Учитывает мосты и полы шахт
  groundY(x, z) {
    for (let i = 0; i < this.bridges.length; i++) {
      const y = this.bridgeY(this.bridges[i], x, z);
      if (y !== null) return y;
    }
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      if (!m.custom || m.gone) continue;
      const y = this.mineFloorY(m, x, z);
      if (y !== null) return y;
    }
    return this.height(x, z);
  }

  bridgeY(b, x, z) {
    const rx = x - b.ax, rz = z - b.az;
    const along = rx * b.dx + rz * b.dz;
    if (along < 0 || along > b.len) return null;
    const lat = -rx * b.dz + rz * b.dx;
    const hw = b.hw || BRIDGE_HALF_W;
    if (lat < -hw - 0.4 || lat > hw + 0.4) return null;
    const n = b.samples.length - 1;
    const f = along / b.len * n;
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    return b.samples[i] * (1 - t) + b.samples[i + 1] * t + 0.3;
  }

  mineFloorY(m, x, z) {
    const rx = x - m.x, rz = z - m.z;
    const along = rx * m.dx + rz * m.dz;
    const R = this.mineRamp(m);
    if (along < -R || along > MINE_LEN) return null;
    const lat = -rx * m.dz + rz * m.dx;
    if (lat < -MINE_HALF_W - 0.3 || lat > MINE_HALF_W + 0.3) return null;
    if (along >= 0) return m.h0;
    // пандус перед входом (длина зависит от перепада высоты входа и земли перед ним)
    const g = this.height(x, z);
    const t = (along + R) / R;
    return g + (m.h0 - g) * t;
  }
  // длина пандуса перед входом шахты: 4 блока, у приподнятых входов — длиннее (до 11), уклон пологий
  mineRamp(m) {
    if (m._ramp === undefined || m._rampH !== m.h0) {
      const g = this.height(m.x - m.dx * 4, m.z - m.dz * 4);
      m._ramp = m.custom ? Math.max(4, Math.min(11, (m.h0 - g) * 2.6)) : 4;
      m._rampH = m.h0;
    }
    return m._ramp;
  }

  inMineCorridor(m, x, z, pad = 0) {
    const rx = x - m.x, rz = z - m.z;
    const along = rx * m.dx + rz * m.dz;
    if (along < -Math.max(6, this.mineRamp(m) + 1.5) || along > MINE_LEN - 1) return false;
    const lat = -rx * m.dz + rz * m.dx;
    return lat >= -MINE_HALF_W + 0.5 - pad && lat <= MINE_HALF_W - 0.5 + pad;
  }

  // Проверка возможности выкопать свою шахту
  canDigMine(x, z, dx, dz) {
    const mx = x + dx * MINE_LEN * 0.5, mz = z + dz * MINE_LEN * 0.5;
    if (this.rockAt(mx, mz) < 0.25) return { ok: false, why: 'Шахту можно выкопать только в горной породе' };
    let mn = 1e9, mxh = -1e9;
    for (let a = 0; a < 16; a++) {
      for (let r = 0; r <= MINE_MOUND_R; r += 3) {
        const ang = (a / 16) * Math.PI * 2;
        const c = Math.cos(ang), s = Math.sin(ang);
        const h = this.height(mx + c * r, mz + s * r);
        if (h < mn) mn = h; if (h > mxh) mxh = h;
      }
    }
    if (mn < 1.2) return { ok: false, why: 'Слишком близко к воде' };
    if (mxh - mn > 3.0) return { ok: false, why: 'Слишком крутой склон для входа' };
    return { ok: true, h0: mxh + 0.05 };
  }

  generate() {
    const rand = mulberry32(this.seed ^ 0x9e3779b9);
    const H = this.heights;
    // 1. сырые высоты
    for (let j = 0; j < HM_V; j++) for (let i = 0; i < HM_V; i++) {
      const r = this.rawSample(i * HM_STEP, j * HM_STEP);
      H[j * HM_V + i] = r[0]; this.river[j * HM_V + i] = r[1]; this.rock[j * HM_V + i] = r[2];
    }
    const occ = new Uint8Array((this.size / 2) * (this.size / 2));
    const ON = this.size / 2;
    const occFree = (x, z, r) => {
      const c0 = Math.floor((x - r) / 2), c1 = Math.floor((x + r) / 2), r0 = Math.floor((z - r) / 2), r1 = Math.floor((z + r) / 2);
      for (let b = r0; b <= r1; b++) for (let a = c0; a <= c1; a++) {
        if (a < 0 || b < 0 || a >= ON || b >= ON) return false;
        if (occ[b * ON + a]) return false;
      }
      return true;
    };
    const occMark = (x, z, r) => {
      const c0 = Math.floor((x - r) / 2), c1 = Math.floor((x + r) / 2), r0 = Math.floor((z - r) / 2), r1 = Math.floor((z + r) / 2);
      for (let b = r0; b <= r1; b++) for (let a = c0; a <= c1; a++) {
        if (a < 0 || b < 0 || a >= ON || b >= ON) continue;
        occ[b * ON + a] = 1;
      }
    };

    // 2. природные шахты у подножий гор
    const DIRS = [[1, 0], [0.70711, 0.70711], [0, 1], [-0.70711, 0.70711], [-1, 0], [-0.70711, -0.70711], [0, -1], [0.70711, -0.70711]];
    const cands = [];
    const mineStep = this.gen >= 3 ? 32 : 36, maxMines = this.gen >= 3 ? 84 : 48, mineSpace = this.gen >= 3 ? 125 : 140;
    for (let z = 90; z < this.size - 90; z += mineStep) for (let x = 90; x < this.size - 90; x += mineStep) cands.push([x + (rand() - 0.5) * 20, z + (rand() - 0.5) * 20]);
    for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = cands[i]; cands[i] = cands[j]; cands[j] = t; }
    for (const [x, z] of cands) {
      if (this.mines.length >= maxMines) break;
      const h = this.height(x, z);
      if (h < 3 || h > 28 || this.slope(x, z) > 0.3) continue;
      let best = -1, bestRise = 0;
      for (let d = 0; d < 8; d++) {
        const rise = this.height(x + DIRS[d][0] * 22, z + DIRS[d][1] * 22) - h;
        if (rise > bestRise) { bestRise = rise; best = d; }
      }
      if (best < 0 || bestRise < 12) continue;
      const dx = DIRS[best][0], dz = DIRS[best][1];
      if (this.height(x - dx * 14, z - dz * 14) < 1.5) continue;
      let far = true;
      for (const m of this.mines) { const ddx = m.x - x, ddz = m.z - z; if (ddx * ddx + ddz * ddz < mineSpace * mineSpace) { far = false; break; } }
      if (!far) continue;
      const roll = rand();
      const ore = roll < 0.5 ? 'stone' : roll < 0.82 ? 'iron' : 'gold';
      this.mines.push({ x, z, dx, dz, h0: h, custom: false, ore });
    }
    // выравнивание площадок шахт
    for (const m of this.mines) {
      const mx = m.x + m.dx * MINE_LEN * 0.5, mz = m.z + m.dz * MINE_LEN * 0.5;
      const fx = m.x - m.dx * 5, fz = m.z - m.dz * 5;
      for (let j = 0; j < HM_V; j++) for (let i = 0; i < HM_V; i++) {
        const px = i * HM_STEP, pz = j * HM_STEP;
        const d1 = Math.sqrt((px - mx) * (px - mx) + (pz - mz) * (pz - mz));
        const d2 = Math.sqrt((px - fx) * (px - fx) + (pz - fz) * (pz - fz));
        const w = Math.min(smooth(12, 19, d1), smooth(8, 14, d2));
        if (w < 1) {
          const idx = j * HM_V + i;
          H[idx] = m.h0 * (1 - w) + H[idx] * w;
          this.rock[idx] = Math.max(this.rock[idx], 0.5 * (1 - w));
        }
      }
    }

    // 3. мосты через реки — в мирах генерации 2 природных мостов нет (мосты строят игроки)
    const bc = [];
    if (this.gen >= 2) bc.length = 0; else
    for (let j = 4; j < HM_N - 4; j += 3) for (let i = 4; i < HM_N - 4; i += 3) {
      const idx = j * HM_V + i;
      if (this.river[idx] > 0.9 && H[idx] < -1) bc.push([i * HM_STEP, j * HM_STEP]);
    }
    for (let i = bc.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = bc[i]; bc[i] = bc[j]; bc[j] = t; }
    for (const [cx, cz] of bc) {
      if (this.bridges.length >= 34) break;
      let ok = true;
      for (const b of this.bridges) { const mx = (b.ax + b.bx) / 2 - cx, mz = (b.az + b.bz) / 2 - cz; if (mx * mx + mz * mz < 120 * 120) { ok = false; break; } }
      if (!ok) continue;
      const e = 2;
      let gx = this.riverValue(cx + e, cz) - this.riverValue(cx - e, cz);
      let gz = this.riverValue(cx, cz + e) - this.riverValue(cx, cz - e);
      const gl = Math.sqrt(gx * gx + gz * gz);
      if (gl < 1e-9) continue;
      gx /= gl; gz /= gl;
      const walk = (sx) => {
        for (let k = 1; k < 40; k++) {
          const px = cx + gx * k * sx, pz = cz + gz * k * sx;
          if (this.height(px, pz) > 1.4) return [px, pz, k];
        }
        return null;
      };
      const A = walk(-1), B = walk(1);
      if (!A || !B) continue;
      const span = A[2] + B[2];
      if (span < 8 || span > 46) continue;
      const ax = A[0] - gx * 3, az = A[1] - gz * 3, bx = B[0] + gx * 3, bz = B[1] + gz * 3;
      if (this.slope(ax, az) > 0.5 || this.slope(bx, bz) > 0.5) continue;
      if (this.height(ax - gx * 3, az - gz * 3) < 1 || this.height(bx + gx * 3, bz + gz * 3) < 1) continue;
      if (ax < 40 || az < 40 || bx < 40 || bz < 40 || ax > this.size - 40 || bx > this.size - 40 || az > this.size - 40 || bz > this.size - 40) continue;
      const len = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az));
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const N = 24, samples = new Float32Array(N + 1);
      const ha = this.height(ax, az), hb = this.height(bx, bz);
      for (let s = 0; s <= N; s++) {
        const t = s / N;
        const px = ax + dx * len * t, pz = az + dz * len * t;
        let th = this.height(px, pz);
        for (const l of [-BRIDGE_HALF_W - 0.6, BRIDGE_HALF_W + 0.6]) th = Math.max(th, this.height(px - dz * l, pz + dx * l));
        const base = ha + (hb - ha) * t + 1.4 * 4 * t * (1 - t);
        samples[s] = Math.max(base, th + 0.12, 0.9);
      }
      // сглаживание концов, чтобы настил ложился на берег
      samples[0] = Math.max(ha, this.height(ax - dz * 2, az + dx * 2), this.height(ax + dz * 2, az - dx * 2)) + 0.02;
      samples[N] = Math.max(hb, this.height(bx - dz * 2, bz + dx * 2), this.height(bx + dz * 2, bz - dx * 2)) + 0.02;
      this.bridges.push({ ax, az, bx, bz, dx, dz, len, samples });
    }

    // разметка занятости: шахты и мосты
    for (const m of this.mines) {
      occMark(m.x + m.dx * MINE_LEN * 0.5, m.z + m.dz * MINE_LEN * 0.5, MINE_MOUND_R + 6);
      occMark(m.x - m.dx * 5, m.z - m.dz * 5, 8);
    }
    for (const b of this.bridges) for (let t = -6; t <= b.len + 6; t += 2) occMark(b.ax + b.dx * t, b.az + b.dz * t, 5);

    const res = this.resources;
    const add = (k, x, z, s, rot, amt) => {
      const r = NODE[k].r * s;
      res.push({ id: res.length, k, x, z, s, rot, amt, max: amt, r });
      return res[res.length - 1];
    };
    // шахты как ресурсные объекты
    for (const m of this.mines) {
      const r = add(K.MINE, m.x + m.dx * MINE_LEN * 0.5, m.z + m.dz * MINE_LEN * 0.5, 1, 0, MINE_AMOUNT[m.ore]);
      r.ore = m.ore; r.mine = this.mines.indexOf(m);
      m.rid = r.id;
    }
    const W = this.size;
    // 4. руды
    for (let z = 40; z < W - 40; z += 16) for (let x = 40; x < W - 40; x += 16) {
      const px = x + (rand() - 0.5) * 12, pz = z + (rand() - 0.5) * 12;
      const roll = rand(), sc = 0.85 + rand() * 0.4, rot = rand() * TAU;
      const h = this.height(px, pz), sl = this.slope(px, pz), rk = this.rockAt(px, pz);
      if (h < 2 || sl > 0.75) continue;
      let k = -1;
      if (rk > 0.2 && roll < 0.34) k = K.IRON;
      else if (rk > 0.3 && roll > 0.34 && roll < 0.5) k = K.GOLD;
      else if (rk <= 0.2 && roll < 0.02) k = K.IRON;
      else if (rk <= 0.2 && roll > 0.993) k = K.GOLD;
      if (k < 0) continue;
      const r = NODE[k].r * sc;
      if (!occFree(px, pz, r + 1.5)) continue;
      occMark(px, pz, r + 1);
      add(k, px, pz, sc, rot, Math.round(NODE[k].amount * sc));
    }
    // 5. валуны
    for (let z = 30; z < W - 30; z += 10) for (let x = 30; x < W - 30; x += 10) {
      const px = x + (rand() - 0.5) * 8, pz = z + (rand() - 0.5) * 8;
      const roll = rand(), sc = 0.7 + rand() * 0.7, rot = rand() * TAU;
      const h = this.height(px, pz), sl = this.slope(px, pz), rk = this.rockAt(px, pz);
      if (h < 1.5 || sl > 0.8) continue;
      const p = rk > 0.2 ? 0.5 : 0.04;
      if (roll > p) continue;
      const r = NODE[K.ROCK].r * sc;
      if (!occFree(px, pz, r + 1.2)) continue;
      occMark(px, pz, r + 0.8);
      add(K.ROCK, px, pz, sc, rot, Math.round(NODE[K.ROCK].amount * sc));
    }
    // 6. леса (в gen 3 в 2 раза больше деревьев)
    const s = this.noise;
    const tStep = this.gen >= 3 ? 4 : 6, tJit = this.gen >= 3 ? 3.2 : 4.6;
    for (let z = 20; z < W - 20; z += tStep) for (let x = 20; x < W - 20; x += tStep) {
      const px = x + (rand() - 0.5) * tJit, pz = z + (rand() - 0.5) * tJit;
      const roll = rand(), sc = 0.82 + rand() * 0.45, rot = rand() * TAU, roll2 = rand();
      const forest = s.fbm(px / 220 + 40.3, pz / 220 - 60.1, 3);
      const p = this.gen >= 3
        ? (forest > 0.10 ? 0.86 : forest > -0.02 ? 0.34 : forest > -0.18 ? 0.055 : 0.015)
        : (forest > 0.14 ? 0.82 : forest > 0.02 ? 0.25 : forest > -0.15 ? 0.03 : 0.008);
      if (roll > p) continue;
      const h = this.height(px, pz);
      if (h < 1.3 || h > 46) continue;
      if (this.slope(px, pz) > 0.55) continue;
      const sn = s.n(px / 140 + 9.1, pz / 140 + 9.7);
      let k = K.OAK;
      if (h > 24 || sn > 0.32) k = K.PINE; else if (sn < -0.32) k = K.BIRCH;
      if (forest > 0.26 && roll2 < 0.04 && h < 24) k = K.ANCIENT;
      const r = NODE[k].r * sc;
      const occMul = this.gen >= 3 ? 0.68 : 0.8;
      if (!occFree(px, pz, r * occMul)) continue;
      occMark(px, pz, r * (this.gen >= 3 ? 0.62 : 0.7));
      add(k, px, pz, sc, rot, Math.round(NODE[k].amount * sc));
    }
    // 7. ягодные кусты
    for (let z = 30; z < W - 30; z += 12) for (let x = 30; x < W - 30; x += 12) {
      const px = x + (rand() - 0.5) * 12, pz = z + (rand() - 0.5) * 12;
      const roll = rand(), sc = 0.85 + rand() * 0.35, rot = rand() * TAU;
      const h = this.height(px, pz);
      if (h < 1.5 || h > 18 || this.slope(px, pz) > 0.3) continue;
      if (roll > 0.15) continue;
      if (!occFree(px, pz, 1.6)) continue;
      occMark(px, pz, 1);
      add(K.BUSH, px, pz, sc, rot, NODE[K.BUSH].amount);
    }
    this.genCount = res.length;
  }

  // Добавление своей шахты во время игры
  addCustomMine(x, z, dx, dz, h0, ore) {
    const m = { x, z, dx, dz, h0, custom: true, ore };
    this.mines.push(m);
    return m;
  }
}
