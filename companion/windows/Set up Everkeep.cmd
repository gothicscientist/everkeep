@echo off
title Set up Everkeep
if not exist "%~dp0app\windows\setup.ps1" (
  echo First unpack the download: right-click it, choose "Extract All",
  echo then open "Set up Everkeep" in the new folder.
  echo.
  pause
  exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\windows\setup.ps1" %*
