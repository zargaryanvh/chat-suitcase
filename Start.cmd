@echo off
rem Starts Chat Suitcase and opens it in your browser.
rem First time on a laptop it installs and builds itself (needs Node.js 22 or newer).
cd /d "%~dp0"
rem Started from inside Claude (its terminal or a Run button)? Then it would stop when Claude quits,
rem in the middle of the guide. Reopen it through Windows Explorer, outside Claude, instead.
if defined CLAUDECODE goto relaunch
if defined CLAUDE_CODE_SESSION_ID goto relaunch
if defined CLAUDE_PID goto relaunch
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org ^(LTS^), then run this again.
  pause
  exit /b 1
)
rem Already running? Then just open it.
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:5191/api/profile | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  echo Chat Suitcase is already running. Opening it.
  start "" http://127.0.0.1:5191
  timeout /t 4 >nul
  exit /b 0
)
if not exist node_modules (
  echo Installing, first time only...
  call npm install --no-fund --no-audit || (pause & exit /b 1)
)
rem Build the first time, and again whenever the code is newer than the last build (after an update).
powershell -NoProfile -Command "$b = Get-Item dist\client\index.html -ErrorAction SilentlyContinue; if (-not $b) { exit 1 }; if (Get-ChildItem src, package.json -Recurse -File | Where-Object { $_.LastWriteTime -gt $b.LastWriteTime } | Select-Object -First 1) { exit 1 }; exit 0"
if errorlevel 1 (
  echo Building...
  call npm run build || (pause & exit /b 1)
)
start "" http://127.0.0.1:5191
node dist\server\index.js
echo.
echo The app has stopped. Close this window, or press a key.
pause
exit /b 0

:relaunch
echo Started from inside Claude. Reopening it outside Claude, so it keeps running when Claude quits...
explorer.exe "%~f0"
exit /b 0
