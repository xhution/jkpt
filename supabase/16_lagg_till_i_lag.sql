-- JoachimKantola PT, del 16: lägg till en tränare eller ungdomsledare i laget i efterhand
-- Lagets ägare eller admin kan lägga till någon som redan har ett konto.
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

create or replace function public.add_team_member(t uuid, u uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
declare pr text;
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara lagets ägare eller admin kan lägga till'; end if;
  if r not in ('coach','ledare') then raise exception 'Fel roll'; end if;
  select role into pr from profiles where id = u;
  if pr is null then raise exception 'Hittar inte kontot'; end if;
  if pr = 'youth' then r := 'ledare'; end if;
  insert into team_members (team_id, user_id, role) values (t, u, r)
  on conflict (team_id, user_id) do update set role = excluded.role where team_members.role <> 'owner';
end $$;

-- Samma sak med e-postadress (för ägare som inte är admin och inte ser användarlistan)
create or replace function public.add_team_member_email(t uuid, em text, r text) returns text
language plpgsql security definer set search_path = public as $$
declare u uuid; n text;
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara lagets ägare eller admin kan lägga till'; end if;
  select id, coalesce(name, email) into u, n from profiles where lower(email) = lower(trim(em));
  if u is null then raise exception 'Hittar inget konto med den e-posten'; end if;
  perform add_team_member(t, u, r);
  return n;
end $$;

revoke all on function public.add_team_member(uuid, uuid, text), public.add_team_member_email(uuid, text, text) from public, anon;
grant execute on function public.add_team_member(uuid, uuid, text), public.add_team_member_email(uuid, text, text) to authenticated;
