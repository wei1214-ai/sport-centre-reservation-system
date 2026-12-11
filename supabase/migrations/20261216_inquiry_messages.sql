-- ============================================================================
-- SportHub — inquiry message threads
--
-- A class inquiry becomes a conversation: the customer question stays on
-- class_inquiries (message + latest-reply snapshot), and every AI/coach reply
-- is appended as its own row here instead of overwriting the previous reply.
-- Existing single replies keep working via the app's fallback synthesis.
-- ============================================================================

create table if not exists public.inquiry_messages (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.class_inquiries(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'assistant', 'coach')),
  sender_id uuid references public.user_profiles(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists inquiry_messages_inquiry_created_idx
  on public.inquiry_messages (inquiry_id, created_at);

alter table public.inquiry_messages enable row level security;

drop policy if exists "inquiry messages select own" on public.inquiry_messages;
create policy "inquiry messages select own" on public.inquiry_messages
  for select to authenticated
  using (
    exists (
      select 1
      from public.class_inquiries i
      left join public.trainers t on t.id = i.trainer_id
      where i.id = inquiry_messages.inquiry_id
        and (
          i.customer_id = (select id from public.user_profiles where auth_user_id = auth.uid())
          or t.user_id = (select id from public.user_profiles where auth_user_id = auth.uid())
        )
    )
  );

drop policy if exists "inquiry messages insert own" on public.inquiry_messages;
create policy "inquiry messages insert own" on public.inquiry_messages
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.class_inquiries i
      left join public.trainers t on t.id = i.trainer_id
      where i.id = inquiry_messages.inquiry_id
        and (
          i.customer_id = (select id from public.user_profiles where auth_user_id = auth.uid())
          or t.user_id = (select id from public.user_profiles where auth_user_id = auth.uid())
        )
    )
  );

-- Backfill (idempotent): turn each existing inquiry's question/reply
-- snapshot into message rows so threads keep their history. New code only
-- appends messages; the snapshot columns are no longer written.
insert into public.inquiry_messages (inquiry_id, sender_role, sender_id, body, created_at)
select i.id, 'customer', i.customer_id, i.message, i.created_at
from public.class_inquiries i
where not exists (
  select 1 from public.inquiry_messages m
  where m.inquiry_id = i.id and m.sender_role = 'customer'
);

insert into public.inquiry_messages (inquiry_id, sender_role, sender_id, body, created_at)
select
  i.id,
  case when i.source = 'ai' then 'assistant' else 'coach' end,
  case when i.source = 'ai' then null else t.user_id end,
  i.reply,
  coalesce(i.replied_at, i.created_at + interval '1 second')
from public.class_inquiries i
left join public.trainers t on t.id = i.trainer_id
where i.reply is not null
  and not exists (
    select 1 from public.inquiry_messages m
    where m.inquiry_id = i.id and m.sender_role in ('assistant', 'coach')
  );

notify pgrst, 'reload schema';
