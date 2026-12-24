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
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-lead",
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

    // Ny intresseanmälan från hemsidan (ingen inloggning). Skickas bara en gång per anmälan.
    if (req.headers.get("x-lead")) {
      const lid = String(req.headers.get("x-lead"));
      if (!/^[0-9a-f-]{36}$/i.test(lid)) return json({ error: "Fel id" }, 400);
      const [ld] = await sql`update public.leads set notified = true where id = ${lid} and notified = false and created_at > now() - interval '10 minutes' returning name, data`.catch(() => [] as { name: string; data: Record<string, unknown> }[]);
      if (!ld) return json({ ok: true, sent: 0 });
      const [k1] = await sql`select public_key, private_key from public.push_keys where id = 1`;
      if (!k1) return json({ ok: true, sent: 0 });
      webpush.setVapidDetails("mailto:pt@joachimkantola.se", k1.public_key, k1.private_key);
      const P = ((ld.data || {}) as { prof?: Record<string, string> }).prof || {};
      const goals: Record<string, string> = { ner: "gå ner i vikt", muskler: "bygga muskler", styrka: "bli starkare", kondition: "bättre kondition", halsa: "må bättre" };
      const sumTxt = [P.age ? P.age + " år" : "", goals[P.goal] || "", P.days ? P.days + " pass/vecka" : ""].filter(Boolean).join(", ");
      const subs = await sql`select s.endpoint, s.p256dh, s.auth from public.push_subs s join public.profiles p on p.id = s.user_id where p.role in ('admin','coach','ptleader')`;
      let sent = 0;
      for (const r of subs) {
        try { await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify({ title: `📥 Ny intresseanmälan: ${ld.name}`, body: sumTxt || "Tryck för att läsa", url: "/app/?go=leads", go: "leads", tag: "lead-" + lid }), { TTL: 86400, urgency: "high" }); sent++; } catch (_) { /* */ }
      }
      return json({ ok: true, sent });
    }

    // Schemalagd påminnelse (körs av databasen varje söndag, se 11_paminnelser.sql)
    const cronTok = req.headers.get("x-cron");
    if (cronTok) {
      const [sec] = await sql`select v from public.app_secrets where k = 'cron'`.catch(() => [] as { v: string }[]);
      if (!sec || sec.v !== cronTok) return json({ error: "Fel nyckel" }, 401);
      const [k0] = await sql`select public_key, private_key from public.push_keys where id = 1`;
      if (!k0) return json({ ok: true, sent: 0 });
      webpush.setVapidDetails("mailto:pt@joachimkantola.se", k0.public_key, k0.private_key);
      const d = new Date(), t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), n = t.getUTCDay() || 7;
      t.setUTCDate(t.getUTCDate() + 4 - n);
      const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)), wk = t.getUTCFullYear() + "-V" + String(Math.ceil(((t.getTime() - y0.getTime()) / 864e5 + 1) / 7)).padStart(2, "0");
      const rows = await sql`select s.endpoint, s.p256dh, s.auth, coalesce(u.data->'chk','[]'::jsonb) as chk
        from public.push_subs s join public.profiles p on p.id = s.user_id left join public.user_state u on u.user_id = s.user_id
        where p.role = 'client'`;
      let sent = 0;
      for (const r of rows) {
        const done = Array.isArray(r.chk) && r.chk.some((c: { w?: string }) => c && c.w === wk);
        if (done) continue;
        try {
          await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
            JSON.stringify({ title: "📋 Dags för veckoavstämning", body: "Två minuter: sömn, energi, vikt och hur veckan gick.", url: "/app/?go=chk", go: "chk", tag: "chk-paminn" }), { TTL: 43200 });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await sql`delete from public.push_subs where endpoint = ${r.endpoint}`;
        }
      }
      return json({ ok: true, sent, week: wk });
    }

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

    // PT påminner en klient manuellt
    if (body.action === "remind") {
      const { data: isCoach } = await userDb.rpc("is_coach");
      if (!isCoach) return json({ error: "Bara PT kan skicka påminnelser" }, 403);
      const cid = String(body.client_id || "");
      if (!cid) return json({ error: "client_id saknas" }, 400);
      const who = String(body.name || "Din PT").slice(0, 40);
      const msg = body.kind === "train"
        ? { title: `💪 ${who} påminner`, body: "Dags för ett pass! Öppna appen och kör dagens träning.", url: "/app/", tag: "rem-train" }
        : { title: `📋 ${who} påminner`, body: "Gör veckoavstämningen, det tar två minuter.", url: "/app/?go=chk", go: "chk", tag: "rem-chk" };
      const r = await send([cid], msg);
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
