-- JoachimKantola PT, del 8: lagchatten blir som WhatsApp
-- Direkta meddelanden, svar, reaktioner, ändra, läst av, bilder
-- Kör del 6 och 7 först. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

-- Svar och ändringar
alter table public.team_messages add column if not exists reply_to uuid references public.team_messages(id) on delete set null;
alter table public.team_messages add column if not exists edited_at timestamptz;

-- Ändra sitt eget meddelande
create or replace function public.edit_team_message(m uuid, t text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if t is null or length(trim(t)) = 0 or length(t) > 4000 then raise exception 'Ogiltig text'; end if;
  update team_messages set text = t, edited_at = now() where id = m and sender = auth.uid();
  if not found then raise exception 'Du kan bara ändra dina egna meddelanden'; end if;
end $$;
revoke all on function public.edit_team_message(uuid, text) from public;
grant execute on function public.edit_team_message(uuid, text) to authenticated;

-- Reaktioner
create table if not exists public.team_reactions (
  message_id uuid not null references public.team_messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emoji text not null check (length(emoji) between 1 and 16),
  name text,
  primary key (message_id, user_id, emoji)
);
alter table public.team_reactions enable row level security;
drop policy if exists "reaktion läs" on public.team_reactions;
create policy "reaktion läs" on public.team_reactions for select to authenticated using (can_see_msg(message_id));
drop policy if exists "reaktion lägg" on public.team_reactions;
create policy "reaktion lägg" on public.team_reactions for insert to authenticated with check (user_id = auth.uid() and can_see_msg(message_id));
drop policy if exists "reaktion ta bort" on public.team_reactions;
create policy "reaktion ta bort" on public.team_reactions for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.team_reactions to authenticated;

-- Läst av
create table if not exists public.team_reads (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text,
  last_read timestamptz not null default now(),
  primary key (team_id, user_id)
);
alter table public.team_reads enable row level security;
drop policy if exists "läst läs" on public.team_reads;
create policy "läst läs" on public.team_reads for select to authenticated using (is_team_member(team_id));
drop policy if exists "läst lägg" on public.team_reads;
create policy "läst lägg" on public.team_reads for insert to authenticated with check (user_id = auth.uid() and is_team_member(team_id));
drop policy if exists "läst ändra" on public.team_reads;
create policy "läst ändra" on public.team_reads for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and is_team_member(team_id));
grant select, insert, update on public.team_reads to authenticated;

-- Direkta uppdateringar (utan att behöva ladda om)
do $$ begin
  begin alter publication supabase_realtime add table public.team_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.team_votes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.team_reactions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.team_reads; exception when duplicate_object then null; end;
end $$;

-- Bilder: privat lagring, bara lagets tränare ser bilderna
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('lagchatt', 'lagchatt', false, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create or replace function public.team_of_path(p text) returns uuid
  language plpgsql immutable as $$
begin return split_part(p, '/', 1)::uuid; exception when others then return null; end $$;

drop policy if exists "lagchatt bild läs" on storage.objects;
create policy "lagchatt bild läs" on storage.objects for select to authenticated
  using (bucket_id = 'lagchatt' and is_team_member(team_of_path(name)));
drop policy if exists "lagchatt bild ladda upp" on storage.objects;
create policy "lagchatt bild ladda upp" on storage.objects for insert to authenticated
  with check (bucket_id = 'lagchatt' and is_team_member(team_of_path(name)) and owner = auth.uid());
drop policy if exists "lagchatt bild ta bort" on storage.objects;
create policy "lagchatt bild ta bort" on storage.objects for delete to authenticated
  using (bucket_id = 'lagchatt' and owner = auth.uid());
