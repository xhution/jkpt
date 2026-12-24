-- JoachimKantola PT, del 21: admin kan radera lag och brottningsgrupper
-- Kräver att del 17 är körd. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.
-- Den här koden raderar inget själv. Den lägger bara till funktionen som appen använder.

-- Alla lag, även de som admin inte är med i
create or replace function public.admin_teams()
returns table (id uuid, name text, sport text, owner_name text, coaches bigint, accounts bigint, names bigint, sessions bigint, messages bigint, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.data->>'sport', coalesce(p.name, p.email),
         (select count(*) from team_members m where m.team_id = t.id),
         (select count(*) from team_players m where m.team_id = t.id),
         (case when jsonb_typeof(t.data->'players') = 'array' then jsonb_array_length(t.data->'players') else 0 end)::bigint,
         (select count(*) from team_sessions s where s.team_id = t.id),
         (select count(*) from team_messages g where g.team_id = t.id),
         t.created_at
  from teams t left join profiles p on p.id = t.owner
  where is_admin() order by t.name
$$;

-- Radera ett lag med allt innehåll. Namnet måste stämma, som skydd mot misstag.
create or replace function public.admin_delete_team(t uuid, confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not is_admin() then raise exception 'Bara admin kan radera lag'; end if;
  select name into n from teams where id = t;
  if n is null then raise exception 'Laget finns inte'; end if;
  if lower(trim(coalesce(confirm_name, ''))) <> lower(trim(n)) then raise exception 'Namnet stämmer inte'; end if;
  delete from teams where id = t;
end $$;

revoke all on function public.admin_teams(), public.admin_delete_team(uuid, text) from public, anon;
grant execute on function public.admin_teams(), public.admin_delete_team(uuid, text) to authenticated;
