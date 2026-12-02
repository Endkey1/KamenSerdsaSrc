#!/usr/bin/env bash
# Запуск сервера «Новой игры» на macOS / Linux: ./start.sh  (порт 3100, мир в ./data)
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js не найден. Установите LTS-версию с https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install --omit=dev || exit 1
export PORT=${PORT:-3100}
node server.js
