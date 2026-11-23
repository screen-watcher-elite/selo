param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $PSScriptRoot
$Port = if ($env:PORT) { $env:PORT } else { '3001' }
$Url = "http://localhost:$Port"
$HealthUrl = "$Url/api/health"
$Entry = Join-Path $RootDir 'dist-server\index.mjs'
$DataDir = Join-Path $RootDir 'data'
$PidFile = Join-Path $DataDir 'selo.pid'

function Test-SeloHealth {
  try {
    $res = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 1 -ErrorAction Stop
    return ($null -ne $res -and $res.ok -eq $true)
  } catch {
    return $false
  }
}

if (-not (Test-SeloHealth)) {
  if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
  }

  if (-not (Test-Path $Entry)) {
    Push-Location $RootDir
    try {
      & npm.cmd run build | Out-Null
    } finally {
      Pop-Location
    }
  }

  $NodeExe = (Get-Command node -ErrorAction Stop).Source
  $StdOutLog = Join-Path $DataDir 'server.log'
  $StdErrLog = Join-Path $DataDir 'server.err.log'

  $proc = Start-Process `
    -FilePath $NodeExe `
    -ArgumentList @($Entry) `
    -WorkingDirectory $RootDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $StdOutLog `
    -RedirectStandardError $StdErrLog `
    -PassThru

  Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII

  $ready = $false
  for ($i = 0; $i -lt 80; $i++) {
    Start-Sleep -Milliseconds 150
    if (Test-SeloHealth) {
      $ready = $true
      break
    }
  }

  if (-not $ready) {
    throw "Selo server failed to become healthy at $HealthUrl within 12 seconds."
  }
}

if (-not $NoBrowser) {
  $candidates = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
  )

  $browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if ($browser) {
    Start-Process -FilePath $browser -ArgumentList @("--app=$Url")
  } else {
    Start-Process $Url
  }
}
