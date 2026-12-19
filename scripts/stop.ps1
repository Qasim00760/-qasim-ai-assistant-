<#
.SYNOPSIS
  Stops the Qasim AI Assistant backend and frontend that start.ps1 started.
  Ollama keeps running (it is a separate app). Quit it from the system tray if you want to free memory.
#>
param([switch]$Quiet)

. "$PSScriptRoot\common.ps1"

function Stop-Tree([int]$ProcessId, [string]$Name) {
    if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
        # /T also stops child processes, /F forces it
        & taskkill.exe /PID $ProcessId /T /F | Out-Null
        if (-not $Quiet) { Write-Ok "Stopped $Name (process $ProcessId)" }
    }
}

$pidFile = Join-Path $RunDir "pids.json"
$stopped = $false
if (Test-Path $pidFile) {
    $pids = Get-Content $pidFile -Raw | ConvertFrom-Json
    if ($pids.backend) { Stop-Tree ([int]$pids.backend) "backend"; $stopped = $true }
    if ($pids.frontend) { Stop-Tree ([int]$pids.frontend) "frontend"; $stopped = $true }
    Remove-Item $pidFile -Force
}

# Fallback: stop our own processes still listening on 8000 or 5173 (only if they belong to this project)
if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
    foreach ($port in 8000, 5173) {
        $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        foreach ($c in $conns) {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $($c.OwningProcess)" -ErrorAction SilentlyContinue
            if ($proc -and $proc.CommandLine -and ($proc.CommandLine -like "*app.main:app*" -or $proc.CommandLine -like "*vite*") -and (($proc.CommandLine -like "*$Root*") -or ($proc.ExecutablePath -like "$Root*") -or $proc.CommandLine -like "*node_modules/vite*")) {
                Stop-Tree ([int]$c.OwningProcess) "process on port $port"
                $stopped = $true
            }
        }
    }
}

if (-not $Quiet) {
    if ($stopped) { Write-Host "Qasim AI Assistant stopped." -ForegroundColor Green } else { Write-Host "Qasim AI Assistant was not running." -ForegroundColor Gray }
}
