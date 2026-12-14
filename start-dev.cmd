@echo off
setlocal
if not exist ".env" (
  copy ".env.example" ".env" >nul
)
echo Starting Meridian Unified Platform on http://localhost:3000 ...
call npm.cmd run dev
