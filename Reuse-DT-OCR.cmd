@echo off
setlocal
set "OLD=%~f1"
if "%~1"=="" set "OLD=%~dp0..\DT-OCR-Web-0.1.0"
cd /d "%~dp0"
if not exist "%OLD%\runtime\node.exe" goto usage
if not exist ".work\tmp" mkdir ".work\tmp"
set "TEMP=%CD%\.work\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "NODE_COMPILE_CACHE=%CD%\.work\node-cache"
"%OLD%\runtime\node.exe" tools\reuse-runtime.mjs "%OLD%"
if errorlevel 1 goto failed
exit /b 0
:usage
echo Usage: Reuse-DT-OCR.cmd "path to the trusted 0.1.0 portable folder"
echo Extract the new source ZIP separately and pass the older folder as the argument.
exit /b 2
:failed
echo Could not import the original files. See README.md.
exit /b 1
