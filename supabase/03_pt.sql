-- JoachimKantola PT, del 3: program, kostplaner och kommentarer till klienter
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  coach_name text,
  client_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'training' check (kind in ('training','diet')),
  title text not null,
  data jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists programs_client on public.programs(client_id);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  workout_id text,
  author uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author_name text,
  text text not null check (length(text) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists comments_client on public.comments(client_id);

alter table public.programs enable row level security;
alter table public.comments enable row level security;

-- Program: klienten läser sina, tränare och admin sköter dem
drop policy if exists "program läs" on public.programs;
create policy "program läs" on public.programs for select to authenticated
  using (client_id = auth.uid() or is_coach());
drop policy if exists "program skapa" on public.programs;
create policy "program skapa" on public.programs for insert to authenticated
  with check (is_coach() and coach_id = auth.uid());
drop policy if exists "program ändra" on public.programs;
create policy "program ändra" on public.programs for update to authenticated
  using (is_coach() and (coach_id = auth.uid() or is_admin())) with check (is_coach());
drop policy if exists "program radera" on public.programs;
create policy "program radera" on public.programs for delete to authenticated
  using (is_coach() and (coach_id = auth.uid() or is_admin()));

-- Kommentarer: tränare skriver, klienten läser och markerar som läst
drop policy if exists "kommentar läs" on public.comments;
create policy "kommentar läs" on public.comments for select to authenticated
  using (client_id = auth.uid() or is_coach());
drop policy if exists "kommentar skriv" on public.comments;
create policy "kommentar skriv" on public.comments for insert to authenticated
  with check (author = auth.uid() and is_coach());
drop policy if exists "kommentar läst" on public.comments;
create policy "kommentar läst" on public.comments for update to authenticated
  using (client_id = auth.uid()) with check (client_id = auth.uid());
drop policy if exists "kommentar radera" on public.comments;
create policy "kommentar radera" on public.comments for delete to authenticated
  using (author = auth.uid() or is_admin());

-- Tränare får läsa klienters pass, vikt och mått
drop policy if exists "tränare läser pass" on public.workouts;
create policy "tränare läser pass" on public.workouts for select to authenticated using (is_coach());
drop policy if exists "tränare läser data" on public.user_state;
create policy "tränare läser data" on public.user_state for select to authenticated using (is_coach());

-- Tränarens klientlista
create or replace function public.pt_clients()
returns table (id uuid, name text, email text, role text, last_workout timestamptz, n30 bigint, progs bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.email, p.role,
         (select max(w.date) from workouts w where w.user_id = p.id),
         (select count(*) from workouts w where w.user_id = p.id and w.date > now() - interval '30 days'),
         (select count(*) from programs g where g.client_id = p.id and g.active)
  from profiles p
  where is_coach() and p.id <> auth.uid() and (p.role = 'client' or is_admin())
  order by 5 desc nulls last, p.name
$$;

grant select, insert, update, delete on public.programs to authenticated;
grant select, insert, delete on public.comments to authenticated;
grant update (read_at) on public.comments to authenticated;
grant execute on function public.pt_clients() to authenticated;
revoke execute on function public.pt_clients() from anon, public;
