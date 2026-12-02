# Камень сердца — исходники

Игра не публикуется в Git напрямую: сервер, клиент и данные лежат в `vipe-2-kamenserdsa-new.rar` (архив отслеживается). Здесь же — план перехода на Unity (`ПЕРЕХОД-НА-UNITY.md`), Unity-прототип (`unity-client/`, см. его README) и инструменты/тесты.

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

- Секреты (`data/`, `backup-key.txt`, `firebase-config.js`) закрыты `.gitignore` — публиковать их нельзя. Не делайте `git add -A` для файлов игры: сервер и клиент остаются неотслеживаемыми.
- `tools/unity-prototype/*` и `test/unity_*.test.js` — мои инструменты и тесты, они отслеживаются Git; исходные тесты игры из архива — нет.
