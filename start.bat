@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title MondaiTeX
if not exist "runtime\node\node.exe" (type "app\setup\msg\notinstalled.txt" & goto fail)
if not exist "texlive\bin\windows\uplatex.exe" (type "app\setup\msg\notinstalled.txt" & goto fail)
set "PATH=%~dp0texlive\bin\windows;%~dp0runtime\node;%PATH%"
"runtime\node\node.exe" "app\server.js"
if errorlevel 1 goto fail
exit /b 0
:fail
if not defined MONDAITEX_NO_PAUSE pause
exit /b 1
