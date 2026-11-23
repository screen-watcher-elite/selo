$ErrorActionPreference = 'SilentlyContinue'
$RootDir = Split-Path -Parent $PSScriptRoot
$Port = if ($env:PORT) { [int]$env:PORT } else { 3001 }
$PidFile = Join-Path $RootDir 'data\selo.pid'

if (Test-Path $PidFile) {
  $rawPid = (Get-Content $PidFile -Raw).Trim()
  if ($rawPid -match '^\d+$') {
    $proc = Get-Process -Id ([int]$rawPid) -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -match '^node') {
      Stop-Process -Id $proc.Id -Force
      Write-Output "Stopped Selo server (PID $($proc.Id))."
    }
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

# Also clean up any stray node process still listening on $Port
$conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) {
  $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -match '^node') {
    Stop-Process -Id $proc.Id -Force
    Write-Output "Stopped Selo listener on port $Port (PID $($proc.Id))."
  }
}
