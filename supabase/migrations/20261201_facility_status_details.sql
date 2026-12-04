-- ============================================================================
-- SportHub — Facility status details
-- Additive and re-runnable. No table is dropped, no column is removed, and no
-- data is deleted. Run it in the Supabase SQL editor.
--
-- Scope:
--   1. facilities.unavailable_reason          (reason shown while unavailable)
--   2. facility_maintenance.reason            (note/title for the maintenance window)
--   3. Index for the maintenance lookups used by the facility pages
--   4. RLS: signed-in roles may read maintenance windows, only admins write
--
-- The status dialog stores "under maintenance" as a window in the existing
-- facility_maintenance table (no new table), so the booking grid blocks those
-- days automatically. "Unavailable" stores a short reason on the facility.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Unavailability reason. Existing rows stay NULL until an admin sets one.
-- ---------------------------------------------------------------------------
alter table public.facilities
  add column if not exists unavailable_reason text;

comment on column public.facilities.unavailable_reason is
  'Short reason shown to every signed-in role while status = unavailable. NULL for other statuses.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'facilities_unavailable_reason_check'
      and conrelid = 'public.facilities'::regclass
  ) then
    alter table public.facilities
      add constraint facilities_unavailable_reason_check
      check (
        unavailable_reason is null or char_length(unavailable_reason) <= 200
      )
      not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Admin helper used by the maintenance write policies. Re-created
--    defensively so this script also works if the facility management
--    migration has not run yet.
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
-- 3 + 4. Maintenance table additions and policies.
--    Guarded with to_regclass so this script is safe even if the table has not
--    been created in a fresh environment yet.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.facility_maintenance') is null then
    raise notice 'public.facility_maintenance not found; skipping maintenance changes.';
    return;
  end if;

  execute 'alter table public.facility_maintenance add column if not exists reason text';

  execute 'create index if not exists facility_maintenance_facility_end_idx '
       || 'on public.facility_maintenance (facility_id, end_time)';

  execute 'alter table public.facility_maintenance enable row level security';
  execute 'revoke all on table public.facility_maintenance from public';
  execute 'revoke all on table public.facility_maintenance from anon';
  execute 'grant select, insert, update, delete on table public.facility_maintenance to authenticated';

  execute 'drop policy if exists facility_maintenance_select on public.facility_maintenance';
  execute $p$
    create policy facility_maintenance_select
      on public.facility_maintenance
      for select
      to authenticated
      using (true)
  $p$;

  execute 'drop policy if exists facility_maintenance_insert on public.facility_maintenance';
  execute $p$
    create policy facility_maintenance_insert
      on public.facility_maintenance
      for insert
      to authenticated
      with check (public.sh_is_admin())
  $p$;

  execute 'drop policy if exists facility_maintenance_update on public.facility_maintenance';
  execute $p$
    create policy facility_maintenance_update
      on public.facility_maintenance
      for update
      to authenticated
      using (public.sh_is_admin())
      with check (public.sh_is_admin())
  $p$;

  execute 'drop policy if exists facility_maintenance_delete on public.facility_maintenance';
  execute $p$
    create policy facility_maintenance_delete
      on public.facility_maintenance
      for delete
      to authenticated
      using (public.sh_is_admin())
  $p$;
end $$;

commit;

-- Ask PostgREST to refresh its schema cache immediately, so the app can read
-- the new columns without waiting for the automatic reload.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run after the migration)
-- ============================================================================
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'facilities'
--   and column_name = 'unavailable_reason';
--
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'facility_maintenance'
--   and column_name = 'reason';
--
-- select policyname, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public' and tablename = 'facility_maintenance'
-- order by policyname;
-- ============================================================================
