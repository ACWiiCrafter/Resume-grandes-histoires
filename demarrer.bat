@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Installe Node.js depuis https://nodejs.org puis relance. & pause & exit /b)
if not exist node_modules\discord.js call npm install
node index.js
pause
