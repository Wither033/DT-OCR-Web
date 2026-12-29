@echo off
setlocal
cd /d "%~dp0"
set "MODE=convert"
if /I "%~1"=="public" set "MODE=public"
if /I "%~1"=="build" set "MODE=build"
if not "%~1"=="" if /I not "%~1"=="convert" if /I not "%~1"=="public" if /I not "%~1"=="build" goto usage
if not exist ".work\tmp" mkdir ".work\tmp"
set "TEMP=%CD%\.work\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "npm_config_cache=%CD%\.work\npm"
set "npm_config_update_notifier=false"
set "npm_config_audit=false"
set "PLAYWRIGHT_BROWSERS_PATH=%CD%\.work\browsers"
set "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1"
set "NODE_COMPILE_CACHE=%CD%\.work\node-cache"
where.exe node.exe >nul 2>&1 || goto setupfailed
where.exe npm.cmd >nul 2>&1 || goto setupfailed
call npm.cmd ci --ignore-scripts --omit=optional --no-audit --no-fund
if errorlevel 1 goto setupfailed
node.exe tools\vendor.mjs
if errorlevel 1 goto setupfailed
if /I "%MODE%"=="build" goto index
node.exe tools\models.mjs %MODE%
if errorlevel 1 goto setupfailed
:index
node.exe tools\index-offline.mjs
if errorlevel 1 goto setupfailed
echo Browser resources are ready. Model option was %MODE%.
exit /b 0
:usage
echo Usage: Setup-DT-OCR.cmd [convert^|public^|build]
exit /b 2
:setupfailed
echo Setup failed. See README.md for the prerequisites and model options.
exit /b 1
