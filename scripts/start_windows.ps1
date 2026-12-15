# Start FinAlly in Docker (Windows PowerShell). Safe to run repeatedly.
#
# Usage: .\scripts\start_windows.ps1 [-Build] [-NoOpen]
#   -Build   rebuild the image even if it already exists
#   -NoOpen  don't open the browser
param(
    [switch]$Build,
    [switch]$NoOpen
)

# Not "Stop": Windows PowerShell 5.1 turns redirected docker stderr into terminating errors.
# Failures are checked through $LASTEXITCODE instead.
$ErrorActionPreference = "Continue"

$Image = "finally"
$Container = "finally"
$Volume = "finally-data"
$Port = 8000
$Url = "http://localhost:$Port"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Docker is not installed. Get it from https://docs.docker.com/get-docker/"
    exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker is not running. Start Docker Desktop and try again."
    exit 1
}

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example. Add your OPENAI_API_KEY to .env to enable AI chat."
}

docker image inspect $Image *> $null
if ($Build -or $LASTEXITCODE -ne 0) {
    Write-Host "Building the $Image image..."
    docker build -t $Image .
    if ($LASTEXITCODE -ne 0) { Write-Error "Docker build failed."; exit 1 }
    # A rebuilt image needs a fresh container
    docker rm -f $Container *> $null
}

$running = docker ps -q -f "name=^${Container}$"
if ($running) {
    Write-Host "FinAlly is already running."
} else {
    # Remove a stopped container left over from an earlier run (the volume keeps the data)
    docker rm -f $Container *> $null
    docker run -d `
        --name $Container `
        -v "${Volume}:/app/db" `
        -p "127.0.0.1:${Port}:8000" `
        --env-file .env `
        $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to start the container."; exit 1 }

    Write-Host -NoNewline "Starting FinAlly"
    for ($i = 0; $i -lt 30; $i++) {
        try {
            Invoke-WebRequest -Uri "$Url/api/health" -UseBasicParsing -TimeoutSec 2 | Out-Null
            break
        } catch {
            Write-Host -NoNewline "."
            Start-Sleep -Seconds 1
        }
    }
    Write-Host ""
}

Write-Host "FinAlly is running at $Url"
Write-Host "Stop it with .\scripts\stop_windows.ps1 (your data is kept in the '$Volume' volume)."

if (-not $NoOpen) {
    Start-Process $Url
}
