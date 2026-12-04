-- ============================================================================
-- SportHub — Auth-driven profile provisioning + RLS (Option A)
-- Additive and re-runnable. No table/column is dropped and no row is deleted.
-- Review before running; run it in the Supabase SQL editor.
--
-- Option A mapped onto this project's real schema:
--   public.trainer  -> public.user_profiles (role='trainer') + public.trainers
--   public.customer -> public.user_profiles (role='customer')
--   public.admin    -> public.user_profiles (role='admin')
--   auth.uid() = id -> auth.uid() = user_profiles.auth_user_id
--
-- Scope:
--   1. AFTER INSERT ON auth.users trigger: create the role row immediately,
--      while email_confirmed_at is still NULL.
--   2. Trainer sign-ups also get their public.trainers detail row.
--   3. "admin" is honoured only when the sign-up email belongs to
--      @unitysport.com; any other admin request is created as a customer.
--   4. Backfill: profiles for existing auth users, trainers rows for existing
--      trainer profiles.
--   5. RLS on public.user_profiles and public.trainers. Policies use the
--      database role row, never client-editable user_metadata.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Safe date parsing for sign-up metadata (bad metadata must not abort the
--    auth.users insert and strand the account without a profile).
-- ---------------------------------------------------------------------------
create or replace function public.sh_try_date(p_value text)
returns date
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_value is null or p_value !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p_value::date;
exception
  when others then
    return null;
end;
$$;

revoke all on function public.sh_try_date(text) from public;

-- ---------------------------------------------------------------------------
-- 2. Profile provisioning trigger.
--    SECURITY DEFINER + owned by the migration role (postgres) so it can write
--    public tables before the new user has a session and while RLS is enabled.
-- ---------------------------------------------------------------------------
create or replace function public.sh_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meta       jsonb;
  v_role       text;
  v_full_name  text;
  v_phone      text;
  v_gender     text;
  v_dob        date;
  v_profile_id uuid;
begin
  -- This project registers with email addresses only.
  if new.email is null then
    return new;
  end if;

  v_meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);

  -- Roles come from the sign-up form, but an "admin" request is honoured only
  -- for the organisation's admin domain. Anything else becomes a customer.
  v_role := case lower(coalesce(v_meta->>'role', ''))
              when 'trainer' then 'trainer'
              when 'admin' then 'admin'
              else 'customer'
            end;

  if v_role = 'admin' and lower(new.email) not like '%@unitysport.com' then
    v_role := 'customer';
  end if;

  v_full_name := nullif(btrim(coalesce(v_meta->>'full_name', '')), '');
  if v_full_name is null then
    v_full_name := split_part(new.email, '@', 1);
  end if;

  v_phone  := nullif(btrim(coalesce(v_meta->>'phone', '')), '');
  v_gender := nullif(btrim(coalesce(v_meta->>'gender', '')), '');
  v_dob    := public.sh_try_date(nullif(btrim(coalesce(v_meta->>'date_of_birth', '')), ''));

  insert into public.user_profiles
    (auth_user_id, full_name, email, phone, gender, date_of_birth, role)
  values
    (new.id, v_full_name, new.email, v_phone, v_gender, v_dob, v_role)
  on conflict do nothing
  returning id into v_profile_id;

  -- If a profile already held this email (for example an unlinked seed row),
  -- adopt it only when the role matches. This keeps the constraint happy and
  -- avoids silently changing an existing account's role.
  if v_profile_id is null then
    update public.user_profiles
       set auth_user_id = new.id,
           updated_at   = now()
     where id = (
       select p.id
       from public.user_profiles p
       where lower(p.email) = lower(new.email)
         and p.auth_user_id is null
         and p.role = v_role
       limit 1
     )
    returning id into v_profile_id;
  end if;

  if v_role = 'trainer' and v_profile_id is not null then
    insert into public.trainers
      (user_id, specialization, qualifications, experience_years, bio,
       contact_email, contact_phone)
    values
      (v_profile_id, '', '', 0, '', new.email, v_phone)
    on conflict do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.sh_handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 3. Backfill existing data.
--    a) Auth users without a profile (historical partial registrations).
--       Admin metadata is honoured only for @unitysport.com; other admin
--       requests are downgraded to customer.
-- ---------------------------------------------------------------------------
insert into public.user_profiles
  (auth_user_id, full_name, email, phone, gender, date_of_birth, role)
select
  u.id,
  coalesce(
    nullif(btrim(coalesce(u.raw_user_meta_data->>'full_name', '')), ''),
    split_part(u.email, '@', 1)
  ),
  u.email,
  nullif(btrim(coalesce(u.raw_user_meta_data->>'phone', '')), ''),
  nullif(btrim(coalesce(u.raw_user_meta_data->>'gender', '')), ''),
  public.sh_try_date(nullif(btrim(coalesce(u.raw_user_meta_data->>'date_of_birth', '')), '')),
  case
    when lower(coalesce(u.raw_user_meta_data->>'role', '')) = 'trainer'
      then 'trainer'
    when lower(coalesce(u.raw_user_meta_data->>'role', '')) = 'admin'
         and lower(u.email) like '%@unitysport.com'
      then 'admin'
    else 'customer'
  end
