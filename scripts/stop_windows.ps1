# scripts/stop_windows.ps1
# Stop and remove the FinAlly container on Windows. Safe to run repeatedly
# (PLAN.md section 11). The finally-data volume is kept, so your portfolio persists.
#
# Usage: .\scripts\stop_windows.ps1 [-Help]
#
# Written for Windows PowerShell 5.1 as well as PowerShell 7. Failures are checked
# through $LASTEXITCODE; the error action preference stays at Continue.
# CmdletBinding makes PowerShell reject unknown parameters instead of ignoring them.
[CmdletBinding()]
param(
    [switch]$Help
)

function Write-Failure([string]$Message) {
    [Console]::Error.WriteLine($Message)
}

if ($Help) {
    Write-Host "Usage: .\scripts\stop_windows.ps1"
    exit 0
}

# Same overrides as start_windows.ps1; the defaults are PLAN.md's names.
$Container = $env:FINALLY_CONTAINER
if (-not $Container) { $Container = "finally" }
$Volume = $env:FINALLY_VOLUME
if (-not $Volume) { $Volume = "finally-data" }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Failure "Docker is not installed."
    exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Failure "Docker is not running. Start Docker Desktop and try again."
    exit 1
}

docker container inspect $Container *> $null
if ($LASTEXITCODE -eq 0) {
    # 10 s lets uvicorn finish its graceful shutdown (5 s backstop) before Docker kills it.
    docker stop -t 10 $Container | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Failure "Stopping the ${Container} container failed."
        exit 1
    }
    docker rm $Container | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Failure "Removing the ${Container} container failed."
        exit 1
    }
    Write-Host "FinAlly stopped. Your data is kept in the '${Volume}' Docker volume."
} else {
    Write-Host "FinAlly is not running."
}
exit 0
