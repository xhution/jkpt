# Lokal AI-brygga

`server.py` serverar den befintliga JKPT-appen från `../app` och skickar `POST /api/coach` till den begränsade OpenCode-agenten `personal-trainer` via lokal Ollama.

- `GET /api/health` visar version, agent och modell.
- `POST /api/coach` tar JSON med meddelande, arbetsläge, tillåtna profildata och högst åtta historikposter.
- Tillåtna lägen är `chat` och `program_draft`.
- Servern accepterar högst 64 KiB och lyssnar endast på loopback.
- Utkast normaliseras på serversidan så statusen aldrig kan ändras av modellen.

Agentmallen i `agents/personal-trainer.md` installeras endast om agenten inte redan finns. En befintlig lokalt anpassad agent skrivs alltså inte över.

Modellen kan bytas till en annan lokalt installerad OpenCode/Ollama-modell före start:

```powershell
$env:XHU_PT_MODEL = 'ollama/gemma4:12b'
& .\local-ai\Start-JKPT-Local-AI.ps1
```
