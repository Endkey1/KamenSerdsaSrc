@echo off
rem UTF-8 so Russian text renders correctly in the console
chcp 65001 >nul
setlocal EnableExtensions
rem ============================================================
rem  Развернуть игру в любую папку (по умолчанию E:\KamenSerdsaSrc):
rem  клонирует репозиторий (или обновляет существующий), распаковывает
rem  игру из RAR, ставит зависимости, запускает все проверки.
rem  После успеха предложит сразу собрать EXE через Unity.
rem ============================================================

set "URL=https://github.com/Endkey1/KamenSerdsaSrc.git"
set "BRANCH=arena/c936ca95-kamenserdsasrc"
set /p "TARGET=Куда развернуть [Enter = E:\KamenSerdsaSrc]: "
if not defined TARGET set "TARGET=E:\KamenSerdsaSrc"
set "DRIVE=%TARGET:~0,2%"
if not exist "%DRIVE%\" echo Диск %DRIVE% не найден - проверьте букву. & pause & exit /b 1
echo Цель: %TARGET%   ветка: %BRANCH%

if exist "%TARGET%\.git" (
  echo Папка уже содержит клон - обновляю до %BRANCH%...
  git -C "%TARGET%" fetch origin "%BRANCH%" || goto :err
  git -C "%TARGET%" checkout "%BRANCH%" 2>nul || git -C "%TARGET%" checkout -B "%BRANCH%" "origin/%BRANCH%" || goto :err
  git -C "%TARGET%" reset --hard "origin/%BRANCH%" || goto :err
) else (
  echo Клонирую репозиторий...
  git clone --single-branch -b "%BRANCH%" "%URL%" "%TARGET%" || goto :err
)

cd /d "%TARGET%"
node tools\setup\setup-all.mjs || goto :err

echo.
echo Развёрнуто и проверено: %TARGET%
echo Запуск игры: node server.js  ^-^>  http://localhost:3100
set "ANS="
set /p "ANS=Собрать EXE через Unity сейчас? [y/N]: "
if /i "%ANS%"=="y" call "%TARGET%\build-windows-exe.cmd"
pause
exit /b 0

:err
echo.
echo Развертывание прервано ошибкой - прокрутите вывод выше к строке ">>> Шаг не прошёл".
pause
exit /b 1
