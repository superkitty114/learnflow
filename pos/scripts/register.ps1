# Sets up an extra register: a desktop shortcut that opens the POS from the server computer.
$ErrorActionPreference = 'Stop'
$server = Read-Host 'Server computer address (shown when you installed the server, e.g. 192.168.1.20)'
if (-not $server) { exit }
$url = "http://$($server.Trim()):8642"
try { Invoke-WebRequest "$url/api/status" -UseBasicParsing -TimeoutSec 5 | Out-Null; Write-Host 'Connected to the server.' -ForegroundColor Green }
catch { Write-Host "Could not reach $url right now. The shortcut is created anyway; make sure the server computer is on." -ForegroundColor Yellow }
$browser = $null
foreach ($k in @('msedge.exe', 'chrome.exe')) { foreach ($hive in @('HKLM:', 'HKCU:')) { $p = "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$k"; if (-not $browser -and (Test-Path $p)) { $browser = (Get-ItemProperty $p).'(default)' } } }
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Store POS.lnk'))
if ($browser) { $s.TargetPath = $browser; $s.Arguments = "--app=$url --start-maximized" } else { $s.TargetPath = $url }
$s.Save()
Write-Host 'Desktop shortcut "Store POS" created. When it opens, use File > Set This Register''s Name (e.g. "Register 2").' -ForegroundColor Green
if ($browser) { Start-Process $browser "--app=$url --start-maximized" }
Read-Host 'Press Enter to close'
