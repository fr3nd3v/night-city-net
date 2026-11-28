@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto :setup
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 goto :setup
if not exist "dist\server\index.js" goto :setup
if not exist "node_modules\express\package.json" goto :setup
node --disable-warning=ExperimentalWarning dist/server/index.js --backup
if errorlevel 1 goto :error
pause
exit /b 0

:setup
echo Для копирования нужны Node.js 24 LTS и установка через install.bat.
goto :stop
:error
echo Копирование завершилось с ошибкой. Подробности показаны выше.
:stop
pause
exit /b 1
