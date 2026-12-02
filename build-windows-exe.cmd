@echo off
rem UTF-8 so Russian text renders correctly in the console
chcp 65001 >nul
setlocal EnableExtensions
rem ============================================================
rem  Автосборка Windows-EXE игры из папки unity-client.
rem  Unity ищется автоматически (Unity Hub или классическая
rem  установка). EXE появится в:
rem     unity-client\builds\Windows\KamenSerdtsa.exe
rem  Журнал сборки: unity-client\build-unity.log
rem  Использование: двойной клик или из cmd в корне репозитория.
rem ============================================================

cd /d "%~dp0"
if not exist "unity-client\ProjectSettings\ProjectVersion.txt" echo Не найден unity-client - запускайте батник из корня репозитория. & pause & exit /b 1
if not exist "node_modules\three" echo Нет зависимостей игры. Сначала запустите setup-windows.cmd (npm ci), затем этот батник. & pause & exit /b 1

rem ---------- 1/3: найти Unity.exe ----------
set "UNITY_EXE="
if exist "%ProgramFiles%\Unity\Hub\Editor\2022.3.62f1\Editor\Unity.exe" set "UNITY_EXE=%ProgramFiles%\Unity\Hub\Editor\2022.3.62f1\Editor\Unity.exe"
if not defined UNITY_EXE for /f "delims=" %%D in ('dir /b /ad /o-n "%ProgramFiles%\Unity\Hub\Editor" 2^>nul') do if not defined UNITY_EXE if exist "%ProgramFiles%\Unity\Hub\Editor\%%D\Editor\Unity.exe" set "UNITY_EXE=%ProgramFiles%\Unity\Hub\Editor\%%D\Editor\Unity.exe"
if not defined UNITY_EXE for /f "delims=" %%D in ('dir /b /ad /o-n "%ProgramFiles(x86)%\Unity\Hub\Editor" 2^>nul') do if not defined UNITY_EXE if exist "%ProgramFiles(x86)%\Unity\Hub\Editor\%%D\Editor\Unity.exe" set "UNITY_EXE=%ProgramFiles(x86)%\Unity\Hub\Editor\%%D\Editor\Unity.exe"
if not defined UNITY_EXE if exist "%ProgramFiles%\Unity\Editor\Unity.exe" set "UNITY_EXE=%ProgramFiles%\Unity\Editor\Unity.exe"
if not defined UNITY_EXE set /p "UNITY_EXE=Unity.exe не найден автоматически. Введите полный путь к Unity.exe: "
if not exist "%UNITY_EXE%" echo Файл не найден: "%UNITY_EXE%" & pause & exit /b 1
echo Unity найден: "%UNITY_EXE%"

rem ---------- 2/3: рельеф для сцены и EXE ----------
if not exist "unity-client\Assets\StreamingAssets\KamenPrototype\terrain.kst" (
  if exist "unity-client\Assets\StreamingAssets\KamenPrototype" rmdir /s /q "unity-client\Assets\StreamingAssets\KamenPrototype"
  echo Экспортирую рельеф ^(terrain.kst, seed 12345^)...
  node tools\unity-prototype\export-terrain.mjs "unity-client\Assets\StreamingAssets\KamenPrototype" 12345 3
  if errorlevel 1 echo Экспорт рельефа не удался - смотрите текст выше. & pause & exit /b 1
)
if not exist "unity-client\Assets\StreamingAssets\KamenPrototype\models.kst" (
  echo Экспортирую модели мира ^(models.kst, resources.kst^)...
  node tools\unity-prototype\export-models-pack.mjs "unity-client\Assets\StreamingAssets\KamenPrototype" 12345 3
  if errorlevel 1 echo Экспорт моделей не удался - смотрите текст выше. & pause & exit /b 1
)
if not exist "unity-client\Assets\StreamingAssets\KamenPrototype\grass.kst" (
  echo Экспортирую траву ^(grass.kst, настоящий buildGrass^)...
  node tools\unity-prototype\export-grass.mjs "unity-client\Assets\StreamingAssets\KamenPrototype" 12345 3
  if errorlevel 1 echo Экспорт травы не удался - смотрите текст выше. & pause & exit /b 1
)

set "PROJ=%~dp0unity-client"
set "LOG=%PROJ%\build-unity.log"

echo.
echo [2/3] Запускаю Unity без интерфейса. Первый запуск импортирует проект -
echo       это может занять 5-15 минут. Не закрывайте окно.
"%UNITY_EXE%" -quit -batchmode -projectPath "%PROJ%" -executeMethod BuildAndProbesMenu.BuildWindowsAuto -logFile "%LOG%"
if errorlevel 1 goto :build_failed

if not exist "%PROJ%\builds\Windows\KamenSerdtsa.exe" goto :build_failed

echo [3/3] Сборка готова:
echo   %PROJ%\builds\Windows\KamenSerdtsa.exe
start "" explorer /select,"%PROJ%\builds\Windows\KamenSerdtsa.exe"
echo.
pause
exit /b 0

:build_failed
echo.
echo Сборка не удалась. Ключевые строки из журнала %LOG%:
findstr /i /c:"error" /c:"exception" /c:"LICENSE SYSTEM" "%LOG%" 2>nul
echo.
echo Если выше есть LICENSE SYSTEM NOT ACTIVE - один раз откройте Unity Hub,
echo войдите в аккаунт (лицензия Personal выдаётся бесплатно), затем запустите
echo батник снова.
echo Если есть CS0619 LightType.Area - в проект добавлен сторонний пакет GLTF
echo Exporter, которого нет в репозитории: Window - Package Manager - выберите
echo GLTF Exporter - Remove, затем запустите батник снова.
echo Другие ошибки компиляции - пришлите build-unity.log.
pause
exit /b 1
