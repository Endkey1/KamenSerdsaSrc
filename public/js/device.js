// =====================================================================
//  Определение устройства и пресеты графики под него
//  (телефон / планшет / ноутбук / мощный ПК) + адаптивный регулятор FPS
// =====================================================================

const nav = typeof navigator !== 'undefined' ? navigator : {};
const mq = (q) => typeof matchMedia === 'function' && matchMedia(q).matches;

const touch = ('ontouchstart' in window) || (nav.maxTouchPoints || 0) > 0;
const coarse = mq('(pointer: coarse)');
const ua = nav.userAgent || '';
const iPadOS = /Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1;
const mobileUA = /Android|iPhone|iPod|Mobile|Windows Phone|Opera Mini/i.test(ua);
const tabletUA = /iPad|Tablet|PlayBook|Silk/i.test(ua) || iPadOS || (/Android/i.test(ua) && !/Mobile/i.test(ua));
const minSide = Math.min(screen.width || innerWidth, screen.height || innerHeight);

export const DEVICE = {
  touch: touch && coarse,
  phone: (mobileUA && !tabletUA) || (touch && coarse && minSide < 600),
  tablet: tabletUA || (touch && coarse && minSide >= 600),
  cores: nav.hardwareConcurrency || 4,
  memory: nav.deviceMemory || 4,
  dpr: window.devicePixelRatio || 1
};
DEVICE.mobile = DEVICE.phone || DEVICE.tablet;

// Ступени качества. DOF присутствует всегда (меняется только число выборок размытия).
export const TIERS = {
  // 0.16.2: сбалансированы тени, MSAA и дальность детализации юнитов, чтобы развитая база не просаживала FPS до 20
  high:   { name: 'Высокое',     prMax: 1.25, shadow: 2048, soft: true,  bloom: true,  dofTaps: 10, msaa: 2, grassR: 135, grassK: 0.75, lodNear: 155, shadowEvery: 1, shadowR: 0.85, unitLod: 105, pollen: true,  overlayDpr: 1.5 },
  medium: { name: 'Среднее',     prMax: 1.0,  shadow: 1024, soft: false, bloom: true,  dofTaps: 8,  msaa: 0, grassR: 115, grassK: 0.5,  lodNear: 130, shadowEvery: 2, shadowR: 0.75, unitLod: 85,  pollen: true,  overlayDpr: 1.25 },
  low:    { name: 'Низкое',      prMax: 1.0,  shadow: 1024, soft: false, bloom: false, dofTaps: 6,  msaa: 0, grassR: 85,  grassK: 0.3,  lodNear: 105, shadowEvery: 2, shadowR: 0.65, unitLod: 65,  pollen: false, overlayDpr: 1.0 },
  ultra:  { name: 'Минимальное', prMax: 1.0,  shadow: 512,  soft: false, bloom: false, dofTaps: 4,  msaa: 0, grassR: 0,   grassK: 0,    lodNear: 90,  shadowEvery: 3, shadowR: 0.55, unitLod: 45,  pollen: false, overlayDpr: 1.0 }
};
export const TIER_ORDER = ['high', 'medium', 'low', 'ultra'];

// стартовая ступень для режима «Авто»
export function autoTier() {
  if (DEVICE.phone) return DEVICE.memory >= 6 && DEVICE.cores >= 8 ? 'low' : 'ultra';
  if (DEVICE.tablet) return DEVICE.memory >= 6 ? 'medium' : 'low';
  if (DEVICE.cores <= 2 || DEVICE.memory <= 2) return 'low';
  if (DEVICE.cores <= 4 || DEVICE.memory <= 4) return 'medium';
  return 'high';
}

// Регулятор: держит 60 FPS, меняя масштаб рендера (динамическое разрешение),
// а если и этого мало — опускает ступень качества (только в режиме «Авто»).
export class PerfGovernor {
  constructor(scene) {
    this.scene = scene;
    this.acc = 0; this.frames = 0; this.slow = 0; this.fast = 0; this.cool = 2;
    this.fps = 60;
    // на ПК масштабируем разрешение только при серьёзной нехватке FPS (<34), не жертвуя чёткостью на нормальной частоте
    this.minScale = DEVICE.mobile ? 0.55 : 0.78;
    this.lastUp = -1e9; this.upBlock = 0; this.fails = 0;
  }
  // ручная смена качества сбрасывает историю
  reset() { this.acc = 0; this.frames = 0; this.slow = 0; this.fast = 0; this.cool = 2; this.upBlock = 0; this.fails = 0; this.lastUp = -1e9; }
  frame(dtReal) {
    this.acc += dtReal; this.frames++;
    if (this.acc < 0.5) return;
    const fps = this.frames / this.acc;
    this.fps = this.fps * 0.5 + fps * 0.5;
    this.acc = 0; this.frames = 0;
    if (document.hidden) return;
    if (this.cool > 0) { this.cool -= 0.5; return; }
    const sc = this.scene;
    if (this.fps < (DEVICE.mobile ? 54 : 45)) { this.slow += 0.5; this.fast = 0; }
    else if (this.fps > 59) { this.fast += 0.5; this.slow = 0; }
    else { this.slow = 0; this.fast = 0; }
    if (this.slow >= 1) {
      this.slow = 0;
      if (sc.renderScale > this.minScale + 0.01) { sc.setRenderScale(Math.max(this.minScale, sc.renderScale - (this.fps < 40 ? 0.15 : 0.08))); this.cool = 1.5; }
      else if (sc.quality === 'auto' && sc.stepTier(+1)) {
        sc.setRenderScale(Math.min(1, sc.renderScale + 0.2)); this.cool = 3;
        // повышение ступени не удержало 60 FPS — дольше не пробуем снова (без «качелей» и перекомпиляций)
        const now = performance.now();
        if (now - this.lastUp < 20000) this.upBlock = now + 60000 * Math.pow(2, this.fails++);
      }
    } else if (this.fast >= 4) {
      this.fast = 0;
      if (sc.renderScale < 1) { sc.setRenderScale(Math.min(1, sc.renderScale + 0.05)); this.cool = 2; }
      else if (sc.quality === 'auto' && sc.canStepUp() && performance.now() > this.upBlock) { sc.stepTier(-1); this.lastUp = performance.now(); this.cool = 6; }
    }
  }
}
