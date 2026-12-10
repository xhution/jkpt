-- JoachimKantola PT: håll profilens e-post i synk med inloggningens e-post.
-- Klistra in i Supabase → SQL Editor → Run. Kan köras flera gånger.

create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update profiles set email = new.email where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_email_changed on auth.users;
create trigger on_auth_email_changed after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- Engångssynk av befintliga konton
update public.profiles p set email = u.email
  from auth.users u where u.id = p.id and p.email is distinct from u.email;
