-- ============================================================================
-- SportHub — one confirmed booking per facility per time slot, enforced by
-- the database itself. App-level checks are read-then-write and race under
-- concurrency; this exclusion constraint is the atomic backstop.
--
-- If this fails with overlapping rows, find them first with:
--   select a.facility_id, a.start_time, a.end_time, b.start_time, b.end_time
--   from public.facility_bookings a
--   join public.facility_bookings b
--     on b.facility_id = a.facility_id and b.id > a.id
--    and tstzrange(a.start_time, a.end_time) &&
--        tstzrange(b.start_time, b.end_time)
--   where a.status = 'confirmed' and b.status = 'confirmed';
-- ============================================================================

create extension if not exists btree_gist;

alter table public.facility_bookings
  drop constraint if exists facility_bookings_no_overlap;

alter table public.facility_bookings
  add constraint facility_bookings_no_overlap
  exclude using gist (
    facility_id with =,
    tstzrange(start_time, end_time) with &&
  )
  where (status = 'confirmed');

notify pgrst, 'reload schema';
