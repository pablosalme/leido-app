@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not defined LEIDO_DATA_DIR set "LEIDO_DATA_DIR=%LOCALAPPDATA%\Leido"
set "LEIDO_OPEN=1"
".\node.exe" src\cli.ts %*
set "status=%errorlevel%"
if not "%status%"=="0" if "%~1"=="" pause
exit /b %status%
