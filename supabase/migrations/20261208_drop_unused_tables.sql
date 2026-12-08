-- ============================================================================
-- SportHub — remove unused tables
--
-- Drops four tables that no application code reads or writes:
--   membership_tiers      (3 rows, unused features)
--   customer_memberships  (3 rows, unused features)
--   chat_rooms            (3 rows, only used by the removed Announcements page)
--   chat_messages         (4 rows, only used by the removed Announcements page)
--
-- Data is copied to backup_* tables first so nothing is lost permanently.
-- training_plans is intentionally KEPT (still referenced by
-- delete_my_customer_account).
-- ============================================================================

begin;

-- 0. Sanity check: nothing outside this set may reference the dropped tables.
--    Run this on its own first if you want to see the result before dropping.
--    Expected: 0 rows.
--
--    select conrelid::regclass as referencing, confrelid::regclass as referenced
--      from pg_constraint
--     where contype = 'f'
--       and confrelid::regclass::text in
--           ('membership_tiers', 'customer_memberships', 'chat_rooms', 'chat_messages');

-- 1. Backup (idempotent: keeps the first copy if it already exists).
create table if not exists public.backup_membership_tiers
  as select * from public.membership_tiers;
create table if not exists public.backup_customer_memberships
  as select * from public.customer_memberships;
create table if not exists public.backup_chat_rooms
  as select * from public.chat_rooms;
create table if not exists public.backup_chat_messages
  as select * from public.chat_messages;

-- 2. Rewrite account self-deletion so it no longer touches chat_messages.
--    (training_plans is still deleted here — the table is kept.)
create or replace function public.delete_my_customer_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.user_profiles%rowtype;
begin
  select *
    into v_profile
    from public.user_profiles
   where auth_user_id = auth.uid()
     and role = 'customer'
     and deleted_at is null
   limit 1;

  if not found then
    raise exception 'No active customer account found';
  end if;

  delete from public.customer_fitness_profiles where customer_id = v_profile.id;
  delete from public.training_plans           where customer_id = v_profile.id;
  delete from public.notifications            where user_id     = v_profile.id;
  delete from public.class_inquiries          where customer_id = v_profile.id;

  update public.user_profiles
     set full_name     = 'Deleted customer',
         email         = 'deleted+' || v_profile.id || '@deleted.invalid',
         phone         = null,
         gender        = null,
         date_of_birth = null,
         avatar_url    = null,
         is_active     = false,
         deleted_at    = now(),
         updated_at    = now()
   where id = v_profile.id;
end;
$$;

revoke all on function public.delete_my_customer_account() from public;
grant execute on function public.delete_my_customer_account() to authenticated;

-- 3. Drop the tables. Child before parent so foreign keys do not block.
drop table if exists public.chat_messages;
drop table if exists public.chat_rooms;
drop table if exists public.customer_memberships;
drop table if exists public.membership_tiers;

commit;

notify pgrst, 'reload schema';
