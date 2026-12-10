// JoachimKantola PT – skickar pushaviseringar när någon skriver i lagchatten.
// Läggs in i Supabase → Edge Functions → Deploy a new function → namn: skicka-push
// Behöver inga egna secrets. Nycklarna skapas automatiskt första gången.
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import postgres from "npm:postgres@3.4.5";

// Direkt databaskoppling (finns alltid i Supabase), så vi slipper servernycklar
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Nya nycklar (SUPABASE_*_KEYS) i första hand, gamla som reserv
const pick = (dict: string, legacy: string) => {
  try {
    const j = JSON.parse(Deno.env.get(dict) || "{}");
    const v = j.default || Object.values(j)[0];
    if (v) return String(v);
  } catch (_) { /* */ }
  return Deno.env.get(legacy) || "";
};

const cut = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

type Msg = { kind?: string; text?: string | null; drill?: Record<string, unknown> | null; data?: Record<string, unknown> | null; sender_name?: string | null; created_at: string };
function preview(m: Msg) {
  const d = (m.data || {}) as Record<string, string>, t = (m.text || "").trim();
  if (m.kind === "poll") return "📊 Omröstning: " + (d.q || "");
  if (m.kind === "rsvp") return "📅 Kallelse: " + (d.title || d.t || d.n || "");
  if (m.kind === "sess") return "📋 Pass: " + (d.title || "");
  if (m.kind === "img") return "📷 Bild" + (t ? ": " + t : "");
  if (m.drill) {
    const dr = m.drill as Record<string, string>;
    return "⚽ " + (dr.n || dr.name || "Övning") + (t ? " – " + t : "");
  }
  return t || "Nytt meddelande";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Fel metod" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = pick("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");

    const userDb = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await userDb.auth.getUser();
    if (!u?.user) return json({ error: "Inte inloggad" }, 401);
    // Hämta eller skapa nycklarna
    type Keys = { public_key: string; private_key: string };
    let keys: Keys | undefined;
    try {
      [keys] = (await sql`select public_key, private_key from public.push_keys where id = 1`) as unknown as Keys[];
      if (!keys) {
        const k = webpush.generateVAPIDKeys();
        await sql`insert into public.push_keys (id, public_key, private_key) values (1, ${k.publicKey}, ${k.privateKey}) on conflict (id) do nothing`;
        [keys] = (await sql`select public_key, private_key from public.push_keys where id = 1`) as unknown as Keys[];
      }
    } catch (e) {
      return json({ error: "Kör databaskod del 10 först", detail: String((e as Error).message || e).slice(0, 200) }, 500);
    }
    if (!keys) return json({ error: "Kunde inte skapa nycklar" }, 500);

    const body = await req.json().catch(() => ({}));
    if (body.action === "key") return json({ key: keys.public_key });

    webpush.setVapidDetails("mailto:pt@joachimkantola.se", keys.public_key, keys.private_key);
    // PT:er som har program till klienten eller har skrivit i tråden. Annars alla admins.
    const coachesOf = async (cid: string) => {
      const rows = await sql`select distinct coach_id::text as id from public.programs where client_id = ${cid}
        union select distinct sender::text from public.messages where client_id = ${cid} and sender <> ${cid}`;
      let ids = rows.map((x) => String(x.id)).filter((id) => id !== u.user.id);
      if (!ids.length) {
        const ad = await sql`select id::text as id from public.profiles where role = 'admin'`;
        ids = ad.map((x) => String(x.id)).filter((id) => id !== u.user.id);
      }
      return ids;
    };
    const send = async (userIds: string[], payload: Record<string, unknown>) => {
      if (!userIds.length) return { sent: 0, removed: 0 };
      const subs = await sql`select endpoint, p256dh, auth from public.push_subs where user_id = any(${userIds}::uuid[])`;
      let sent = 0, removed = 0;
      await Promise.all((subs || []).map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: "high" });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) { await sql`delete from public.push_subs where endpoint = ${s.endpoint}`; removed++; }
        }
      }));
      return { sent, removed };
    };

    // Testavisering som ser ut som ett riktigt chattmeddelande, bara till en själv
    if (body.action === "testchat") {
      const team = String(body.team_id || "");
      let name = "Lagchatten";
      if (team) {
        const [t] = await sql`select t.name from public.teams t join public.team_members m on m.team_id = t.id where t.id = ${team} and m.user_id = ${u.user.id}`;
        if (t) name = String(t.name);
      }
      const r = await send([u.user.id], {
        title: `Testtränare · ${name}`,
        body: "Hej! Så här ser det ut när någon skriver i lagchatten 👋",
        url: team ? `/app/?chat=${team}` : "/app/",
        chat: team || null,
        tag: "testchat",
      });
      return json({ ok: true, ...r });
    }

    // PT-chatten: klient skriver -> klientens PT (eller admin), PT skriver -> klienten
    if (body.action === "pt") {
      const cid = String(body.client_id || "");
      if (!cid) return json({ error: "client_id saknas" }, 400);
      const { data: m } = await userDb.from("messages").select("id,client_id,sender,sender_name,text,created_at")
        .eq("client_id", cid).eq("sender", u.user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!m) return json({ error: "Inget meddelande" }, 404);
      if (Date.now() - new Date(m.created_at).getTime() > 120_000) return json({ ok: true, sent: 0, old: true });
      const who = (m.sender_name || "Någon").trim();
      if (u.user.id !== cid) {
        const r = await send([cid], { title: `${who} (din PT)`, body: cut(m.text || ""), url: "/app/?go=pt", go: "pt:" + cid, tag: "pt-" + cid });
        return json({ ok: true, ...r });
      }
      const ids = await coachesOf(cid);
      const r = await send(ids, { title: `${who} · Klientchatt`, body: cut(m.text || ""), url: `/app/?go=pt:${cid}`, go: "pt:" + cid, tag: "pt-" + cid, name: who });
      return json({ ok: true, ...r });
    }

    // Veckoavstämning: meddela klientens PT
    if (body.action === "checkin") {
      const who = String(body.name || "En klient").slice(0, 60);
      const ids = await coachesOf(u.user.id);
      const r = await send(ids, { title: `📋 ${who} har gjort veckoavstämningen`, body: cut(String(body.summary || "Tryck för att läsa")), url: `/app/?go=chk:${u.user.id}`, go: "chk:" + u.user.id, tag: "chk-" + u.user.id, name: who });
      return json({ ok: true, ...r });
    }

    if (body.action === "test") {
      const r = await send([u.user.id], { title: "JK PT", body: "Aviseringar fungerar 👍", url: "/app/", tag: "test" });
      return json({ ok: true, ...r });
    }

    if (body.action === "team") {
      const team = String(body.team_id || "");
      if (!team) return json({ error: "team_id saknas" }, 400);
      // Senaste meddelandet från den som anropar. Läses med användarens egna rättigheter.
      const { data: m } = await userDb.from("team_messages").select("*")
        .eq("team_id", team).eq("sender", u.user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!m) return json({ error: "Inget meddelande" }, 404);
      if (Date.now() - new Date(m.created_at).getTime() > 120_000) return json({ ok: true, sent: 0, old: true });
      const [[t], mem] = await Promise.all([
        sql`select name from public.teams where id = ${team}`,
        sql`select user_id from public.team_members where team_id = ${team}`,
      ]);
      const ids = mem.map((x) => String(x.user_id)).filter((id) => id !== u.user.id);
      const who = (m.sender_name || "Någon").trim();
      const r = await send(ids, {
        title: cut(`${who} · ${t?.name || "Lagchatten"}`, 60),
        body: cut(preview(m as Msg)),
        url: `/app/?chat=${team}`,
        chat: team,
        tag: "lag-" + team,
      });
      return json({ ok: true, ...r });
    }
    return json({ error: "Okänd åtgärd" }, 400);
  } catch (e) {
    return json({ error: "Något gick fel", detail: String(e).slice(0, 300) }, 500);
  }
});
