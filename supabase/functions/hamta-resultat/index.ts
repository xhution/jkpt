// JoachimKantola PT – hämtar brottningsresultat från Liga-DB / RingerDB åt tränare.
// Läggs in i Supabase → Edge Functions → Deploy a new function → namn: hamta-resultat
// Behöver inga egna secrets. Sparar ingenting: listorna skickas bara vidare till tränarens telefon.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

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

// Bara de här adresserna får hämtas
const HOSTS = new Set(["turniereklassisch.ringerdb.de", "www.liga-db.de", "liga-db.de", "www.ringerdb.de"]);
const okUrl = (s: string) => {
  const u = new URL(s);
  if (u.protocol === "http:") u.protocol = "https:";
  if (u.protocol !== "https:" || u.port || u.username || !HOSTS.has(u.hostname)) throw new Error("Adressen stöds inte");
  return u;
};
async function grab(s: string, max = 8_000_000): Promise<{ buf: Uint8Array; url: URL } | null> {
  let u = okUrl(s);
  for (let i = 0; i < 4; i++) {
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "JoachimKantolaPT/1.0 (+https://joachimkantola.se)" } });
    if (r.status >= 300 && r.status < 400) {
      const l = r.headers.get("location");
      await r.body?.cancel();
      if (!l) return null;
      u = okUrl(new URL(l, u).href);
      continue;
    }
    if (!r.ok) { await r.body?.cancel(); return null; }
    if (Number(r.headers.get("content-length") || 0) > max) { await r.body?.cancel(); throw new Error("Filen är för stor"); }
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > max) throw new Error("Filen är för stor");
    return { buf, url: u };
  }
  return null;
}
// Filerna kan vara utf-8, utf-16 eller äldre Windows-text
const text = (b: Uint8Array) => {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (_) { return new TextDecoder("windows-1252").decode(b); }
};
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", aring: "å", auml: "ä", ouml: "ö", Aring: "Å", Auml: "Ä", Ouml: "Ö", uuml: "ü", Uuml: "Ü", eacute: "é", oslash: "ø", Oslash: "Ø", aelig: "æ" };
const plain = (h: string) => h.replace(/<[^>]*>/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m).replace(/\s+/g, " ").trim();
const hrefs = (h: string) => [...h.matchAll(/href\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1].replace(/&amp;/g, "&"));

