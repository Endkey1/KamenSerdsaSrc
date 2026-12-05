// =====================================================================
//  Общие игровые данные (используются и сервером, и клиентом)
//  Баланс, предметы, постройки, юниты, транспорт, достижения, палитра.
// =====================================================================

export const RES = ['gold', 'wood', 'stone', 'iron', 'food', 'iron_ore', 'gold_ore', 'coal', 'emerald_ore', 'emerald', 'diamond', 'obsidian', 'gunpowder', 'tritonium', 'fluorite', 'cinubium', 'akuragney', 'firestone', 'boulder'];
// порядок отображения (панель ресурсов, стоимость, склады)
export const RES_ORDER = ['gold', 'wood', 'stone', 'iron', 'food', 'iron_ore', 'gold_ore', 'emerald_ore', 'coal', 'emerald', 'diamond', 'obsidian', 'gunpowder', 'tritonium', 'fluorite', 'cinubium', 'akuragney', 'firestone', 'boulder'];
// допустимые лоты рынка: дерево, минералы, руды, металлы и золото (включая обсидиан и акурагней)
export const MARKET_RES = ['gold', 'wood', 'stone', 'food', 'iron', 'iron_ore', 'gold_ore', 'emerald_ore', 'coal', 'emerald', 'diamond', 'obsidian', 'tritonium', 'fluorite', 'cinubium', 'akuragney'];
// базовые валюты — всегда на экране (верх-лево); остальные — во вкладке «Валюты» нижней панели
export const BASE_RES = ['gold', 'wood', 'stone', 'iron', 'food'];

export const RES_INFO = {
  gold: {
    name: 'Золото (слитки)',
    where: 'Выплавляется в печи из золотой руды. Также золото дают переработка ресурсов на складе и рынок.',
    how: 'Постройте печь, добудьте золотую руду и запустите плавку: 1 руда + топливо = 1 слиток.',
    base: 'Плавка: 8 с в простой печи, 4.4 с в улучшенной, 2.5 с в быстрой.'
  },
  wood: {
    name: 'Древесина',
    where: 'Лесные массивы: дуб, сосна, берёза и древний исполин. Каждый вид содержит разный запас.',
    how: 'Рубка топором или голыми руками (более чем в 2 раза медленнее). Деревья не растут сами — сажайте саженцы.',
    base: 'Базовое время: 1.2 с за 1 ед. (деревянный топор), 2.7 с руками.'
  },
  stone: {
    name: 'Камень',
    where: 'Валуны на холмах и в горах, каменные шахты.',
    how: 'Только с киркой (особые классы могут без инструментов).',
    base: 'Базовое время: 2.0 с за 1 ед. (деревянная кирка).'
  },
  iron: {
    name: 'Железо (слитки)',
    where: 'Выплавляется в печи из железной руды.',
    how: 'Постройте печь, добудьте железную руду и запустите плавку: 1 руда + топливо = 1 слиток.',
    base: 'Плавка: 6 с в простой печи, 3.3 с в улучшенной, 1.9 с в быстрой.'
  },
  food: {
    name: 'Еда',
    where: 'Ягодные кусты на равнинах (не отрастают — собранный куст исчезает), фермы, добыча с волков.',
    how: 'Сбор руками или любым юнитом. Фермы производят еду автоматически. Ягодами лечат юнитов: 1 еда = 5 HP.',
    base: 'Базовое время: 1.3 с за 1 ед.'
  },
  iron_ore: {
    name: 'Железная руда',
    where: 'Железные жилы с рыжими прожилками в горах, железные шахты.',
    how: 'Нужна любая кирка (особые классы могут без инструментов). Переплавляется в печи в железо.',
    base: 'Базовое время: 3.2 с за 1 ед. (деревянная кирка).'
  },
  gold_ore: {
    name: 'Золотая руда',
    where: 'Золотые жилы у подножий гор и золотые шахты.',
    how: 'Нужна каменная кирка или лучше (деревянной киркой добываются только камень и железо). Переплавляется в печи в золото.',
    base: 'Базовое время: 4.8 с за 1 ед. (при скорости ×1).'
  },
  coal: {
    name: 'Уголь',
    where: 'Выжигается в печи из камня и древесины (1 камень + 1 дерево = 1 уголь).',
    how: 'Лучшее топливо для печей: 1 уголь = 3 ед. жара, 1 дерево = 1 ед. жара.',
    base: 'Выжиг: 5 с в простой печи, 2.8 с в улучшенной, 1.6 с в быстрой.'
  },
  emerald_ore: {
    name: 'Изумрудная руда',
    where: 'Изумрудные жилы (зелёные кристаллы) в горах и изумрудные шахты.',
    how: 'Нужна кирка не хуже железной. Переплавляется в печи в изумруды.',
    base: 'Базовое время: 6.8 с за 1 ед. (при скорости ×1).'
  },
  emerald: {
    name: 'Изумруды',
    where: 'Выплавляются в печи из изумрудной руды.',
    how: '1 изумрудная руда + топливо = 1 изумруд. Нужны для изумрудных инструментов, брони и тритониума.',
    base: 'Плавка: 10 с в простой печи, 5.6 с в улучшенной, 3.1 с в быстрой.'
  },
  diamond: {
    name: 'Алмазы',
    where: 'Алмазные жилы на карте и алмазные шахты. Руды нет — добывается сразу алмаз.',
    how: 'Только изумрудной (или выше) киркой. Нужен для алмазного снаряжения, тритониума и цинубия.',
    base: 'Базовое время: 9.2 с за 1 ед. (при скорости ×1).'
  },
  obsidian: {
    name: 'Обсидиан',
    where: 'Появляется только в горах (жилы обсидиана) и в 5 обсидиановых шахтах на карте, а также в кастомных шахтах.',
    how: 'Нужна алмазная (или лучше) кирка. Идёт на обсидиановые стены, ворота, склады и древний горн; продаётся на складах в золото и на рынке.',
    base: 'Базовое время: 12.0 с за 1 ед. (при скорости ×1 — самая долгая добыча).'
  },
  gunpowder: {
    name: 'Порох',
    where: 'Создаётся на верстаке (вкладка «Крафт» → «Материалы»).',
    how: '4 дерева + 4 камня + 2 железа = 5 пороха. Хранится на складах. Пушка тратит 1 порох за выстрел.',
    base: 'Создаётся мгновенно.'
  },
  tritonium: {
    name: 'Тритониум',
    where: 'Создаётся на верстаке (вкладка «Крафт» → «Материалы»), с 13 уровня базы.',
    how: '75 алмазов + 280 изумрудов + 375 золота + 750 железа + 2250 камня = 1 тритониум. Нужен для тритониевых вещей, флюрита, цинубия и акурагнея.',
    base: 'Создаётся мгновенно.'
  },
  fluorite: {
    name: 'Флюрит',
    where: 'Сплавляется только в Горне (Строительство → Горн).',
    how: '15 тритониума = 1 флюрит. Нужен для флюритовых кирок, топоров, мечей, брони и рюкзаков.',
    base: 'Горн: 3 мин за 1 шт., кузнечный горн — 2 мин, древний горн — 1 мин.'
  },
  cinubium: {
    name: 'Цинубий',
    where: 'Сплавляется только в Горне (Строительство → Горн).',
    how: '10 тритониума + 5000 алмазов = 1 цинубий. Нужен для цинубиевых инструментов, брони, мечей, рюкзаков и акурагнея.',
    base: 'Горн: 3 мин за 1 шт., кузнечный горн — 2 мин, древний горн — 1 мин.'
  },
  akuragney: {
    name: 'Акурагней',
    where: 'Сплавляется только в Горне (Строительство → Горн).',
    how: '3 цинубия + 10 тритониума + 5 флюрита = 1 акурагней. Самый редкий и мощный материал для кирок, топоров, мечей, брони и рюкзаков.',
    base: 'Горн: 4 мин за 1 шт., кузнечный горн — 2.7 мин, древний горн — 1.3 мин.'
  },
  firestone: {
    name: 'Горючий камень',
    where: 'Создаётся на верстаке (Крафт → Материалы).',
    how: '3 угля + 20 камня + 3 пороха = 1 горючий камень. Снаряд катапульты: поджигает врагов на 10 секунд.',
    base: 'Создаётся мгновенно.'
  },
  boulder: {
    name: 'Каменный снаряд',
    where: 'Создаётся на верстаке (Крафт → Материалы).',
    how: '100 камня = 1 большой каменный снаряд для катапульты.',
    base: 'Создаётся мгновенно.'
  },
  pop: {
    name: 'Население',
    where: 'Лимит определяется уровнем базы (Камень Сердца).',
    how: 'Нанимайте юнитов через Камень Сердца за еду и золото. Улучшайте базу до 25 уровня, чтобы поднять лимит.',
    base: 'Уровень 1: 10, уровень 15: 296, уровень 25: 500.'
  }
};

// Базовое время добычи 1 единицы при скорости 1.0 (секунды): камень самый быстрый, обсидиан самый долгий
export const GATHER_TIME = { wood: 1.0, food: 1.3, stone: 2.0, iron: 3.2, gold: 4.8, iron_ore: 3.2, gold_ore: 4.8, coal: 2.55, emerald_ore: 6.8, diamond: 9.2, obsidian: 12.0 };
// что даёт шахта каждого типа
export const MINE_YIELD = { stone: 'stone', iron: 'iron_ore', gold: 'gold_ore', emerald: 'emerald_ore', diamond: 'diamond', obsidian: 'obsidian' };
export function nodeRes(r) { return r.k === 8 ? MINE_YIELD[r.ore || 'stone'] : NODE[r.k].res; }
// минимальный уровень кирки: камень и железо — любая (деревянная), золото — каменная (2), изумруды — железная (3), алмазы — изумрудная (5), обсидиан — алмазная (6)
export const PICK_NEED = { gold_ore: 2, emerald_ore: 3, diamond: 5, obsidian: 6 };
export function pickNeed(r) { const res = nodeRes(r); return PICK_NEED[res] || 1; }
export const PICK_NEED_NAME = { 2: 'каменная', 3: 'железная', 5: 'изумрудная', 6: 'алмазная' };

