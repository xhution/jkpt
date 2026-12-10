-- JoachimKantola PT, del 6: chatt för tränarna i ett lag
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  sender uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_name text,
  text text check (text is null or length(text) <= 4000),
  drill jsonb,
  created_at timestamptz not null default now(),
  constraint team_messages_has_content check (coalesce(length(text), 0) > 0 or drill is not null),
  constraint team_messages_drill_size check (drill is null or pg_column_size(drill) < 60000)
);
create index if not exists team_messages_team on public.team_messages(team_id, created_at);
alter table public.team_messages enable row level security;

-- Bara tränare som är med i laget ser och skriver i lagets chatt
drop policy if exists "lagchatt läs" on public.team_messages;
create policy "lagchatt läs" on public.team_messages for select to authenticated
  using (is_team_member(team_id));
drop policy if exists "lagchatt skriv" on public.team_messages;
create policy "lagchatt skriv" on public.team_messages for insert to authenticated
  with check (sender = auth.uid() and is_team_member(team_id));
drop policy if exists "lagchatt radera" on public.team_messages;
create policy "lagchatt radera" on public.team_messages for delete to authenticated
  using (sender = auth.uid());

grant select, insert, delete on public.team_messages to authenticated;
