-- ============================================================================
-- SportHub — trainer certificate display name
--
-- The trainer types a name for the uploaded certificate (e.g. "Level 1
-- Badminton Coaching Certificate"); customers see that name on the class page
-- instead of a generic link. Nullable: existing rows have no name yet.
-- ============================================================================

alter table public.trainers
  add column if not exists certificate_name text;

comment on column public.trainers.certificate_name is
  'Display name entered by the trainer for their uploaded certificate.';

notify pgrst, 'reload schema';