// ---------------------------------------------------------------- Печи и плавка
export const FUEL = { coal: 3, wood: 1 };
export const SMELT = {
  iron: { name: 'Железо', in: { iron_ore: 1 }, out: 'iron', time: 6 },
  gold: { name: 'Золото', in: { gold_ore: 1 }, out: 'gold', time: 8 },
  emerald: { name: 'Изумруд', in: { emerald_ore: 1 }, out: 'emerald', time: 10 },
  coal: { name: 'Уголь', in: { stone: 1, wood: 1 }, out: 'coal', time: 5, noFuel: true },
  // Горн — сплавы тритониума, флюрита, цинубия и акурагнея
  fluorite: { name: 'Флюрит', in: { tritonium: 8 }, out: 'fluorite', time: 180, noFuel: true, forge: true },
  cinubium: { name: 'Цинубий', in: { tritonium: 4, fluorite: 3 }, out: 'cinubium', time: 180, noFuel: true, forge: true },
  akuragney: { name: 'Акурагней', in: { tritonium: 5, fluorite: 2, cinubium: 1 }, out: 'akuragney', time: 240, noFuel: true, forge: true }
};
export const HEAL_PER_FOOD = 5;       // HP за 1 ед. еды
export const BANDAGE_CD = 3;          // общий кулдаун бинтов на игрока, с (не на юнита)
export const HAND_WOOD_RATE = 0.45;   // голыми руками по дереву
export const HAND_FOOD_RATE = 1.0;    // ягоды руками
export const COOP_BONUS = 0.15;       // «Новая игра»: +15% к каждому за каждого дополнительного работника
export const COOP_MAX = 1.75;
export const BASE_BAG = 10;           // «Новая игра»: вместимость рук без рюкзака 10 (было 8)
export const PROCESS_RATE = { wood: 25, stone: 15, iron: 7.5, food: 31, iron_ore: 11, emerald: 0.31, obsidian: 0.5 };
// конец вайпа (по умолчанию 12.12.2026 14:00 МСК = 11:00 UTC, смертоносный бой 14:00-15:00 МСК); на сервере можно задать переменной WIPE_END
export const WIPE_END = Date.UTC(2026, 11, 12, 11, 0, 0);

// ---------------------------------------------------------------- Карта (вайп 2: ×1.7 больше = 2688x2688)
export const WORLD_SIZE = 2688;       // кратно HM_STEP * 32 (192) и 128
export const POS_SCALE = 20;          // шаг 0.05 блока в Uint16 бинарного пакета (до 3276.75 бл.)
export const BASE_MIN_DIST = 100;

// ==== Территории: влияние от построек и ядра; зоны НЕ эксклюзивные (задачник шаг 7) ====
export const TERR = {
  R_BUILD: 40,        // зона влияния обычной построенной постройки
  R_BUILD_CORE: 120,  // зона влияния ядра на 1 ур. (растёт +10/ур. как buildRadius)
  R_BAN: 30,          // буфер: вся площадь не ближе R_BAN к вражеской постройке/ядру
  R_CORE: 60,         // защищённая зона ядра (базы); строить внутри могут владелец и союзники
  CORE_CAP: 0.45,     // R_core не больше этой доли дистанции до ближайшего чужого ядра
  MIN_BASE_DIST: 130, // мин. дистанция НОВЫХ баз (2*R_core + запас); существующие не трогает
  MAX_LVL: 25,        // макс. уровень базы: дистанция новых баз считается по зонам этого уровня
};

// Чистая проверка территории: samples — [x,z,...] углы+грани пятна; mine — зоны влияния
// своих/союзных построек {x,z,r}; foes — вражеские {x,z,r,coreR} (coreR>0 только у ядра,
// уже урезанный по CORE_CAP). Возвращает null или строку-причину отказа.
export function territoryErr(samples, mine, foes) {
  // сначала конкретные запреты (2b/2c) — они понятнее «вне территории» (2a)
  for (const f of foes) {
    let inside = false, banned = false;
    for (let k = 0; k < samples.length; k += 2) {
      const dx = samples[k] - f.x, dz = samples[k + 1] - f.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (f.coreR > 0 && d < f.coreR) { inside = true; break; }
      if (d - f.r < TERR.R_BAN) banned = true;
    }
    if (inside) return 'В защищённой зоне чужого ядра';
    if (banned) return 'Слишком близко к вражеской постройке (буфер ' + TERR.R_BAN + ' бл.)';
  }
  let ok = false;
  for (let i = 0; i < mine.length && !ok; i++) {
    const z = mine[i];
    for (let k = 0; k < samples.length; k += 2) {
      if ((samples[k] - z.x) * (samples[k] - z.x) + (samples[k + 1] - z.z) * (samples[k + 1] - z.z) <= z.r * z.r) { ok = true; break; }
    }
  }
  if (!ok) return 'Вне вашей территории — стройте рядом со своими постройками или ядром';
  return null;
}
export const BUILD_RADIUS = 120;      // постройки вокруг базы (1 уровень), см. buildRadius()
// радиус строительства растёт с уровнем базы: 120 на 1 ур., +10/ур. -> 360 на 25-м (0.16.3+: было +25/ур. и 720 — вдвое больше)
export function buildRadius(l) { return 120 + (Math.max(1, Math.min(BASE_MAX_LEVEL, l || 1)) - 1) * 10; }
export const WAREHOUSE_RADIUS = 75;   // максимальный радиус складов (база 25 ур.), см. whRadius()
export const ORE_RESPAWN_MIN = 15 * 60;
export const ORE_RESPAWN_MAX = 60 * 60;

// ---------------------------------------------------------------- Ресурсные объекты
export const K = { OAK: 0, PINE: 1, BIRCH: 2, ANCIENT: 3, ROCK: 4, IRON: 5, GOLD: 6, BUSH: 7, MINE: 8, SAPLING: 9, EMERALD: 10, DIAMOND: 11, OBSIDIAN: 12 };
export const NODE = {
  0: { name: 'Дуб', res: 'wood', amount: 60, r: 1.5, workers: 3 },
  1: { name: 'Сосна', res: 'wood', amount: 45, r: 1.2, workers: 3 },
  2: { name: 'Берёза', res: 'wood', amount: 30, r: 1.0, workers: 2 },
  3: { name: 'Древний исполин', res: 'wood', amount: 180, r: 2.4, workers: 5 },
  4: { name: 'Валун', res: 'stone', amount: 120, r: 1.8, workers: 3, pick: true },
  5: { name: 'Железная жила', res: 'iron_ore', amount: 90, r: 1.6, workers: 3, pick: true },
  6: { name: 'Золотая жила', res: 'gold_ore', amount: 60, r: 1.5, workers: 3, pick: true },
  7: { name: 'Ягодный куст', res: 'food', amount: 30, r: 1.0, workers: 2 },
  8: { name: 'Шахта', res: 'stone', amount: 3000, r: 9, workers: 8, pick: true },
  9: { name: 'Саженец', res: null, amount: 0, r: 0.6, workers: 0 },
  10: { name: 'Изумрудная жила', res: 'emerald_ore', amount: 50, r: 1.5, workers: 3, pick: true },
  11: { name: 'Алмазная жила', res: 'diamond', amount: 40, r: 1.5, workers: 3, pick: true },
  12: { name: 'Обсидиановая жила', res: 'obsidian', amount: 75, r: 1.7, workers: 3, pick: true }
};
export const DIAMOND_NODES = 16;     // больше алмазных жил под увеличенную карту
export const OBSIDIAN_NODES = 42;    // жилы обсидиана только в горах
export const OBSIDIAN_MINES = 5;     // 5 обсидиановых шахт на всю карту
export const BUSH_REGROW = 0;        // ягодные кусты не отрастают: собранный куст исчезает
export const SAPLING_GROW = 200;     // секунд («Новая игра»: быстрее)
export const MINE_REGEN = 5;         // 1 ед. за N секунд
export const MINE_MIN_FILL = 0.25;   // шахту начинают копать с 25% запаса
export const MINE_AMOUNT = { stone: 3000, iron: 2000, gold: 1200, emerald: 900, diamond: 400, obsidian: 1500 };
export function isDigMine(type) { return !!(BUILDINGS[type] && BUILDINGS[type].dig); }
export function digMineAmount(ore, type = 'mine_dig') {
  const d = BUILDINGS[type] && BUILDINGS[type].dig;
  const mul = d && typeof d === 'object' && d.mul ? d.mul : 0.6;
  return Math.round((MINE_AMOUNT[ore] || MINE_AMOUNT.stone) * mul);
}
export const MINE_REGEN_ORE = { emerald: 20, diamond: 90, obsidian: 25 };
export const MINE_ORE_NAME = { stone: 'камень', iron: 'железная руда', gold: 'золотая руда', emerald: 'изумрудная руда', diamond: 'алмазы', obsidian: 'обсидиан' };

// ---------------------------------------------------------------- База (вайп 2: 25 уровней, +15% стоимость всех уровней)
export const BASE_MAX_LEVEL = 25;
export function baseHP(l) { return l <= 10 ? 15000 * l : 150000 + (l - 10) * 30000; }
export function basePop(l) { const lv = Math.max(1, Math.min(BASE_MAX_LEVEL, l || 1)); return Math.round(10 + (lv - 1) * 490 / (BASE_MAX_LEVEL - 1)); }
export function baseTargets(l) { return l <= 15 ? Math.round(3 + (l - 1) * 54 / 14) : 57 + (l - 15) * 4; }
export function baseUpgradeCost(toLevel) {
  const raw = toLevel <= 15
    ? 80 * Math.pow(1.5, toLevel - 2)
    : 80 * Math.pow(1.5, 13) * Math.pow(1.24, toLevel - 15);
  return { gold: Math.round(raw * 1.15 / 10) * 10 };
}
export const BASE_RADIUS = 6;
// время строительства улучшения базы одним строителем (секунды); несколько строителей ускоряют
const UPG_TIME = [0, 0, 15, 30, 180, 240, 300, 390, 480, 600, 720, 840, 960, 1080, 1200, 1500, 1620, 1740, 1860, 1980, 2100, 2220, 2340, 2460, 2580, 2700];
export function baseUpgradeTime(toLevel) { return UPG_TIME[Math.max(2, Math.min(BASE_MAX_LEVEL, toLevel))]; }
// радиус вокруг базы, в котором можно ставить склады: 15 на 1 ур. -> 50 на 15-м -> 75 на 25-м
export function whRadius(l) { return Math.round(15 + (Math.max(1, Math.min(BASE_MAX_LEVEL, l || 1)) - 1) * 2.5); }

