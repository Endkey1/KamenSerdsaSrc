# Камень сердца — исходники

Сервер и клиент игры отслеживаются Git: `tools/setup/extract-game.mjs` извлекает их из `vipe-2-kamenserdsa-new.rar` (оригинал-источник, тоже в репозитории) и применяет патчи `tools/setup/apply-web-patches.mjs` — повторный setup даёт ровно закоммиченное содержимое, `git status` остаётся чистым. Здесь же — план перехода на Unity (`ПЕРЕХОД-НА-UNITY.md`), Unity-прототип (`unity-client/`, см. его README) и инструменты/тесты.

## Быстрый старт на новом клоне (Windows)

1. Установите [Node.js 18+](https://nodejs.org) и, для C#-проверок, [.NET SDK 8](https://dotnet.microsoft.com/download/dotnet/8.0).
2. Запустите **`setup-windows.cmd`** (двойным кликом или из любой консоли). Он сам:
   - извлечёт исходники игры из RAR в корень репозитория (без `node_modules`; существующая `data/` не перезаписывается);
   - выполнит `npm ci`;
   - прогонит все Node-тесты (ожидается ~40) и C#-тесты прототипа (если есть .NET SDK 8);
   - поднимет настоящий сервер на 127.0.0.1 для сетевых интеграционных тестов.
   
   Тот же эффект вручную: `node tools/setup/setup-all.mjs`.
3. Запуск игры: `node server.js` → http://localhost:3100. Токен для Unity-формы: F12 → Application → Local Storage → ключ `rts_w2_token`.
4. Проверка в Unity Editor, Ultralight, зонды FPS/скриншотов и сборка EXE — `unity-client/README.md`.
5. Развернуть игру в другое место (например на E:\): запустите **`setup-anywhere.cmd`** — спросит папку, сам склонирует (или обновит существующий клон) и выполнит все шаги, затем предложит собрать EXE.
6. Сборка EXE без ручной работы в редакторе: **`build-windows-exe.cmd`** — сам найдёт Unity (Unity Hub или классическая установка), создаст прототип-сцену, соберёт `unity-client/builds/Windows/KamenSerdtsa.exe` и откроет папку с EXE. Журнал: `unity-client/build-unity.log`.

## Важно

- Секреты (`data/`, `backup-key.txt`, `firebase-config.js`) закрыты `.gitignore` — публиковать их нельзя. Свежий клон работает и без них: сервер сам создаёт `data/` и ключ подписи резервных копий, а вход через Google отключается (`firebase-config.js` опционален — патчи в `server.js` и `server/db.js`).
- Исходники игры (`public/`, `server/`, `server.js`, `test/`) и инструменты (`tools/`) отслеживаются Git.
