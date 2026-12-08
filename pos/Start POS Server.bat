@echo off
title Store POS Server - keep this window open
cd /d "%~dp0"
set NODE=node
if exist "%~dp0runtime\node\node.exe" set NODE="%~dp0runtime\node\node.exe"
:run
%NODE% --no-warnings server\server.js
echo.
echo The POS server stopped. Restarting in 5 seconds (close this window to stop it)...
timeout /t 5 >nul
goto run
