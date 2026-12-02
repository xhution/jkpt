$paramNoBrowser = $args -contains '-NoBrowser'
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$localHealth = 'http://127.0.0.1:4178/api/health'
$onlineHealth = 'https://ai.joachimkantola.se/api/health'
$publicApp = 'https://joachimkantola.se/app/'
$python = (Get-Command python -ErrorAction Stop).Source
$cloudflared = (Get-Command cloudflared.exe -ErrorAction Stop).Source
$encryptedToken = Join-Path $PSScriptRoot '.secrets\tunnel-token.dpapi'

if (-not (Test-Path -LiteralPath $encryptedToken -PathType Leaf)) {
    throw "Tunnel-token saknas. Kör först: $PSScriptRoot\Configure-JKPT-Online-AI.ps1"
}

$env:OPENCODE_CONFIG_DIR = 'E:\ollama\agents\opencode\config'
$env:XDG_CONFIG_HOME = 'E:\ollama\agents\opencode\config'
$env:OLLAMA_MODELS = 'E:\ollama'
$env:OLLAMA_HOST = '127.0.0.1:11473'
$env:CODEX_HOME = 'E:\ollama\agents\codex'
$env:CLAUDE_CONFIG_DIR = 'E:\ollama\agents\claude'

try {
    $health = Invoke-RestMethod -Uri $localHealth -TimeoutSec 2
} catch {
    Start-Process -FilePath $python -ArgumentList @('.\local-ai\server.py', '--host', '127.0.0.1', '--port', '4178') -WorkingDirectory $repo -WindowStyle Hidden
}

$localReady = $false
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    Start-Sleep -Milliseconds 250
    try {
        $health = Invoke-RestMethod -Uri $localHealth -TimeoutSec 2
        if ($health.status -eq 'ok') { $localReady = $true; break }
    } catch {}
}
if (-not $localReady) { throw 'Den lokala JKPT AI-servern kunde inte startas.' }

$existingTunnel = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*JKPT-Online-AI.token*' }
if (-not $existingTunnel) {
    $encryptedValue = (Get-Content -LiteralPath $encryptedToken -Raw).Trim().TrimStart([char]0xFEFF)
    $secureToken = $encryptedValue | ConvertTo-SecureString
    $credential = [pscredential]::new('jkpt', $secureToken)
    $plainToken = $credential.GetNetworkCredential().Password
    $tokenFile = Join-Path $env:LOCALAPPDATA 'JKPT\JKPT-Online-AI.token'
    New-Item -ItemType Directory -Path (Split-Path $tokenFile) -Force | Out-Null
    Set-Content -LiteralPath $tokenFile -Value $plainToken -NoNewline -Encoding ascii
    $plainToken = $null
    Start-Process -FilePath $cloudflared -ArgumentList @('tunnel', '--no-autoupdate', 'run', '--token-file', $tokenFile) -WindowStyle Hidden
    Start-Sleep -Seconds 2
    Remove-Item -LiteralPath $tokenFile -Force -ErrorAction SilentlyContinue
}

$online = $false
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Seconds 1
    try {
        $health = Invoke-RestMethod -Uri $onlineHealth -TimeoutSec 3 -Headers @{'Cache-Control'='no-cache'}
        if ($health.status -eq 'ok') { $online = $true; break }
    } catch {}
}
if (-not $online) {
    throw 'Den lokala AI:n körs, men https://ai.joachimkantola.se svarar inte. Kontrollera tunnelns public hostname i Cloudflare.'
}
if (-not $paramNoBrowser) { Start-Process $publicApp }
