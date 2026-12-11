param(
    [switch]$Lan,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$PythonExe = Join-Path $RepoRoot "apps\api\.venv\Scripts\python.exe"
$WebDistIndex = Join-Path $RepoRoot "apps\web\dist\index.html"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Virtual environment tidak ditemukan di $PythonExe. Jalankan setup backend terlebih dahulu."
    exit 1
}

if (-not (Test-Path $WebDistIndex)) {
    Write-Host "Build frontend belum ditemukan. Membangun apps/web..." -ForegroundColor Cyan
    npm --prefix (Join-Path $RepoRoot "apps\web") run build
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

$BindHost = if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }
Write-Host "Menjalankan YTMusic Web Downloader di http://${BindHost}:${Port}" -ForegroundColor Green
if ($Lan) {
    Write-Host "Mode LAN aktif: perangkat lain di jaringan Wi-Fi yang sama dapat mengakses menggunakan IP PC ini pada port $Port." -ForegroundColor Yellow
}

& $PythonExe -m uvicorn app.main:app --app-dir (Join-Path $RepoRoot "apps\api") --host $BindHost --port $Port