// ---------------------------------------------------------------- Классы юнитов
export const UNIT_CLASS = {
  normal:    { name: 'Юнит', prefix: '', hp: 100, gather: 1, dmg: 0, scale: 1, speed: 7, cost: { food: 30 }, time: 12, level: 1, noTools: false },
  brute:     { name: 'Громила', prefix: 'Громила', hp: 200, gather: 1.5, dmg: 0.10, scale: 1.5, speed: 6.6, cost: { food: 120, gold: 150 }, time: 40, level: 5, noTools: true },
  leader:    { name: 'Вожак', prefix: 'Вожак', hp: 250, gather: 2, dmg: 0.20, scale: 2, speed: 6.6, cost: { food: 300, gold: 600 }, time: 75, level: 10, noTools: true },
  boss:      { name: 'Главарь', prefix: 'Главарь', hp: 400, gather: 3, dmg: 0.30, scale: 3, speed: 6.4, cost: { food: 800, gold: 2500 }, time: 150, level: 15, noTools: true },
  general:   { name: 'Генерал', prefix: 'Генерал', hp: 800, gather: 3.5, dmg: 0.404, scale: 2.7, widthScale: 3.15, speed: 6.5, cost: { food: 1600, gold: 4800 }, time: 180, level: 20, noTools: true, maxMinis: 3, miniCd: 60 },
  commander: { name: 'Главнокомандующий', prefix: 'Главноком.', hp: 800, gather: 4.0, dmg: 1.4, scale: 3.4, speed: 6.4, cost: { food: 2500, gold: 8000 }, time: 210, level: 25, noTools: true, idleGold: 100, idleGoldEvery: 120 },
  mini:      { name: 'Мини-воин', prefix: 'Мини', hp: 55, gather: 0.5, dmg: 0, baseDmg: 10, scale: 0.72, speed: 12.5, cost: {}, time: 0, level: 99, noTools: true, summon: true, pop: 0 }
};
export const UNIT_RADIUS = 0.45;
export const HAND_DAMAGE = 6;
export const ATTACK_INTERVAL = 1.0;
export const MELEE_REACH = 0.9;
export const GUARD_RADIUS = 16;

