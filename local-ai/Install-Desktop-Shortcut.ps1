$ErrorActionPreference = 'Stop'
$starter = Join-Path $PSScriptRoot 'Start-JKPT-Local-AI.ps1'
if (-not (Test-Path -LiteralPath $starter -PathType Leaf)) {throw "Startfilen saknas: $starter"}
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'JKPT med lokal AI.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = (Get-Command powershell.exe -ErrorAction Stop).Source
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$starter`""
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.Description = 'Startar JoachimKantola PT med lokal OpenCode- och Ollama-AI'
$shortcut.IconLocation = "$env:SystemRoot\System32\imageres.dll,102"
$shortcut.Save()
Write-Output $shortcutPath
