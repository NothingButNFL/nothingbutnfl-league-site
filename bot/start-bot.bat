@echo off
rem Starts the NBNFL Discord bot. Double-click this, or put a shortcut to it in your Startup folder (Win+R, shell:startup).
cd /d "%~dp0"
:loop
node index.js
echo The bot stopped. Restarting in 30 seconds (close this window to stop it for good)...
timeout /t 30 /nobreak >nul
goto loop
