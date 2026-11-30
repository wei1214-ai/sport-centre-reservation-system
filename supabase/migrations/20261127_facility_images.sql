-- ============================================================================
-- SportHub — Facility photos
-- Additive and re-runnable. No table is dropped, no column is removed, and no
-- data is deleted. Run it in the Supabase SQL editor.
--
-- Scope:
--   1. facilities.image_url            (public URL of the uploaded photo)
--   2. storage bucket facility-images  (public read, admin-only writes)
--   3. Storage RLS policies            (admin insert / update / delete)
--
-- Why a public bucket: facility photos are not personal data, so a public
-- object URL keeps the Next.js image component simple and cacheable. Only
-- active administrators can upload, replace or delete objects. The bucket
-- caps files at 5 MB and accepts JPEG, PNG and WebP only.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Photo column. Existing rows stay NULL and show the placeholder art until
--    an administrator uploads a photo from the facility edit dialog.
-- ---------------------------------------------------------------------------
alter table public.facilities
  add column if not exists image_url text;

comment on column public.facilities.image_url is
  'Public URL of the facility photo in the facility-images bucket. NULL when no photo has been uploaded.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'facilities_image_url_check'
      and conrelid = 'public.facilities'::regclass
  ) then
    alter table public.facilities
      add constraint facilities_image_url_check
      check (image_url is null or char_length(image_url) <= 2048)
      not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Admin check used by the Storage policies.
--    Re-created defensively so this script also works if the facility
--    management migration has not run yet. Same definition as before.
-- ---------------------------------------------------------------------------
create or replace function public.sh_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles p
    where p.auth_user_id = auth.uid()
      and p.role = 'admin'
      and p.is_active = true
      and p.deleted_at is null
  );
$$;

revoke all on function public.sh_is_admin() from public;
grant execute on function public.sh_is_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Storage bucket.
--    public = true  -> the public object URL works for every signed-in role
--                      and can be cached by the Next.js image optimizer.
--    Writes are still restricted to administrators by the policies below.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'facility-images',
  'facility-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 4. Storage policies.
--    - signed-in users may list/read the bucket;
--    - only active administrators may upload, replace or delete.
-- ---------------------------------------------------------------------------
drop policy if exists facility_images_read on storage.objects;
create policy facility_images_read
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'facility-images');

drop policy if exists facility_images_insert on storage.objects;
create policy facility_images_insert
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'facility-images' and public.sh_is_admin());

drop policy if exists facility_images_update on storage.objects;
create policy facility_images_update
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'facility-images' and public.sh_is_admin())
  with check (bucket_id = 'facility-images' and public.sh_is_admin());

drop policy if exists facility_images_delete on storage.objects;
create policy facility_images_delete
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'facility-images' and public.sh_is_admin());

commit;

-- Refresh PostgREST's schema cache so the new column is usable immediately.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run after the migration)
-- ============================================================================
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'facilities'
--   and column_name = 'image_url';
--
-- select id, name, public, file_size_limit, allowed_mime_types
-- from storage.buckets
-- where id = 'facility-images';
--
-- select policyname, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'storage' and tablename = 'objects'
--   and policyname like 'facility_images_%'
-- order by policyname;
--
-- select id, name, image_url from public.facilities order by name;
-- ============================================================================
