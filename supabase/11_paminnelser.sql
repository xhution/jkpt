-- JoachimKantola PT, del 11: automatisk påminnelse om veckoavstämning varje söndag kl 17
-- Kräver att funktionen skicka-push är uppladdad. Klistra in allt i SQL Editor → Run. Kan köras flera gånger.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Hemlig nyckel som bara databasen och funktionen känner till
create table if not exists public.app_secrets (k text primary key, v text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
insert into public.app_secrets (k, v) values ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (k) do nothing;

-- Söndagar 16:00 UTC = 17:00 svensk vintertid (18:00 sommartid)
do $$ begin perform cron.unschedule('veckoavstamning'); exception when others then null; end $$;
select cron.schedule('veckoavstamning', '0 16 * * 0', $cron$
  select net.http_post(
    url := 'https://vvcvwedwuusgqgyvcdfe.supabase.co/functions/v1/skicka-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select v from public.app_secrets where k = 'cron')),
    body := '{"action":"cron"}'::jsonb
  )
$cron$);
