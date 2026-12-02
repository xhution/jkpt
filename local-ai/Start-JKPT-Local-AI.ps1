$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$url = 'http://127.0.0.1:4178/'
$python = (Get-Command python -ErrorAction Stop).Source
$agentSource = Join-Path $PSScriptRoot 'agents\personal-trainer.md'
$agentDir = 'E:\ollama\agents\opencode\config\agents'
$agentTarget = Join-Path $agentDir 'personal-trainer.md'

$env:OPENCODE_CONFIG_DIR = 'E:\ollama\agents\opencode\config'
$env:XDG_CONFIG_HOME = 'E:\ollama\agents\opencode\config'
$env:OLLAMA_MODELS = 'E:\ollama'
$env:OLLAMA_HOST = '127.0.0.1:11473'
$env:CODEX_HOME = 'E:\ollama\agents\codex'
$env:CLAUDE_CONFIG_DIR = 'E:\ollama\agents\claude'

if (-not (Test-Path -LiteralPath $agentTarget -PathType Leaf)) {
    New-Item -ItemType Directory -Path $agentDir -Force | Out-Null
    Copy-Item -LiteralPath $agentSource -Destination $agentTarget
}

try {
    $health = Invoke-RestMethod -Uri ($url + 'api/health') -TimeoutSec 2
    if ($health.status -eq 'ok') {
        Start-Process $url
        exit 0
    }
} catch {
    # Servern är inte startad ännu.
}

Start-Process -FilePath $python -ArgumentList @('.\local-ai\server.py', '--host', '127.0.0.1', '--port', '4178') -WorkingDirectory $repo -WindowStyle Hidden

$ready = $false
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    Start-Sleep -Milliseconds 250
    try {
        $health = Invoke-RestMethod -Uri ($url + 'api/health') -TimeoutSec 2
        if ($health.status -eq 'ok') {$ready = $true; break}
    } catch {
        # Vänta tills servern är redo.
    }
}
if (-not $ready) {throw 'JKPT-servern kunde inte startas på http://127.0.0.1:4178/'}
Start-Process $url
