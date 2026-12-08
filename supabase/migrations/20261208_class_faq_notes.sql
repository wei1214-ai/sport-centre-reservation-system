-- ============================================================================
-- SportHub — trainer FAQ notes for the class inquiry assistant
--
-- Adds one free-text column to sports_classes. The trainer writes equipment /
-- policy notes here; the assistant is allowed to use this text when answering
-- customer questions. NULL means "not provided" and the assistant escalates.
-- ============================================================================

alter table public.sports_classes
  add column if not exists faq_notes text;

comment on column public.sports_classes.faq_notes is
  'Free-text FAQ written by the trainer (equipment, cancellation, refund rules). Used by the class inquiry assistant.';

notify pgrst, 'reload schema';
