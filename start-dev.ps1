$ErrorActionPreference = "Stop"

Write-Host "Starting Meridian Unified Platform on http://localhost:3000 ..." -ForegroundColor Cyan
if (-Not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}

& npm.cmd run dev
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
