// Скриншот из headless chromium (SwiftShader WebGL): токен → вход → фаза дня → камера → PNG.
// Два таба одного браузера (общий профиль/IndexedDB):
//   A — «прогрев»: авторизация → buildThumbs рендерит объёмные иконки 3D-моделей
//       в мини-рендерере → IndexedDB. Игровой rAF-цикл глушим, чтобы не жечь CPU.
//   B — рабочий кадр: перезагрузка берёт иконки из кэша мгновенно (thumbs-ready
//       сразу), HUD собирается с 3D-иконками; камера/фаза/снимок.
// Использование: PHASE_S=4 node shot.mjs out.png camX camZ
import { readFileSync } from 'node:fs';

const out = process.argv[2] || '/tmp/shots/shot.png';
const camX = Number(process.argv[3] || 1344), camZ = Number(process.argv[4] || 1385);
const PHASE_S = Number(process.env.PHASE_S ?? 4);   // фаза суток (с от игровых суток 1200 с)
const DIST = Number(process.env.DIST ?? 95);        // дистанция камеры
const PITCH = Number(process.env.PITCH ?? 0.62);    // наклон камеры
const YAW = process.env.YAW ? Number(process.env.YAW) : Math.PI * 0.25;
const BUILD_SHOT = process.env.BUILD_SHOT || '';    // путь второго снимка: режим стройки с зонами (п.8)
const BUILD_TYPE = process.env.BUILD_TYPE || 'workbench';   // что ставим во втором снимке

const puppeteer = await import('puppeteer-core');
const browser = await puppeteer.launch({
  executablePath: '/tmp/bin/chromium',
  headless: 'shell',
  args: [
    '--no-sandbox', '--no-zygote', '--disable-setuid-sandbox',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox', '--ignore-gpu-blocklist', '--in-process-gpu',
    '--font-render-hinting=none', '--disable-dev-shm-usage',
    '--window-size=1600,900'
  ],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/bin:/tmp/chrom-libs', VK_ICD_FILENAMES: '/tmp/bin/vk_swiftshader_icd.json' },
  defaultViewport: { width: 1600, height: 900 }
});
const token = JSON.parse(readFileSync('/tmp/shots/token.json', 'utf8')).token;

// ---------- вкладка A: прогрев кэша объёмных иконок ----------
{
  const pa = await browser.newPage();
  pa.on('pageerror', e => console.log('[A pageerror]', String(e).slice(0, 160)));
  await pa.goto('http://localhost:3100', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await pa.evaluate((t) => { localStorage.setItem('rts_w2_token', t); localStorage.setItem('ng_rules_seen', '7'); }, token);
  await pa.reload({ waitUntil: 'domcontentloaded' });
  await pa.evaluate(async () => { window.G = (await import('/js/state.js')).G; window.__thumbsReady = false; window.addEventListener('thumbs-ready', () => { window.__thumbsReady = true; }, { once: true }); });
  await pa.waitForFunction(() => window.G && window.G.scene && window.G.scene.world, { timeout: 300000, polling: 2000 });
  console.log('[A] сцена создана — глушу игровой цикл, оставляю только thumbs');
  await pa.evaluate(() => { window.requestAnimationFrame = () => 1; });   // цикл не пере-планируется
  const t0 = Date.now();
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await pa.evaluate(() => window.__thumbsReady === true).catch(() => false);
    if (!ready) {
      const n = await pa.evaluate(async () => {
        const { ICONS } = await import('/js/icons.js');
        return Object.values(ICONS).filter(v => typeof v === 'string' && v.startsWith('blob:')).length;
      }).catch(() => -1);
      console.log('[A]', Math.round((Date.now() - t0) / 1000) + 's', 'иконок готово:', n);
      await new Promise(r => setTimeout(r, 20000));
    }
  }
  console.log('[A] кэш иконок готов:', ready, 'за', Math.round((Date.now() - t0) / 1000) + 's');
  await pa.close();
}

