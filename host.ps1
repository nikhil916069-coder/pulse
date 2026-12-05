# Puts Pulse on the internet through Cloudflare, in one command:
#   .\host.ps1            build the site, open the Cloudflare tunnel, point PUBLIC_URL at it, start the server
#   .\host.ps1 -NoBuild   same, without rebuilding the site
# With a named tunnel (see pulse-server\HOSTING.md) the address stays the same every time.
# Without one, Cloudflare gives a free *.trycloudflare.com address that changes on every start.
# Keep this window open: closing it (or Ctrl+C) takes the site offline. No keys are printed.
param([switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$server = Join-Path $root 'pulse-server'
$envFile = Join-Path $server '.env'
$logDir = Join-Path $server 'data'
$tunnelLog = Join-Path $logDir 'cloudflared.log'

$cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
if (-not (Test-Path $cf)) { $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue; if ($cmd) { $cf = $cmd.Source } else { throw 'cloudflared is not installed. Install it with: winget install Cloudflare.cloudflared' } }
if (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 8787 is already in use. Stop the other Pulse server (or dev preview) first.' }

if (-not $NoBuild) {
  Write-Host 'Building the website...'
  Push-Location (Join-Path $root 'pulse-site'); try { npm run build | Out-Null; if ($LASTEXITCODE) { throw 'Website build failed.' } } finally { Pop-Location }
}

# Named tunnel if one is set up, else a quick tunnel.
$cfg = Join-Path $env:USERPROFILE '.cloudflared\config.yml'
$hostLine = if (Test-Path $cfg) { Select-String -Path $cfg -Pattern '^\s*-?\s*hostname:\s*(\S+)' | Select-Object -First 1 } else { $null }
New-Item -ItemType Directory -Force $logDir | Out-Null
if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force }
if ($hostLine) {
  $url = 'https://' + $hostLine.Matches[0].Groups[1].Value
  Write-Host "Starting the named Cloudflare tunnel for $url ..."
  $tunnel = Start-Process -FilePath $cf -ArgumentList 'tunnel', '--no-autoupdate', 'run' -RedirectStandardError $tunnelLog -WindowStyle Hidden -PassThru
} else {
  Write-Host 'Starting a Cloudflare quick tunnel...'
  $tunnel = Start-Process -FilePath $cf -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://localhost:8787' -RedirectStandardError $tunnelLog -WindowStyle Hidden -PassThru
  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $tunnelLog) { $m = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1; if ($m) { $url = $m.Matches[0].Value } }
  }
  if (-not $url) { Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue; throw "Cloudflare did not give an address within 60 seconds. See $tunnelLog" }
}

# Phone calls come back to PUBLIC_URL, so it must be this address.
$lines = [IO.File]::ReadAllLines($envFile)
$found = $false
$lines = $lines | ForEach-Object { if ($_ -match '^PUBLIC_URL=') { $found = $true; "PUBLIC_URL=$url" } else { $_ } }
if (-not $found) { $lines += "PUBLIC_URL=$url" }
[IO.File]::WriteAllLines($envFile, $lines, (New-Object Text.UTF8Encoding $false))

Write-Host ''
Write-Host "Pulse is online at: $url" -ForegroundColor Green
Write-Host 'Open it on your phone. Keep this window open; press Ctrl+C to stop.'
Write-Host ''
Push-Location $server
try {
  $env:NODE_ENV = 'production'
  node --env-file=.env src/index.ts
} finally {
  Pop-Location
  Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue
  Write-Host 'Stopped. The site is offline.'
}
