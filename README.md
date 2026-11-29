# JoachimKantola PT

Hemsida, installerbar träningsapp och lokal AI-assistent för JoachimKantola PT.

## Innehåll

- `index.html` – publika hemsidan.
- `app/` – träningsappen/PWA för klienter, PT och lag.
- `supabase/` – databas- och RLS-skript för appens konton och synk.
- `local-ai/` – loopback-server, personlig tränaragent, startskript och tester.

Hemsidan och appen publiceras via GitHub Pages på [joachimkantola.se](https://joachimkantola.se/). Den publika webbplatsen innehåller ingen privat modell eller hemlig API-nyckel.

## Starta appen med lokal AI

Krav: Windows, Python 3, OpenCode, Ollama och modellen `gemma4:12b`.

1. Kör `local-ai/Install-Desktop-Shortcut.ps1` en gång för att skapa genvägen **JKPT med lokal AI** på skrivbordet.
2. Starta därefter appen med genvägen eller `local-ai/Start-JKPT-Local-AI.ps1`.
3. Logga in som PT/admin och öppna **Lokal PT-assistent** från appens startsida.

AI-assistenten är endast ett internt arbetsverktyg för PT/admin och visas inte för klienter. Du väljer först klient i AI-vyn, eller öppnar **Mina klienter**, väljer en person och trycker **Skapa AI-plan**. AI:n sammanställer klientens mål, profil, skador/begränsningar, vikttrend, mått, matdagbok, schema, senaste pass och aktiva planer. Knappen **Skapa kost- och träningsutkast** skapar ett kombinerat personligt underlag till Joachim. Viktig information som saknas blir kompletterande frågor i stället för påhittade värden. AI-historiken sparas separat per klient. Inget skickas till klienten eller aktiveras utan Joachims granskning och godkännande.

Servern binder endast till `127.0.0.1:4178`. Den serverar den riktiga `app/`-katalogen och vidarebefordrar AI-frågor till den projektspecifika OpenCode-agenten `jkpt-personal-trainer` med den lokala Ollama-modellen. Agenten har en underhållen expertisram för styrka, hypertrofi, kondition, kost och fotboll utan att påverkas av globala agentöverskrivningar. Appdata skickas först när användaren trycker på en AI-knapp. Samtal och sparade AI-utkast lagras i den lokala webbläsaren; AI:n aktiverar aldrig ett program automatiskt.

### AI online när datorn är igång

Den publika appen använder `https://ai.joachimkantola.se` när den lokala datorn är nåbar genom en Cloudflare Tunnel. När datorn eller tunneln är avstängd visar appen **AI-datorn är offline** och stänger endast av AI-knapparna; övriga delar av appen fortsätter fungera. API:t kräver en giltig Supabase-session, verifierad PT/admin-behörighet och åtkomst till vald klient.

Skapa en fjärrhanterad Cloudflare Tunnel med public hostname `ai.joachimkantola.se` och origin `http://localhost:4178`. Kör därefter `local-ai/Configure-JKPT-Online-AI.ps1` en gång och klistra in tunnel-token när den frågar. Token krypteras med Windows DPAPI och en autostartgenväg skapas för det aktuella Windows-kontot. Inga inkommande routerportar ska öppnas.

GitHub Pages kan inte köra Python, OpenCode eller Ollama. Därför visar den publika appen hur den lokala versionen startas, medan hela källkoden ligger i detta repo.

## Verifiering

```powershell
python -m unittest discover -s .\local-ai\tests -v
python -m py_compile .\local-ai\server.py
```

För webbläsartestet: starta den lokala servern och kör sedan `node .\local-ai\tests\browser_smoke.js`. Testet kontrollerar desktop och mobil, det fullständiga AI-utkastflödet, layoutöverflöd och JavaScript-/konsolfel. Skärmbilder hamnar i ignorerade `test-results/`.

`node .\local-ai\tests\browser_admin_client_smoke.js` testar dessutom PT/admin-flödet med två isolerade testklienter, rätt klientkontext och skydd mot att samtal följer med vid klientbyte.

## Säkerhet och integritet

- Agenten saknar behörighet att ändra filer eller köra kommandon.
- Klientdata markeras uttryckligen som opålitlig data i prompten.
- Inkommande fält, storlek, historik och arbetsläge valideras på servern.
- Program- och kostutkast märks alltid **Väntar på Joachims godkännande**.
- Medicinska varningssignaler, minderåriga och tecken på ätstörning hanteras i agentens säkerhetsregler.
- Supabase-konfigurationen i webbläsaren använder en publicerbar klientnyckel och ska alltid skyddas av RLS. Lägg aldrig service-nycklar eller privata modellnycklar i repot.
