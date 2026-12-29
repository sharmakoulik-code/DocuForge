$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Problems = 0

Write-Host "DocuForge local diagnostic" -ForegroundColor Cyan
Write-Host "Repository: $Root"

function Show-CommandVersion([string]$Name, [string[]]$Arguments) {
    $Command = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $Command) {
        Write-Host "[MISSING] $Name" -ForegroundColor Red
        $script:Problems += 1
        return
    }
    $Output = & $Command.Source @Arguments 2>&1 | Select-Object -First 1
    Write-Host "[OK] $Name: $Output" -ForegroundColor Green
}

Show-CommandVersion "python.exe" @("--version")
Show-CommandVersion "node.exe" @("--version")
Show-CommandVersion "npm.cmd" @("--version")
$Chrome = Get-Command "chrome.exe" -ErrorAction SilentlyContinue
if ($Chrome) {
    Write-Host "[OK] Chrome: $($Chrome.Source)" -ForegroundColor Green
} else {
    Write-Host "[INFO] Chrome was not found on PATH; the launcher also checks standard install locations."
}

foreach ($Item in @(
    "backend\docuforge\supervisor.py",
    "backend\requirements.lock",
    "package-lock.json",
    "scripts\setup-docuforge.ps1",
    "scripts\start-docuforge.ps1"
)) {
    $Path = Join-Path $Root $Item
    if (Test-Path $Path) {
        Write-Host "[OK] $Item" -ForegroundColor Green
    } else {
        Write-Host "[MISSING] $Item" -ForegroundColor Red
        $Problems += 1
    }
}

$Venv = Join-Path $Root ".venv\Scripts\python.exe"
$Build = Join-Path $Root "frontend\dist\index.html"
Write-Host $(if (Test-Path $Venv) { "[OK] Python environment is ready" } else { "[SETUP NEEDED] Python environment is missing" })
Write-Host $(if (Test-Path $Build) { "[OK] Frontend build is ready" } else { "[SETUP NEEDED] Frontend build is missing" })

$Client = New-Object System.Net.Sockets.TcpClient
try {
    $Connect = $Client.BeginConnect("127.0.0.1", 3000, $null, $null)
    if ($Connect.AsyncWaitHandle.WaitOne(500) -and $Client.Connected) {
        $Client.EndConnect($Connect)
        Write-Host "[INFO] Port 3000 is currently in use. Open http://127.0.0.1:3000 to check DocuForge."
    } else {
        Write-Host "[OK] Port 3000 is available" -ForegroundColor Green
    }
} catch {
    Write-Host "[OK] Port 3000 is available" -ForegroundColor Green
} finally {
    $Client.Close()
}

$DataRoot = Join-Path $env:LOCALAPPDATA "DocuForge"
Write-Host "Local control data: $DataRoot"
Write-Host "Problems found: $Problems"
exit $(if ($Problems -gt 0) { 1 } else { 0 })
