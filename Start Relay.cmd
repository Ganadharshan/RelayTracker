@echo off
setlocal
title Relay
cd /d "%~dp0" || goto problem
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" goto create
"%PY%" -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>&1
if errorlevel 1 goto oldpython
goto packages
:create
where py >nul 2>&1
if errorlevel 1 (
    python -m venv .venv
) else (
    py -3 -m venv .venv
)
if errorlevel 1 goto problem
"%PY%" -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>&1
if errorlevel 1 goto oldpython
:packages
"%PY%" -c "import openpyxl, numpy, msal" >nul 2>&1
if errorlevel 1 (
    echo Installing required packages. This happens once.
    "%PY%" -m pip install -r requirements.txt
    if errorlevel 1 goto problem
)
"%PY%" relay.py
if errorlevel 1 goto problem
exit /b 0
:oldpython
echo Relay needs Python 3.11 or newer. Install it from python.org,
echo delete the .venv folder next to this file, then try again.
pause
exit /b 1
:problem
echo Relay could not start. Extract the whole folder first and check that
echo Python 3.11 or newer is installed. README.md has the manual steps.
pause
exit /b 1
