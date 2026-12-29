@echo off
setlocal
cd /d "%~dp0"
if not exist ".work\tmp" mkdir ".work\tmp"
set "TEMP=%CD%\.work\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "NODE_COMPILE_CACHE=%CD%\.work\node-cache"
if exist "runtime\node.exe" (
  "runtime\node.exe" "tools\launch.mjs"
) else (
  node.exe "tools\launch.mjs"
)
if errorlevel 1 (
  echo.
  echo Unable to open DT-OCR Web. See README.md.
  pause
)
endlocal
