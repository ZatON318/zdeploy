param(
    [Parameter(Mandatory = $true)]
    [string]$Token,

    [string]$Addr = "127.0.0.1:7717",

    [string]$DataDir
)

$ErrorActionPreference = "Stop"

$exe = Join-Path $PSScriptRoot "bin\zdeploy-agent.exe"
if (-not (Test-Path $exe)) {
    Write-Host "Agent binary missing, building it first..."
    & (Join-Path $PSScriptRoot "build.ps1")
}

$arguments = @("--addr", $Addr, "--token", $Token)
if ($DataDir) {
    $env:ZDEPLOY_DATA_DIR = $DataDir
}

Write-Host "Starting zdeploy-agent on $Addr"
& $exe @arguments
