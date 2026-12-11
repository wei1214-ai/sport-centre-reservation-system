-- ============================================================================
-- SportHub — customer read receipts for inquiry replies
--
-- class_inquiries.read_at (trainer side) already exists. This adds the
-- customer side: customer_read_at is stamped when the customer opens the
-- class chat drawer, and drives the red badge on their Inquiries nav item.
-- ============================================================================

alter table public.class_inquiries
  add column if not exists customer_read_at timestamptz;

notify pgrst, 'reload schema';
