@echo off
setlocal
cd /d "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1"
if errorlevel 1 (echo Setup failed. Check the message above. & pause & exit /b 1)
if /i "%~1"=="quiet" exit /b 0
start "" explorer.exe /select,"%~dp0extension"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "chrome://extensions/"
