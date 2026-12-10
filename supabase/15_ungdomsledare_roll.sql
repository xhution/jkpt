-- JoachimKantola PT, del 15: Ungdomsledare som egen roll (väljs under Användare och vid inbjudan)
-- Kräver att del 14 är körd. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','coach','leader','youth','client'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','coach','leader','youth','client'));

-- Admin byter roll. Blir någon ungdomsledare blir hen ungdomsledare i alla sina lag (inte i lag hen äger).
create or replace function public.set_role(uid uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not is_admin() then raise exception 'Bara admin kan ändra roller'; end if;
  if new_role not in ('admin','coach','leader','youth','client') then raise exception 'Okänd roll'; end if;
  select role into old from profiles where id = uid;
  if new_role <> 'admin' and old = 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Det måste finnas minst en admin';
  end if;
  update profiles set role = new_role where id = uid;
  if new_role = 'youth' then
    update team_members set role = 'ledare' where user_id = uid and role = 'coach';
  elsif old = 'youth' then
    update team_members set role = 'coach' where user_id = uid and role = 'ledare';
  end if;
end $$;

-- Ungdomsledare får aldrig ändra i lag, oavsett kod
create or replace function public.is_team_editor(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid() and role in ('owner','coach'))
     and not exists (select 1 from profiles where id = auth.uid() and role = 'youth')
$$;

-- En ungdomsledare som går med i ett lag blir alltid ungdomsledare där
create or replace function public.join_team(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; r text := 'coach'; c text := upper(trim(code));
begin
  if auth.uid() is null then raise exception 'Inte inloggad'; end if;
  select id into t from teams where join_code = c;
  if t is null then
    select id into t from teams where ledar_code = c;
    r := 'ledare';
  end if;
  if t is null then raise exception 'Ingen lag med den koden'; end if;
  if exists (select 1 from profiles where id = auth.uid() and role = 'youth') then r := 'ledare'; end if;
  insert into team_members (team_id, user_id, role) values (t, auth.uid(), r)
  on conflict do nothing;
  return t;
end $$;

grant execute on function public.set_role(uuid, text) to authenticated;
revoke execute on function public.set_role(uuid, text) from anon, public;
