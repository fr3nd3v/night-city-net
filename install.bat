@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto :nodeerror
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 goto :nodeerror
where npm.cmd >nul 2>&1
if errorlevel 1 goto :nodeerror

echo [1/3] Установка зависимостей...
call npm.cmd ci --include=dev --no-audit --no-fund
if errorlevel 1 goto :failed
echo [2/3] Сборка приложения...
call npm.cmd run build
if errorlevel 1 goto :failed
echo [3/3] Подготовка игровой базы...
call npm.cmd run setup
if errorlevel 1 goto :failed
echo Установка завершена. Запустите start.bat.
pause
exit /b 0

:nodeerror
echo Установите Node.js 24 LTS с npm и откройте установщик снова.
goto :stop
:failed
echo Установка завершилась с ошибкой. Сохраните сообщение, показанное выше.
:stop
pause
exit /b 1
