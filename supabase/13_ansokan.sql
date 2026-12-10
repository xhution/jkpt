-- JoachimKantola PT, del 13: intresseanmälan från hemsidan (joachimkantola.se/start)
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

create table if not exists public.leads (
  id uuid primary key,
  created_at timestamptz not null default now(),
  name text not null check (length(name) between 1 and 80),
  email text not null check (length(email) <= 200 and email ~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  phone text check (phone is null or length(phone) <= 40),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 20000),
  status text not null default 'ny' check (status in ('ny','inbjuden','klar','nej')),
  invite_code text,
  notified boolean not null default false,
  handled_by uuid references auth.users(id) on delete set null
);
create index if not exists leads_created on public.leads(created_at desc);
alter table public.leads enable row level security;

-- Vem som helst (även utan konto) får skicka in en anmälan, men inte läsa något
drop policy if exists "lead skapa" on public.leads;
create policy "lead skapa" on public.leads for insert to anon, authenticated
  with check (status = 'ny' and invite_code is null and notified = false and handled_by is null);
drop policy if exists "lead läs" on public.leads;
create policy "lead läs" on public.leads for select to authenticated using (is_coach());
drop policy if exists "lead ändra" on public.leads;
create policy "lead ändra" on public.leads for update to authenticated using (is_coach()) with check (is_coach());
drop policy if exists "lead radera" on public.leads;
create policy "lead radera" on public.leads for delete to authenticated using (is_coach());
revoke all on public.leads from anon, authenticated;
grant insert on public.leads to anon, authenticated;
grant select, update, delete on public.leads to authenticated;

-- Skydd mot spam: max 3 anmälningar per e-post och dygn, max 60 totalt per timme
create or replace function public.lead_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from leads where lower(email) = lower(new.email) and created_at > now() - interval '1 day') >= 3
     or (select count(*) from leads where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'För många anmälningar, försök igen senare';
  end if;
  return new;
end $$;
drop trigger if exists lead_limit on public.leads;
create trigger lead_limit before insert on public.leads for each row execute function public.lead_limit();

-- PT godkänner: skapar en inbjudningskod för klienten
create or replace function public.lead_invite(l uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text; ld record;
begin
  if not is_coach() then raise exception 'Bara PT och admin'; end if;
  select * into ld from leads where id = l;
  if ld.id is null then raise exception 'Hittar inte anmälan'; end if;
  if ld.invite_code is not null and exists (select 1 from invites where code = ld.invite_code and used_by is null) then return ld.invite_code; end if;
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into invites (code, role, note) values (c, 'client', 'Intresseanmälan: ' || ld.name);
  update leads set status = 'inbjuden', invite_code = c, handled_by = auth.uid() where id = l;
  return c;
end $$;

-- Ny klient hämtar sina svar från anmälan första gången hen loggar in
create or replace function public.claim_lead() returns jsonb
language plpgsql security definer set search_path = public as $$
declare ld record; em text;
begin
  select email into em from auth.users where id = auth.uid();
  if em is null then return null; end if;
  select * into ld from leads where lower(email) = lower(em) and status in ('ny','inbjuden') order by created_at desc limit 1;
  if ld.id is null then return null; end if;
  update leads set status = 'klar' where id = ld.id;
  return jsonb_build_object('name', ld.name, 'phone', ld.phone, 'data', ld.data);
end $$;

revoke all on function public.lead_invite(uuid), public.claim_lead() from public, anon;
grant execute on function public.lead_invite(uuid), public.claim_lead() to authenticated;