// ---------------------------------------------------------------- Предметы (распределены под 25 уровней базы)
// slot: hand | armor | pack | feet | item
export const ITEMS = {
  wood_pickaxe:       { name: 'Деревянная кирка', slot: 'hand', kind: 'pickaxe', tier: 1, mul: 1.0, dmg: 7, mat: 'wood', cost: { wood: 30 }, lvl: 1 },
  stone_pickaxe:      { name: 'Каменная кирка', slot: 'hand', kind: 'pickaxe', tier: 2, mul: 1.4, dmg: 9, mat: 'stone', cost: { wood: 30, stone: 40 }, lvl: 1 },
  iron_pickaxe:       { name: 'Железная кирка', slot: 'hand', kind: 'pickaxe', tier: 3, mul: 1.9, dmg: 12, mat: 'iron', cost: { wood: 40, iron: 40 }, lvl: 3 },
  gold_pickaxe:       { name: 'Золотая кирка', slot: 'hand', kind: 'pickaxe', tier: 4, mul: 2.5, dmg: 15, mat: 'gold', cost: { wood: 40, iron: 30, gold: 40 }, lvl: 5 },
  emerald_pickaxe:    { name: 'Изумрудная кирка', slot: 'hand', kind: 'pickaxe', tier: 5, mul: 3.2, dmg: 19, mat: 'emerald', cost: { wood: 40, iron: 30, emerald: 25 }, lvl: 9 },
  diamond_pickaxe:    { name: 'Алмазная кирка', slot: 'hand', kind: 'pickaxe', tier: 6, mul: 4.0, dmg: 24, mat: 'diamond', cost: { wood: 50, gold: 30, diamond: 20 }, lvl: 11 },
  tritonium_pickaxe:  { name: 'Тритониевая кирка', slot: 'hand', kind: 'pickaxe', tier: 7, mul: 5.0, dmg: 30, mat: 'tritonium', cost: { tritonium: 3, wood: 60 }, lvl: 14 },
  fluorite_pickaxe:   { name: 'Флюритовая кирка', slot: 'hand', kind: 'pickaxe', tier: 8, mul: 6.4, dmg: 38, mat: 'fluorite', cost: { fluorite: 1, tritonium: 2, wood: 80 }, lvl: 18 },
  cinubium_pickaxe:   { name: 'Цинубиевая кирка', slot: 'hand', kind: 'pickaxe', tier: 9, mul: 8.0, dmg: 50, mat: 'cinubium', cost: { cinubium: 1, wood: 100 }, lvl: 21 },
  akuragney_pickaxe:  { name: 'Акурагнеивая кирка', slot: 'hand', kind: 'pickaxe', tier: 10, mul: 10.2, dmg: 66, mat: 'akuragney', cost: { akuragney: 1, cinubium: 1, wood: 120 }, lvl: 24 },

  wood_axe:           { name: 'Деревянный топор', slot: 'hand', kind: 'axe', tier: 1, mul: 1.0, dmg: 8, mat: 'wood', cost: { wood: 25 }, lvl: 1 },
  stone_axe:          { name: 'Каменный топор', slot: 'hand', kind: 'axe', tier: 2, mul: 1.4, dmg: 10, mat: 'stone', cost: { wood: 25, stone: 35 }, lvl: 1 },
  iron_axe:           { name: 'Железный топор', slot: 'hand', kind: 'axe', tier: 3, mul: 1.9, dmg: 13, mat: 'iron', cost: { wood: 35, iron: 35 }, lvl: 3 },
  gold_axe:           { name: 'Золотой топор', slot: 'hand', kind: 'axe', tier: 4, mul: 2.5, dmg: 16, mat: 'gold', cost: { wood: 35, iron: 25, gold: 35 }, lvl: 5 },
  emerald_axe:        { name: 'Изумрудный топор', slot: 'hand', kind: 'axe', tier: 5, mul: 3.2, dmg: 20, mat: 'emerald', cost: { wood: 35, iron: 25, emerald: 20 }, lvl: 9 },
  diamond_axe:        { name: 'Алмазный топор', slot: 'hand', kind: 'axe', tier: 6, mul: 4.0, dmg: 25, mat: 'diamond', cost: { wood: 45, gold: 25, diamond: 16 }, lvl: 11 },
  tritonium_axe:      { name: 'Тритониевый топор', slot: 'hand', kind: 'axe', tier: 7, mul: 5.0, dmg: 31, mat: 'tritonium', cost: { tritonium: 3, wood: 50 }, lvl: 14 },
  fluorite_axe:       { name: 'Флюритовый топор', slot: 'hand', kind: 'axe', tier: 8, mul: 6.4, dmg: 39, mat: 'fluorite', cost: { fluorite: 1, tritonium: 2, wood: 70 }, lvl: 18 },
  cinubium_axe:       { name: 'Цинубиевый топор', slot: 'hand', kind: 'axe', tier: 9, mul: 8.0, dmg: 52, mat: 'cinubium', cost: { cinubium: 1, wood: 90 }, lvl: 21 },
  akuragney_axe:      { name: 'Акурагнеивый топор', slot: 'hand', kind: 'axe', tier: 10, mul: 10.2, dmg: 68, mat: 'akuragney', cost: { akuragney: 1, cinubium: 1, wood: 110 }, lvl: 24 },

  wood_sword:         { name: 'Деревянный меч', slot: 'hand', kind: 'sword', tier: 1, dmg: 10, mat: 'wood', cost: { wood: 35 }, lvl: 1 },
  stone_sword:        { name: 'Каменный меч', slot: 'hand', kind: 'sword', tier: 2, dmg: 15, mat: 'stone', cost: { wood: 15, stone: 40 }, lvl: 1 },
  iron_sword:         { name: 'Железный меч', slot: 'hand', kind: 'sword', tier: 3, dmg: 22, mat: 'iron', cost: { wood: 15, iron: 45 }, lvl: 3 },
  gold_sword:         { name: 'Золотой меч', slot: 'hand', kind: 'sword', tier: 4, dmg: 30, mat: 'gold', cost: { iron: 30, gold: 50 }, lvl: 5 },
  emerald_sword:      { name: 'Изумрудный меч', slot: 'hand', kind: 'sword', tier: 5, dmg: 40, mat: 'emerald', cost: { iron: 30, emerald: 30 }, lvl: 9 },
  diamond_sword:      { name: 'Алмазный меч', slot: 'hand', kind: 'sword', tier: 6, dmg: 52, mat: 'diamond', cost: { gold: 30, diamond: 24 }, lvl: 12 },
  tritonium_sword:    { name: 'Тритониевый меч', slot: 'hand', kind: 'sword', tier: 7, dmg: 66, mat: 'tritonium', cost: { tritonium: 4, wood: 50 }, lvl: 15 },
  fluorite_sword:     { name: 'Флюритовый меч', slot: 'hand', kind: 'sword', tier: 8, dmg: 86, mat: 'fluorite', cost: { fluorite: 1, tritonium: 3, wood: 60 }, lvl: 19 },
  cinubium_sword:     { name: 'Цинубиевый меч', slot: 'hand', kind: 'sword', tier: 9, dmg: 110, mat: 'cinubium', cost: { cinubium: 1, fluorite: 1, wood: 60 }, lvl: 22 },
  akuragney_sword:    { name: 'Акурагнеивый меч', slot: 'hand', kind: 'sword', tier: 10, dmg: 142, mat: 'akuragney', cost: { akuragney: 1, cinubium: 1, wood: 80 }, lvl: 25 },

  short_bow:          { name: 'Короткий лук', slot: 'hand', kind: 'bow', tier: 1, dmg: 8, range: 20, mat: 'wood', cost: { wood: 50 }, lvl: 1 },
  composite_bow:      { name: 'Составной лук', slot: 'hand', kind: 'bow', tier: 2, dmg: 12, range: 24, mat: 'iron', cost: { wood: 60, iron: 25 }, lvl: 3 },
  long_bow:           { name: 'Длинный лук', slot: 'hand', kind: 'bow', tier: 3, dmg: 17, range: 28, mat: 'gold', cost: { wood: 80, iron: 30, gold: 20 }, lvl: 5 },

  wood_armor:         { name: 'Деревянная броня', slot: 'armor', kind: 'armor', tier: 1, reduce: 0.15, mat: 'wood', cost: { wood: 60 }, lvl: 1 },
  iron_armor:         { name: 'Железная броня', slot: 'armor', kind: 'armor', tier: 2, reduce: 0.30, mat: 'iron', cost: { wood: 20, iron: 80 }, lvl: 3 },
  gold_armor:         { name: 'Золотая броня', slot: 'armor', kind: 'armor', tier: 3, reduce: 0.42, mat: 'gold', cost: { iron: 40, gold: 80 }, lvl: 5 },
  emerald_armor:      { name: 'Изумрудная броня', slot: 'armor', kind: 'armor', tier: 4, reduce: 0.54, mat: 'emerald', cost: { iron: 40, emerald: 50 }, lvl: 9 },
  diamond_armor:      { name: 'Алмазная броня', slot: 'armor', kind: 'armor', tier: 5, reduce: 0.65, mat: 'diamond', cost: { gold: 40, diamond: 40 }, lvl: 12 },
  tritonium_armor:    { name: 'Тритониевая броня', slot: 'armor', kind: 'armor', tier: 6, reduce: 0.74, mat: 'tritonium', cost: { tritonium: 5 }, lvl: 15 },
  fluorite_armor:     { name: 'Флюритовая броня', slot: 'armor', kind: 'armor', tier: 7, reduce: 0.81, mat: 'fluorite', cost: { fluorite: 2, tritonium: 2 }, lvl: 19 },
  cinubium_armor:     { name: 'Цинубиевая броня', slot: 'armor', kind: 'armor', tier: 8, reduce: 0.87, mat: 'cinubium', cost: { cinubium: 2, fluorite: 1 }, lvl: 22 },
  akuragney_armor:    { name: 'Акурагниевая броня', slot: 'armor', kind: 'armor', tier: 9, reduce: 0.92, mat: 'akuragney', cost: { akuragney: 2, cinubium: 1 }, lvl: 25 },

  small_pack:         { name: 'Малый рюкзак', slot: 'pack', kind: 'pack', tier: 1, cap: 25, cost: { wood: 20 }, lvl: 1 },
  medium_pack:        { name: 'Средний рюкзак', slot: 'pack', kind: 'pack', tier: 2, cap: 50, cost: { wood: 40, iron: 10 }, lvl: 2 },
  large_pack:         { name: 'Большой рюкзак', slot: 'pack', kind: 'pack', tier: 3, cap: 90, cost: { wood: 60, iron: 30 }, lvl: 4 },
  huge_pack:          { name: 'Огромный рюкзак', slot: 'pack', kind: 'pack', tier: 4, cap: 150, cost: { wood: 80, iron: 50, gold: 20 }, lvl: 7 },
  tritonium_pack:     { name: 'Тритониевый рюкзак', slot: 'pack', kind: 'pack', tier: 5, cap: 500, cost: { tritonium: 4 }, lvl: 14 },
  fluorite_pack:      { name: 'Флюритовый рюкзак', slot: 'pack', kind: 'pack', tier: 6, cap: 850, mat: 'fluorite', cost: { fluorite: 1, tritonium: 3 }, lvl: 18 },
  cinubium_pack:      { name: 'Цинубиевый рюкзак', slot: 'pack', kind: 'pack', tier: 7, cap: 1300, mat: 'cinubium', cost: { cinubium: 1, fluorite: 1 }, lvl: 21 },
  akuragney_pack:     { name: 'Акурагнеивый рюкзак', slot: 'pack', kind: 'pack', tier: 8, cap: 2000, mat: 'akuragney', cost: { akuragney: 1, cinubium: 1 }, lvl: 24 },
  sapling:            { name: 'Саженец', slot: 'item', kind: 'sapling', cost: { wood: 15 }, lvl: 1 },
  // удочки: вылавливают валюту своего материала (случайное количество); перезарядка — см. fishEvery()
  wood_rod:         { name: 'Деревянная удочка', slot: 'hand', kind: 'rod', tier: 1, mat: 'wood', catch: [10, 50], dmg: 5, cost: { wood: 40 }, lvl: 1 },
  stone_rod:        { name: 'Каменная удочка', slot: 'hand', kind: 'rod', tier: 2, mat: 'stone', catch: [10, 15], dmg: 6, cost: { wood: 25, stone: 45 }, lvl: 2 },
  iron_rod:         { name: 'Железная удочка', slot: 'hand', kind: 'rod', tier: 3, mat: 'iron', catch: [5, 30], dmg: 7, cost: { wood: 30, iron: 60 }, lvl: 4 },
  gold_rod:         { name: 'Золотая удочка', slot: 'hand', kind: 'rod', tier: 4, mat: 'gold', catch: [3, 20], dmg: 8, cost: { iron: 40, gold: 120 }, lvl: 6 },
  emerald_rod:      { name: 'Изумрудная удочка', slot: 'hand', kind: 'rod', tier: 5, mat: 'emerald', catch: [1, 5], dmg: 9, cost: { gold: 60, emerald: 60 }, lvl: 10 },
  diamond_rod:      { name: 'Алмазная удочка', slot: 'hand', kind: 'rod', tier: 6, mat: 'diamond', catch: [1, 5], dmg: 10, cost: { diamond: 50 }, lvl: 12 },
  // бинт — мгновенно и полностью лечит одного выбранного юнита
  bandage:          { name: 'Бинт', slot: 'item', kind: 'bandage', cost: { food: 1000 }, lvl: 1 },
  // плетёные шлёпанцы — отдельный слот «ноги», +15% к скорости; всего не больше 10 пар
  wicker_slippers:  { name: 'Плетёные шлёпанцы', slot: 'feet', kind: 'feet', speed: 0.15, mat: 'wood', cost: { tritonium: 1, diamond: 750, gold: 800, emerald: 750 }, lvl: 1, max: 10 }
};
export const BANDAGE_HEAL = 'full';
export const SLIPPERS_MAX = 10;
export const FISH_EVERY = 15;
export const FISH_CD = { diamond: 180, emerald: 120, gold: 60 };
export function fishEvery(id) { const it = ITEMS[id]; return (it && FISH_CD[it.mat]) || FISH_EVERY; }
// Материалы, которые создаются на верстаке и хранятся на складах (как валюта)
export const CRAFT_RES = {
  gunpowder: { name: 'Порох', cost: { wood: 4, stone: 4, iron: 2 }, out: 5, lvl: 1 },
  tritonium: { name: 'Тритониум', cost: { diamond: 75, emerald: 280, gold: 375, iron: 750, stone: 2250 }, out: 1, lvl: 13 },
  firestone: { name: 'Горючий камень', cost: { coal: 3, stone: 20, gunpowder: 3 }, out: 1, lvl: 8 },
  boulder:   { name: 'Каменный снаряд', cost: { stone: 100 }, out: 1, lvl: 8 }
};
export const MAT_COLOR = { wood: 0xa0703c, stone: 0x8e8e88, iron: 0xc9ced6, gold: 0xf2c24a, emerald: 0x2fcf7a, diamond: 0x8be9f5, obsidian: 0x3b1f5e, tritonium: 0x9b6bff, fluorite: 0xff6fb5, cinubium: 0x2f7dff, akuragney: 0xff1744 };
// цвета ресурсов (добыча на земле, искры, рюкзаки)
export const RES_COLOR = { gold: 0xf2c24a, wood: 0xa0703c, stone: 0x9b9a93, iron: 0xc9ced6, food: 0xd23a4a, iron_ore: 0xb5683c, gold_ore: 0xd9b24a, coal: 0x2e2c2a, emerald_ore: 0x4f8f62, emerald: 0x2fcf7a, diamond: 0x8be9f5, obsidian: 0x4b2478, gunpowder: 0x3d3a35, tritonium: 0x9b6bff, fluorite: 0xff6fb5, cinubium: 0x2f7dff, akuragney: 0xff1744, firestone: 0xe0592a, boulder: 0x8a8780 };

