$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$PythonExe = Join-Path $RepoRoot "apps\api\.venv\Scripts\python.exe"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Virtual environment tidak ditemukan di $PythonExe. Jalankan setup backend terlebih dahulu."
    exit 1
}

Write-Host "Menjalankan Backend FastAPI (http://127.0.0.1:8000) dan Frontend Vite (http://127.0.0.1:5173)..." -ForegroundColor Cyan

$apiProc = Start-Process -FilePath $PythonExe `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--app-dir", (Join-Path $RepoRoot "apps\api"), "--reload", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $RepoRoot `
    -NoNewWindow `
    -PassThru

$webProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "--prefix", (Join-Path $RepoRoot "apps\web"), "run", "dev" `
    -WorkingDirectory $RepoRoot `
    -NoNewWindow `
    -PassThru

try {
    while (-not $apiProc.HasExited -and -not $webProc.HasExited) {
        Start-Sleep -Milliseconds 500
    }
}
finally {
    Write-Host "`nMenghentikan server development..." -ForegroundColor Yellow
    if ($apiProc -and -not $apiProc.HasExited) {
        Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($webProc -and -not $webProc.HasExited) {
        Stop-Process -Id $webProc.Id -Force -ErrorAction SilentlyContinue
    }
}
