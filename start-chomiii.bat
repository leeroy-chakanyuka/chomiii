@echo off
setlocal
title chomiii
cd /d "%~dp0"

rem Nothing has to be installed first. What is missing is fetched into %LOCALAPPDATA%\chomiii\tools.
set "NODE="
for /f "usebackq delims=" %%n in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\launcher\find-node.ps1"`) do set "NODE=%%n"
if not defined NODE (echo. & echo chomiii could not start. Check your internet connection and try again. & pause & exit /b 1)

"%NODE%" "%~dp0tools\launcher\prepare.mjs"
if errorlevel 1 (echo. & pause & exit /b 1)
endlocal
