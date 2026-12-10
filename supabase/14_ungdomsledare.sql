-- JoachimKantola PT, del 14: ungdomsledare i lag
-- Ungdomsledare ser planering och övningar och är med i lagchatten,
-- men kan inte ändra pass, spelare, feedback eller laget.
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

-- Ny roll i laget: 'ledare' (ungdomsledare)
alter table public.team_members drop constraint if exists team_members_role_check;
alter table public.team_members add constraint team_members_role_check check (role in ('owner','coach','ledare'));

-- Egen kod för ungdomsledare
alter table public.teams add column if not exists ledar_code text;
update public.teams set ledar_code = upper(substr(md5(random()::text), 1, 6)) where ledar_code is null;
alter table public.teams alter column ledar_code set default upper(substr(md5(random()::text), 1, 6));
create unique index if not exists teams_ledar_code on public.teams(ledar_code);

-- Får ändra i laget (ägare och tränare, inte ungdomsledare)
create or replace function public.is_team_editor(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid() and role in ('owner','coach'))
$$;

-- Gå med i laget: tränarkod ger tränare, ledarkod ger ungdomsledare
create or replace function public.join_team(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; r text := 'coach'; c text := upper(trim(code));
begin
  if auth.uid() is null then raise exception 'Inte inloggad'; end if;
  select id into t from teams where join_code = c;
  if t is null then
    select id into t from teams where ledar_code = c;
    r := 'ledare';
  end if;
  if t is null then raise exception 'Ingen lag med den koden'; end if;
  insert into team_members (team_id, user_id, role) values (t, auth.uid(), r)
  on conflict do nothing;
  return t;
end $$;

-- Lagets koder (bara ägare och tränare får se dem)
create or replace function public.team_codes(t uuid) returns table (join_code text, ledar_code text)
language sql stable security definer set search_path = public as $$
  select join_code, ledar_code from teams where id = t and is_team_editor(t)
$$;

-- Ny ledarkod (bara ägaren)
create or replace function public.new_ledar_code(t uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_team_owner(t) then raise exception 'Bara lagets ägare kan byta kod'; end if;
  c := upper(substr(md5(random()::text), 1, 6));
  update teams set ledar_code = c where id = t;
  return c;
end $$;

-- Ägaren byter roll på någon i laget (tränare <-> ungdomsledare)
create or replace function public.set_member_role(t uuid, u uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_owner(t) then raise exception 'Bara lagets ägare kan byta roll'; end if;
  if r not in ('coach','ledare') then raise exception 'Fel roll'; end if;
  update team_members set role = r where team_id = t and user_id = u and role <> 'owner';
end $$;

-- Bara ägare och tränare får ändra laget och passen
drop policy if exists "lag ändra" on public.teams;
create policy "lag ändra" on public.teams for update to authenticated using (is_team_editor(id)) with check (is_team_editor(id));

drop policy if exists "lagpass" on public.team_sessions;
drop policy if exists "lagpass läs" on public.team_sessions;
create policy "lagpass läs" on public.team_sessions for select to authenticated using (is_team_member(team_id));
drop policy if exists "lagpass skriv" on public.team_sessions;
create policy "lagpass skriv" on public.team_sessions for insert to authenticated with check (is_team_editor(team_id));
drop policy if exists "lagpass ändra" on public.team_sessions;
create policy "lagpass ändra" on public.team_sessions for update to authenticated using (is_team_editor(team_id)) with check (is_team_editor(team_id));
drop policy if exists "lagpass radera" on public.team_sessions;
create policy "lagpass radera" on public.team_sessions for delete to authenticated using (is_team_editor(team_id));

-- Koderna syns inte längre direkt i tabellen, bara via team_codes()
revoke select on public.teams from authenticated;
grant select (id, name, owner, data, updated_at, created_at) on public.teams to authenticated;

revoke all on function public.is_team_editor(uuid), public.team_codes(uuid), public.new_ledar_code(uuid), public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.is_team_editor(uuid), public.team_codes(uuid), public.new_ledar_code(uuid), public.set_member_role(uuid, uuid, text) to authenticated;
