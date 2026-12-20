@echo off
rem Double-click launcher: installs dependencies and builds on first run, then starts the app.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js LTS is required: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (call npm install || (pause & exit /b 1))
if not exist dist\main\main.js (call npm run build || (pause & exit /b 1))
set ELECTRON_RUN_AS_NODE=
start "" "node_modules\electron\dist\electron.exe" .
