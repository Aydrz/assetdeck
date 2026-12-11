$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    # Use a space-free Cargo target directory so MinGW windres succeeds when the repo path has spaces.
    if (-not $env:CARGO_TARGET_DIR) {
        if ($env:TEMP -and ($env:TEMP -notmatch "\s")) {
            $env:CARGO_TARGET_DIR = Join-Path $env:TEMP "assetdeck-target"
        } else {
            $env:CARGO_TARGET_DIR = "C:\temp\assetdeck-target"
        }
    }

    if ($env:NPM_CMD -and (Test-Path $env:NPM_CMD)) {
        $npm = $env:NPM_CMD
    } else {
        $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
        if ($npmCmd) {
            $npm = $npmCmd.Source
        } else {
            throw "npm.cmd was not found on PATH. Install Node.js 22+ or set NPM_CMD."
        }
    }

    Write-Output "[1/5] Running Rust workspace tests..."
    cargo test --workspace
    if ($LASTEXITCODE -ne 0) {
        throw "cargo test --workspace failed with Exit Code $LASTEXITCODE"
    }

    Write-Output "[2/5] Running frontend Vitest suite..."
    & $npm test
    if ($LASTEXITCODE -ne 0) {
        throw "npm test failed with Exit Code $LASTEXITCODE"
    }

    Write-Output "[3/5] Building frontend production bundle..."
    & $npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "npm run build failed with Exit Code $LASTEXITCODE"
    }

    Write-Output "[4/5] Compiling portable release binary AssetDeck.exe..."
    cargo build --release -p assetdeck --bin AssetDeck
    if ($LASTEXITCODE -ne 0) {
        throw "cargo build --release failed with Exit Code $LASTEXITCODE"
    }

    $builtExe = Join-Path $env:CARGO_TARGET_DIR "release\AssetDeck.exe"
    if (-not (Test-Path $builtExe)) {
        throw "Release binary not found at $builtExe"
    }

    Write-Output "[5/5] Copying AssetDeck.exe and writing SHA256SUMS.txt..."
    $destExe = Join-Path $repoRoot "AssetDeck.exe"
    Copy-Item -Force $builtExe $destExe

    $hash = (Get-FileHash -Algorithm SHA256 -Path $destExe).Hash.ToLowerInvariant()
    $sizeBytes = (Get-Item $destExe).Length
    $sizeMb = [Math]::Round($sizeBytes / 1MB, 2)

    $sumsPath = Join-Path $repoRoot "SHA256SUMS.txt"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($sumsPath, "$hash  AssetDeck.exe`n", $utf8NoBom)

    Write-Output "Done: $destExe ($sizeMb MB / $sizeBytes bytes)"
    Write-Output "SHA-256: $hash"
}
finally {
    Pop-Location
}
