@echo off
setlocal
title Relay 3.2 - Project controls
cd /d "%~dp0" || goto problem
echo Starting Relay 3.2 from "%CD%"
if exist ".venv\Scripts\python.exe" goto dependencies
where py >nul 2>&1
if errorlevel 1 (
    python -m venv .venv
) else (
    py -3 -m venv .venv
)
if errorlevel 1 goto problem
:dependencies
".venv\Scripts\python.exe" -c "import openpyxl, numpy" >nul 2>&1
if errorlevel 1 (
    echo Installing packages from requirements.txt into the local virtual environment...
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 goto problem
)
".venv\Scripts\python.exe" app.py
if errorlevel 1 goto problem
exit /b 0
:problem
echo Unable to start Relay. Extract the whole folder and check your Python installation.
echo See README.md for manual startup.
pause
exit /b 1