// ---------------------------------------------------------------- Постройки
// shape: 'circle' (r) | 'rect' (w,d)
export const BUILDINGS = {
  workbench: { name: 'Верстак', cat: 'economy', cost: { wood: 40 }, hp: 700, shape: 'rect', w: 4.4, d: 2.8, r: 2.6, time: 12, lvl: 1, height: 2.7, workbench: true },
  furnace_basic:    { name: 'Простая печь', cat: 'economy', cost: { stone: 40 }, hp: 1200, shape: 'circle', r: 1.9, time: 15, lvl: 1, height: 3.9, furnace: { speed: 1, fuel: 3 } },
  furnace_improved: { name: 'Улучшенная печь', cat: 'economy', cost: { stone: 120, iron: 30 }, hp: 2500, shape: 'rect', w: 4.4, d: 3.6, r: 2.9, time: 30, lvl: 3, height: 5.6, furnace: { speed: 1.8, fuel: 2 } },
  furnace_fast:     { name: 'Быстрая печь', cat: 'economy', cost: { stone: 220, iron: 80, gold: 30 }, hp: 4500, shape: 'circle', r: 3.0, time: 45, lvl: 6, height: 6.8, furnace: { speed: 3.2, fuel: 1 } },
  // Горны — сплавляют тритониум во флюрит, цинубий и акурагней
  forge_1: { name: 'Горн', cat: 'economy', cost: { stone: 800, iron: 400, gold: 200 }, hp: 5000, shape: 'rect', w: 4.6, d: 4.2, r: 3.1, time: 60, lvl: 13, height: 4.2, furnace: { speed: 1, fuel: 0, forge: true } },
  forge_2: { name: 'Кузнечный горн', cat: 'economy', cost: { stone: 1500, iron: 1000, gold: 500, emerald: 50 }, hp: 8000, shape: 'rect', w: 5.2, d: 4.6, r: 3.5, time: 90, lvl: 17, height: 5, furnace: { speed: 1.5, fuel: 0, forge: true } },
  forge_3: { name: 'Древний горн', cat: 'economy', cost: { stone: 3000, iron: 2500, gold: 1200, diamond: 100, obsidian: 40 }, hp: 12000, shape: 'circle', r: 3.4, time: 120, lvl: 20, height: 6.4, furnace: { speed: 3, fuel: 0, forge: true } },
  wh_wood:     { name: 'Деревянный склад', cat: 'storage', cost: { wood: 150 }, hp: 2500, cap: 600, shape: 'rect', w: 7, d: 6, r: 4.2, time: 30, lvl: 1, warehouse: true, height: 5 },
  wh_stone:    { name: 'Каменный склад', cat: 'storage', cost: { wood: 120, stone: 300 }, hp: 8000, cap: 1800, shape: 'rect', w: 8, d: 7, r: 4.8, time: 60, lvl: 3, warehouse: true, height: 6 },
  wh_iron:     { name: 'Железный склад', cat: 'storage', cost: { stone: 300, iron: 300 }, hp: 20000, cap: 5000, shape: 'rect', w: 9, d: 8, r: 5.4, time: 90, lvl: 6, warehouse: true, height: 7 },
  wh_obsidian: { name: 'Обсидиановый склад', cat: 'storage', cost: { stone: 400, iron: 200, obsidian: 216 }, hp: 40000, cap: 20000, shape: 'rect', w: 10, d: 9, r: 6.0, time: 120, lvl: 16, warehouse: true, height: 8 },
  farm:      { name: 'Ферма', cat: 'economy', cost: { wood: 80 }, hp: 800, shape: 'rect', w: 9, d: 9, r: 5.5, time: 25, lvl: 1, height: 1.2, foodEvery: 3, food: 1 },
  farm_good: { name: 'Хорошая ферма', cat: 'economy', cost: { wood: 160, stone: 60 }, hp: 1400, shape: 'rect', w: 9, d: 9, r: 5.5, time: 40, lvl: 4, height: 1.2, foodEvery: 3, food: 2 },
  farm_best: { name: 'Богатая ферма', cat: 'economy', cost: { wood: 260, stone: 120, iron: 40 }, hp: 2200, shape: 'rect', w: 9, d: 9, r: 5.5, time: 60, lvl: 8, height: 1.2, foodEvery: 3, food: 3 },
  wall_stone:    { name: 'Каменная стена', cat: 'defense', cost: { stone: 25 }, hp: 1500, shape: 'rect', w: 4, d: 1.2, r: 2.1, time: 8, lvl: 2, height: 3.2, support: true },
  wall_iron:     { name: 'Железная стена', cat: 'defense', cost: { stone: 10, iron: 20 }, hp: 3500, shape: 'rect', w: 4, d: 1.2, r: 2.1, time: 12, lvl: 7, height: 3.4, support: true },
  wall_obsidian: { name: 'Обсидиановая стена', cat: 'defense', cost: { stone: 20, obsidian: 15 }, hp: 7200, shape: 'rect', w: 4, d: 1.2, r: 2.1, time: 18, lvl: 16, height: 3.8, support: true },
  gate:          { name: 'Ворота', cat: 'defense', cost: { wood: 30, stone: 45 }, hp: 2000, shape: 'rect', w: 4.4, d: 1.4, r: 2.3, time: 15, lvl: 2, height: 4, gate: true },
  gate_iron:     { name: 'Железные ворота', cat: 'defense', cost: { stone: 40, iron: 90 }, hp: 6000, shape: 'rect', w: 4.4, d: 1.4, r: 2.3, time: 25, lvl: 6, height: 4.2, gate: true },
  gate_obsidian: { name: 'Обсидиановые ворота', cat: 'defense', cost: { stone: 60, iron: 40, obsidian: 45 }, hp: 12000, shape: 'rect', w: 4.4, d: 1.4, r: 2.3, time: 35, lvl: 16, height: 4.5, gate: true },
  tower:     { name: 'Сторожевая башня', cat: 'defense', cost: { wood: 80, stone: 120 }, hp: 3000, shape: 'circle', r: 2.2, time: 30, lvl: 3, height: 7, climb: true, support: true, slots: 4 },
  // шипы — полоса как у стены (4 × 1.4), прилипают к стенам и друг к другу
  spikes:    { name: 'Деревянные шипы', cat: 'defense', cost: { wood: 35 }, hp: 700, shape: 'rect', w: 4, d: 1.4, r: 2.2, time: 7, lvl: 1, height: 1.3, passable: true, dps: 12 },
  // платформы — второй ярус: ставятся на высоте (на стены, в линию стен или свободно), по ним ходят и на них строят
  platform_stone: { name: 'Каменная платформа', cat: 'defense', cost: { stone: 60 }, hp: 2500, shape: 'rect', w: 4, d: 4, r: 2.6, time: 18, lvl: 4, height: 3.2, deck: true, support: true, climbLadder: true },
  platform_iron:  { name: 'Железная платформа', cat: 'defense', cost: { stone: 20, iron: 50 }, hp: 5000, shape: 'rect', w: 4, d: 4, r: 2.6, time: 24, lvl: 8, height: 3.2, deck: true, support: true, climbLadder: true },
  // настил без ножек: кладётся только сверху на стену или платформу
  platform_slab:  { name: 'Настил без опор', cat: 'defense', cost: { stone: 40 }, hp: 2000, shape: 'rect', w: 4, d: 4, r: 2.6, time: 12, lvl: 4, height: 0.4, deck: true, support: true, climbLadder: true, legless: true },
  platform_slab_iron: { name: 'Железный настил без опор', cat: 'defense', cost: { stone: 10, iron: 45 }, hp: 4500, shape: 'rect', w: 4, d: 4, r: 2.6, time: 16, lvl: 7, height: 0.4, deck: true, support: true, climbLadder: true, legless: true, iron: true },
  ladder:    { name: 'Лестница', cat: 'defense', cost: { wood: 15 }, hp: 300, shape: 'rect', w: 1.2, d: 1.6, r: 0.9, time: 5, lvl: 2, height: 3.4, needSupport: true, ladder: true, passable: true },
  bridge:    { name: 'Мост', cat: 'economy', cost: { wood: 3 }, perBlocks: 1, hp: 1500, lvl: 1, bridge: true, time: 10, height: 0.5 },
  // горная лестница: от подножия до верха склона — без неё на гору не подняться (спускаться можно и так)
  mtn_ladder: { name: 'Горная лестница', cat: 'economy', cost: { wood: 4, stone: 1 }, perBlocks: 1, hp: 1200, lvl: 2, bridge: true, lad: true, time: 10, height: 0.4 },
  cannon:    { name: 'Пушка', cat: 'defense', cost: { wood: 40, stone: 40, iron: 120 }, hp: 1500, shape: 'circle', r: 1.6, time: 35, lvl: 6, height: 1.6, cannon: true, range: 45, reload: 3.5 },
  // 0.16: катапульта — в 3 раза дороже пушки, большая, стреляет горючими камнями или каменными снарядами; нужен 1 юнит-наводчик
  catapult:  { name: 'Катапульта', cat: 'defense', cost: { wood: 320, stone: 160, iron: 60, gold: 60 }, hp: 2600, shape: 'rect', w: 4.2, d: 5.4, r: 3.4, time: 60, lvl: 8, height: 3.4, catapult: true, range: 58, reload: 7.5 },
  // 0.16: балка — сваи в реке: ставятся только в воду, верх — на уровне воды; на балки кладут настил
  pile:      { name: 'Балка', cat: 'defense', cost: { wood: 40, stone: 10 }, hp: 1200, shape: 'rect', w: 1.4, d: 1.4, r: 1, time: 8, lvl: 4, height: 0, pile: true, support: true },
  mine_dig:   { name: 'Своя шахта', cat: 'economy', cost: { gold: 3000 }, hp: 2000, shape: 'circle', r: 9, time: 90, lvl: 4, dig: { tier: 1, mul: 0.6 } },
  mine_dig_2: { name: 'Богатая шахта', cat: 'economy', cost: { gold: 7000 }, hp: 3500, shape: 'circle', r: 9, time: 120, lvl: 8, dig: { tier: 2, mul: 1.55 } },
  mine_dig_3: { name: 'Великая шахта', cat: 'economy', cost: { gold: 12000 }, hp: 5000, shape: 'circle', r: 9, time: 150, lvl: 12, dig: { tier: 3, mul: 2.4 } },
  path:      { name: 'Тропинка', cat: 'economy', cost: { gold: 1 }, perBlocks: 2, lvl: 1, path: true, removed: true },   // убрана (старые сохранения)
  // медпункт: свои юниты в радиусе 50 блоков лечатся на 1 HP/с, пока их не бьют
  medic:     { name: 'Медпункт', cat: 'economy', cost: { wood: 200, stone: 150, food: 100 }, hp: 3000, shape: 'rect', w: 6, d: 5, r: 3.6, time: 40, lvl: 3, height: 4, medic: { radius: 50, hps: 1, calm: 3 } },
  // аванпост — дополнительная точка базы: вокруг него можно строить (радиус — половина радиуса базы)
  outpost:   { name: 'Аванпост', cat: 'storage', cost: { gold: 30000 }, hp: 100000, shape: 'circle', r: 3.4, time: 120, lvl: 5, height: 8, outpost: true },
  // флаг владельца у вырытой шахты (её можно снести самому, сломать врагам нельзя)
  mine_flag: { name: 'Шахта игрока', cat: 'hidden', cost: {}, hp: 20000, shape: 'circle', r: 0.8, time: 1, lvl: 1, height: 3.2, passable: true, mineFlag: true },
  sapling_plant: { name: 'Посадить саженец', cat: 'economy', cost: {}, item: 'sapling', lvl: 1, sapling: true, shape: 'circle', r: 0.6 },
  // капкан: прячется в траве; наступивший враг стоит 15 с, потом капкан взводится заново за 30 с
  trap:      { name: 'Капкан', cat: 'defense', cost: { iron: 100 }, hp: 400, shape: 'circle', r: 0.75, time: 4, lvl: 2, height: 0.35, passable: true, trap: { hold: 15, rearm: 30, r: 0.9 } },
  // трофеи — даются за разрушенные постройки врага, ставятся бесплатно из инвентаря (украшение базы)
  trophy_flag:   { name: 'Трофей: вражеский флаг', cat: 'hidden', trophy: true, cost: {}, hp: 400, shape: 'circle', r: 0.8, time: 3, lvl: 1, height: 3.4 },
  trophy_skull:  { name: 'Трофей: череп башни', cat: 'hidden', trophy: true, cost: {}, hp: 600, shape: 'circle', r: 1.0, time: 3, lvl: 1, height: 2.8 },
  trophy_shield: { name: 'Трофей: щит с ворот', cat: 'hidden', trophy: true, cost: {}, hp: 600, shape: 'circle', r: 0.9, time: 3, lvl: 1, height: 2.4 },
  trophy_banner: { name: 'Трофей: знамя Камня Сердца', cat: 'hidden', trophy: true, cost: {}, hp: 1000, shape: 'circle', r: 1.3, time: 3, lvl: 1, height: 5.2 }
};
// какой трофей даёт разрушенная постройка (стены, шипы, настилы, капканы, мосты — без трофеев)
export const TROPHY_OF = {
  base: 'trophy_banner', outpost: 'trophy_banner', tower: 'trophy_skull', cannon: 'trophy_skull', catapult: 'trophy_skull', forge_1: 'trophy_flag', forge_2: 'trophy_flag', forge_3: 'trophy_flag', gate: 'trophy_shield', gate_iron: 'trophy_shield', gate_obsidian: 'trophy_shield',
  wh_wood: 'trophy_flag', wh_stone: 'trophy_flag', wh_iron: 'trophy_flag', wh_obsidian: 'trophy_flag', workbench: 'trophy_flag', furnace_basic: 'trophy_flag', furnace_improved: 'trophy_flag',
  furnace_fast: 'trophy_flag', farm: 'trophy_flag', farm_good: 'trophy_flag', farm_best: 'trophy_flag', medic: 'trophy_flag'
};
export const TROPHY_MAX = 300;
export const BUILD_ORDER = ['wh_wood', 'wh_stone', 'wh_iron', 'wh_obsidian', 'workbench', 'furnace_basic', 'furnace_improved', 'furnace_fast', 'forge_1', 'forge_2', 'forge_3', 'farm', 'farm_good', 'farm_best', 'medic', 'outpost', 'bridge', 'mtn_ladder', 'sapling_plant', 'mine_dig', 'mine_dig_2', 'mine_dig_3', 'wall_stone', 'wall_iron', 'wall_obsidian', 'gate', 'gate_iron', 'gate_obsidian', 'tower', 'spikes', 'platform_stone', 'platform_iron', 'platform_slab', 'platform_slab_iron', 'pile', 'ladder', 'cannon', 'catapult', 'trap',
  'ram_wood', 'ram_stone', 'ram_iron', 'ballista',
  'cart_hand', 'cart_ox', 'wagon', 'chariot', 'coach'];

