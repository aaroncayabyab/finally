# scripts/start_windows.ps1
# Start FinAlly in Docker on Windows. Safe to run repeatedly (PLAN.md section 11).
#
# Usage: .\scripts\start_windows.ps1 [-Build] [-NoOpen] [-Help]
#   -Build    rebuild the image even if it already exists
#   -NoOpen   do not open the browser
#   -Help     print this usage and exit
#
# If PowerShell refuses to run unsigned scripts, start it with:
#   powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1
#
# The app is published on 127.0.0.1 only: it has no login, so anyone who can reach the
# port can trade and spend OpenAI credit. Your data lives in the finally-data Docker
# volume and survives stopping, removing and rebuilding the container.
#
# Written for Windows PowerShell 5.1 (the Windows default) as well as PowerShell 7:
# no pipeline-chain, null-coalescing or ternary operators. The error action preference
# is left at Continue, because with Stop, Windows PowerShell 5.1 turns docker's stderr
# into terminating errors. Every docker and git call is checked through $LASTEXITCODE.
# CmdletBinding makes PowerShell reject unknown parameters such as a misspelled -Build.
[CmdletBinding()]
param(
    [switch]$Build,
    [switch]$NoOpen,
    [switch]$Help
)

function Show-Usage {
    Write-Host "Usage: .\scripts\start_windows.ps1 [-Build] [-NoOpen]"
    Write-Host "  -Build    rebuild the image even if it already exists"
    Write-Host "  -NoOpen   do not open the browser"
}

function Write-Failure([string]$Message) {
    [Console]::Error.WriteLine($Message)
}

if ($Help) {
    Show-Usage
    exit 0
}

# Overridable names, so automated checks can run this script against throwaway
# finally-e2e-* resources. The defaults are PLAN.md's, the same as start_mac.sh.
$Image = $env:FINALLY_IMAGE
if (-not $Image) { $Image = "finally" }
$Container = $env:FINALLY_CONTAINER
if (-not $Container) { $Container = "finally" }
$Volume = $env:FINALLY_VOLUME
if (-not $Volume) { $Volume = "finally-data" }
$Port = $env:FINALLY_PORT
if (-not $Port) { $Port = "8000" }
$Url = "http://localhost:${Port}"
$HealthUrl = "http://127.0.0.1:${Port}/api/health"
$HealthWaitSeconds = 60
$RevisionLabel = "org.opencontainers.image.revision"

# Invoke-WebRequest draws a progress bar on 5.1 that slows every call down.
$ProgressPreference = "SilentlyContinue"

# Run from the repository root without changing the caller's current directory.
Push-Location (Join-Path $PSScriptRoot "..")
try {
    # --- prerequisites ---

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Write-Failure "Docker is not installed. Get it from https://docs.docker.com/get-docker/"
        exit 1
    }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Failure "Docker is not running. Start Docker Desktop and try again."
        exit 1
    }

    # --- .env (PLAN.md section 5): created once from the template, never overwritten or printed ---

    if (-not (Test-Path -LiteralPath ".env")) {
        # Windows has no chmod: the copy inherits the permissions of the user's profile
        # folder, which other standard users cannot read.
        Copy-Item -LiteralPath ".env.example" -Destination ".env"
        Write-Host "Created .env from .env.example. Add your OPENAI_API_KEY to .env to enable AI chat."
    }

    # --- image ---

    $HeadSha = ""
    if (Get-Command git -ErrorAction SilentlyContinue) {
        $HeadSha = git rev-parse HEAD 2> $null
        if ($LASTEXITCODE -ne 0) { $HeadSha = "" }
        if ($HeadSha) { $HeadSha = "$HeadSha".Trim() }
    }
    $BuildSha = $HeadSha
    if (-not $BuildSha) { $BuildSha = "unknown" }

    $NeedBuild = [bool]$Build
    if (-not $NeedBuild) {
        docker image inspect $Image *> $null
        if ($LASTEXITCODE -ne 0) { $NeedBuild = $true }
    }
    if ($NeedBuild) {
        Write-Host "Building the ${Image} image..."
        docker build --build-arg "GIT_SHA=$BuildSha" -t $Image .
        if ($LASTEXITCODE -ne 0) {
            Write-Failure "Building the ${Image} image failed."
            exit 1
        }
        # A rebuilt image needs a fresh container; the volume keeps the data.
        docker rm -f $Container *> $null
    }

    # Warn, never rebuild on our own, when the image was built from another commit.
    # The labels are read as JSON: Windows PowerShell 5.1 mangles the double quotes a
    # Go template with index would need.
    if ($HeadSha) {
        $Label = ""
        $LabelsJson = docker image inspect --format "{{json .Config.Labels}}" $Image 2> $null
        if ($LASTEXITCODE -eq 0 -and $LabelsJson) {
            $Labels = ($LabelsJson -join "`n") | ConvertFrom-Json
            if ($Labels) { $Label = $Labels.$RevisionLabel }
        }
        if ($Label -eq "unknown") { $Label = "" }
        if ($Label -ne $HeadSha) {
            $BuiltFrom = "an unknown commit"
            if ($Label) { $BuiltFrom = $Label.Substring(0, [Math]::Min(7, $Label.Length)) }
            $Current = $HeadSha.Substring(0, [Math]::Min(7, $HeadSha.Length))
            Write-Warning "the ${Image} image was built from ${BuiltFrom}, but this checkout is at ${Current}. Run .\scripts\start_windows.ps1 -Build to rebuild."
        }
    }

    # --- container ---

    $Running = docker ps -q --filter "name=^${Container}`$"
    if ($Running) {
        Write-Host "FinAlly is already running."
    } else {
        # A stopped container left over from an earlier run; the volume keeps the data.
        docker rm -f $Container *> $null
        docker run -d --name $Container --volume "${Volume}:/app/db" --publish "127.0.0.1:${Port}:8000" --env-file .env --stop-timeout 10 $Image | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Failure "Starting the ${Container} container failed."
            exit 1
        }

        Write-Host -NoNewline "Starting FinAlly"
        $Healthy = $false
        for ($i = 0; $i -lt $HealthWaitSeconds; $i++) {
            try {
                Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2 | Out-Null
                $Healthy = $true
                break
            } catch {
                # not answering yet
            }
            $StillUp = docker ps -q --filter "name=^${Container}`$"
            if (-not $StillUp) { break }  # the container exited: no point waiting
            Write-Host -NoNewline "."
            Start-Sleep -Seconds 1
        }
        Write-Host ""
        if (-not $Healthy) {
            Write-Failure "FinAlly did not become healthy within ${HealthWaitSeconds} s. Last log lines:"
            docker logs --tail 50 $Container
            exit 1
        }
    }

    Write-Host "FinAlly is running at ${Url}"
    Write-Host "Stop it with .\scripts\stop_windows.ps1. Your data stays in the '${Volume}' Docker volume."

    if (-not $NoOpen) {
        try {
            Start-Process $Url
        } catch {
            # no browser available: the URL is printed above
        }
    }
    exit 0
} finally {
    Pop-Location
}
