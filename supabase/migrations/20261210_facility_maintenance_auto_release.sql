-- ============================================================================
-- SportHub — Facility maintenance auto-release
-- Additive and re-runnable. Run it in the Supabase SQL editor.
--
-- Problem addressed:
--   A facility marked "maintenance" kept that status forever, even after the
--   maintenance window's end time had passed. This script adds a database
--   function that flips expired facilities back to "available", schedules it
--   with pg_cron when available, and keeps the existing history rows for audit.
--
-- Also adds a guard so a maintenance window can never end before it starts.
--
-- Scope (no data is deleted, no existing policy is changed):
--   1. facility_maintenance: end_time > start_time check (new rows only)
--   2. Index used by the expiry function
--   3. public.release_expired_maintenance() — atomic, owner-rights helper
--   4. Optional pg_cron job (every minute) when the extension is enabled
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Integrity: a maintenance window must end after it starts. NOT VALID
--    enforces every new row without failing on any legacy row.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'facility_maintenance_window_check'
      and conrelid = 'public.facility_maintenance'::regclass
  ) then
    alter table public.facility_maintenance
      add constraint facility_maintenance_window_check
      check (end_time > start_time) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Lookup index: WHERE facility_id = ? AND end_time > now()
-- ---------------------------------------------------------------------------
create index if not exists facility_maintenance_facility_end_idx
  on public.facility_maintenance (facility_id, end_time);

-- ---------------------------------------------------------------------------
-- 3. Expiry function.
--
-- A facility is released only when:
--   - its stored status is "maintenance", and
--   - at least one maintenance window exists for it, and
--   - none of those windows is still running or planned (end_time > now).
--
-- Facilities with no window at all are left untouched, so a manually set
-- status is never silently overwritten. Expired rows stay in the table so the
-- facility schedule and audit trail keep their history.
-- ---------------------------------------------------------------------------
create or replace function public.release_expired_maintenance()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  released integer := 0;
begin
  update public.facilities f
     set status = 'available',
         unavailable_reason = null,
         updated_at = now()
   where f.status = 'maintenance'
     and exists (
       select 1
         from public.facility_maintenance m
        where m.facility_id = f.id
     )
     and not exists (
       select 1
         from public.facility_maintenance m
        where m.facility_id = f.id
          and m.end_time > now()
     );

  get diagnostics released = row_count;
  return released;
end;
$$;

comment on function public.release_expired_maintenance() is
  'Reopens facilities whose maintenance window has ended and returns how many were released.';

-- Signed-in roles may call it (the app does so before facility reads); anon
-- may not. The function itself only ever reopens genuinely expired windows.
revoke all on function public.release_expired_maintenance() from public;
grant execute on function public.release_expired_maintenance() to authenticated;
grant execute on function public.release_expired_maintenance() to service_role;

-- ---------------------------------------------------------------------------
-- 4. Optional schedule. Supabase projects usually have pg_cron available; if
--    it is enabled, run the release every minute. When it is not enabled the
--    app still releases expired windows whenever facilities are viewed.
--
--    Enable it once via Dashboard → Database → Extensions → pg_cron, then run
--    this script again (or just the DO block below) to install the schedule.
-- ---------------------------------------------------------------------------
do $$
declare
  existing record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice
      'pg_cron is not enabled. Facilities still reopen when the facility pages are viewed; enable pg_cron and re-run this script for minute-by-minute automatic release.';
    return;
  end if;

  for existing in
    select jobid from cron.job where jobname = 'facility-maintenance-auto-release'
  loop
    perform cron.unschedule(existing.jobid);
  end loop;

  perform cron.schedule(
    'facility-maintenance-auto-release',
    '* * * * *',
    'select public.release_expired_maintenance();'
  );

  raise notice 'Scheduled facility-maintenance-auto-release every minute.';
exception
  when others then
    -- Scheduling is an enhancement, never a reason to fail the migration.
    raise notice 'Could not schedule the maintenance release job: %', sqlerrm;
end $$;

commit;

-- Refresh PostgREST so the new function is callable immediately.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run afterwards)
-- ============================================================================
-- Call it manually:
--   select public.release_expired_maintenance();
--
-- Inspect the schedule when pg_cron is enabled:
--   select jobid, schedule, command, active
--   from cron.job
--   where jobname = 'facility-maintenance-auto-release';
--
-- Inspect the check:
--   select conname, pg_get_constraintdef(oid)
--   from pg_constraint
--   where conrelid = 'public.facility_maintenance'::regclass
--     and conname = 'facility_maintenance_window_check';
-- ============================================================================
