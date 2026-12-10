// JoachimKantola PT – PT/admin byter e-post på en klient.
// Läggs in i Supabase → Edge Functions → Deploy a new function → namn: andra-mail
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Fel metod" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Den som anropar måste vara inloggad PT eller admin
    const userDb = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await userDb.auth.getUser();
    if (!u?.user) return json({ error: "Inte inloggad" }, 401);
    const [{ data: coach }, { data: adm }] = await Promise.all([userDb.rpc("is_coach"), userDb.rpc("is_admin")]);
    if (!coach) return json({ error: "Bara PT och admin kan byta e-post på klienter" }, 403);

    const { user_id, email } = await req.json();
    const mail = String(email || "").trim().toLowerCase();
    if (!user_id || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return json({ error: "Ogiltig e-postadress" }, 400);
    if (user_id === u.user.id) return json({ error: "Byt din egen e-post under Konto → Min e-post" }, 400);

    const admin = createClient(url, service);
    const { data: target } = await admin.from("profiles").select("role").eq("id", user_id).maybeSingle();
    if (!target) return json({ error: "Hittar inte personen" }, 404);
    // PT får bara ändra klienter. Admin får ändra alla utom andra admins.
    if (!adm && target.role !== "client") return json({ error: "Du kan bara ändra e-post på klienter" }, 403);
    if (target.role === "admin") return json({ error: "Admin-konton ändras av personen själv" }, 403);

    const { error } = await admin.auth.admin.updateUserById(user_id, { email: mail, email_confirm: true });
    if (error) {
      const m = /already|registered|exists/i.test(error.message) ? "Adressen används redan av ett annat konto" : error.message;
      return json({ error: m }, 400);
    }
    await admin.from("profiles").update({ email: mail }).eq("id", user_id);
    return json({ ok: true, email: mail });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
