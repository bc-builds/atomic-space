@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js: instala la version LTS desde https://nodejs.org y vuelve a abrir esto. & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
call npm start || pause
