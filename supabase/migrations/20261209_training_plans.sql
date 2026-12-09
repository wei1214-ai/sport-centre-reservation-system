-- ============================================================================
-- SportHub — Personalised training plans
-- Additive and re-runnable. No existing table is dropped, no column is removed
-- and no data is deleted. Run it in the Supabase SQL editor.
--
-- The live schema already declares training_plans (see types/database.ts), so
-- this script reuses that table instead of introducing a second one. It only
-- creates the table when it is genuinely missing, fills in any missing columns
-- and guarantees the owner-only RLS policies the new feature relies on.
--
-- Scope:
--   1. training_plans table + columns (create only if missing)
--   2. Range checks for the personal inputs
--   3. Owner-only Row Level Security (customers see only their own plans)
--   4. Index for the "latest plan" query
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Table. `create table if not exists` is a no-op on the live project.
-- ---------------------------------------------------------------------------
create table if not exists public.training_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.user_profiles(id) on delete cascade,
  age integer not null,
  gender text not null,
  height_cm numeric(5, 1) not null,
  weight_kg numeric(5, 1) not null,
  fitness_level text not null,
  fitness_goal text not null,
  timeframe_weeks integer not null default 8,
  plan_content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.training_plans
  add column if not exists customer_id uuid,
  add column if not exists age integer,
  add column if not exists gender text,
  add column if not exists height_cm numeric(5, 1),
  add column if not exists weight_kg numeric(5, 1),
  add column if not exists fitness_level text,
  add column if not exists fitness_goal text,
  add column if not exists timeframe_weeks integer default 8,
  add column if not exists plan_content jsonb default '{}'::jsonb,
  add column if not exists created_at timestamptz default now();

comment on table public.training_plans is
  'Generated personalised training plans. The full plan (weeks, facilities, classes, trainers) lives in plan_content JSON.';
comment on column public.training_plans.plan_content is
  'Versioned JSON produced by lib/training-plan.ts: summary, 4-week sessions, class and trainer recommendations.';

-- ---------------------------------------------------------------------------
-- 2. Safe range checks. NOT VALID enforces every new row without failing on
--    any legacy data that may already be present.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_age_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_age_check
      check (age is null or (age between 13 and 100)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_height_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_height_check
      check (height_cm is null or (height_cm between 100 and 250)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_weight_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_weight_check
      check (weight_kg is null or (weight_kg between 30 and 300)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_timeframe_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_timeframe_check
      check (timeframe_weeks is null or (timeframe_weeks between 2 and 52)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_level_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_level_check
      check (
        fitness_level is null
        or fitness_level in ('beginner', 'intermediate', 'advanced')
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'training_plans_goal_check'
      and conrelid = 'public.training_plans'::regclass
  ) then
    alter table public.training_plans
      add constraint training_plans_goal_check
      check (
        fitness_goal is null
        or fitness_goal in (
          'weight_loss',
          'build_muscle',
          'improve_endurance',
          'improve_flexibility',
          'general_fitness',
          'sport_performance'
        )
      ) not valid;
  end if;
end $$;

-- Cascade so a deleted customer profile never leaves orphan plans behind
-- (NF 2.2.1.2). Added only when no FK to user_profiles already exists.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    where c.conrelid = 'public.training_plans'::regclass
      and c.contype = 'f'
      and pg_get_constraintdef(c.oid) ilike '%user_profiles%'
  ) then
    alter table public.training_plans
      add constraint training_plans_customer_id_fkey
      foreign key (customer_id)
      references public.user_profiles (id)
      on delete cascade
      not valid;
  end if;
end $$;

-- Latest-plan lookup: WHERE customer_id = ? ORDER BY created_at DESC LIMIT 1.
create index if not exists training_plans_customer_created_idx
  on public.training_plans (customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Row Level Security. A customer can only read and write their own plans;
--    anonymous requests have no access at all.
-- ---------------------------------------------------------------------------
alter table public.training_plans enable row level security;

revoke all on table public.training_plans from public;
revoke all on table public.training_plans from anon;
grant select, insert, update, delete
  on table public.training_plans
  to authenticated;

drop policy if exists training_plans_select_own on public.training_plans;
create policy training_plans_select_own
  on public.training_plans
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.user_profiles p
      where p.id = training_plans.customer_id
        and p.auth_user_id = auth.uid()
        and p.is_active = true
        and p.deleted_at is null
    )
  );

drop policy if exists training_plans_insert_own on public.training_plans;
create policy training_plans_insert_own
  on public.training_plans
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.user_profiles p
      where p.id = training_plans.customer_id
        and p.auth_user_id = auth.uid()
        and p.is_active = true
        and p.deleted_at is null
    )
  );

drop policy if exists training_plans_update_own on public.training_plans;
create policy training_plans_update_own
  on public.training_plans
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.user_profiles p
      where p.id = training_plans.customer_id
        and p.auth_user_id = auth.uid()
        and p.is_active = true
        and p.deleted_at is null
    )
  )
  with check (
    exists (
      select 1
      from public.user_profiles p
      where p.id = training_plans.customer_id
        and p.auth_user_id = auth.uid()
        and p.is_active = true
        and p.deleted_at is null
    )
  );

drop policy if exists training_plans_delete_own on public.training_plans;
create policy training_plans_delete_own
  on public.training_plans
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.user_profiles p
      where p.id = training_plans.customer_id
        and p.auth_user_id = auth.uid()
        and p.is_active = true
        and p.deleted_at is null
    )
  );

commit;

-- Refresh PostgREST's schema cache immediately.
notify pgrst, 'reload schema';

-- ============================================================================
-- Verification (read-only; safe to run after the migration)
-- ============================================================================
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'training_plans'
-- order by ordinal_position;
--
-- select policyname, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public' and tablename = 'training_plans'
-- order by policyname;
--
-- select relrowsecurity from pg_class
-- where oid = 'public.training_plans'::regclass;
-- ============================================================================
