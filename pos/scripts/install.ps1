# Store POS installer for Windows. Run from "Install POS Server.bat".
# - Downloads a private copy of Node.js (the engine the POS runs on) into this folder
# - Creates desktop shortcuts, starts the server automatically at log-in
# - Opens the Windows firewall port so other registers can connect
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root 'runtime'
$nodeExe = Join-Path $runtime 'node\node.exe'
$port = 8642
Write-Host ''
Write-Host '=== Store POS setup ===' -ForegroundColor Cyan
Write-Host "Folder: $root"

if (-not (Test-Path $nodeExe)) {
  Write-Host 'Downloading Node.js (about 30 MB)...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
  $rel = $index | Where-Object { $_.lts -and ([int]($_.version.TrimStart('v').Split('.')[0]) -ge 22) } | Select-Object -First 1
  $v = $rel.version
  $zip = Join-Path $env:TEMP "node-$v-win-x64.zip"
  Invoke-WebRequest "https://nodejs.org/dist/$v/node-$v-win-x64.zip" -OutFile $zip
  New-Item -ItemType Directory -Force -Path $runtime | Out-Null
  Expand-Archive $zip -DestinationPath $runtime -Force
  if (Test-Path (Join-Path $runtime 'node')) { Remove-Item (Join-Path $runtime 'node') -Recurse -Force }
  Rename-Item (Join-Path $runtime "node-$v-win-x64") 'node'
  Remove-Item $zip
  Write-Host "Node.js $v installed." -ForegroundColor Green
} else { Write-Host 'Node.js already installed.' }

$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$startup = [Environment]::GetFolderPath('Startup')

function Find-Browser {
  foreach ($k in @('msedge.exe', 'chrome.exe')) {
    foreach ($hive in @('HKLM:', 'HKCU:')) {
      $p = "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$k"
      if (Test-Path $p) { $v = (Get-ItemProperty $p).'(default)'; if ($v -and (Test-Path $v)) { return $v } }
    }
  }
  return $null
}
$browser = Find-Browser

$s = $shell.CreateShortcut((Join-Path $desktop 'Store POS Server.lnk'))
$s.TargetPath = Join-Path $root 'Start POS Server.bat'; $s.WorkingDirectory = $root; $s.WindowStyle = 7; $s.Save()
$s = $shell.CreateShortcut((Join-Path $startup 'Store POS Server.lnk'))
$s.TargetPath = Join-Path $root 'Start POS Server.bat'; $s.WorkingDirectory = $root; $s.WindowStyle = 7; $s.Save()
Write-Host 'The server will start automatically when this computer logs in.'

$s = $shell.CreateShortcut((Join-Path $desktop 'Store POS.lnk'))
if ($browser) { $s.TargetPath = $browser; $s.Arguments = "--app=http://localhost:$port --start-maximized" }
else { $s.TargetPath = "http://localhost:$port" }
$s.Save()
Write-Host 'Desktop shortcuts created: "Store POS" and "Store POS Server".' -ForegroundColor Green

try {
  $rule = Get-NetFirewallRule -DisplayName 'Store POS' -ErrorAction SilentlyContinue
  if (-not $rule) {
    Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -Command New-NetFirewallRule -DisplayName 'Store POS' -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private,Domain"
    Write-Host 'Firewall opened for other registers (port 8642).'
  }
} catch { Write-Host 'Could not open the firewall automatically. If other registers cannot connect, allow port 8642 in Windows Firewall.' -ForegroundColor Yellow }

$ips = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' }).IPAddress
Write-Host ''
Write-Host 'Done! On the OTHER registers, run "Set Up Register.bat" and enter this address:' -ForegroundColor Cyan
foreach ($ip in $ips) { Write-Host "    $ip" -ForegroundColor White }
Write-Host ''
Start-Process (Join-Path $root 'Start POS Server.bat') -WindowStyle Minimized
Start-Sleep -Seconds 3
if ($browser) { Start-Process $browser "--app=http://localhost:$port --start-maximized" } else { Start-Process "http://localhost:$port" }
