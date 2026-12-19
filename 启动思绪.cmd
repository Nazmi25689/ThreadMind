@echo off
cd /d "%~dp0app\frontend"
if not exist "node_modules\electron\dist\electron.exe" goto setup
if not exist "dist-web\index.html" goto setup
start "" "node_modules\electron\dist\electron.exe" "desktop\main.cjs"
exit /b
:setup
echo Run npm ci and npm run desktop in app\frontend first.
pause
