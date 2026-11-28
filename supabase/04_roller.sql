-- JoachimKantola PT, del 4: rollerna Admin, PT, Lagledare och Klient
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

-- Tillåt rollen lagledare (leader)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','coach','leader','client'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','coach','leader','client'));

create or replace function public.is_leader() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin','leader'))
$$;

create or replace function public.set_role(uid uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Bara admin kan ändra roller'; end if;
  if new_role not in ('admin','coach','leader','client') then raise exception 'Okänd roll'; end if;
  if new_role <> 'admin' and (select role from profiles where id = uid) = 'admin'
     and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Det måste finnas minst en admin';
  end if;
  update profiles set role = new_role where id = uid;
end $$;

-- Admin och lagledare får skapa lag
drop policy if exists "lag skapa" on public.teams;
create policy "lag skapa" on public.teams for insert to authenticated
  with check ((is_admin() or is_leader()) and owner = auth.uid());

grant execute on function public.is_leader(), public.set_role(uuid, text) to authenticated;
revoke execute on function public.set_role(uuid, text) from anon, public;
