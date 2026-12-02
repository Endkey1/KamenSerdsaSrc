// One-shot setup for a fresh clone: extracts the game from the tracked RAR,
// installs dependencies and runs every automated check. Nothing here needs
// Unity or Windows: works the same in cmd, PowerShell, bash or Explorer.
// Usage: node tools/setup/setup-all.mjs   (или двойной клик по setup-windows.cmd)
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const nodeBin = process.execPath;
const temp = tmpdir();
const results = [];

function run(title, command, args, options = {}) {
  console.log(`\n=== ${title} ===`);
  const result = spawnSync(command, args, {
    cwd: repo, stdio: 'inherit',
    env: { ...process.env, ...(options.env ?? {}) },
    shell: options.shell ?? false,
  });
  const ok = result.status === 0;
  results.push({ title, ok, skipped: false });
  if (!ok) console.error(`>>> Шаг не прошёл: ${title} (код ${result.status ?? result.error?.code ?? '?'})`);
  return ok;
}
function skip(title, why) { console.log(`\n=== ${title}: ПРОПУЩЕНО — ${why} ===`); results.push({ title, ok: true, skipped: true }); }

function haveDotnet() {
  const probe = spawnSync('dotnet', ['--version'], { stdio: 'pipe' });
  return !probe.error && probe.status === 0;
}

console.log('Репозиторий: ' + repo);

if (!run('1/6 Извлечение игры из RAR', nodeBin, ['tools/setup/extract-game.mjs'])) process.exit(1);
if (!run('2/6 Зависимости (npm ci)', 'npm ci', [], { shell: true })) process.exit(1);
run('3/6 Все Node-тесты (npm test)', nodeBin, ['--test'], { env: { PATH_WORKER: '0' } });

const dotnet = haveDotnet();
if (!dotnet) skip('4/6 C#-тесты', 'не найден dotnet в PATH (нужен .NET SDK 8); Node-проверки выше от этого не зависят');
else {
  const net = join(temp, 'ks-network.json');
  const cam = join(temp, 'ks-camera.json');
  const height = join(temp, 'ks-heights.json');
  const terrain = join(temp, 'ks-terrain');
  rmSync(terrain, { recursive: true, force: true });
  run('4/6 C#-тесты сети', nodeBin, ['tools/unity-prototype/make-network-fixtures.mjs', net]) &&
  run('4/6 C#-тесты сети', 'dotnet', ['run', '--project', 'unity-client/Tests/Network/NetworkTests.csproj', '--', net]) &&
  run('4/6 фикстуры камеры', nodeBin, ['tools/unity-prototype/make-camera-fixtures.mjs', cam]) &&
  run('4/6 фикстуры высот', nodeBin, ['tools/unity-prototype/make-terrain-height-fixtures.mjs', height]) &&
  run('4/6 экспорт рельефа', nodeBin, ['tools/unity-prototype/export-terrain.mjs', terrain, '12345', '3']) &&
  run('4/6 C#-тесты прототипа (рельеф, камера, высоты, команды, мост)', 'dotnet',
    ['run', '--project', 'unity-client/Tests/Prototype/PrototypeTests.csproj', '--', join(terrain, 'terrain.kst'), cam, height]) &&
  run('5/6 Интеграция с настоящим сервером', nodeBin, ['tools/unity-prototype/run-socket-integration.mjs'], { env: { DOTNET: 'dotnet' } });
}
if (!dotnet) skip('5/6 Интеграция с настоящим сервером', 'нужен .NET SDK 8 (см. шаг 4/6)');
run('6/6 Позы для сравнения скриншотов', nodeBin, ['tools/unity-prototype/make-shot-poses.mjs', 'unity-prototype-output/shots', '12345', '3']);

console.log('\n=== ИТОГ ===');
let failed = 0;
for (const item of results) {
  if (item.skipped) console.log('  ПРОПУЩЕНО: ' + item.title);
  else if (item.ok) console.log('  OK: ' + item.title);
  else { console.log('  ОШИБКА: ' + item.title); failed++; }
}
if (failed === 0) {
  console.log('\nАвтоматические проверки готовы.');
  console.log('Запуск игры:  node server.js  →  http://localhost:3100');
  console.log('Токен для Unity-формы: F12 → Application → Local Storage → ключ rts_w2_token.');
  console.log('Дальше — unity-client/README.md: сцена, Ultralight, зонды, EXE.');
} else {
  console.log(`\nПровалено шагов: ${failed}. Прокрутите вывод выше к «>>> Шаг не прошёл».`);
  process.exit(1);
}
