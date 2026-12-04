@echo off
title Push FlipBook Studio Pro len GitHub
cd /d "%~dp0"
echo ============================================================
echo   DANG DAY FLIPBOOK STUDIO PRO LEN GITHUB (linhvidai14-eng)
echo ============================================================
echo.
git push -u origin main
echo.
if %errorlevel% equ 0 (
    echo [THANH CONG] Da day ma nguon len GitHub!
    echo Hay quay lai khung chat va nhan "Xong" de toi bat link chay Online GitHub Pages cho ban.
) else (
    echo [LOI] Chua day duoc ma nguon. Hay thu lai hoac kiem tra dang nhap GitHub.
)
echo.
pause
