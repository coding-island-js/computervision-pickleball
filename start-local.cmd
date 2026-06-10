@echo off
REM Double-click to run the local Frames-vs-Video comparison in Chrome.
cd /d "%~dp0"
start "" /min cmd /c "node dev-server.js"
timeout /t 2 /nobreak >nul
start "" chrome "http://localhost:8899/compare.html"
echo.
echo Pickleball Form Check - local compare tool
echo   Page:   http://localhost:8899/compare.html
echo   Live UI http://localhost:8899/
echo.
echo A minimized window is running the server. Close it to stop.
pause
