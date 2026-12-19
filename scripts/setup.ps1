<#
.SYNOPSIS
  One-time setup for Qasim AI Assistant.

.DESCRIPTION
  Checks Python, Node.js and Ollama, creates the Python virtual environment,
  installs backend and frontend packages, and shows which AI models are missing.
  It never downloads AI models unless you use -PullModels AND answer "y" for each one.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -PullModels
#>
param([switch]$PullModels)

. "$PSScriptRoot\common.ps1"
$missing = @()

Write-Host ""
Write-Host "Qasim AI Assistant - setup" -ForegroundColor White
Write-Host "Project folder: $Root" -ForegroundColor Gray

# ---------------------------------------------------------------- Python
Write-Step "Checking Python (3.10 to 3.14, 3.12 recommended)"
$py = Find-Python
if ($py) {
    Write-Ok "Python $($py.version) found ($($py.exe) $($py.args -join ' '))"
} else {
    Write-Bad "Python 3.10 - 3.14 not found."
    Write-Info "Install Python 3.12 from https://www.python.org/downloads/windows/"
    Write-Info "During install, tick 'Add python.exe to PATH'. Then open a new PowerShell and run setup again."
    $missing += "Python"
}

# ---------------------------------------------------------------- Node.js
Write-Step "Checking Node.js (20 or newer)"
$nodeOk = $false
if (Get-Command node -ErrorAction SilentlyContinue) {
    $nodeVersion = (& node --version).Trim()
    if ($nodeVersion -match '^v(\d+)\.' -and [int]$Matches[1] -ge 20) {
        Write-Ok "Node.js $nodeVersion found"
        $nodeOk = $true
    } else {
        Write-Bad "Node.js $nodeVersion is too old. Version 20 or newer is needed."
        $missing += "Node.js"
    }
} else {
    Write-Bad "Node.js not found."
    $missing += "Node.js"
}
if (-not $nodeOk) { Write-Info "Install the LTS version from https://nodejs.org, then open a new PowerShell." }

# ---------------------------------------------------------------- Backend packages
if ($py) {
    Write-Step "Creating the Python virtual environment (backend\.venv)"
    if (Test-Path $VenvPython) {
        Write-Ok "Virtual environment already exists"
    } else {
        & $py.exe @($py.args + @("-m", "venv", (Join-Path $BackendDir ".venv")))
        if ($LASTEXITCODE -ne 0) { throw "Could not create the virtual environment." }
        Write-Ok "Virtual environment created"
    }

    Write-Step "Installing backend packages (first time takes a few minutes)"
    & $VenvPython -m pip install --upgrade pip --quiet
    & $VenvPython -m pip install -r (Join-Path $BackendDir "requirements.txt")
    if ($LASTEXITCODE -ne 0) { throw "pip install failed. Read the error above, fix it, and run setup again." }
    Write-Ok "Backend packages installed"

    # Windows Smart App Control can block SQLAlchemy's optional compiled files; use its plain Python mode then
    & $VenvPython (Join-Path $BackendDir "fix_blocked.py")
    if ($LASTEXITCODE -ne 0) { Write-Warn "A Python package is blocked by Windows. Run: .\backend\.venv\Scripts\python.exe .\backend\check_imports.py and send the output." }
}

