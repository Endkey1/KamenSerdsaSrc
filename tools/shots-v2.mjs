// Галерея «Версия 2» против оригинала: два прохода (uiSkin=classic|v2) в одном браузере,
// для каждого — день/ночь/крупный план базы + все вкладки панели + окно настроек.
// Результат: screenshots/v2/<skin>-<name>.png и сравнительный лист compare-sheet.png.
// Требует: сервер на :3100 (DEV_HOOK), chromium в /tmp/bin (см. chrom-конвейер).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { io } from 'socket.io-client';

const OUT = 'screenshots/v2';
mkdirSync(OUT, { recursive: true });

function authIO(name, pass, color) {
  const socket = io('http://localhost:3100', { transports: ['websocket'] });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(name + ': аутентификация не ответила')), 20000);
    socket.once('auth:ok', (d) => { clearTimeout(t); res({ token: d.token }); });
    socket.emit('auth:register', { name, pass, color }, () => {});
    socket.emit('auth:login', { name, pass }, () => {});
  });
}
const { token } = await authIO('Host13657', 'secret1', '#c96a3a');
console.log('[auth] ok');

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
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)));

// план съёмки: dx/dz — смещение точки взгляда от базы; tab/modal — состояние интерфейса
const SHOTS = [
  { name: 'day-wide', dx: 40, dz: 120, dist: 280, pitch: 0.62, yaw: Math.PI * 0.25, phase: 300 },
  { name: 'night-wide', dx: 40, dz: 120, dist: 280, pitch: 0.62, yaw: Math.PI * 0.25, phase: 1000 },
  { name: 'base-close', dx: 0, dz: 0, dist: 24, pitch: 0.45, yaw: Math.PI * 0.7, phase: 300 },
  { name: 'village', dx: -30, dz: 40, dist: 95, pitch: 0.55, yaw: Math.PI * 0.8, phase: 420 },
  { name: 'tab-squad', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, tab: 'squad' },
  { name: 'tab-base', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, tab: 'base' },
  { name: 'tab-build', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, tab: 'build' },
  { name: 'tab-craft', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, tab: 'craft' },
  { name: 'tab-res', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, tab: 'res' },
  { name: 'modal-settings', dx: 0, dz: 26, dist: 62, pitch: 0.55, yaw: Math.PI * 0.5, phase: 300, modal: 'settings' },
];

