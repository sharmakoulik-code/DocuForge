$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

function Stop-Setup([string]$Message) {
    Write-Host "DocuForge setup stopped: $Message" -ForegroundColor Red
    exit 1
}

foreach ($RequiredPath in @("backend\requirements.lock", "package-lock.json", "frontend\index.html")) {
    if (-not (Test-Path $RequiredPath)) {
        Stop-Setup "This download is incomplete; missing $RequiredPath. Clone or download the latest main branch."
    }
}

$Python = Get-Command python.exe -ErrorAction SilentlyContinue
if (-not $Python) {
    Stop-Setup "64-bit Python 3.11 or newer is required. Install it, reopen PowerShell, and retry."
}
$PythonVersionText = & $Python.Source -c "import platform; print(platform.python_version())"
if ($LASTEXITCODE -ne 0) {
    Stop-Setup "Python could not start. Disable the Microsoft Store alias or reinstall Python."
}
$PythonVersion = [Version]$PythonVersionText.Trim()
if ($PythonVersion -lt [Version]"3.11.0") {
    Stop-Setup "Python $PythonVersion is too old; Python 3.11 or newer is required."
}
$PythonBits = & $Python.Source -c "import struct; print(struct.calcsize('P') * 8)"
if ($LASTEXITCODE -ne 0 -or $PythonBits.Trim() -ne "64") {
    Stop-Setup "A 64-bit Python installation is required."
}

$Node = Get-Command node.exe -ErrorAction SilentlyContinue
$Npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $Node -or -not $Npm) {
    Stop-Setup "Node.js with npm is required. Install Node.js 22 LTS, reopen PowerShell, and retry."
}
$NodeVersionText = (& $Node.Source -p "process.versions.node").Trim()
if ($LASTEXITCODE -ne 0 -or [Version]$NodeVersionText -lt [Version]"22.12.0") {
    Stop-Setup "Node $NodeVersionText is too old; Node 22.12 or newer is required."
}

Write-Host "Python $PythonVersionText (64-bit)" -ForegroundColor DarkGray
Write-Host "Node $NodeVersionText" -ForegroundColor DarkGray

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Creating the local Python environment..."
    & $Python.Source -m venv .venv
    if ($LASTEXITCODE -ne 0) { Stop-Setup "Could not create .venv." }
}

Write-Host "Installing approved pinned Python packages..."
& ".venv\Scripts\python.exe" -m pip install --no-cache-dir -r "backend\requirements.lock"
if ($LASTEXITCODE -ne 0) { Stop-Setup "Python dependency installation failed." }
& ".venv\Scripts\python.exe" -m pip check
if ($LASTEXITCODE -ne 0) { Stop-Setup "Python dependency consistency check failed." }

Write-Host "Installing approved pinned interface packages..."
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1"
& $Npm.Source ci --no-fund
if ($LASTEXITCODE -ne 0) { Stop-Setup "npm dependency installation failed." }
& $Npm.Source run build
if ($LASTEXITCODE -ne 0) { Stop-Setup "The DocuForge interface build failed." }

if (-not (Test-Path "frontend\dist\index.html")) {
    Stop-Setup "The build finished without producing frontend\dist\index.html."
}

Write-Host ""
Write-Host "DocuForge M1 setup complete." -ForegroundColor Green
Write-Host "Start it by double-clicking START-DOCUFORGE.cmd in the repository root."
