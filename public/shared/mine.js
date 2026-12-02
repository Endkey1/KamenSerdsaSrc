// =====================================================================
//  Форма холма шахты — ОДНА формула и для отрисовки (models.js), и для
//  серверных коллизий / навигации (game.js, pathfinding.js).
//  Локальные оси шахты: along — вглубь от входа (m.dx, m.dz), lat — поперёк.
// =====================================================================
import { MINE_LEN, MINE_HALF_W } from './terrain.js';

export const MOUND = {
  CZ: 7.2,     // центр холма по оси «вглубь»
  RX: 9.6,     // полуось поперёк
  RZ: 10.6,    // полуось вглубь
  HM: 8.2,     // высота вершины над входом
};
// максимальное удаление точки холма от центра ресурса-шахты (m.x + m.dx * MINE_LEN / 2)
export const MOUND_EXTENT = Math.max(MOUND.RX, Math.abs(MOUND.CZ - MINE_LEN / 2) + MOUND.RZ) + 0.5;

// линия скального фасада: прямо над входом — у портала, по бокам изгибается назад
export function moundFront(lat) { return 0.3 + 0.075 * lat * lat; }

// Точка (x, z) внутри холма (без учёта туннеля). pad — радиус объекта.
export function inMound(m, x, z, pad = 0) {
  const rx = x - m.x, rz = z - m.z;
  const along = rx * m.dx + rz * m.dz, lat = -rx * m.dz + rz * m.dx;
  const al = Math.abs(lat);
  // каменные «ступени» по бокам портала
  if (al > MINE_HALF_W + 0.5 - pad && al < MINE_HALF_W + 3.4 + pad && along > -1.8 - pad && along < 1.5) return true;
  const ex = lat / (MOUND.RX + pad), ez = (along - MOUND.CZ) / (MOUND.RZ + pad);
  if (ex * ex + ez * ez >= 1) return false;
  return along > moundFront(lat) - 0.9 - pad;
}

// В туннеле (проход открыт): по ширине прохода и до забоя
export function inTunnel(m, x, z, pad = 0) {
  const rx = x - m.x, rz = z - m.z;
  const along = rx * m.dx + rz * m.dz;
  if (along < -6 || along > MINE_LEN - 0.9) return false;
  const lat = -rx * m.dz + rz * m.dx;
  return Math.abs(lat) <= MINE_HALF_W - 0.5 + pad;
}

// Непроходимо: внутри холма и не в туннеле
export function mineBlocks(m, x, z, pad = 0) {
  return inMound(m, x, z, pad) && !inTunnel(m, x, z, 0.35);
}

// Приблизительная высота холма над входом (для проверки видимости подписей); проём туннеля открыт
export function moundHeight(m, x, z) {
  const rx = x - m.x, rz = z - m.z;
  const along = rx * m.dx + rz * m.dz, lat = -rx * m.dz + rz * m.dx;
  if (Math.abs(lat) < MINE_HALF_W && along < MINE_LEN) return -1;
  const ex = lat / MOUND.RX, ez = (along - MOUND.CZ) / MOUND.RZ, d2 = ex * ex + ez * ez;
  if (d2 >= 1) return -1;
  let h = MOUND.HM * Math.pow(1 - d2, 0.7);
  const zf = moundFront(lat);
  if (along < zf) { const t = Math.max(0, Math.min(1, (along - (zf - 1.7)) / 1.7)); h = -2.6 + (h + 2.6) * t * t * (3 - 2 * t); }
  return h;
}
