@echo off
rem MondaiTeX updater. ASCII only on purpose: Japanese text lives in app\setup\msg\*.txt
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title MondaiTeX update
if not exist "runtime\node\node.exe" (
type "app\setup\msg\notinstalled.txt"
if not defined MONDAITEX_NO_PAUSE pause
exit /b 1
)
set "MONDAITEX_ROOT=%~dp0."
set "UPDATER=app\setup\update.js"
rem If the last update stopped halfway, run the copy of the previous version.
if exist "work\update\swapping" if exist "work\update\old\app\setup\update.js" set "UPDATER=work\update\old\app\setup\update.js"

rem This file itself is replaced while it runs. cmd.exe reads a parenthesized
rem block to the end before running it, so nothing may be added after the block.
(
"runtime\node\node.exe" "%UPDATER%"
if errorlevel 1 (
if not defined MONDAITEX_NO_PAUSE pause
exit /b 1
) else (
if not defined MONDAITEX_NO_PAUSE pause
exit /b 0
)
)
