-- Relay persistent account memory
-- Run this file in the Supabase SQL Editor once.
create table if not exists public.relay_memory (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  memory_text text not null default '',
  recent_context jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.relay_memory enable row level security;

drop policy if exists "Users can read their Relay memory" on public.relay_memory;
create policy "Users can read their Relay memory"
  on public.relay_memory for select
  to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "Users can create their Relay memory" on public.relay_memory;
create policy "Users can create their Relay memory"
  on public.relay_memory for insert
  to authenticated
  with check (auth.uid() = owner_id);

drop policy if exists "Users can update their Relay memory" on public.relay_memory;
create policy "Users can update their Relay memory"
  on public.relay_memory for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

grant select, insert, update on public.relay_memory to authenticated;