from auth.users u
where u.email is not null
  and not exists (
    select 1 from public.user_profiles p where p.auth_user_id = u.id
  )
  and not exists (
    select 1 from public.user_profiles p
    where lower(p.email) = lower(u.email)
  )
on conflict do nothing;

--    b) Existing trainer profiles without a trainers detail row.
insert into public.trainers
  (user_id, specialization, qualifications, experience_years, bio,
   contact_email, contact_phone)
select
  p.id, '', '', 0, '', p.email, p.phone
from public.user_profiles p
where p.role = 'trainer'
  and p.deleted_at is null
  and not exists (
    select 1 from public.trainers t where t.user_id = p.id
  )
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. Role helpers used by RLS (security definer so they can read the profile
--    table without recursively triggering its own policies).
-- ---------------------------------------------------------------------------
create or replace function public.sh_is_trainer()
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
      and p.role = 'trainer'
      and p.is_active = true
      and p.deleted_at is null
  );
$$;

revoke all on function public.sh_is_trainer() from public;
grant execute on function public.sh_is_trainer() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. RLS — public.user_profiles
--    - select: own row, admins, trainer directory, trainers reading customers
--    - update: own row, admins (the guard trigger still blocks role changes)
--    - insert: none. Rows are created by the auth trigger (definer) only.
-- ---------------------------------------------------------------------------
alter table public.user_profiles enable row level security;

revoke all on table public.user_profiles from public;
revoke all on table public.user_profiles from anon;
grant select, update on table public.user_profiles to authenticated;

drop policy if exists user_profiles_select on public.user_profiles;
create policy user_profiles_select on public.user_profiles
  for select
  to authenticated
  using (
    auth_user_id = auth.uid()
    or public.sh_is_admin()
    or role = 'trainer'
    or (public.sh_is_trainer() and role = 'customer')
  );

drop policy if exists user_profiles_update_self on public.user_profiles;
create policy user_profiles_update_self on public.user_profiles
  for update
  to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

drop policy if exists user_profiles_update_admin on public.user_profiles;
create policy user_profiles_update_admin on public.user_profiles
  for update
  to authenticated
  using (public.sh_is_admin())
  with check (public.sh_is_admin());

-- ---------------------------------------------------------------------------
-- 6. RLS — public.trainers
--    - select: any signed-in account (trainers appear on class pages)
--    - update: the trainer's own detail row, or an administrator
--    - insert: none. Created by the auth trigger (definer) only.
-- ---------------------------------------------------------------------------
alter table public.trainers enable row level security;

revoke all on table public.trainers from public;
revoke all on table public.trainers from anon;
grant select, update on table public.trainers to authenticated;

drop policy if exists tr_authenticated_select on public.trainers;
create policy tr_authenticated_select on public.trainers
  for select
  to authenticated
  using (true);

drop policy if exists trainers_update_own_or_admin on public.trainers;
create policy trainers_update_own_or_admin on public.trainers
  for update
  to authenticated
  using (
    public.sh_is_admin()
    or user_id = public.sh_current_profile_id()
  )
  with check (
    public.sh_is_admin()
    or user_id = public.sh_current_profile_id()
  );

commit;

-- Refresh PostgREST's schema cache so the new functions/policies are visible.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run after the migration)
-- ============================================================================
-- select tgname, tgrelid::regclass
-- from pg_trigger
-- where not tgisinternal and tgrelid = 'auth.users'::regclass;
--
-- select relname, relrowsecurity
-- from pg_class
-- where relname in ('user_profiles', 'trainers');
--
-- select tablename, policyname, cmd, roles
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('user_profiles', 'trainers')
-- order by tablename, policyname;
--
-- select count(*) filter (where auth_user_id is null) as unlinked_profiles,
--        count(*) filter (where role = 'admin')       as admins
-- from public.user_profiles;
--
-- Provisioning an administrator manually (the create-account page also accepts
-- Admin for @unitysport.com addresses):
--   1. Create the user in Supabase Auth (Dashboard -> Authentication -> Users,
--      or the admin API) with a @unitysport.com address.
--   2. Promote the profile the trigger created (or create it if missing):
--      insert into public.user_profiles (auth_user_id, full_name, email, role)
--      values ('<auth-user-id>', 'Admin Name', 'admin@unitysport.com', 'admin')
--      on conflict do nothing;
--      update public.user_profiles
--         set role = 'admin'
--       where auth_user_id = '<auth-user-id>';
