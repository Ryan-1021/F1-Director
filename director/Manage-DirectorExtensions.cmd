@echo off
cd /d "%~dp0"
title F1 Director - Extensions
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Manage-DirectorExtensions.ps1"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" pause
exit /b %RC%