// ---------------------------------------------------------------- Транспорт
export const CARRIAGES = {
  cart_hand: { name: 'Ручная тачка', cost: { wood: 60 }, speed: 1.1, seats: 1, cargo: 100, hp: 400, r: 1.4, time: 20, lvl: 2, animal: null },
  cart_ox:   { name: 'Воловья телега', cost: { wood: 150, iron: 20 }, speed: 1.25, seats: 3, cargo: 350, hp: 900, r: 2.0, time: 35, lvl: 3, animal: 'ox' },
  wagon:     { name: 'Крытая повозка', cost: { wood: 250, iron: 60 }, speed: 1.45, seats: 5, cargo: 700, hp: 1500, r: 2.4, time: 50, lvl: 5, animal: 'horse' },
  chariot:   { name: 'Боевая колесница', cost: { wood: 120, iron: 80, gold: 30 }, speed: 2.2, seats: 2, cargo: 100, hp: 1200, r: 1.9, time: 45, lvl: 8, animal: 'horse2' },
  coach:     { name: 'Древняя карета', cost: { wood: 400, iron: 150, gold: 80 }, speed: 1.7, seats: 8, cargo: 1000, hp: 2500, r: 2.6, time: 70, lvl: 10, animal: 'horse2' },
  // тараны: строятся как транспорт, их несут над головой от 2 до 8 юнитов (speed — при 8 юнитах)
  ram_wood:  { name: 'Деревянный таран', cost: { wood: 250 }, speed: 1.45, seats: 8, cargo: 0, hp: 900, r: 2.2, time: 30, lvl: 3, animal: null, ram: { dmg: 120 } },
  ram_stone: { name: 'Каменный таран', cost: { stone: 300 }, speed: 1.0, seats: 8, cargo: 0, hp: 1800, r: 2.2, time: 45, lvl: 5, animal: null, ram: { dmg: 200 } },
  ram_iron:  { name: 'Железный таран', cost: { iron: 250 }, speed: 0.65, seats: 8, cargo: 0, hp: 3200, r: 2.2, time: 60, lvl: 7, animal: null, ram: { dmg: 300 } },
  // 0.15: баллиста на колёсах — точный выстрел по одной цели (юниты, тараны, баллисты, боссы), много пороха;
  // в 1,5 раза медленнее железного тарана; нужен хотя бы 1 юнит внутри (второй — заряжающий: перезарядка быстрее)
  ballista:  { name: 'Баллиста на колёсах', cost: { wood: 900, stone: 600, iron: 2000, gold: 400, emerald: 60 }, speed: 0.65 / 1.5, seats: 2, cargo: 0, hp: 2600, r: 2.1, time: 120, lvl: 9, animal: null,
    ballista: { range: 40, reload: 5, reload2: 3.5, dmgUnit: 160, dmgCarriage: 450, dmgBoss: 1200, powder: 25 } }
};
export function isBallista(type) { return !!(CARRIAGES[type] && CARRIAGES[type].ballista); }
// ---------------------------------------------------------------- Таран
// Нацеленный таран прицеливается, разгоняется за accel секунд до максимума, врезается, отскакивает,
// отходит назад и разгоняется снова. После hits ударов таран ломается. Урон удара — ram.dmg при полном разгоне
// (железный таран сносит каменную стену за 5 ударов). Чем больше юнитов, тем выше скорость (не урон).
export const RAM = { minCrew: 2, accel: 5, hits: 3, aim: 0.6, backSpeed: 0.55, bounce: 0.6, len: 8, crewMin: 0.35, tip: 4.1 };
// места носильщиков вдоль бревна (x — сбоку, z — вдоль); по порядку: первые двое — спереди слева и сзади справа
export const RAM_SEATS = [[-0.62, 2.7], [0.62, -2.7], [0.62, 2.7], [-0.62, -2.7], [-0.62, 0.9], [0.62, -0.9], [0.62, 0.9], [-0.62, -0.9]];
export function isRam(type) { return !!(CARRIAGES[type] && CARRIAGES[type].ram); }
export function ramSpeed(type, crew) {
  const d = CARRIAGES[type]; if (!d || !d.ram || crew < RAM.minCrew) return 0;
  const k = RAM.crewMin + (1 - RAM.crewMin) * (Math.min(8, crew) - 2) / 6;
  return UNIT_SPEED * d.speed * k;
}
export const UNIT_SPEED = 7.6;        // «Новая игра»: юниты чуть быстрее

// ---------------------------------------------------------------- Пушка
export const CANNON = { dmgUnit: 70, dmgBuilding: 160, aoe: 3.5 };
// 0.16: катапульта. Горючий камень: удар на 10% слабее пушки, но горение 10 с — всего на 30% больше урона, чем у пушки.
// Каменный снаряд: тяжёлый удар по большой площади.
export const CATAPULT = {
  fire:  { res: 'firestone', dmgUnit: 63, dmgBuilding: 144, aoe: 4.2, burn: 10, burnUnit: 28, burnBuilding: 64 },
  stone: { res: 'boulder', dmgUnit: 80, dmgBuilding: 190, aoe: 4.2 },
  minRange: 8, flight: 1.6
};
// 0.16: верх балки — уровень воды
export const PILE_TOP = 0;

// ---------------------------------------------------------------- Волки (нейтральные хищники)
export const WOLF = { hp: 60, dmg: 7, speed: 7.4, aggro: 12, leash: 40, max: 40, food: 15 };

