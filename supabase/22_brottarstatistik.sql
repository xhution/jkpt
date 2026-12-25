-- JoachimKantola PT, del 22: brottare ser även klass, tid, motståndarens klubb och sin placering
-- Kräver att del 19 är körd. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.
-- Precis som förut lämnar bara brottarens egna matcher och placeringar databasen.
create or replace function public.player_results(t uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('linked', p.player_id is not null, 'comps', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.date, 'title', s.data->'title', 'place', s.data->'place',
      'bouts', coalesce(b.l, '[]'::jsonb), 'pl', coalesce(c.l, '[]'::jsonb)) order by s.date desc)
    from team_sessions s
    cross join lateral (
      select jsonb_agg(jsonb_build_object('w', x->'w', 'us', x->'us', 'them', x->'them', 't', x->'t', 'o', x->'o',
        'k', x->'k', 'tm', x->'tm', 'oc', x->'oc') order by n) as l
      from jsonb_array_elements(case when jsonb_typeof(s.data->'bm') = 'array' then s.data->'bm' else '[]'::jsonb end) with ordinality e(x, n)
      where x->>'p' = p.player_id
    ) b
    cross join lateral (
      select jsonb_agg(jsonb_build_object('k', x->'k', 'n', x->'n', 'of', x->'of')) as l
      from jsonb_array_elements(case when jsonb_typeof(s.data->'pl') = 'array' then s.data->'pl' else '[]'::jsonb end) x
      where x->>'p' = p.player_id
    ) c
    where s.team_id = t and (b.l is not null or c.l is not null)), '[]'::jsonb))
  from team_players p
  where p.team_id = t and p.user_id = auth.uid() and is_player(auth.uid())
$$;
revoke all on function public.player_results(uuid) from public, anon;
grant execute on function public.player_results(uuid) to authenticated;