const SKINS = (process.env.SKINS || 'classic,v2').split(',');
for (const skin of SKINS) {
  console.log(`\n===== проход: ${skin} =====`);
  // --- вкладка-прогрев: генерируем превью БЕЗ игрового цикла (rAF заглушён) ---
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)));
  await page.goto('http://localhost:3100', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate((t, sk) => {
    localStorage.setItem('rts_w2_token', t);
    localStorage.setItem('uiSkin', sk);
    localStorage.setItem('quality', 'high');
    localStorage.setItem('ng_rules_seen', '7');
  }, token, skin);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    window.G = (await import('/js/state.js')).G;
    window.__thumbsReady = false;
    window.addEventListener('thumbs-ready', () => { window.__thumbsReady = true; }, { once: true });
  });
  await page.waitForFunction(() => window.G && window.G.scene && window.G.scene.rig && window.G.scene.world, { timeout: 300000, polling: 2000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 1; });   // игровой цикл не пере-планируется — CPU только на превью
  console.log('[прогрев] сцена есть, rAF заглушён — генерю превью');
  const t0 = Date.now();
  for (let i = 0; i < 90; i++) {
    const ready = await page.evaluate(() => window.__thumbsReady === true).catch(() => false);
    if (ready) break;
    if (i % 3 === 0) {
      const n = await page.evaluate(async () => {
        const { ICONS } = await import('/js/icons.js');
        return Object.values(ICONS).filter(v => typeof v === 'string' && v.startsWith('blob:')).length;
      }).catch(() => -1);
      console.log(`[${skin}] ${Math.round((Date.now() - t0) / 1000)}s — иконок готово: ${n}`);
    }
    await new Promise(r => setTimeout(r, 10000));
  }
  console.log(`[прогрев] готов за ${Math.round((Date.now() - t0) / 1000)}s`);
  await page.close();

  // --- вкладка-съёмка: превью из кэша IndexedDB мгновенно, мир живой ---
  const shotPage = await browser.newPage();
  shotPage.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)));
  await shotPage.goto('http://localhost:3100', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await shotPage.evaluate((t, sk) => {
    localStorage.setItem('rts_w2_token', t);
    localStorage.setItem('uiSkin', sk);
    localStorage.setItem('quality', 'high');
    localStorage.setItem('ng_rules_seen', '7');
  }, token, skin);
  await shotPage.reload({ waitUntil: 'domcontentloaded' });
  await shotPage.evaluate(async () => {
    window.G = (await import('/js/state.js')).G;
    window.__thumbsReady = false;
    window.addEventListener('thumbs-ready', () => { window.__thumbsReady = true; }, { once: true });
  });
  await shotPage.waitForFunction(() => window.G && window.G.scene && window.G.scene.rig && window.G.scene.world, { timeout: 300000, polling: 2000 });
  await shotPage.waitForFunction(() => window.G && window.G.me && window.G.me.baseId, { timeout: 120000, polling: 1000 });
  for (let i = 0; i < 3; i++) {
    const ok = await shotPage.evaluate(() => !!(window.G && window.G.socket && window.G.socket.connected)).catch(() => false);
    if (ok) break;
    console.log('WS не подключён, перезагрузка', i + 1);
    await shotPage.reload({ waitUntil: 'domcontentloaded' });
    await shotPage.evaluate(async () => { window.G = (await import('/js/state.js')).G; });
    await shotPage.waitForFunction(() => window.G && window.G.socket && window.G.socket.connected, { timeout: 60000, polling: 1000 }).catch(() => {});
  }
  await shotPage.waitForFunction(() => window.__thumbsReady === true, { timeout: 300000, polling: 2000 }).catch(() => {});
  console.log(`[${skin}] иконок в HUD: ${await shotPage.evaluate(() => document.querySelectorAll('img.ico3d').length).catch(() => -1)} шт.`);
  await shotPage.evaluate(() => {
    const G = window.G;
    G.scene.setQuality('high');   // SwiftShader авто-детект даёт low — принудительно «Высокое»
    const ng = document.getElementById('ngRules'); if (ng) ng.remove();
    G.hud.modalKind = null; document.getElementById('modal').classList.add('hidden');
  });
  const base = await shotPage.evaluate(() => {
    const b = window.G.buildings.get(window.G.me.baseId);
    if (!b) throw new Error('база не найдена');
    return { x: b.x, z: b.z };
  });
  console.log(`[${skin}] база: ${base.x},${base.z}`);

  for (const s of SHOTS) {
    await shotPage.evaluate((bx, bz, x, z, dist, pitch, yaw) => {
      const r = window.G.scene.rig;
      r.goal.set(x, 0, z); r.target.set(x, 0, z);
      r.gYaw = r.yaw = yaw; r.gPitch = r.pitch = pitch; r.gDist = r.dist = dist;
      void bx; void bz;
    }, base.x, base.z, base.x + s.dx, base.z + s.dz, s.dist, s.pitch, s.yaw);
    await new Promise(r => setTimeout(r, 6000));   // лерп камеры + тени
    // фаза суток — последней (после лерпа), затем 2 кадра на пересчёт света
    await shotPage.evaluate((ph) => { globalThis.__ngDayShift = ph * 1000 - (Date.now() % 1200000); }, s.phase);
    await shotPage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (s.tab) await shotPage.evaluate((t) => { window.G.hud.setTab(t); }, s.tab);
    if (s.modal) await shotPage.evaluate((m) => { window.G.hud.openModal(m); }, s.modal);
    await shotPage.evaluate(() => { const box = document.getElementById('toasts'); if (box) box.innerHTML = ''; });
    await new Promise(r => setTimeout(r, 900));
    const path = `${OUT}/${skin}-${s.name}.png`;
    await shotPage.screenshot({ path });
    console.log('saved', path);
    if (s.modal) await shotPage.evaluate(() => window.G.hud.closeModal());
  }
  await shotPage.close();
}

await browser.close();

// ---------- сравнительный лист: слева оригинал, справа выбранная версия ----------
const { PNG } = await import('pngjs');
const W = 780, H = 439, GUT = 10, HEAD = 30;
const rows = SHOTS.map(s => s.name);
const sheetW = GUT + W * 2 + GUT, sheetH = HEAD + (H + GUT) * rows.length + GUT;
const sheet = new PNG({ width: sheetW, height: sheetH });
const fill = (x0, y0, w, h, r, g, b) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const i = (y * sheetW + x) * 4;
    sheet.data[i] = r; sheet.data[i + 1] = g; sheet.data[i + 2] = b; sheet.data[i + 3] = 255;
  }
};
fill(0, 0, sheetW, sheetH, 12, 12, 18);
fill(GUT, 4, W, HEAD - 8, 58, 62, 74);            // шапка колонки оригинала
fill(GUT + W + GUT, 4, W, HEAD - 8, 26, 116, 104); // шапка колонки новой версии
rows.forEach((name, row) => {
  SKINS.forEach((skin, col) => {
    const src = PNG.sync.read(readFileSync(`${OUT}/${skin}-${name}.png`));
    const x0 = GUT + col * (W + GUT), y0 = HEAD + row * (H + GUT);
    for (let y = 0; y < H; y++) {
      const sy = Math.min(src.height - 1, Math.round(y / H * src.height));
      for (let x = 0; x < W; x++) {
        const sx = Math.min(src.width - 1, Math.round(x / W * src.width));
        const si = (sy * src.width + sx) * 4, di = ((y0 + y) * sheetW + x0 + x) * 4;
        sheet.data[di] = src.data[si]; sheet.data[di + 1] = src.data[si + 1]; sheet.data[di + 2] = src.data[si + 2]; sheet.data[di + 3] = 255;
      }
    }
  });
});
const sheetName = SKINS.length > 1 && SKINS[1] !== 'v2' ? `compare-${SKINS[1]}.png` : 'compare-sheet.png';
writeFileSync(`${OUT}/${sheetName}`, PNG.sync.write(sheet));
console.log('DONE — лист:', `${OUT}/${sheetName}`);
