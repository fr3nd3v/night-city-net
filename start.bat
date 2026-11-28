@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto :setup
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 goto :setup
if not exist "dist\server\index.js" goto :setup
if not exist "dist\client\index.html" goto :setup
if not exist "node_modules\express\package.json" goto :setup

node --disable-warning=ExperimentalWarning dist/server/index.js
if errorlevel 1 goto :error
exit /b 0

:setup
echo Для запуска нужны Node.js 24 LTS, зависимости и сборка. Выполните install.bat.
goto :stop
:error
echo Сервер остановился с ошибкой. Проверьте текст выше и раздел решения ошибок в README.md.
:stop
pause
exit /b 1
