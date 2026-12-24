-- JoachimKantola PT, del 20: rollen "PT och tränare"
-- Samma konto får både PT-delen (Mina klienter, program, kost) och lagdelen.
-- Kräver att del 17 är körd. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','coach','leader','youth','player','ptleader','client'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','coach','leader','youth','player','ptleader','client'));

create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin','coach','ptleader'))
$$;
create or replace function public.is_leader() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin','leader','ptleader'))
$$;

create or replace function public.set_role(uid uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not is_admin() then raise exception 'Bara admin kan ändra roller'; end if;
  if new_role not in ('admin','coach','leader','youth','player','ptleader','client') then raise exception 'Okänd roll'; end if;
  select role into old from profiles where id = uid;
  if new_role <> 'admin' and old = 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Det måste finnas minst en admin';
  end if;
  if new_role = 'player' and exists (select 1 from teams where owner = uid) then
    raise exception 'Personen äger ett lag och kan inte bli spelare';
  end if;
  update profiles set role = new_role where id = uid;
  if new_role = 'player' then
    insert into team_players (team_id, user_id) select team_id, user_id from team_members where user_id = uid on conflict do nothing;
    delete from team_members where user_id = uid;
  elsif old = 'player' then
    delete from team_players where user_id = uid;
  end if;
  if new_role = 'youth' then
    update team_members set role = 'ledare' where user_id = uid and role = 'coach';
  elsif old = 'youth' then
    update team_members set role = 'coach' where user_id = uid and role = 'ledare';
  end if;
end $$;