// ---------------------------------------------------------------- Достижения
// gold — награда золотом (0.15; за полученные раньше достижения золото начисляется один раз при входе)
export const ACHIEVEMENTS = [
  { id: 'founder', name: 'Основатель', desc: 'Улучшите базу до 5 уровня', stat: 'baseLevel', goal: 5, gold: 150 },
  { id: 'lumberjack', name: 'Лесоруб', desc: 'Добудьте 2000 древесины', stat: 'wood', goal: 2000, gold: 100 },
  { id: 'miner', name: 'Рудокоп', desc: 'Добудьте 1000 камня или руды', stat: 'ore', goal: 1000, gold: 120 },
  { id: 'artisan', name: 'Ремесленник', desc: 'Создайте 30 предметов', stat: 'crafted', goal: 30, gold: 100 },
  { id: 'driver', name: 'Возница', desc: 'Проедьте 1500 блоков на транспорте', stat: 'travel', goal: 1500, gold: 120 },
  { id: 'merchant', name: 'Купец', desc: 'Завершите 5 сделок на рынке', stat: 'trades', goal: 5, gold: 150 },
  { id: 'warrior', name: 'Воитель', desc: 'Победите 40 врагов', stat: 'kills', goal: 40, gold: 250 },
  { id: 'survivor', name: 'Выживший', desc: 'Удержите базу 3 часа', stat: 'survived', goal: 10800, gold: 300 },
  { id: 'founder2', name: 'Градоначальник', desc: 'Улучшите базу до 10 уровня', stat: 'baseLevel', goal: 10, gold: 1000 },
  { id: 'lord', name: 'Властелин Камня', desc: 'Улучшите базу до 15 уровня', stat: 'baseLevel', goal: 15, gold: 3000 },
  { id: 'lumberjack2', name: 'Гроза лесов', desc: 'Добудьте 25 000 древесины', stat: 'wood', goal: 25000, gold: 600 },
  { id: 'miner2', name: 'Горных дел мастер', desc: 'Добудьте 15 000 камня или руды', stat: 'ore', goal: 15000, gold: 800 },
  { id: 'artisan2', name: 'Мастер-оружейник', desc: 'Создайте 300 предметов', stat: 'crafted', goal: 300, gold: 600 },
  { id: 'driver2', name: 'Дальнобойщик', desc: 'Проедьте 20 000 блоков на транспорте', stat: 'travel', goal: 20000, gold: 700 },
  { id: 'merchant2', name: 'Торговый дом', desc: 'Завершите 50 сделок на рынке', stat: 'trades', goal: 50, gold: 900 },
  { id: 'warrior2', name: 'Полководец', desc: 'Победите 400 врагов', stat: 'kills', goal: 400, gold: 1500 },
  { id: 'hunter', name: 'Волкодав', desc: 'Убейте 100 волков', stat: 'wolves', goal: 100, gold: 500 },
  { id: 'fisher', name: 'Рыбак', desc: 'Сделайте 100 уловов', stat: 'fish', goal: 100, gold: 400 },
  { id: 'medic', name: 'Полевой лекарь', desc: 'Используйте 20 бинтов', stat: 'bandages', goal: 20, gold: 400 },
  { id: 'trophy', name: 'Собиратель трофеев', desc: 'Получите 15 трофеев', stat: 'trophies', goal: 15, gold: 800 },
  { id: 'slayer', name: 'Охотник на чудовищ', desc: 'Победите босса', stat: 'bosses', goal: 1, gold: 1000 },
  { id: 'slayer5', name: 'Гроза титанов', desc: 'Победите 5 боссов', stat: 'bosses', goal: 5, gold: 4000 },
  { id: 'veteran', name: 'Старожил', desc: 'Удержите базу 24 часа', stat: 'survived', goal: 86400, gold: 2000 },
  { id: 'emperor', name: 'Владыка гор', desc: 'Улучшите базу до 20 уровня', stat: 'baseLevel', goal: 20, gold: 6000 },
  { id: 'legend', name: 'Повелитель цивилизации', desc: 'Улучшите базу до 25 уровня', stat: 'baseLevel', goal: 25, gold: 12000 }
];

// ---------------------------------------------------------------- Боссы (0.15)
// Появляются без таймера и отсчёта (случайно, когда на карте нет босса), в случайном месте не ближе minBaseDist к любой базе
// и аванпосту. Размер — в 2 раза больше Главаря (масштаб 6). Здоровье каждого больше, чем у базы 15 уровня (300 000).
// Награду получает игрок, чей юнит (или его пушка/баллиста/башня) нанёс последний удар.
// Механики: punch — удар по одной цели; stomp — топот по площади; roots — корни (замедление); summon — призыв волков;
// breath — ледяное дыхание конусом (заморозка); boulder — бросок валуна по дальней цели; ring — огненное кольцо (горение);
// charge — рывок; blink — телепорт к дальнему врагу; drain — вампиризм; enrage — ярость при малом здоровье.
export const BOSS_SCALE = 6;
export const BOSS_SPAWN = { minBaseDist: 90, firstMin: 600, firstMax: 1500, nextMin: 1800, nextMax: 3600, leash: 45, aggro: 26, max: 1 };
export const BOSSES = {
  golem: { n: 1, name: 'Каменный Колосс', hp: 360000, speed: 4.2, color: '#8f8b80', reach: 3.2, punch: 140, punchCd: 2.6,
    stomp: { dmg: 45, r: 8, cd: 7 }, enrage: { at: 0.3, mul: 1.5 }, armor: 0.2,
    desc: 'Топот по площади (оглушает), тяжёлый удар кулаком; при 30% здоровья приходит в ярость.',
    reward: { res: { gold: 2000, stone: 3000, iron: 800 }, binv: { tower: 2, wall_iron: 10 }, items: { bandage: 2 } } },
  treant: { n: 2, name: 'Древний Лесовик', hp: 420000, speed: 4.0, color: '#5e7a3a', reach: 3.4, punch: 120, punchCd: 2.4,
    roots: { dmg: 20, r: 12, slow: 0.4, dur: 4, cd: 9 }, summon: { n: 3, cd: 40 }, regen: { calm: 15, perSec: 0.002 },
    desc: 'Корни из-под земли замедляют всех рядом, зовёт стаю волков, восстанавливается, если его не бить 15 с.',
    reward: { res: { gold: 2500, wood: 5000, food: 3000 }, binv: { farm_best: 2, medic: 1 }, items: { emerald_axe: 3, bandage: 3 } } },
  troll: { n: 3, name: 'Ледяной Тролль', hp: 500000, speed: 4.4, color: '#8fc6e0', reach: 3.2, punch: 150, punchCd: 2.4,
    breath: { dmg: 40, range: 14, cone: 0.6, freeze: 2, cd: 8 }, boulder: { dmg: 90, r: 4, range: 34, cd: 10 }, armor: 0.25,
    desc: 'Ледяное дыхание конусом замораживает, швыряет валуны по дальним стрелкам.',
    reward: { res: { gold: 3500, iron: 1800, emerald: 150 }, binv: { wh_iron: 1, gate_iron: 2 }, items: { bandage: 5 } } },
  drake: { n: 4, name: 'Пепельный Ящер', hp: 620000, speed: 5.0, color: '#b0442c', reach: 3.6, punch: 170, punchCd: 2.2,
    ring: { dps: 22, r: 10, dur: 4, cd: 11 }, charge: { dmg: 130, min: 10, max: 30, cd: 12 }, armor: 0.2,
    desc: 'Огненное кольцо поджигает всех вокруг, рывок через поле боя сбивает и ранит.',
    reward: { res: { gold: 4500, gunpowder: 600, coal: 800, diamond: 60 }, binv: { cannon: 2, furnace_fast: 1 }, items: { bandage: 5 } } },
  shadow: { n: 5, name: 'Король Теней', hp: 800000, speed: 5.2, color: '#4b3a6b', reach: 3.4, punch: 160, punchCd: 2.0,
    blink: { cd: 14, min: 12 }, drain: 0.5, summon: { n: 4, cd: 35 }, stomp: { dmg: 55, r: 9, cd: 9 }, enrage: { at: 0.25, mul: 1.7 }, armor: 0.3,
    desc: 'Телепортируется к дальним врагам, вытягивает жизнь ударами, зовёт теневых волков, в ярости бьёт почти вдвое чаще.',
    reward: { res: { gold: 6000, diamond: 150, emerald: 300, tritonium: 2 }, binv: { ballista: 1, tower: 2 }, items: { bandage: 8 } } }
};
export const BOSS_ORDER = ['golem', 'treant', 'troll', 'drake', 'shadow'];
export function isBoss(cls) { return typeof cls === 'string' && cls.startsWith('boss_'); }

// ---------------------------------------------------------------- Финальный час вайпа (0.15)
// Когда наступает время вайпа, ничего не стирается: начинается финальная битва на 1 час. Погибшие в этот час
// (уничтожен Камень Сердца) не могут поставить новую базу — даже с другого аккаунта (то же устройство/адрес) — 1 час.
// Последний оставшийся игрок получает трофей «Победитель 1 Вайпа» (он переходит в следующий вайп и не ставится на карту).
export const FINAL_PLACES = 3;   // 0.16: трофеи за 1, 2 и 3 место финальной битвы
export const FINAL = { len: 3600, deathBan: 3600, wipeN: 2, warnSec: 60 };
export const WIN_TROPHY = 'trophy_wipe2';
// Возрождение: если все юниты погибли и призвать нового не на что — 1 юнит каждые 3 минуты
export const RESPAWN = { every: 180 };

// ---------------------------------------------------------------- Цвета фракций
export const FACTION_COLORS = ['#d9534f', '#3b7dd8', '#e8a33d', '#5cb85c', '#9b59b6', '#1abc9c', '#e67eb5', '#f4f4f4'];

