-- JoachimKantola PT, del 19: brottare ser sina egna matcher
-- En tränare kopplar kontot till ett namn i gruppens lista. Brottaren får bara ut matcher som hör till det namnet.
-- Kräver att del 17 är körd. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.team_players add column if not exists player_id text;
create unique index if not exists team_players_player on public.team_players(team_id, player_id) where player_id is not null;

-- Tränare kopplar ett konto till ett namn (tomt = ta bort kopplingen). Ett namn kan bara höra till ett konto.
create or replace function public.link_team_player(t uuid, u uuid, pid text) returns void
language plpgsql security definer set search_path = public as $$
declare p text := nullif(trim(coalesce(pid, '')), '');
begin
  if not is_team_editor(t) then raise exception 'Bara tränare kan koppla konton'; end if;
  if length(p) > 60 then raise exception 'Fel namn'; end if;
  if not exists (select 1 from team_players where team_id = t and user_id = u) then raise exception 'Kontot är inte med'; end if;
  if p is not null then update team_players set player_id = null where team_id = t and player_id = p and user_id <> u; end if;
  update team_players set player_id = p where team_id = t and user_id = u;
end $$;

create or replace function public.team_player_links(t uuid) returns table (user_id uuid, player_id text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.player_id from team_players p where p.team_id = t and is_team_editor(t)
$$;

-- Brottarens egna matcher. Matcher för andra namn lämnar aldrig databasen.
create or replace function public.player_results(t uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('linked', p.player_id is not null, 'comps', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.date, 'title', s.data->'title', 'bouts', b.l) order by s.date desc)
    from team_sessions s
    cross join lateral (
      select jsonb_agg(jsonb_build_object('w', x->'w', 'us', x->'us', 'them', x->'them', 't', x->'t', 'o', x->'o') order by n) as l
      from jsonb_array_elements(case when jsonb_typeof(s.data->'bm') = 'array' then s.data->'bm' else '[]'::jsonb end) with ordinality e(x, n)
      where x->>'p' = p.player_id
    ) b
    where s.team_id = t and b.l is not null), '[]'::jsonb))
  from team_players p
  where p.team_id = t and p.user_id = auth.uid() and is_player(auth.uid())
$$;

revoke all on function public.link_team_player(uuid, uuid, text), public.team_player_links(uuid), public.player_results(uuid) from public, anon;
grant execute on function public.link_team_player(uuid, uuid, text), public.team_player_links(uuid), public.player_results(uuid) to authenticated;
