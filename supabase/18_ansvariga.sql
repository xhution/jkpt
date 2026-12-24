-- JoachimKantola PT, del 18: flera ansvariga tränare per lag och grupp
-- En ansvarig kan bjuda in och ta bort tränare, byta roller och byta koder.
-- Den som skapade laget är alltid ansvarig och kan inte petas av någon annan.
-- Kräver att del 14 och 15 är körda. Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

-- Ansvarig räknas bara för den som har rätt kontotyp (aldrig ungdomsledare eller spelare)
create or replace function public.is_team_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid() and role = 'owner')
     and not exists (select 1 from profiles where id = auth.uid() and role in ('youth','player'))
$$;

create or replace function public.set_member_role(t uuid, u uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara ansvariga kan byta roll'; end if;
  if r is null or r not in ('owner','coach','ledare') then raise exception 'Fel roll'; end if;
  if exists (select 1 from teams where id = t and owner = u) then raise exception 'Den som skapade laget är alltid ansvarig'; end if;
  if r <> 'ledare' and exists (select 1 from profiles where id = u and role in ('youth','player')) then
    raise exception 'Kontot är ungdomsledare';
  end if;
  update team_members set role = r where team_id = t and user_id = u;
  if not found then raise exception 'Personen är inte med i laget'; end if;
end $$;

create or replace function public.remove_team_member(t uuid, u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_team_owner(t) or is_admin()) then raise exception 'Bara ansvariga kan ta bort'; end if;
  if exists (select 1 from teams where id = t and owner = u) then raise exception 'Den som skapade laget kan inte tas bort'; end if;
  delete from team_members where team_id = t and user_id = u;
end $$;

-- Lämna laget själv (även som ansvarig, men inte om man skapade det)
create or replace function public.leave_team(t uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from teams where id = t and owner = auth.uid()) then raise exception 'Du skapade laget och kan inte lämna det'; end if;
  delete from team_members where team_id = t and user_id = auth.uid();
end $$;

revoke all on function public.set_member_role(uuid, uuid, text), public.remove_team_member(uuid, uuid), public.leave_team(uuid) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text), public.remove_team_member(uuid, uuid), public.leave_team(uuid) to authenticated;
