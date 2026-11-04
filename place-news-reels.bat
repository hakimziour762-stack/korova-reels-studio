@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo.
echo  Korova — placement des fichiers news-reels
echo.

set "REPO="
if exist "%~dp0worker\index.mjs" set "REPO=%~dp0"
if exist "%~dp0package.json" set "REPO=%~dp0"
if not defined REPO (
  echo  ERREUR: mets ce fichier DANS le dossier korova-reels-studio puis relance.
  echo  Pas dans Telechargements.
  pause
  exit /b 1
)

set "SRC="
if exist "%~dp0run-news-reel.mjs" set "SRC=%~dp0"
if not defined SRC if exist "%USERPROFILE%\Downloads\run-news-reel.mjs" set "SRC=%USERPROFILE%\Downloads\"
if not defined SRC if exist "%USERPROFILE%\Desktop\run-news-reel.mjs" set "SRC=%USERPROFILE%\Desktop\"
if not defined SRC (
  echo  ERREUR: fichiers introuvables.
  echo  Copie les fichiers telecharges dans korova-reels-studio OU laisse-les dans Downloads.
  pause
  exit /b 1
)

mkdir "%REPO%scripts" 2>nul
mkdir "%REPO%worker" 2>nul
mkdir "%REPO%assets\news-reels\fonts" 2>nul
mkdir "%REPO%.github\workflows" 2>nul
mkdir "%REPO%data" 2>nul

call :put "render_news_reel.py"  "scripts\render_news_reel.py"
call :put "run-news-reel.mjs"    "worker\run-news-reel.mjs"
call :put "news-publish.mjs"     "worker\news-publish.mjs"
call :put "news-source.mjs"      "worker\news-source.mjs"
call :put "news-reels.yml"       ".github\workflows\news-reels.yml"
call :put "korova-logo-on.png"   "assets\news-reels\korova-logo-on.png"
call :put "korova-logo.png"      "assets\news-reels\korova-logo.png"
call :put "Cairo-variable.ttf"   "assets\news-reels\fonts\Cairo-variable.ttf"
call :put "OFL-Cairo.txt"        "assets\news-reels\fonts\OFL-Cairo.txt"
call :put "NEWS-REELS.md"        "NEWS-REELS.md"

echo.
echo  Termine. package.json et worker\index.mjs n ont PAS ete touches.
echo.
pause
exit /b 0

:put
if exist "%SRC%%~1" (
  copy /Y "%SRC%%~1" "%REPO%%~2" >nul
  echo  OK   %~2
) else (
  echo  SKIP %~1
)
goto :eof