type Comp = { date: string; title: string; place: string; url: string };
const LISTHOST = "www.ringerdb.de";
function rows(html: string, base: URL, M: Map<string, Comp>) {
  for (const row of html.split(/<tr\b/i).slice(1)) {
    const link = hrefs(row).find((x) => /\/index[A-Z]{3}\.htm$/i.test(x));
    if (!link) continue;
    let url: string;
    try { url = okUrl(new URL(link, base).href).href; } catch (_) { continue; }
    const c = row.split(/<td\b/i).slice(1).map((x) => plain("<td" + x.split(/<\/td>/i)[0]));
    const d = /(\d{1,2})\.(?:\s*-\s*\d{1,2}\.)?(\d{1,2})?\.?(\d{4})/.exec(c[0] || "");
    const f = /\/(\d{2})(\d{2})(\d{2})_[^/]*\/index/i.exec(url); // mappen heter ÅÅMMDD_ort
    const date = f ? `20${f[1]}-${f[2]}-${f[3]}` : d && d[2] ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : "";
    if (!/^\d{4}-(0\d|1[0-2])-([0-2]\d|3[01])$/.test(date) || M.has(url)) continue;
    M.set(url, { date, title: (c[1] || "Tävling").slice(0, 80), place: (c[2] || "").slice(0, 60), url });
  }
}
const un = (s: string) => s.replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// Läser alla sidor i en lista. Svar: hur många Liga-DB säger att det finns, -1 om sidan inte svarar.
async function readList(adr: string, M: Map<string, Comp>): Promise<number> {
  const first = await grab(adr);
  if (!first) return -1;
  let html = text(first.buf);
  rows(html, first.url, M);
  const tot = /(\d+)\s+till\s+(\d+)\s+av\s+(\d+)/.exec(plain(html).replace(/objekt/g, " "));
  const all = tot ? Number(tot[3]) : 0, per = tot ? Number(tot[2]) - Number(tot[1]) + 1 : 0;
  if (!all || per < 1 || first.url.hostname !== LISTHOST) return all;
  for (let p = 2; p <= Math.min(12, Math.ceil(all / per)); p++) {
    const L = [...html.matchAll(/<a\b[^>]*href\s*=\s*"([^"]*__doPostBack[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].find((m) => plain(m[2]) === String(p));
    const target = L && /__doPostBack\('([^']+)'/.exec(un(L[1]))?.[1];
    if (!target) break;
    const f = new URLSearchParams();
    for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
      const at = (n: string) => { const x = new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(m[0]); return x ? un(x[1] ?? x[2] ?? "") : ""; };
      if (at("name") && /^(hidden|text|)$/i.test(at("type"))) f.set(at("name"), at("value"));
    }
    f.set("__EVENTTARGET", target);
    f.set("__EVENTARGUMENT", "");
    const r = await fetch(first.url, { method: "POST", body: f, redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "JoachimKantolaPT/1.0 (+https://joachimkantola.se)" } });
    if (!r.ok) { await r.body?.cancel(); break; }
    html = text(new Uint8Array(await r.arrayBuffer()));
    const before = M.size;
    rows(html, first.url, M);
    if (M.size === before) break;
  }
  return all;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Fel metod" }, 405);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, pick("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return json({ error: "Inte inloggad" }, 401);
    const b = await req.json().catch(() => ({}));
    if (!/^[0-9a-f-]{36}$/i.test(String(b.team || ""))) return json({ error: "Fel grupp" }, 400);
    const { data: ok } = await db.rpc("is_team_editor", { t: b.team });
    if (!ok) return json({ error: "Bara gruppens tränare kan hämta resultat" }, 403);

    // Alla svenska turneringar ett år. Sidan visar 50 åt gången, så alla sidor läses.
    if (b.action === "list") {
      const y = Number(b.year);
      if (!Number.isInteger(y) || y < 2007 || y > 2100) return json({ error: "Fel år" }, 400);
      const adr = (typ: number) => `https://www.ringerdb.de/se/turniere/turnieruebersicht.aspx?Saison=${y}&Land=SE&TurnierTyp=${typ}`;
      const M = new Map<string, Comp>();
      const total = await readList(adr(-1), M);
      if (total < 0) return json({ error: "Listan svarar inte just nu" }, 502);
      // Reserv om bläddringen inte gav allt: samma lista uppdelad på turneringstyp
      if (M.size && total > 50 && M.size <= 50) for (const typ of [0, 1, 2, 3, 5]) await readList(adr(typ), M).catch(() => 0);
      return json({ list: [...M.values()], total: Math.max(total, M.size) });
    }

    // En turnering: resultatlista och alla matcher, bara om klubben var med
    if (b.action === "get") {
      const club = String(b.club || "").trim().toLowerCase();
      if (club.length < 3) return json({ error: "Skriv klubbens namn" }, 400);
      const idx = await grab(String(b.url || ""));
      if (!idx) return json({ error: "Tävlingen svarar inte" }, 502);
      const h = text(idx.buf), L = hrefs(h), find = (re: RegExp) => { const x = L.find((l) => re.test(l)); return x ? new URL(x, idx.url).href : null; };
      const title = plain((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h) || ["", ""])[1]).slice(0, 120);
      const tabU = find(/_tab\.txt$/i), begU = find(/_Begegnungen\.pdf$/i);
      const tab = tabU ? await grab(tabU) : null, t = tab ? text(tab.buf) : "";
      if (t && !t.toLowerCase().includes(club)) return json({ title, none: true });
      const beg = begU ? await grab(begU) : null;
      return json({ title, tab: t, beg: beg ? encodeBase64(beg.buf) : "" });
    }
    return json({ error: "Okänt val" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error && /stöds inte|för stor/.test(e.message) ? e.message : "Kunde inte hämta just nu" }, 500);
  }
});
