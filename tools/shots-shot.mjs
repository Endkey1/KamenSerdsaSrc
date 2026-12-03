// Скриншот из headless chromium (SwiftShader WebGL): токен → вход → фаза дня → камера → PNG.
// Использование: PHASE_S=100 node shot.mjs out.png camX camZ
import { readFileSync } from 'node:fs';

const out = process.argv[2] || '/tmp/shots/shot.png';
const camX = Number(process.argv[3] || 1344), camZ = Number(process.argv[4] || 1385);
const PHASE_S = Number(process.env.PHASE_S ?? 100);   // фаза суток (с от полуночи игровых суток 1200 с)

const puppeteer = await import('puppeteer-core');
const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium',
  headless: 'shell',
  args: [
    '--no-sandbox', '--no-zygote', '--disable-setuid-sandbox',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox', '--ignore-gpu-blocklist', '--in-process-gpu',
    '--font-render-hinting=none', '--disable-dev-shm-usage',
    '--window-size=1600,900'
  ],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/chrom-libs' },
  defaultViewport: { width: 1600, height: 900 }
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.goto('http://localhost:3100', { waitUntil: 'domcontentloaded', timeout: 60000 });
const token = JSON.parse(readFileSync('/tmp/shots/token.json', 'utf8')).token;
await page.evaluate((t) => { localStorage.setItem('rts_w2_token', t); localStorage.setItem('quality', 'high'); localStorage.setItem('ng_rules_seen', '7'); }, token);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.evaluate(async () => { window.G = (await import('/js/state.js')).G; });
await page.waitForFunction(() => window.G && window.G.scene && window.G.scene.rig && window.G.scene.world, { timeout: 180000, polling: 1000 });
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
console.log('соединение живое');
await page.evaluate((ph) => {
  const ng = document.getElementById('ngRules'); if (ng) ng.remove();
  if (window.G.hud) { window.G.hud.modalKind = null; const m = document.getElementById('modal'); if (m) m.classList.add('hidden'); }
  window.G.scene.setQuality('high');   // SwiftShader авто-детект даёт low — ставим «Высокое» принудительно
}, PHASE_S);
await page.evaluate((x, z) => {
  const r = window.G.scene.rig;
  r.goal.set(x, 0, z); r.target.set(x, 0, z);
  r.gYaw = r.yaw = Math.PI * 0.25; r.gPitch = r.pitch = 0.62; r.gDist = r.dist = 95;
}, camX, camZ);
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
  const di = (typeof dayInfo === 'function') ? null : null;
  return { buildings: G.buildings.size, units: G.units ? G.units.size : -1, tier: G.scene.T ? G.scene.T.name : '?', ws: !!(G.socket && G.socket.connected), phase: (Date.now() + (globalThis.__ngDayShift || 0)) % 1200000 };
});
console.log('state:', JSON.stringify(info));
await page.screenshot({ path: out });
console.log('saved', out);
await browser.close();
