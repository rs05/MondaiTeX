@echo off
rem MondaiTeX installer. ASCII only on purpose: Japanese text lives in app\setup\msg\*.txt
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

set "NODE_VER=v24.24.0"
set "NODE_SHA=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
set "NODE_NAME=node-%NODE_VER%-win-x64"
set "SYS=%SystemRoot%\System32"
set "MSG=app\setup\msg"

if exist "work\update\swapping" (type "app\setup\msg\halfway.txt" 2>nul || echo The last update did not finish. Please open update.bat. & goto fail)
if not exist "app\setup\install.js" (type "%MSG%\extract.txt" 2>nul || echo Please extract the whole zip first. & goto fail)
if not exist "%SYS%\curl.exe" (type "%MSG%\oldwindows.txt" & goto fail)
if not exist "%SYS%\tar.exe" (type "%MSG%\oldwindows.txt" & goto fail)

set "HERE=%~dp0"
if not "%HERE: =%"=="%HERE%" (type "%MSG%\path.txt" & goto fail)

if not exist logs mkdir logs
if not exist runtime mkdir runtime
if not exist work mkdir work

if exist "runtime\node\node.exe" goto havenode
type "%MSG%\node.txt"

rem Optional proxy for this first download: config\proxy.txt (one line, http://host:port)
set "PROXYARG="
if exist "config\proxy.txt" set /p PROXYURL=<"config\proxy.txt"
if defined PROXYURL set PROXYARG=--proxy "%PROXYURL%"

if exist "work\node.zip" goto checknode
"%SYS%\curl.exe" -fL --retry 3 --connect-timeout 20 %PROXYARG% -o "work\node.zip.part" "https://nodejs.org/dist/%NODE_VER%/%NODE_NAME%.zip"
if errorlevel 1 (type "%MSG%\network.txt" & goto fail)
move /y "work\node.zip.part" "work\node.zip" >nul

:checknode
"%SYS%\certutil.exe" -hashfile "work\node.zip" SHA256 | "%SYS%\findstr.exe" /i /x "%NODE_SHA%" >nul
if errorlevel 1 (del "work\node.zip" & type "%MSG%\hash.txt" & goto fail)
"%SYS%\tar.exe" -xf "work\node.zip" -C runtime
if errorlevel 1 (del "work\node.zip" & type "%MSG%\hash.txt" & goto fail)
if exist "runtime\node" rmdir /s /q "runtime\node"
move "runtime\%NODE_NAME%" "runtime\node" >nul
if errorlevel 1 (type "%MSG%\hash.txt" & goto fail)
del "work\node.zip"

:havenode
"runtime\node\node.exe" --version >nul 2>&1
if errorlevel 1 (type "%MSG%\blocked.txt" & goto fail)
"runtime\node\node.exe" "app\setup\install.js"
if errorlevel 1 goto fail
if not defined MONDAITEX_NO_PAUSE pause
exit /b 0

:fail
if not defined MONDAITEX_NO_PAUSE pause
exit /b 1
