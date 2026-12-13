$ErrorActionPreference = "Stop"

# Builds the Windows agent (for local development) and the Linux binary that
# runs on nodes. Requires Go; PATH is fixed for machines where the installer
# updated the system PATH after the current shell started.
$go = "C:\Program Files\Go\bin\go.exe"
if (-not (Test-Path $go)) {
    $go = "go"
}

$version = "0.1.0"
$outDir = Join-Path $PSScriptRoot "bin"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Push-Location $PSScriptRoot
try {
    & $go build -trimpath -ldflags "-s -w -X main.version=$version" -o (Join-Path $outDir "zdeploy-agent.exe") .
    if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }

    $env:GOOS = "linux"
    $env:GOARCH = "amd64"
    & $go build -trimpath -ldflags "-s -w -X main.version=$version" -o (Join-Path $outDir "zdeploy-agent-linux-amd64") .
    if ($LASTEXITCODE -ne 0) { throw "Linux build failed" }
    Remove-Item Env:GOOS
    Remove-Item Env:GOARCH

    Write-Host "Built:"
    Write-Host "  $outDir\zdeploy-agent.exe"
    Write-Host "  $outDir\zdeploy-agent-linux-amd64"
}
finally {
    Pop-Location
}
