@echo off
title FlipBook Studio Pro
cd /d "%~dp0"
echo Dang khoi dong FlipBook Studio Pro...
start "" "http://localhost:5173"
npm.cmd run dev
pause
