<#
.SYNOPSIS
  Starts Qasim AI Assistant (FastAPI backend + React frontend) on this computer only.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1 -NoBrowser
#>
param([switch]$NoBrowser)

. "$PSScriptRoot\common.ps1"

Write-Host ""
Write-Host "Starting Qasim AI Assistant" -ForegroundColor White

# ---------------------------------------------------------------- Checks
if (-not (Test-Path $VenvPython)) { Write-Bad "Backend is not set up. Run: powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1"; exit 1 }
if (-not (Test-Path (Join-Path $FrontendDir "node_modules\vite\bin\vite.js"))) { Write-Bad "Frontend is not set up. Run setup.ps1 first."; exit 1 }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Bad "Node.js not found. Install it from https://nodejs.org"; exit 1 }
New-Item -ItemType Directory -Force -Path $LogsDir, $RunDir | Out-Null

$pidFile = Join-Path $RunDir "pids.json"
if (Test-Path $pidFile) {
    $old = Get-Content $pidFile -Raw | ConvertFrom-Json
    $alive = @($old.backend, $old.frontend) | Where-Object { $_ -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) }
    if ($alive) {
        Write-Warn "Qasim AI Assistant already seems to be running. Open http://localhost:5173"
        Write-Info "To restart, run stop.ps1 first."
        if (-not $NoBrowser) { Start-Process "http://localhost:5173" }
        exit 0
    }
}
foreach ($port in 8000, 5173) {
    if (Test-Port $port) {
        Write-Bad "Port $port is already used by another program. Close it (or run stop.ps1) and try again."
        exit 1
    }
}

# ---------------------------------------------------------------- Ollama
Write-Step "Checking Ollama at $OllamaUrl"
$models = Get-OllamaModels
if ($null -eq $models -and (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Info "Ollama is not running. Starting it in the background..."
    # Keep only one model in memory at a time: important on a 16 GB laptop without a GPU
    $env:OLLAMA_MAX_LOADED_MODELS = "1"
    $env:OLLAMA_NUM_PARALLEL = "1"
    Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogsDir "ollama.out.log") -RedirectStandardError (Join-Path $LogsDir "ollama.err.log") | Out-Null
    for ($i = 0; $i -lt 20 -and $null -eq $models; $i++) { Start-Sleep -Milliseconds 750; $models = Get-OllamaModels }
}
if ($null -eq $models) {
    Write-Warn "Ollama is not running. The app will open, but AI answers need Ollama."
    Write-Info "Install it from https://ollama.com/download/windows or open 'Ollama' from the Start menu."
} else {
    Write-Ok "Ollama connected ($($models.Count) models installed)"
    if (-not (Test-ModelInstalled $models "qwen2.5:3b")) { Write-Warn "Main model missing. Install it with: ollama pull qwen2.5:3b" }
}

# ---------------------------------------------------------------- Backend
Write-Step "Starting the backend (FastAPI) on http://127.0.0.1:8000"
$backend = Start-Process -FilePath $VenvPython `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $BackendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $LogsDir "backend.out.log") -RedirectStandardError (Join-Path $LogsDir "backend.err.log")

# ---------------------------------------------------------------- Frontend
Write-Step "Starting the frontend (React + Vite) on http://localhost:5173"
$frontend = Start-Process -FilePath "node" `
    -ArgumentList "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5173", "--strictPort" `
    -WorkingDirectory $FrontendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $LogsDir "frontend.out.log") -RedirectStandardError (Join-Path $LogsDir "frontend.err.log")

@{ backend = $backend.Id; frontend = $frontend.Id; started = (Get-Date).ToString("s") } | ConvertTo-Json | Set-Content -Path $pidFile -Encoding ASCII

# ---------------------------------------------------------------- Wait until both answer
$backendUp = $false
for ($i = 0; $i -lt 60; $i++) {
    if ($backend.HasExited) { break }
    try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2 | Out-Null; $backendUp = $true; break } catch { Start-Sleep -Milliseconds 500 }
}
if (-not $backendUp) {
    Write-Bad "The backend did not start. Last lines of data\logs\backend.err.log:"
    Get-Content (Join-Path $LogsDir "backend.err.log") -Tail 20 -ErrorAction SilentlyContinue
    & "$PSScriptRoot\stop.ps1" -Quiet
    exit 1
}
Write-Ok "Backend is running"

$frontendUp = $false
for ($i = 0; $i -lt 60; $i++) {
    if ($frontend.HasExited) { break }
    if (Test-Port 5173) { $frontendUp = $true; break }
    Start-Sleep -Milliseconds 500
}
if (-not $frontendUp) {
    Write-Bad "The frontend did not start. Last lines of data\logs\frontend.err.log:"
    Get-Content (Join-Path $LogsDir "frontend.err.log") -Tail 20 -ErrorAction SilentlyContinue
    & "$PSScriptRoot\stop.ps1" -Quiet
    exit 1
}
Write-Ok "Frontend is running"

Write-Host ""
Write-Host "Qasim AI Assistant is running on this computer only:" -ForegroundColor Green
Write-Host "  App:          http://localhost:5173"
Write-Host "  Backend:      http://localhost:8000"
Write-Host "  API docs:     http://localhost:8000/docs"
Write-Host "  Logs:         $LogsDir"
Write-Host ""
Write-Host "Stop it with:   powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1" -ForegroundColor White
if (-not $NoBrowser) { Start-Process "http://localhost:5173" }