// ---------------------------------------------------------------- Палитра мира
// Все цвета сцены собраны здесь, чтобы их можно было подогнать под референс.
export const PALETTE = {
  skyTop: 0x4f95dc, skyHorizon: 0xcfe3ef, fog: 0xcbdde6,
  sun: 0xfff0d6, hemiSky: 0xd8ecff, hemiGround: 0x7b9a55,
  grass: [0x8cc657, 0x7fbb4c, 0x95cf5f, 0x86c052],
  grassDark: [0x5f9a3e, 0x6aa646, 0x578f39],
  sand: 0xe4d39a, dirt: 0xa78a5c, rock: [0x9b9a93, 0x8b8a84, 0xa9a79f], rockDark: 0x77756f, snow: 0xf2f4f5,
  water: 0x4cb6d6, waterDeep: 0x2f8fb5,
  trunk: 0x7a5232, oak: [0x5ea83f, 0x6bb548, 0x4f9a37], pine: [0x2f7a4a, 0x3a8a52], birchTrunk: 0xe9e4d8, birch: [0x9ccc4a, 0xb2d65a],
  ancient: [0x3f8a3a, 0x4a9a3f], ancientTrunk: 0x5e3f28, bush: 0x4f9a3c, berry: 0xd23a4a,
  ironVein: 0xc06a3a, goldVein: 0xf1c34a, emeraldVein: 0x2fcf7a, diamondVein: 0x8be9f5, obsidianVein: 0x7b3fe4, mineWood: 0x8a6136
};

// ---------------------------------------------------------------- Коды анимаций/состояний юнита
export const ST = { IDLE: 0, MOVE: 1, CHOP: 2, MINE: 3, GATHER: 4, BUILD: 5, MELEE: 6, SHOOT: 7, CREW: 8, RIDE: 9, DIG: 10, CLIMB: 11, FISH: 12 };
// шансы руды у новой (своей) шахты: камень … обсидиан (по уровням шахты)
export const DIG_ORE_CHANCE = [['stone', 0.18], ['iron', 0.28], ['gold', 0.23], ['emerald', 0.14], ['diamond', 0.09], ['obsidian', 0.08]];
export const DIG_ORE_CHANCE_BY_TIER = {
  1: DIG_ORE_CHANCE,
  2: [['stone', 0.12], ['iron', 0.27], ['gold', 0.24], ['emerald', 0.16], ['diamond', 0.11], ['obsidian', 0.10]],
  3: [['stone', 0.06], ['iron', 0.24], ['gold', 0.25], ['emerald', 0.19], ['diamond', 0.13], ['obsidian', 0.13]]
};
export function rollDigOre(r, tier = 1) {
  const tbl = DIG_ORE_CHANCE_BY_TIER[tier] || DIG_ORE_CHANCE;
  let a = 0; for (const [o, c] of tbl) { a += c; if (r < a) return o; } return 'stone';
}

// Поворот как в Three.js (rotation.y): локальные -> мировые координаты
export function rotLocalToWorld(lx, lz, rot) { const c = Math.cos(rot), s = Math.sin(rot); return [lx * c + lz * s, -lx * s + lz * c]; }
export function rotWorldToLocal(dx, dz, rot) { const c = Math.cos(rot), s = Math.sin(rot); return [dx * c - dz * s, dx * s + dz * c]; }

// Отображаемое имя юнита (с префиксом класса)
export function unitDisplayName(u) { const p = UNIT_CLASS[u.cls] ? UNIT_CLASS[u.cls].prefix : ''; const s = u.rank ? '★'.repeat(u.rank) + ' ' : ''; return s + (p ? p + ' ' + u.name : u.name); }

// ===================== «Новая игра»: новые механики =====================
// Смена дня и ночи — по общим часам (сервер и все клиенты видят одно и то же время суток).
// Сутки 20 минут: 14 минут день, 6 минут ночь. Ночью волки злее: дальше замечают, сильнее кусают, их больше.
export const DAY = { len: 1200, night: 360, wolfAggro: 1.7, wolfDmg: 1.35, wolfExtra: 25 };
export function dayInfo(ms = Date.now()) {
  ms += (globalThis.__ngDayShift || 0);   // только для отладки клиента
  const s = (ms / 1000) % DAY.len, dayLen = DAY.len - DAY.night;
  const night = s >= dayLen;
  const left = night ? DAY.len - s : dayLen - s;
  // light: 1 — полдень, 0 — глубокая ночь (плавные сумерки по 70 с)
  const tw = 70;
  let light;
  if (!night) light = Math.min(1, s / tw, (dayLen - s) / tw + 0.0);
  else light = 0;
  const dusk = !night && dayLen - s < tw * 1.6;          // вечер
  const dawn = !night && s < tw * 1.6;                     // рассвет
  return { s, night, left, light: Math.max(0, Math.min(1, light)), dusk, dawn, phase: s / DAY.len };
}
// Опыт и звания юнитов: за победы над волками (+1) и вражескими юнитами (+3).
// Каждое звание: +12% урона, +8% здоровья. Звёзды видны над юнитом и в карточках.
export const RANKS = [0, 3, 10, 25];
export const RANK_NAMES = ['Новобранец', 'Боец', 'Ветеран', 'Герой'];
export const RANK_DMG = 0.12, RANK_HP = 0.08;
export function rankOf(xp) { let r = 0; for (let i = 1; i < RANKS.length; i++) if ((xp || 0) >= RANKS[i]) r = i; return r; }
// Отдых у дома: юниты в радиусе стройки своей базы, не раненные последние 8 с, лечатся сами (1,5% здоровья в секунду).
export const REST = { delay: 8, perSec: 0.015 };   // (не используется: лечение — только в Медпункте)
// аванпосты: прочность по уровням, стоимость улучшений, лимит и отступ от чужих владений
export const OUTPOST = { hp: [100000, 200000, 300000], up: [null, { gold: 30000 }, { gold: 50000 }], max: 3, minDist: 70 };
export const SLAB_CHAIN = 5;           // настилов без опор подряд от каменной стены
// мирный договор
export const PEACE = { minBreak: 3600, breakDelay: 300, maxTimes: 4, offlineDays: 3 };
// Осколки Камня Сердца: за каждые 10% прочности вражеского Камня Сердца, снятые вашими юнитами, — осколок
// (если у врага есть осколки — забираете его, иначе появляется новый: не больше pairCap новых с одного врага за pairWindow секунд).
// Разрушили Камень Сердца — забираете все его осколки и ещё один. Каждый осколок (до max): +3% к добыче и +2% к урону.
export const SHARD = { chunk: 0.10, max: 10, gather: 0.03, dmg: 0.02, pairCap: 5, pairWindow: 6 * 3600 };
export function shardBonus(n) { const k = Math.min(SHARD.max, n || 0); return { gather: k * SHARD.gather, dmg: k * SHARD.dmg }; }
// Древний монумент в центре карты: кто простоит в круге capture секунд один — владеет им.
// Владелец получает +20% к добыче всеми юнитами, в последние 3 дня перед вайпом — ×2 (+40%), в смертоносный час — ×3 (+60%).
export const MONUMENT = { r: 14, capture: 60, gather: 0.20, finalDays: 3, finalMul: 2, deadlyMul: 3 };
// защита от атак (реальное время): новая основная база — 3 часа (вся база в её радиусе), достроенный аванпост (доп. база) — 1 час.
// Юниты новой базы те же 3 часа неуязвимы для других игроков — пока они не дальше unitRange блоков от своей основной базы.
export const SHIELD = { base: 3 * 3600, outpost: 3600, units: 3 * 3600, unitRange: 450 };
// Видимые габариты моделей [x0, x1, z0, z1] в локальных координатах (там, где модель шире пятна постройки:
// крыльцо склада, труба печи, зубцы башни). Используются, чтобы постройка на платформе не свисала в воздух,
// и для примагничивания «край в край».
export const VIS_BOX = { workbench: [-2.2, 2.2, -1.4, 1.45], furnace_improved: [-2.2, 2.25, -1.8, 2.25], furnace_fast: [-3, 3, -3, 3.5], wh_wood: [-3.8, 3.8, -3.6, 3.6], wh_stone: [-4.2, 4.2, -4.1, 4.75], wh_iron: [-4.6, 4.6, -4.1, 4.1], wh_obsidian: [-5.2, 5.2, -4.6, 4.6], tower: [-2.9, 2.9, -2.9, 2.9], cannon: [-1.6, 1.6, -1.7, 1.6], medic: [-3, 3, -2.5, 2.95], trap: [-0.9, 1.5, -1, 0.85], trophy_flag: [-0.8, 1.25, -0.8, 0.8] };
// габариты постройки: пятно ∪ видимая модель
export function boxOf(type) {
  const d = BUILDINGS[type]; if (!d) return [-1, 1, -1, 1];
  const hw = d.shape === 'rect' ? d.w / 2 : (d.r || 1), hd = d.shape === 'rect' ? d.d / 2 : (d.r || 1);
  const v = VIS_BOX[type];
  return v ? [Math.min(-hw, v[0]), Math.max(hw, v[1]), Math.min(-hd, v[2]), Math.max(hd, v[3])] : [-hw, hw, -hd, hd];
}
// точки-пробы видимых габаритов (для круглых построек — без углов рамки)
export function boxSamples(type, x, z, rot, step = 0.5) {
  const b = boxOf(type), d = BUILDINGS[type], c = Math.cos(rot || 0), s = Math.sin(rot || 0), out = [];
  const R = d && d.shape !== 'rect' ? Math.max(-b[0], b[1], -b[2], b[3]) + 1e-6 : Infinity;
  const nx = Math.max(2, Math.ceil((b[1] - b[0]) / step)), nz = Math.max(2, Math.ceil((b[3] - b[2]) / step));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const lx = b[0] + (b[1] - b[0]) * i / nx, lz = b[2] + (b[3] - b[2]) * j / nz;
    if (lx * lx + lz * lz > R * R) continue;
    out.push(x + lx * c + lz * s, z - lx * s + lz * c);
  }
  return out;
}
export function monumentBonus(wipeEnd, now = Date.now(), finalActive = false) {
  if (finalActive) return MONUMENT.gather * MONUMENT.deadlyMul;
  const left = wipeEnd - now;
  return MONUMENT.gather * (left > 0 && left < MONUMENT.finalDays * 86400000 ? MONUMENT.finalMul : 1);
}

export function sanitizeName(s, max) { return String(s || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max); }
