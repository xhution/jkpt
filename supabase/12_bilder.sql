-- JoachimKantola PT, del 12: före- och efterbilder (privata)
-- Klistra in allt i Supabase → SQL Editor → Run. Kan köras flera gånger.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('framsteg', 'framsteg', false, 6291456, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 6291456, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Bilderna ligger i en mapp per person: <användar-id>/<bild>.jpg
-- Personen själv ser, laddar upp och tar bort sina bilder. PT och admin kan bara titta.
drop policy if exists "framsteg läs" on storage.objects;
create policy "framsteg läs" on storage.objects for select to authenticated
  using (bucket_id = 'framsteg' and ((storage.foldername(name))[1] = auth.uid()::text or is_coach()));
drop policy if exists "framsteg ladda upp" on storage.objects;
create policy "framsteg ladda upp" on storage.objects for insert to authenticated
  with check (bucket_id = 'framsteg' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "framsteg ta bort" on storage.objects;
create policy "framsteg ta bort" on storage.objects for delete to authenticated
  using (bucket_id = 'framsteg' and (storage.foldername(name))[1] = auth.uid()::text);
