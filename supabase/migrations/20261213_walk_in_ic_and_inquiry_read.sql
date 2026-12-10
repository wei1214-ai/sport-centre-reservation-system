-- ============================================================================
-- SportHub — walk-in IC + inquiry read receipts
--
-- 1) facility_bookings.walk_in_ic: IC number recorded by admin for walk-in
--    (counter) bookings, alongside the existing walk-in name/phone.
-- 2) class_inquiries.read_at: set when the trainer opens the inbox; the
--    trainer nav badge counts open + unread inquiries.
-- ============================================================================

alter table public.facility_bookings
  add column if not exists walk_in_ic text;

alter table public.class_inquiries
  add column if not exists read_at timestamptz;

notify pgrst, 'reload schema';
