-- JoachimKantola PT, del 17: spelare och brottare
-- Spelare får ett eget konto med sitt eget träningsschema och kan läsa lagets schema och övningar.
-- De ser INTE tränarchatten, feedback, anteckningar, resultat per person eller vilka andra som är med.
-- Kräver att del 14, 15 och 16 är körda. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','coach','leader','youth','player','ptleader','client'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','coach','leader','youth','player','ptleader','client'));

-- Spelarna ligger i en egen tabell, så att inga regler för tränare någonsin gäller dem
create table if not exists public.team_players (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
alter table public.team_players enable row level security;
revoke all on public.team_players from anon, authenticated;

-- Egen kod för spelare. Den fungerar både när man skapar konto och när man redan har ett.
alter table public.teams add column if not exists player_code text;
update public.teams set player_code = 'S' || upper(substr(md5(random()::text || id::text), 1, 7)) where player_code is null;
alter table public.teams alter column player_code set default 'S' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 7));
create unique index if not exists teams_player_code on public.teams(player_code);

create or replace function public.is_player(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = u and role = 'player')
$$;

-- Spelare får aldrig räknas som tränare i ett lag, oavsett kod
create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid()) and not is_player(auth.uid())
$$;
create or replace function public.is_team_editor(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid() and role in ('owner','coach'))
     and not exists (select 1 from profiles where id = auth.uid() and role in ('youth','player'))
$$;

-- Nya konton: personlig inbjudningskod, eller lagets spelarkod (då blir man spelare i det laget)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv record; r text; tm uuid; c text := upper(trim(coalesce(new.raw_user_meta_data->>'invite', '')));
begin
  if not exists (select 1 from profiles) then
    r := 'admin';
  else
    select * into inv from invites where code = c and used_by is null;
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
  end if;
  return new;
end $$;

-- Gå med i ett lag. Spelare kan bara använda spelarkoden, tränare bara tränar- eller ledarkoden.
create or replace function public.join_team(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; r text := 'coach'; c text := upper(trim(code)); pr text;
begin
  if auth.uid() is null then raise exception 'Inte inloggad'; end if;
  select role into pr from profiles where id = auth.uid();
  if pr = 'player' then
    select id into t from teams where player_code = c;
    if t is null then raise exception 'Ingen lag med den koden'; end if;
    insert into team_players (team_id, user_id) values (t, auth.uid()) on conflict do nothing;
    return t;
  end if;
  select id into t from teams where join_code = c;
  if t is null then
    select id into t from teams where ledar_code = c;
    r := 'ledare';
  end if;
  if t is null then raise exception 'Ingen lag med den koden'; end if;
  if pr = 'youth' then r := 'ledare'; end if;
  insert into team_members (team_id, user_id, role) values (t, auth.uid(), r)
  on conflict do nothing;
  return t;
end $$;

-- Lägg till någon i efterhand: spelare hamnar alltid bland spelarna
create or replace function public.add_team_member(t uuid, u uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
declare pr text;
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara lagets ägare eller admin kan lägga till'; end if;
  if r not in ('coach','ledare') then raise exception 'Fel roll'; end if;
  select role into pr from profiles where id = u;
  if pr is null then raise exception 'Hittar inte kontot'; end if;
  if pr = 'player' then
    insert into team_players (team_id, user_id) values (t, u) on conflict do nothing;
    return;
  end if;
  if pr = 'youth' then r := 'ledare'; end if;
  insert into team_members (team_id, user_id, role) values (t, u, r)
  on conflict (team_id, user_id) do update set role = excluded.role where team_members.role <> 'owner';
end $$;

-- Admin byter roll. Blir någon spelare flyttas hen från tränarna till spelarna i sina lag, och tvärtom tas spelarplatsen bort.
create or replace function public.set_role(uid uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not is_admin() then raise exception 'Bara admin kan ändra roller'; end if;
  if new_role not in ('admin','coach','leader','youth','player','ptleader','client') then raise exception 'Okänd roll'; end if;
  select role into old from profiles where id = uid;
  if new_role <> 'admin' and old = 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Det måste finnas minst en admin';
  end if;
  if new_role = 'player' and exists (select 1 from teams where owner = uid) then
    raise exception 'Personen äger ett lag och kan inte bli spelare';
  end if;
  update profiles set role = new_role where id = uid;
  if new_role = 'player' then
    insert into team_players (team_id, user_id) select team_id, user_id from team_members where user_id = uid on conflict do nothing;
    delete from team_members where user_id = uid;
  elsif old = 'player' then
    delete from team_players where user_id = uid;
  end if;
  if new_role = 'youth' then
    update team_members set role = 'ledare' where user_id = uid and role = 'coach';
  elsif old = 'youth' then
    update team_members set role = 'coach' where user_id = uid and role = 'ledare';
  end if;
end $$;

-- Spelarens lag
create or replace function public.player_teams() returns table (id uuid, name text, created_at timestamptz, sport text)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.created_at, t.data->>'sport'
  from team_players p join teams t on t.id = p.team_id
  where p.user_id = auth.uid() and is_player(auth.uid()) order by t.created_at
$$;

-- Lagets schema för en spelare: bara tid, plats, rubrik och upplägg. Inget om andra personer följer med.
create or replace function public.player_team(t uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', tm.id, 'name', tm.name, 'sport', tm.data->>'sport', 'created_at', tm.created_at,
    'drills', coalesce(tm.data->'drills', '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'date', s.data->'date', 'time', s.data->'time', 'type', s.data->'type',
        'title', s.data->'title', 'place', s.data->'place', 'opp', s.data->'opp',
        'blocks', coalesce(s.data->'blocks', '[]'::jsonb)) order by s.date)
      from team_sessions s where s.team_id = tm.id and s.date >= current_date - 30), '[]'::jsonb))
  from teams tm
  where tm.id = t and is_player(auth.uid())
    and exists (select 1 from team_players p where p.team_id = t and p.user_id = auth.uid())
