@echo off
node "%~dp0scripts\start-local-scoring.mjs"
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:3183/"
