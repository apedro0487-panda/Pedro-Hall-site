$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param([string]$Label, [scriptblock]$Command)
    Write-Host $Label
    & $Command
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Command failed with exit code $LASTEXITCODE" -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

Write-Host "=== Meridian Unified Platform (Windows Native Setup) ===" -ForegroundColor Cyan

# Check Node.js
$nodeVersion = & node -v
if ($LASTEXITCODE -ne 0) {
    Write-Host "Node.js is required (v22+)." -ForegroundColor Red
    exit 1
}
Write-Host "Detected Node.js: $nodeVersion"

# Non-destructive .env initialization
if (-Not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example (existing .env preserved if present)." -ForegroundColor Green
} else {
    Write-Host "Existing .env detected; skipping copy." -ForegroundColor Yellow
}

# Install dependencies using npm.cmd to avoid PowerShell npm.ps1 execution policy blocks
Invoke-Checked "Installing npm dependencies via npm.cmd..." { & npm.cmd install }
Invoke-Checked "Running automated domain and API integration tests..." { & npm.cmd test }
Invoke-Checked "Building production frontend bundle..." { & npm.cmd run build }

Write-Host "Setup complete. Run .\start-dev.cmd (or .\start-dev.ps1) to start the server on http://localhost:3000" -ForegroundColor Green
