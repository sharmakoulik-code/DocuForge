$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Python = Join-Path $Root ".venv\Scripts\python.exe"
$Frontend = Join-Path $Root "frontend\dist\index.html"

if (-not (Test-Path (Join-Path $Root "backend\docuforge\supervisor.py"))) {
    Write-Host "This DocuForge download is incomplete or outdated." -ForegroundColor Red
    Write-Host "Clone or download the latest main branch, then run SETUP-DOCUFORGE.cmd."
    exit 1
}
if (-not (Test-Path $Python)) {
    Write-Host "DocuForge has not been set up yet." -ForegroundColor Red
    Write-Host "Double-click SETUP-DOCUFORGE.cmd in the repository root first."
    exit 1
}
if (-not (Test-Path $Frontend)) {
    Write-Host "The DocuForge interface is not built." -ForegroundColor Red
    Write-Host "Double-click SETUP-DOCUFORGE.cmd in the repository root first."
    exit 1
}

$env:PYTHONPATH = Join-Path $Root "backend"
Set-Location $Root
Write-Host "Starting private local studio at http://127.0.0.1:3000" -ForegroundColor Cyan
Write-Host "Keep this window open. Use Control Centre > Stop studio for a safe shutdown." -ForegroundColor DarkGray
& $Python -m docuforge.supervisor
exit $LASTEXITCODE
