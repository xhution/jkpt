// JoachimKantola PT – tar bort en användare och all dess data.
// Admin får ta bort alla utom andra admins. PT får bara ta bort sina egna klienter.
// Läggs in i Supabase → Edge Functions → Deploy a new function → namn: ta-bort-anvandare
import { createClient } from "jsr:@supabase/supabase-js@2";
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const pick = (dict: string, legacy: string) => {
  try {
    const j = JSON.parse(Deno.env.get(dict) || "{}");
    const v = j.default || Object.values(j)[0];
    if (v) return String(v);
  } catch (_) { /* */ }
  return Deno.env.get(legacy) || "";
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Fel metod" }, 405);
  try {
    const userDb = createClient(Deno.env.get("SUPABASE_URL")!, pick("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await userDb.auth.getUser();
    if (!u?.user) return json({ error: "Inte inloggad" }, 401);
    const [{ data: adm }, { data: coach }] = await Promise.all([userDb.rpc("is_admin"), userDb.rpc("is_coach")]);
    if (!adm && !coach) return json({ error: "Bara admin och PT kan ta bort konton" }, 403);

    const { user_id } = await req.json().catch(() => ({}));
    const id = String(user_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Fel id" }, 400);
    if (id === u.user.id) return json({ error: "Du kan inte ta bort dig själv" }, 400);

    const [p] = await sql`select role, email from public.profiles where id = ${id}`;
    if (!p) return json({ error: "Hittade inte användaren" }, 404);
    if (p.role === "admin") return json({ error: "Ändra först rollen från Admin innan kontot tas bort" }, 400);
    if (!adm) {
      // PT: bara klienter som har program från dig och inte från någon annan PT
      if (p.role !== "client") return json({ error: "Du kan bara ta bort dina egna klienter" }, 403);
      const [o] = await sql`select
          count(*) filter (where coach_id = ${u.user.id}) as mine,
          count(*) filter (where coach_id <> ${u.user.id}) as other
        from public.programs where client_id = ${id}`;
      if (!Number(o?.mine)) return json({ error: "Det här är inte din klient. Skicka ett program till klienten först, eller be admin ta bort kontot." }, 403);
      if (Number(o?.other)) return json({ error: "Klienten har program från en annan PT också. Be admin ta bort kontot." }, 403);
    }

    // Lag som personen äger får en ny ägare (den som tar bort), så lagets data finns kvar
    await sql`update public.teams set owner = ${u.user.id} where owner = ${id}`.catch(() => {});
    await sql`insert into public.team_members (team_id, user_id, role)
      select t.id, ${u.user.id}, 'owner' from public.teams t where t.owner = ${u.user.id}
      on conflict (team_id, user_id) do update set role = 'owner'`.catch(() => {});
    // Bilder i lagchatten som personen laddat upp ligger kvar i laget. Allt annat försvinner med kontot.
    const r = await sql`delete from auth.users where id = ${id}`;
    if (!r.count) return json({ error: "Hittade inte användaren" }, 404);
    return json({ ok: true, email: p?.email || "" });
  } catch (e) {
    return json({ error: "Kunde inte ta bort", detail: String(e).slice(0, 300) }, 500);
  }
});
