-- Referansebilder på oppdrag. Kunden kan legge ved høyst 5 bilder som viser stilen de liker.
-- Privat lagring med stien <oppdrag-id>/<bilde-id>. Navnene på bildene står i oppdraget (data -> images).
-- Bare innloggede kan se bildene, og bare så lenge oppdraget finnes. Uten denne virker oppdrag som før, bare uten bilder.

-- Nettsiden krymper bildene til WebP eller JPEG før de sendes, så 5 MB er rikelig
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('oppdrag', 'oppdrag', false, 5242880, array['image/webp', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Oppdraget et bilde hører til, eller null når stien ikke er gyldig
create or replace function public.job_image_job(path text)
returns uuid language sql immutable set search_path = public as $$
  select case when path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then split_part(path, '/', 1)::uuid end
$$;

-- Se: alle innloggede når oppdraget finnes og bildet er lagt inn av den som eier det.
-- Den som lastet opp, og admin, ser det også etterpå. Ellers kunne de ikke ha slettet det.
create or replace function public.can_read_job_image(path text, uploader uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(uploader = auth.uid(), false) or public.is_admin()
      or exists (select 1 from public.jobs j where j.id = public.job_image_job(path) and j.owner_id = uploader)
$$;

-- Laste opp: til sitt eget oppdrag, eller et som ikke er lagret ennå (bildene sendes rett før oppdraget).
-- Høyst 5 bilder per oppdrag og 300 per bruker. Samme bilde på nytt (når nettet falt ut) telles ikke to ganger.
create or replace function public.can_write_job_image(path text)
returns boolean language sql stable security definer set search_path = public, storage as $$
  select public.job_image_job(path) is not null
     and not exists (select 1 from public.jobs j where j.id = public.job_image_job(path) and j.owner_id is distinct from auth.uid())
     and (select count(*) from storage.objects o where o.bucket_id = 'oppdrag' and o.name like split_part(path, '/', 1) || '/%' and o.name <> path) < 5
     and (select count(*) from storage.objects o where o.bucket_id = 'oppdrag' and o.owner = auth.uid()) < 300
$$;
revoke all on function public.can_read_job_image(text, uuid), public.can_write_job_image(text) from public, anon;
grant execute on function public.can_read_job_image(text, uuid), public.can_write_job_image(text) to authenticated;

drop policy if exists "oppdragsbilder les" on storage.objects;
create policy "oppdragsbilder les" on storage.objects for select to authenticated
  using (bucket_id = 'oppdrag' and public.can_read_job_image(name, owner));
drop policy if exists "oppdragsbilder last opp" on storage.objects;
create policy "oppdragsbilder last opp" on storage.objects for insert to authenticated
  with check (bucket_id = 'oppdrag' and public.can_write_job_image(name));
drop policy if exists "oppdragsbilder slett" on storage.objects;
create policy "oppdragsbilder slett" on storage.objects for delete to authenticated
  using (bucket_id = 'oppdrag' and (owner = (select auth.uid()) or public.is_admin()));
