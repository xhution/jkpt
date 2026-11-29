$ErrorActionPreference = 'Stop'

$cloudflared = (Get-Command cloudflared.exe -ErrorAction Stop).Source
$secretDir = Join-Path $PSScriptRoot '.secrets'
$secretPath = Join-Path $secretDir 'tunnel-token.dpapi'
$starter = Join-Path $PSScriptRoot 'Start-JKPT-Online-AI.ps1'

Write-Host 'Klistra in token för den fjärrhanterade Cloudflare-tunneln JKPT AI.'
Write-Host 'Token visas inte och krypteras för ditt Windows-konto med DPAPI.'
$secureToken = Read-Host 'Tunnel-token' -AsSecureString
if ($secureToken.Length -lt 20) { throw 'Tunnel-token verkar vara för kort.' }

New-Item -ItemType Directory -Path $secretDir -Force | Out-Null
$secureToken | ConvertFrom-SecureString | Set-Content -LiteralPath $secretPath -Encoding ascii

$startup = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startup 'JKPT Online AI.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = (Get-Command powershell.exe -ErrorAction Stop).Source
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$starter`""
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.Description = 'Startar JKPT:s lokala AI och säkra Cloudflare-tunnel när Joachim loggar in i Windows'
$shortcut.IconLocation = "$env:SystemRoot\System32\imageres.dll,102"
$shortcut.Save()

Write-Output "Krypterad tunnel-token: $secretPath"
Write-Output "Autostart: $shortcutPath"
Write-Output "Cloudflared: $cloudflared"
& $starter
