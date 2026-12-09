-- ============================================================================
-- SportHub — multiple trainer certificates
--
-- Trainers can upload several certificates. The list lives in one JSONB
-- column: [{ "name": "...", "url": "..." }, ...]. The legacy single
-- certificate_url / certificate_name columns are kept in sync with the first
-- entry by the server actions, and the app falls back to them when the list
-- is empty, so existing single-certificate trainers keep working.
-- ============================================================================

alter table public.trainers
  add column if not exists certificates jsonb not null default '[]'::jsonb;

comment on column public.trainers.certificates is
  'Trainer certificates as [{name, url}]. Legacy certificate_url/certificate_name mirror the first entry.';

notify pgrst, 'reload schema';
