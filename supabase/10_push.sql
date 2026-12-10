-- JoachimKantola PT, del 10: pushaviseringar (lagchatten)
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

-- En rad per telefon/webbläsare som har slagit på aviseringar
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs(user_id);
alter table public.push_subs enable row level security;
drop policy if exists "push egna" on public.push_subs;
create policy "push egna" on public.push_subs for select to authenticated using (user_id = auth.uid());
revoke all on public.push_subs from anon, authenticated;
grant select on public.push_subs to authenticated;

-- Nycklarna som servern signerar aviseringar med. Bara servern kommer åt dem.
create table if not exists public.push_keys (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

create or replace function public.push_save(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = public as $$
  insert into push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now()
$$;
create or replace function public.push_remove(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid()
$$;
grant execute on function public.push_save(text, text, text), public.push_remove(text) to authenticated;
revoke execute on function public.push_save(text, text, text), public.push_remove(text) from anon, public;
