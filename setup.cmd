@echo off
setlocal
echo === Meridian Unified Platform (Windows Native Setup) ===
node -v
if errorlevel 1 (
  echo Node.js 22+ is required.
  exit /b 1
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Created .env from .env.example
) else (
  echo Existing .env detected; skipping copy.
)

echo Installing npm dependencies...
call npm.cmd install
if errorlevel 1 exit /b %errorlevel%

echo Running automated domain and API integration tests...
call npm.cmd test
if errorlevel 1 exit /b %errorlevel%

echo Building production frontend bundle...
call npm.cmd run build
if errorlevel 1 exit /b %errorlevel%

echo Setup complete. Run start-dev.cmd to start the server on http://localhost:3000
