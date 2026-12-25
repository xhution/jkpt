-- JoachimKantola PT, del 23: gör någon i listan till tränare
-- Tryck på namnet i gruppen och välj roll. Namnet kopplas till kontot, så samma person kan vara tränare och brottare.
-- Kräver att del 17 till 20 är körda. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.team_members add column if not exists player_id text;
create unique index if not exists team_members_player on public.team_members(team_id, player_id) where player_id is not null;
alter table public.invites add column if not exists team_id uuid references public.teams(id) on delete cascade;
alter table public.invites add column if not exists team_role text;
alter table public.invites add column if not exists player_id text;

-- Vilket konto hör till vilket namn (bara för gruppens tränare)
create or replace function public.name_access(t uuid) returns table (player_id text, user_id uuid, name text, role text)
language sql stable security definer set search_path = public as $$
  select m.player_id, m.user_id, coalesce(p.name, p.email), m.role from team_members m join profiles p on p.id = m.user_id
   where m.team_id = t and m.player_id is not null and (is_team_editor(t) or is_admin())
  union all
  select l.player_id, l.user_id, coalesce(p.name, p.email), 'spelare' from team_players l join profiles p on p.id = l.user_id
   where l.team_id = t and l.player_id is not null and (is_team_editor(t) or is_admin())
$$;

-- Ger kontot en roll i gruppen och kopplar det till namnet
create or replace function public.make_trainer(t uuid, u uuid, pid text, r text) returns void
language plpgsql security definer set search_path = public as $$
declare pr text; ow uuid;
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara ansvariga kan ge roller'; end if;
  if r is null or r not in ('owner','coach','ledare') then raise exception 'Fel roll'; end if;
  select owner into ow from teams where id = t;
  if not exists (select 1 from teams x, jsonb_array_elements(case when jsonb_typeof(x.data->'players') = 'array' then x.data->'players' else '[]'::jsonb end) e
                 where x.id = t and e->>'id' = pid) then raise exception 'Namnet finns inte'; end if;
  select role into pr from profiles where id = u;
  if pr is null then raise exception 'Hittar inte kontot'; end if;
  if pr = 'client' then raise exception 'Kontot är klient'; end if;
  if pr = 'player' or (pr = 'youth' and r <> 'ledare') then
    if not is_admin() then raise exception 'Bara admin kan byta kontotyp'; end if;
    perform set_role(u, 'leader');
  end if;
  update team_members set player_id = null where team_id = t and (player_id = pid or user_id = u);
  update team_players set player_id = null where team_id = t and player_id = pid;
  insert into team_members (team_id, user_id, role, player_id) values (t, u, r, pid)
  on conflict (team_id, user_id) do update set role = case when team_members.user_id = ow then 'owner' else excluded.role end, player_id = excluded.player_id;
end $$;

-- Tillbaka till bara brottare. Är kontot tränare någon annanstans tas bara den här gruppen bort.
create or replace function public.make_athlete(t uuid, u uuid, pid text) returns text
language plpgsql security definer set search_path = public as $$
declare pr text;
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara ansvariga kan ge roller'; end if;
  if exists (select 1 from teams where id = t and owner = u) then raise exception 'Den som skapade gruppen är alltid ansvarig'; end if;
  if not exists (select 1 from team_members where team_id = t and user_id = u) then raise exception 'Personen är inte tränare här'; end if;
  select role into pr from profiles where id = u;
  if is_admin() and pr in ('leader','youth') and not exists (select 1 from team_members where user_id = u and team_id <> t)
     and not exists (select 1 from teams where owner = u) then
    perform set_role(u, 'player');
    update team_players set player_id = null where team_id = t and player_id = pid;
    update team_players set player_id = pid where team_id = t and user_id = u;
    return 'player';
  end if;
  delete from team_members where team_id = t and user_id = u;
  return 'removed';
end $$;

-- Inbjudan till den som inte har konto: blir tränare i gruppen direkt när kontot skapas
create or replace function public.trainer_invite(t uuid, pid text, r text) returns text
language plpgsql security definer set search_path = public as $$
declare c text; n text;
begin
  if not is_admin() then raise exception 'Bara admin kan bjuda in'; end if;
  if r is null or r not in ('owner','coach','ledare') then raise exception 'Fel roll'; end if;
  select e->>'n' into n from teams x, jsonb_array_elements(case when jsonb_typeof(x.data->'players') = 'array' then x.data->'players' else '[]'::jsonb end) e
   where x.id = t and e->>'id' = pid;
  if n is null then raise exception 'Namnet finns inte'; end if;
  delete from invites where team_id = t and player_id = pid and used_by is null;
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into invites (code, role, note, team_id, team_role, player_id)
  values (c, case when r = 'ledare' then 'youth' else 'leader' end, n, t, r, pid);
  return c;
end $$;

-- Nya konton: som förut, och en inbjudan med grupp lägger in personen där
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv record; r text; tm uuid; c text := upper(trim(coalesce(new.raw_user_meta_data->>'invite', '')));
begin
  if not exists (select 1 from profiles) then
    r := 'admin';
  else
    select * into inv from invites where code = c and used_by is null for update;
    if inv.code is not null then
      r := inv.role;
      update invites set used_by = new.id, used_at = now() where code = inv.code;
    else
      select id into tm from teams where player_code = c;
      if tm is null then raise exception 'Ogiltig eller använd inbjudningskod'; end if;
      r := 'player';
    end if;
  end if;
  insert into profiles (id, email, name, role, created_at)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)), r, now())
  on conflict (id) do nothing;
  if tm is not null then
    insert into team_players (team_id, user_id) values (tm, new.id) on conflict do nothing;
  elsif r <> 'admin' then
    if inv.team_id is not null and inv.team_role is not null then
      update team_members set player_id = null where team_id = inv.team_id and player_id = inv.player_id;
      update team_players set player_id = null where team_id = inv.team_id and player_id = inv.player_id;
      insert into team_members (team_id, user_id, role, player_id) values (inv.team_id, new.id, inv.team_role, inv.player_id) on conflict do nothing;
    end if;
  end if;
  return new;
end $$;

revoke all on function public.name_access(uuid), public.make_trainer(uuid, uuid, text, text), public.make_athlete(uuid, uuid, text), public.trainer_invite(uuid, text, text) from public, anon;
grant execute on function public.name_access(uuid), public.make_trainer(uuid, uuid, text, text), public.make_athlete(uuid, uuid, text), public.trainer_invite(uuid, text, text) to authenticated;
