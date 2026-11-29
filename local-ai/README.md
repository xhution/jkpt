# Lokal AI-brygga

`server.py` serverar den befintliga JKPT-appen från `../app` och skickar `POST /api/coach` till den begränsade OpenCode-agenten `personal-trainer` via lokal Ollama. Den kan nås online genom den utgående Cloudflare-tunneln när AI-datorn är igång.

- `GET /api/health` visar version, agent och modell.
- `POST /api/coach` tar JSON med meddelande, arbetsläge, tillåtna profildata och högst åtta historikposter.
- Tillåtna lägen är `chat` och `program_draft`.
- Servern accepterar högst 64 KiB och lyssnar endast på loopback.
- Utkast normaliseras på serversidan så statusen aldrig kan ändras av modellen.
- Nya kost- och träningsutkast använder ett enkelt tab-separerat `XHU_DRAFT_V2`-format som är stabilare för lokala modeller än fri JSON. Äldre JSON-utkast stöds fortfarande.
- För PT/admin kan den valda klientens tillåtna profil-, vikt-, mått-, kost-, tränings- och plandata skickas till modellen. Klientvalet och samtalshistoriken hålls separerade per klient i webbläsaren.
- AI-vyn och API-anropen kräver PT/admin-kontext och en vald klient. Klienter kan inte öppna AI-assistenten; modellen skriver endast beslutsunderlag till Joachim.
- Onlineanrop skickar Supabase-sessionen som Bearer-token. Servern verifierar användaren mot Supabase och kontrollerar vald klient genom `pt_clients` innan modellen får köras. Tillåtna webborigins, anropsstorlek och en enkel minutgräns kontrolleras också.
- Ett AI-jobb får normalt arbeta i upp till 15 minuter och ligger kvar för hämtning i minst en timme. Tidsgränsen kan ändras före start med `XHU_PT_TIMEOUT` (60–3600 sekunder).

Agentmallen i `agents/personal-trainer.md` installeras endast om agenten inte redan finns. En befintlig lokalt anpassad agent skrivs alltså inte över.

Modellen kan bytas till en annan lokalt installerad OpenCode/Ollama-modell före start:

```powershell
$env:XHU_PT_MODEL = 'ollama/gemma4:12b'
& .\local-ai\Start-JKPT-Local-AI.ps1
```
