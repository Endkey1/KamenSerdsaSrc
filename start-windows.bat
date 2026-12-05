@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Камень сердца (сервер)
rem Отдельный сервер «Новой игры»: свой мир в папке data рядом с этим файлом.
rem Основной сервер (папка rts, порт 3000) не затрагивается. Порт можно поменять ниже.
set PORT=3100
where node >nul 2>nul || (echo Node.js не найден. Установите LTS-версию с https://nodejs.org и запустите файл снова. & pause & exit /b 1)
if not exist node_modules (
  echo Установка зависимостей, это займёт 1-2 минуты...
  call npm install --omit=dev || (pause & exit /b 1)
)
start "" http://localhost:%PORT%
node server.js
pause