$$;

create or replace function public.leave_team_player(t uuid) returns void
language sql security definer set search_path = public as $$
  delete from team_players where team_id = t and user_id = auth.uid()
$$;

-- För tränarna: koden och vilka spelare som har konto
create or replace function public.team_player_accounts(t uuid) returns table (user_id uuid, name text)
language sql stable security definer set search_path = public as $$
  select p.user_id, pr.name from team_players p join profiles pr on pr.id = p.user_id
  where p.team_id = t and is_team_editor(t) order by pr.name
$$;
create or replace function public.team_player_code(t uuid) returns text
language sql stable security definer set search_path = public as $$
  select player_code from teams where id = t and is_team_editor(t)
$$;
create or replace function public.new_player_code(t uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_team_owner(t) then raise exception 'Bara lagets ägare kan byta kod'; end if;
  c := 'S' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 7));
  update teams set player_code = c where id = t;
  return c;
end $$;
create or replace function public.remove_team_player(t uuid, u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_editor(t) then raise exception 'Bara lagets tränare kan ta bort spelare'; end if;
  delete from team_players where team_id = t and user_id = u;
end $$;

-- Spelares egna pass och uppgifter: bara spelaren själv och admin, inte andra PT
drop policy if exists "spelares pass är privata" on public.workouts;
create policy "spelares pass är privata" on public.workouts as restrictive for select to authenticated
  using (user_id = auth.uid() or is_admin() or not is_player(user_id));
drop policy if exists "spelares data är privat" on public.user_state;
create policy "spelares data är privat" on public.user_state as restrictive for select to authenticated
  using (user_id = auth.uid() or is_admin() or not is_player(user_id));

revoke all on function public.is_player(uuid), public.player_teams(), public.player_team(uuid), public.leave_team_player(uuid),
  public.team_player_accounts(uuid), public.team_player_code(uuid), public.new_player_code(uuid), public.remove_team_player(uuid, uuid) from public, anon;
grant execute on function public.is_player(uuid), public.player_teams(), public.player_team(uuid), public.leave_team_player(uuid),
  public.team_player_accounts(uuid), public.team_player_code(uuid), public.new_player_code(uuid), public.remove_team_player(uuid, uuid) to authenticated;
