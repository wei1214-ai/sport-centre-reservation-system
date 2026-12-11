-- ============================================================================
-- SportHub — allow senders to edit their own inquiry messages
--
-- The select/insert policies from 20261216 cover reading and sending. Editing
-- in place needs an update policy scoped to rows the caller sent.
-- ============================================================================

drop policy if exists "inquiry messages update own" on public.inquiry_messages;

create policy "inquiry messages update own" on public.inquiry_messages
  for update to authenticated
  using (
    sender_id = (select id from public.user_profiles where auth_user_id = auth.uid())
  )
  with check (
    sender_id = (select id from public.user_profiles where auth_user_id = auth.uid())
  );

notify pgrst, 'reload schema';
