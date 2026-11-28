-- JoachimKantola PT, del 5: chatt mellan PT och klient
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  sender uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_name text,
  text text not null check (length(text) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists messages_client on public.messages(client_id, created_at);
alter table public.messages enable row level security;

-- Klienten ser sin egen tråd, PT och admin ser alla
drop policy if exists "chatt läs" on public.messages;
create policy "chatt läs" on public.messages for select to authenticated
  using (client_id = auth.uid() or is_coach());
-- Klienten skriver i sin tråd, PT och admin i alla
drop policy if exists "chatt skriv" on public.messages;
create policy "chatt skriv" on public.messages for insert to authenticated
  with check (sender = auth.uid() and (client_id = auth.uid() or is_coach()));
-- Mottagaren markerar som läst
drop policy if exists "chatt läst" on public.messages;
create policy "chatt läst" on public.messages for update to authenticated
  using (sender <> auth.uid() and (client_id = auth.uid() or is_coach()))
  with check (client_id = auth.uid() or is_coach());
drop policy if exists "chatt radera" on public.messages;
create policy "chatt radera" on public.messages for delete to authenticated
  using (sender = auth.uid());

grant select, insert, delete on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