# ---------------------------------------------------------------- Frontend packages
if ($nodeOk) {
    Write-Step "Installing frontend packages (npm)"
    Push-Location $FrontendDir
    try {
        # Retries and long timeouts help on slow or unstable internet connections.
        # 'npm install' keeps packages that were already downloaded, so a retry continues where it stopped.
        $npmArgs = @("install", "--no-audit", "--no-fund", "--fetch-retries=6", "--fetch-retry-mintimeout=20000", "--fetch-retry-maxtimeout=120000", "--fetch-timeout=600000")
        $ok = $false
        for ($attempt = 1; $attempt -le 3 -and -not $ok; $attempt++) {
            if ($attempt -gt 1) { Write-Warn "npm install failed (attempt $($attempt - 1) of 3). Trying again in 10 seconds..."; Start-Sleep -Seconds 10 }
            & npm.cmd @npmArgs
            $ok = ($LASTEXITCODE -eq 0)
        }
        if (-not $ok) {
            Write-Bad "npm install failed 3 times. This is usually a slow or unstable internet connection."
            Write-Info "Check your internet, then run setup again. Packages already downloaded are kept."
            throw "npm install failed."
        }
    } finally { Pop-Location }
    Write-Ok "Frontend packages installed"
}

# ---------------------------------------------------------------- .env and folders
Write-Step "Preparing settings and data folders"
New-Item -ItemType Directory -Force -Path $LogsDir, $RunDir | Out-Null
$envExample = Join-Path $Root ".env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Ok "Created .env from .env.example"
} else {
    Write-Ok ".env already exists (not changed)"
}

# ---------------------------------------------------------------- Ollama
Write-Step "Checking Ollama"
$ollamaCmd = Get-Command ollama -ErrorAction SilentlyContinue
if ($ollamaCmd) { Write-Ok "Ollama is installed" } else {
    Write-Bad "Ollama is not installed."
    Write-Info "Download it from https://ollama.com/download/windows and install it."
    $missing += "Ollama"
}

$installed = Get-OllamaModels
if ($null -eq $installed) {
    if ($ollamaCmd) { Write-Warn "Ollama is installed but not running. Open 'Ollama' from the Start menu, then run setup again to check models." }
} else {
    Write-Ok "Ollama is running at $OllamaUrl ($($installed.Count) models installed)"
    $recommended = @(
        @{ name = "qwen2.5:3b"; size = 1.9; why = "main model (required)" },
        @{ name = "qwen2.5-coder:3b"; size = 1.9; why = "Coding Assistant (recommended)" },
        @{ name = "nomic-embed-text"; size = 0.3; why = "better document search (recommended)" },
        @{ name = "moondream"; size = 1.7; why = "Image Assistant (optional)" }
    )
    $freeGb = Get-FreeDiskGB $env:USERPROFILE
    Write-Info "Free disk space on your user drive: $freeGb GB"
    foreach ($m in $recommended) {
        if (Test-ModelInstalled $installed $m.name) {
            Write-Ok "$($m.name) installed - $($m.why)"
            continue
        }
        Write-Warn "$($m.name) not installed - $($m.why), about $($m.size) GB"
        Write-Info "Install command: ollama pull $($m.name)"
        if ($PullModels) {
            if ($freeGb -ge 0 -and $freeGb -lt ($m.size + 2)) {
                Write-Warn "Skipping: not enough free disk space."
                continue
            }
            $answer = Read-Host "  Download $($m.name) now (about $($m.size) GB)? [y/N]"
            if ($answer -match '^(y|yes)$') {
                & ollama pull $m.name
                if ($LASTEXITCODE -eq 0) { Write-Ok "$($m.name) downloaded" } else { Write-Warn "Download of $($m.name) failed" }
                $freeGb = Get-FreeDiskGB $env:USERPROFILE
            }
        }
    }
    if (-not (Test-ModelInstalled $installed "qwen2.5:3b") -and -not $PullModels) {
        Write-Info "Tip: run setup with -PullModels to download missing models one by one (it asks before each download)."
    }
}

# ---------------------------------------------------------------- Summary
Write-Host ""
if ($missing.Count -gt 0) {
    Write-Host "Setup finished with missing items: $($missing -join ', ')" -ForegroundColor Yellow
    Write-Host "Install them, open a NEW PowerShell window, and run setup again." -ForegroundColor Yellow
    exit 1
}
Write-Host "Setup complete." -ForegroundColor Green
Write-Host "Start the app with:  powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1" -ForegroundColor White
