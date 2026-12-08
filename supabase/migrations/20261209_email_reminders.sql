-- ============================================================================
-- SportHub — Email reminder log
-- Additive and re-runnable. Creates one small log table; no existing table,
-- column or row is modified.
--
-- Scope:
--   1. public.email_reminders — one row per (reminder, recipient) that was
--      already emailed, so the daily cron and the "booked late" path never
--      send the same reminder twice.
--   2. Unique key (kind, target_id, customer_id) makes duplicate inserts fail
--      harmlessly.
--   3. RLS on with no policies: only the service role (used by the cron route)
--      can read or write it. Signed-in customers see nothing.
-- ============================================================================

begin;

create table if not exists public.email_reminders (
  id          uuid primary key default gen_random_uuid(),
  -- 'booking' = facility booking, 'class_session' = one class session.
  kind        text not null check (kind in ('booking', 'class_session')),
  -- facility_bookings.id or class_sessions.id.
  target_id   uuid not null,
  customer_id uuid not null references public.user_profiles (id) on delete cascade,
  sent_at     timestamptz not null default now(),
  constraint email_reminders_unique_target
    unique (kind, target_id, customer_id)
);

create index if not exists email_reminders_target_idx
  on public.email_reminders (kind, target_id);

alter table public.email_reminders enable row level security;

-- No policies on purpose: the anon/authenticated roles must not touch this
-- table. The cron route uses the secret key, which bypasses RLS.
revoke all on public.email_reminders from anon, authenticated;

commit;

notify pgrst, 'reload schema';