// ---------- вкладка B: рабочий кадр ----------
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
await page.goto('http://localhost:3100', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate((t) => { localStorage.setItem('rts_w2_token', t); localStorage.setItem('quality', 'high'); localStorage.setItem('ng_rules_seen', '7'); }, token);
await page.reload({ waitUntil: 'domcontentloaded' });
console.log('страница загружена, перезагрузка с токеном');
await page.evaluate(async () => { window.G = (await import('/js/state.js')).G; window.__thumbsReady = false; window.addEventListener('thumbs-ready', () => { window.__thumbsReady = true; }, { once: true }); });
await page.waitForFunction(() => window.G && window.G.scene && window.G.scene.rig && window.G.scene.world, { timeout: 300000, polling: 2000 });
await page.waitForFunction(() => window.G && window.G.me && window.G.me.baseId, { timeout: 120000, polling: 1000 });
// WS должен быть жив (иначе баннер «Соединение потеряно» попадёт в кадр)
for (let i = 0; i < 3; i++) {
  const ok = await page.evaluate(() => !!(window.G && window.G.socket && window.G.socket.connected)).catch(() => false);
  if (ok) break;
  console.log('WS не подключён, перезагрузка', i + 1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => { window.G = (await import('/js/state.js')).G; });
  await page.waitForFunction(() => window.G && window.G.socket && window.G.socket.connected, { timeout: 60000, polling: 1000 }).catch(() => {});
}
console.log('сцена готова');
// ждём thumbs: из кэша должно прилететь за секунды
await page.waitForFunction(() => window.__thumbsReady === true, { timeout: 600000, polling: 3000 }).catch(() => {});
const ico = await page.evaluate(async () => {
  const { ICONS } = await import('/js/icons.js');
  return { blob: Object.values(ICONS).filter(v => typeof v === 'string' && v.startsWith('blob:')).length, ico3d: document.querySelectorAll('img.ico3d').length };
}).catch(() => null);
console.log('иконки в HUD:', JSON.stringify(ico));
await page.evaluate((ph) => {
  const ng = document.getElementById('ngRules'); if (ng) ng.remove();
  if (window.G.hud) { window.G.hud.modalKind = null; const m = document.getElementById('modal'); if (m) m.classList.add('hidden'); }
  window.G.scene.setQuality('high');   // SwiftShader авто-детект даёт low — ставим «Высокое» принудительно
}, PHASE_S);
await page.evaluate((x, z, dist, pitch, yaw) => {
  const r = window.G.scene.rig;
  r.goal.set(x, 0, z); r.target.set(x, 0, z);
  r.gYaw = r.yaw = yaw; r.gPitch = r.pitch = pitch; r.gDist = r.dist = dist;
}, camX, camZ, DIST, PITCH, YAW);
await new Promise(r => setTimeout(r, 6000));   // сглаживание камеры + тени
// фаза суток ставится ПОСЛЕДНЕЙ (setQuality и lerp съедают десятки секунд); чистим тосты от баннера обрыва
await page.evaluate((ph) => {
  const dayMs = 1200 * 1000;
  globalThis.__ngDayShift = ph * 1000 - (Date.now() % dayMs);
  const ng = document.getElementById('ngRules'); if (ng) ng.remove();
  const box = document.getElementById('toasts'); if (box) box.innerHTML = '';
  const m = document.getElementById('modal'); if (m) m.classList.add('hidden');
}, PHASE_S);
await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // 2 кадра — свет пересчитан
const info = await page.evaluate(() => {
  const G = window.G;
  return { buildings: G.buildings.size, units: G.units ? G.units.size : -1, tier: G.scene.T ? G.scene.T.name : '?', ws: !!(G.socket && G.socket.connected), phase: (Date.now() + (globalThis.__ngDayShift || 0)) % 1200000 };
});
console.log('state:', JSON.stringify(info));
await page.screenshot({ path: out });
console.log('saved', out);
if (BUILD_SHOT) {
  // п.8: режим стройки — призрак + слой зон территорий
  await page.evaluate((bt) => {
    const G = window.G;
    G.input.mouse.x = window.innerWidth * 0.54; G.input.mouse.y = window.innerHeight * 0.44;
    if (bt === 'base') G.input.setMode({ type: 'base' }); else G.input.startPlacement(bt);
    const box = document.getElementById('toasts'); if (box) box.innerHTML = '';
  }, BUILD_TYPE);
  await new Promise(r => setTimeout(r, 7000));   // призрак проверяется каждые 60 мс + лерп камеры долетает
  await page.screenshot({ path: BUILD_SHOT });
  console.log('saved build-mode', BUILD_SHOT);
  await page.evaluate(() => window.G.input.setMode(null));
}
await browser.close();
