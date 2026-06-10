@echo off
REM Mon/Thu auto-publish: write the next queued article and deploy to Netlify.
REM Registered as Windows Scheduled Task "PickleballAutoArticle".
REM Secrets (GEMINI_API_KEY, NETLIFY_AUTH_TOKEN) are read from .env / ..\.env.master by the script.
cd /d C:\Users\raj\Projects\ComputerVision-pickleball
echo ---- run %DATE% %TIME% ---- >> scripts\writer.log
"C:\Program Files\nodejs\node.exe" scripts\write-article.js --deploy >> scripts\writer.log 2>&1
echo ---- exit %ERRORLEVEL% ---- >> scripts\writer.log
