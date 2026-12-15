# Stop and remove the FinAlly container (Windows PowerShell). Safe to run repeatedly.
# The finally-data volume is NOT removed, so your portfolio persists.

$Container = "finally"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Docker is not installed."
    exit 1
}

docker container inspect $Container *> $null
if ($LASTEXITCODE -eq 0) {
    docker rm -f $Container | Out-Null
    Write-Host "FinAlly stopped. Your data is kept in the 'finally-data' volume."
} else {
    Write-Host "FinAlly is not running."
}
