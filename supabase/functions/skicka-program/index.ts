// JoachimKantola PT – mailar ett tränings- eller kostprogram som PDF till klienten.
// Läggs in i Supabase → Edge Functions → Deploy a new function → namn: skicka-program
// Behöver secret RESEND_API_KEY (och gärna MAIL_FROM) under Edge Functions → Secrets.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Fel metod" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resend = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("MAIL_FROM") || "Joachim Kantola PT <pt@joachimkantola.se>";
    if (!resend) return json({ error: "RESEND_API_KEY saknas i Supabase" }, 500);

    // Den som anropar måste vara inloggad tränare eller admin
    const userDb = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await userDb.auth.getUser();
    if (!u?.user) return json({ error: "Inte inloggad" }, 401);
    const { data: coach } = await userDb.rpc("is_coach");
    if (!coach) return json({ error: "Bara tränare kan maila program" }, 403);

    const body = await req.json().catch(() => ({}));

    // Inbjudan till ny klient från en intresseanmälan
    if (body.invite_lead) {
      const { data: ld } = await userDb.from("leads").select("id,name,email,invite_code").eq("id", String(body.invite_lead)).maybeSingle();
      if (!ld) return json({ error: "Hittar inte anmälan" }, 404);
      if (!ld.invite_code) return json({ error: "Skapa inbjudan först" }, 400);
      const first = String(ld.name || "").split(/[ ._-]/)[0] || "där";
      const link = `https://joachimkantola.se/app/#kod-${ld.invite_code}`;
      const coachName = String(body.coach_name || "Joachim");
      const html = `<!doctype html><html lang="sv"><body style="margin:0;background:#f3f5ef;font-family:Helvetica,Arial,sans-serif;color:#141414">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#0a0a0a;border-radius:16px 16px 0 0;padding:22px 24px;border-bottom:4px solid #b6f700">
<div style="color:#b6f700;font-size:11px;font-weight:700;letter-spacing:1.5px">JOACHIM KANTOLA PT</div>
<div style="color:#fff;font-size:24px;font-weight:800;margin-top:6px">Välkommen, ${esc(first)}!</div></div>
<div style="background:#fff;border-radius:0 0 16px 16px;padding:24px">
<p style="font-size:15px;line-height:1.5;margin:0 0 12px">Tack för din anmälan! Jag har gått igenom dina svar och ser fram emot att börja jobba med dig.</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 20px">Skapa ditt konto i appen med knappen nedan. Dina svar finns redan inlagda, och snart får du ditt första upplägg.</p>
<a href="${link}" style="display:inline-block;background:#b6f700;color:#0a0a0a;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px">Skapa mitt konto</a>
<p style="font-size:13px;color:#6e746a;margin:16px 0 0">Din inbjudningskod: <b style="color:#141414;letter-spacing:1px">${esc(ld.invite_code)}</b></p>
<p style="font-size:15px;margin:24px 0 0">Vi hörs!<br>${esc(coachName)}</p></div>
<p style="font-size:12px;color:#6e746a;text-align:center;margin:14px 0 0">Joachim Kantola · Personlig tränare och kostrådgivare · joachimkantola.se</p></div></body></html>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [ld.email], reply_to: u.user.email ? [u.user.email] : undefined, subject: "Välkommen till JoachimKantola PT – skapa ditt konto", html }),
      });
      if (!r.ok) return json({ error: "Mailet kunde inte skickas", detail: (await r.text()).slice(0, 300) }, 502);
      return json({ ok: true, to: ld.email });
    }

    const { program_id, pdf, filename, report, client_id, title: rTitle } = body as { program_id?: string; pdf?: string; filename?: string; report?: boolean; client_id?: string; title?: string };
    if ((!program_id && !report) || typeof pdf !== "string" || pdf.length < 100 || pdf.length > 7_000_000) return json({ error: "Fel data" }, 400);

    // Programmet läses med tränarens egna rättigheter, så det måste vara ett program hen får se.
    // En månadsrapport har inget program, då används client_id direkt.
    let prog: { id?: string; client_id: string; kind: string; title: string; coach_name?: string | null } | null = null;
    if (report) {
      if (!client_id) return json({ error: "client_id saknas" }, 400);
      prog = { client_id: String(client_id), kind: "report", title: String(rTitle || "Månadsrapport").slice(0, 80), coach_name: null };
    } else {
      const { data } = await userDb.from("programs").select("id,client_id,kind,title,coach_name").eq("id", program_id).maybeSingle();
      prog = data;
    }
    if (!prog) return json({ error: "Programmet hittades inte" }, 404);
    if (prog.client_id === u.user.id) return json({ error: "Du kan inte maila till dig själv här" }, 400);

    // Hämta klientens namn och e-post. Först via tränarens egen klientlista, sedan med servernyckeln.
    let client: { email?: string | null; name?: string | null } | null = null;
    const fel: string[] = [];
    const lista = await userDb.rpc("pt_clients");
    if (lista.error) fel.push("pt_clients: " + lista.error.message);
    else client = (lista.data || []).find((c: { id: string }) => c.id === prog.client_id) || null;
    if (!client?.email) {
      const admin = createClient(url, service);
      const pr = await admin.from("profiles").select("email,name").eq("id", prog.client_id).maybeSingle();
      if (pr.error) fel.push("profiles: " + pr.error.message);
      if (pr.data?.email) client = pr.data;
      else {
        const au = await admin.auth.admin.getUserById(prog.client_id);
        if (au.error) fel.push("auth: " + au.error.message);
        if (au.data?.user?.email) client = { email: au.data.user.email, name: pr.data?.name || client?.name };
      }
    }
    if (!client?.email) return json({ error: "Klienten saknar e-postadress", detail: fel.join(" | ") || "tom adress" }, 400);

    const isDiet = prog.kind === "diet", isRep = prog.kind === "report";
    const first = (client.name || client.email.split("@")[0]).split(/[ ._-]/)[0];
    const name = first.charAt(0).toUpperCase() + first.slice(1);
    const coachName = prog.coach_name || String(body.coach_name || "Joachim");
    const what = isRep ? "månadsrapport" : isDiet ? "kostschema" : "träningsprogram";
    const subject = isRep ? `Din ${prog.title.toLowerCase().startsWith("månadsrapport") ? prog.title.toLowerCase() : "månadsrapport: " + prog.title}` : `Ditt ${what}: ${prog.title}`;
    const html = `<!doctype html><html lang="sv"><body style="margin:0;background:#f3f5ef;font-family:Helvetica,Arial,sans-serif;color:#141414">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#0a0a0a;border-radius:16px 16px 0 0;padding:22px 24px;border-bottom:4px solid #b6f700">
<div style="color:#b6f700;font-size:11px;font-weight:700;letter-spacing:1.5px">JOACHIM KANTOLA PT</div>
<div style="color:#fff;font-size:24px;font-weight:800;margin-top:6px">${isRep ? "Din månadsrapport" : "Ditt nya " + esc(what)}</div></div>
<div style="background:#fff;border-radius:0 0 16px 16px;padding:24px">
<p style="font-size:16px;margin:0 0 12px">Hej ${esc(name)}!</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${isRep ? `Här är din <b>${esc(prog.title)}</b> som PDF. Där ser du hur det har gått med vikt, mått, styrka och träning, och vad vi fokuserar på framåt.` : `Här är ditt ${esc(what)} <b>${esc(prog.title)}</b>. Du hittar det som PDF i det här mailet${isDiet ? ", med veckomeny, recept och inköpslista" : ", med alla pass, vikter och QR-koder som visar övningarna i 3D"}.`}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 20px">${isRep ? "Hör av dig i appen om du har frågor eller vill ändra något." : `Det finns också i appen, där du kan logga ${isDiet ? "maten" : "passen"} och skriva till mig om något känns fel.`}</p>
<a href="https://joachimkantola.se/app/" style="display:inline-block;background:#b6f700;color:#0a0a0a;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px">Öppna appen</a>
<p style="font-size:15px;margin:24px 0 0">${isRep ? "Fortsätt kämpa!" : "Lycka till!"}<br>${esc(coachName)}</p></div>
<p style="font-size:12px;color:#6e746a;text-align:center;margin:14px 0 0">Joachim Kantola · Personlig tränare och kostrådgivare · joachimkantola.se</p></div></body></html>`;

    const fn = String(filename || `${prog.title}.pdf`).replace(/[\\/:*?"<>|]/g, "").slice(0, 120);
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: [client.email], reply_to: u.user.email ? [u.user.email] : undefined,
        subject, html, attachments: [{ filename: fn.endsWith(".pdf") ? fn : fn + ".pdf", content: pdf }],
      }),
    });
    if (!r.ok) return json({ error: "Mailet kunde inte skickas", detail: (await r.text()).slice(0, 300) }, 502);
    return json({ ok: true, to: client.email });
  } catch (e) {
    return json({ error: "Något gick fel", detail: String(e).slice(0, 300) }, 500);
  }
});
