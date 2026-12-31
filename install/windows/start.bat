@echo off
rem The company's server on this computer. Closing this window stops it.
title Halawat Alnakha ERP
cd /d "%~dp0"
if not exist "program\node.exe" goto :packed
set "DATA=%~dp0data"
set OPEN=1
echo Keep this window open while you work. Closing it stops the system.
echo.
"program\node.exe" "program\server.mjs"
echo.
pause
exit /b

:packed
echo Unpack the whole folder first, then open this file inside it.
echo.
pause
