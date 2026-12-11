-- ============================================================================
-- SportHub — edited marker for inquiry messages
--
-- Messages are append-only, except the sender may edit their own message;
-- edited_at records when that happened so the UI can show "(edited)".
-- ============================================================================

alter table public.inquiry_messages
  add column if not exists edited_at timestamptz;

notify pgrst, 'reload schema';
