-- JoachimKantola PT, del 7: lagchatten får pass, omröstningar, "vem kommer?" och fästa meddelanden
-- Kör del 6 först. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.team_messages add column if not exists kind text not null default 'text';
alter table public.team_messages add column if not exists data jsonb;
alter table public.team_messages add column if not exists pinned boolean not null default false;
alter table public.team_messages drop constraint if exists team_messages_has_content;
alter table public.team_messages add constraint team_messages_has_content
  check (coalesce(length(text), 0) > 0 or drill is not null or data is not null);
alter table public.team_messages drop constraint if exists team_messages_data_size;
alter table public.team_messages add constraint team_messages_data_size
  check (data is null or pg_column_size(data) < 60000);

-- Alla tränare i laget får fästa och lossa meddelanden, men inte ändra något annat
drop policy if exists "lagchatt fäst" on public.team_messages;
create policy "lagchatt fäst" on public.team_messages for update to authenticated
  using (is_team_member(team_id)) with check (is_team_member(team_id));
revoke update on public.team_messages from authenticated;
grant update (pinned) on public.team_messages to authenticated;

-- Röster i omröstningar och svar på "vem kommer?"
create table if not exists public.team_votes (
  message_id uuid not null references public.team_messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text,
  choice text not null check (length(choice) between 1 and 20),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.team_votes enable row level security;

create or replace function public.can_see_msg(m uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_messages x where x.id = m and is_team_member(x.team_id))
$$;

drop policy if exists "röst läs" on public.team_votes;
create policy "röst läs" on public.team_votes for select to authenticated using (can_see_msg(message_id));
drop policy if exists "röst lägg" on public.team_votes;
create policy "röst lägg" on public.team_votes for insert to authenticated
  with check (user_id = auth.uid() and can_see_msg(message_id));
drop policy if exists "röst ändra" on public.team_votes;
create policy "röst ändra" on public.team_votes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and can_see_msg(message_id));
drop policy if exists "röst ta bort" on public.team_votes;
create policy "röst ta bort" on public.team_votes for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.team_votes to authenticated;
