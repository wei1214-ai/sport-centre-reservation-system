-- Reminder emails: log of what has been sent, so nobody receives the same reminder twice.
-- Safe to run more than once. Run in Supabase -> SQL Editor.
begin;

create table if not exists public.email_reminders (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('booking', 'class_session')),
  target_id   uuid not null,
  customer_id uuid not null references public.user_profiles(id) on delete cascade,
  sent_at     timestamptz not null default now()
);

-- Remove duplicates left from before the unique rule existed, keeping one row of each.
delete from public.email_reminders a
using public.email_reminders b
where a.ctid < b.ctid
  and a.kind = b.kind
  and a.target_id = b.target_id
  and a.customer_id = b.customer_id;

-- One reminder per recipient per booking / session, even if two sends race.
create unique index if not exists email_reminders_one_per_target
  on public.email_reminders (kind, target_id, customer_id);

-- Only the server (service role key) reads or writes this table, never a browser session.
alter table public.email_reminders enable row level security;

commit;
