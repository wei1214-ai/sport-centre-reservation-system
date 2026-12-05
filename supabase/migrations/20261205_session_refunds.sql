-- ============================================================================
-- SportHub — Session cancellation refunds
-- Additive and re-runnable. Creates no table, drops no table, and deletes no
-- rows. Safe to run more than once in the Supabase SQL editor.
--
-- What it does:
--   1. Backfills any NULL fee / sessions_per_month with sane defaults.
--   2. Adds NOT NULL + CHECK constraints so fee and sessions_per_month can
--      never be blank (the app already requires them; this is the DB backstop).
--   3. Creates refund_cancelled_session(): marks a session cancelled, cancels
--      its facility booking, and refunds each active student their per-session
--      share (monthly fee / sessions per month), one refunded payment row each.
--
-- Why a function:
--   The trainer server action inserts the refund rows itself, but the amount
--   must be computed from the class fee. Keeping the maths in one place makes
--   it reusable from SQL/backfills and guarantees the same rounding.
--
-- Refund model (prototype):
--   A positive `payments` row with payment_status = 'refunded'. This matches
--   the existing table (no new column, no gateway call).
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Backfill legacy NULLs so the NOT NULL constraints below can be added.
--    fee has no obvious "correct" historical value, so 0 is used; the trainer
--    can edit it afterwards. sessions_per_month falls back to 8 (the app default).
-- ---------------------------------------------------------------------------
update public.sports_classes set fee = 0 where fee is null;
update public.sports_classes set sessions_per_month = 8 where sessions_per_month is null;

-- ---------------------------------------------------------------------------
-- 2. Database-level guarantees. NOT VALID keeps any legacy row untouched while
--    still rejecting NULL / out-of-range values on every new INSERT and UPDATE.
-- ---------------------------------------------------------------------------
alter table public.sports_classes alter column fee set not null;
alter table public.sports_classes alter column sessions_per_month set not null;

alter table public.sports_classes
  drop constraint if exists sports_classes_fee_check;
alter table public.sports_classes
  add constraint sports_classes_fee_check
  check (fee >= 0) not valid;

alter table public.sports_classes
  drop constraint if exists sports_classes_sessions_per_month_check;
alter table public.sports_classes
  add constraint sports_classes_sessions_per_month_check
  check (sessions_per_month between 1 and 31) not valid;

-- ---------------------------------------------------------------------------
-- 3. Refund function. SECURITY DEFINER so it can read class + enrolment rows
--    and write payments regardless of the caller's RLS.
--
--    Returns jsonb: { session_id, cancelled, booking_cancelled, refunded, amount }.
--    Raises if the session is missing or not scheduled, so a double call is a
--    clear error instead of a silent no-op.
-- ---------------------------------------------------------------------------
create or replace function public.refund_cancelled_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session    public.class_sessions%rowtype;
  v_fee        numeric;
  v_per_month  integer;
  v_amount     numeric;
  v_enr        record;
  v_refunded   integer := 0;
  v_booking    integer := 0;
begin
  select * into v_session from public.class_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Session not found.';
  end if;
  if v_session.session_status <> 'scheduled' then
    raise exception 'Only scheduled sessions can be cancelled.';
  end if;

  select fee, sessions_per_month into v_fee, v_per_month
  from public.sports_classes where id = v_session.class_id;

  -- Per-session share, rounded to cents (0-safe if the plan is somehow 0).
  v_amount := case
    when v_per_month is null or v_per_month <= 0 then 0
    else round((coalesce(v_fee, 0) / v_per_month)::numeric, 2)
  end;

  -- Refund every active student their share.
  for v_enr in
    select id, customer_id from public.class_enrollments
    where class_id = v_session.class_id and status = 'active'
  loop
    insert into public.payments
      (customer_id, enrollment_id, amount, payment_method, payment_status)
    values
      (v_enr.customer_id, v_enr.id, v_amount,
       'Refund (session cancelled)', 'refunded');
    v_refunded := v_refunded + 1;
  end loop;

  update public.class_sessions
     set session_status = 'cancelled'
   where id = p_session_id;

  -- Cancelling a session also cancels its facility booking.
  update public.facility_bookings
     set status = 'cancelled'
   where session_id = p_session_id;
  get diagnostics v_booking = row_count;

  return jsonb_build_object(
    'session_id', p_session_id,
    'cancelled', true,
    'booking_cancelled', v_booking > 0,
    'refunded', v_refunded,
    'amount', v_amount
  );
end $$;

revoke all on function public.refund_cancelled_session(uuid) from public;
grant execute on function public.refund_cancelled_session(uuid) to authenticated;

commit;

-- Refresh PostgREST's schema cache so the new function/constraints are visible.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run after the migration)
-- ============================================================================
-- select column_name, is_nullable, column_default
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'sports_classes'
--   and column_name in ('fee', 'sessions_per_month');
--
-- select conname, pg_get_constraintdef(oid)
-- from pg_constraint
-- where conrelid = 'public.sports_classes'::regclass and contype = 'c';
--
-- select public.refund_cancelled_session('<session-uuid>');