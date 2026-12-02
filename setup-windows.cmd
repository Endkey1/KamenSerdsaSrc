@echo off
rem UTF-8 so Russian text renders correctly in the console
chcp 65001 >nul
rem One-shot setup for a fresh clone of this repository.
rem Extracts the game from vipe-2-kamenserdsa-new.rar, installs dependencies
rem and runs all automated checks. Same as: node tools\setup\setup-all.mjs
rem Requires Node.js 18+ in PATH; .NET SDK 8 is optional (C# checks).
node "%~dp0tools\setup\setup-all.mjs"
set EXITCODE=%errorlevel%
echo.
echo Finished (exit code %EXITCODE%).
pause
exit /b %EXITCODE%
