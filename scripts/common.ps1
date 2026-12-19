# Shared helpers for setup.ps1, start.ps1 and stop.ps1 (Windows PowerShell 5.1 and PowerShell 7).

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$DataDir = Join-Path $Root "data"
$LogsDir = Join-Path $DataDir "logs"
$RunDir = Join-Path $DataDir "run"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$OllamaUrl = "http://localhost:11434"

function Write-Step($text) { Write-Host ""; Write-Host "==> $text" -ForegroundColor Cyan }
function Write-Ok($text) { Write-Host "  [OK]   $text" -ForegroundColor Green }
function Write-Warn($text) { Write-Host "  [WARN] $text" -ForegroundColor Yellow }
function Write-Bad($text) { Write-Host "  [MISS] $text" -ForegroundColor Red }
function Write-Info($text) { Write-Host "         $text" -ForegroundColor Gray }

# Read OLLAMA URL from .env if the user changed it
$envFile = Join-Path $Root ".env"
if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*QASIM_OLLAMA_URL\s*=\s*(.+)\s*$') { $OllamaUrl = $Matches[1].Trim().Trim('"').TrimEnd('/') }
    }
}

function Test-Port([int]$Port) {
    # True when something is already listening on 127.0.0.1:$Port
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync("127.0.0.1", $Port)
        return ($task.Wait(400) -and $client.Connected)
    } catch { return $false } finally { $client.Close() }
}

function Get-OllamaModels {
    # Returns a list of installed model names, or $null when Ollama is not reachable
    try {
        $tags = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 4
        # The leading comma keeps an empty or one-item list as a list
        return ,@($tags.models | ForEach-Object { $_.name })
    } catch { return $null }
}

function Test-ModelInstalled($installed, [string]$name) {
    if ($null -eq $installed) { return $false }
    $full = if ($name.Contains(":")) { $name } else { "$name`:latest" }
    return ($installed -contains $full) -or ($installed -contains $name)
}

function Find-Python {
    # Prefer the Python launcher with a supported version, then python.exe on PATH
    $candidates = @(
        @{ exe = "py"; args = @("-3.12") }, @{ exe = "py"; args = @("-3.13") }, @{ exe = "py"; args = @("-3.11") },
        @{ exe = "py"; args = @("-3.10") }, @{ exe = "py"; args = @("-3") }, @{ exe = "python"; args = @() }
    )
    foreach ($c in $candidates) {
        if (-not (Get-Command $c.exe -ErrorAction SilentlyContinue)) { continue }
        try {
            $out = & $c.exe @($c.args + @("-c", "import sys; print('%d.%d' % sys.version_info[:2])")) 2>$null
            if ($LASTEXITCODE -eq 0 -and $out -match '^(\d+)\.(\d+)$') {
                $major = [int]$Matches[1]; $minor = [int]$Matches[2]
                if ($major -eq 3 -and $minor -ge 10 -and $minor -le 14) {
                    return @{ exe = $c.exe; args = $c.args; version = "$major.$minor" }
                }
            }
        } catch { }
    }
    return $null
}

function Get-FreeDiskGB([string]$Path) {
    try {
        $drive = (Get-Item $Path).PSDrive
        return [math]::Round($drive.Free / 1GB, 1)
    } catch { return -1 }
}
